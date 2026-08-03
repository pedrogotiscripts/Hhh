// ==================== Helpers ====================
const el = (id) => document.getElementById(id);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const mapRange = (v, inMin, inMax, outMin, outMax) => {
  if (inMax === inMin) return outMin;
  const t = (v - inMin) / (inMax - inMin);
  return outMin + t * (outMax - outMin);
};
const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ==================== State ====================
const state = {
  gamepadIndex: null,
  calibrating: false,
  calibration: null,
  deadzone: { steer: 2, throttle: 3, brake: 3, clutch: 3 },
  curve: { cy: 0.5, k: 1 },
  profiles: {},
  activeProfile: null,
};

const LEDS_PER_SIDE = 8;
const TOTAL_DEGREES = 900; // G27 max rotation, wheel graphic mirrors this range

// ==================== Gamepad detection ====================
function findG27() {
  const pads = navigator.getGamepads();
  for (const gp of pads) {
    if (!gp) continue;
    const id = gp.id.toLowerCase();
    if (id.includes('logitech') || id.includes('046d') || id.includes('c29b') || id.includes('g27')) return gp.index;
  }
  for (const gp of pads) {
    if (gp && gp.axes.length >= 3) return gp.index; // fallback: any plausible wheel
  }
  return null;
}

async function tryConnect() {
  if (state.gamepadIndex != null) return;
  const idx = findG27();
  if (idx == null) return;
  state.gamepadIndex = idx;
  el('overlay-waiting').classList.add('hidden');

  const savedCal = await window.g27.getCalibration();
  if (savedCal) {
    state.calibration = savedCal;
    showApp();
  } else {
    startCalibration();
  }
}

window.addEventListener('gamepadconnected', tryConnect);
window.addEventListener('gamepaddisconnected', () => {
  const stillConnected = navigator.getGamepads().some(Boolean);
  if (!stillConnected) {
    state.gamepadIndex = null;
    el('app').classList.add('hidden');
    el('overlay-calibration').classList.add('hidden');
    el('overlay-waiting').classList.remove('hidden');
  }
});
setInterval(tryConnect, 600); // some setups don't fire gamepadconnected reliably

// ==================== Calibration wizard ====================
const CAL_STEPS = [
  { key: 'neutral', title: 'Solte o volante e os pedais', sub: 'Deixe tudo em posição neutra e clique em capturar.' },
  { key: 'left', title: 'Gire o volante todo para a ESQUERDA', sub: 'Segure no batente e clique em capturar.' },
  { key: 'right', title: 'Gire o volante todo para a DIREITA', sub: 'Segure no batente e clique em capturar.' },
  { key: 'clutch', title: 'Pise fundo na EMBREAGEM', sub: 'Pedal esquerdo, até o fim. Clique em capturar.' },
  { key: 'brake', title: 'Pise fundo no FREIO', sub: 'Pedal do meio, até o fim. Clique em capturar.' },
  { key: 'throttle', title: 'Pise fundo no ACELERADOR', sub: 'Pedal direito, até o fim. Clique em capturar.' },
];
let calStepIndex = 0;
let calCaptures = {};

function startCalibration() {
  state.calibrating = true;
  calStepIndex = 0;
  calCaptures = {};
  el('app').classList.add('hidden');
  el('overlay-calibration').classList.remove('hidden');
  renderCalStep();
}

function renderCalStep() {
  const step = CAL_STEPS[calStepIndex];
  el('cal-step-label').textContent = `PASSO ${calStepIndex + 1} DE ${CAL_STEPS.length}`;
  el('cal-instruction').textContent = step.title;
  document.querySelector('.cal-sub').textContent = step.sub;
  el('cal-bar').style.width = `${(calStepIndex / CAL_STEPS.length) * 100}%`;
}

function sampleAxesAveraged(ms = 250) {
  const gp0 = navigator.getGamepads()[state.gamepadIndex];
  const n = gp0 ? gp0.axes.length : 0;
  const sums = new Array(n).fill(0);
  let count = 0;
  const start = performance.now();
  return new Promise((resolve) => {
    function tick() {
      const gp = navigator.getGamepads()[state.gamepadIndex];
      if (gp) {
        gp.axes.forEach((v, i) => (sums[i] += v));
        count++;
      }
      if (performance.now() - start < ms) requestAnimationFrame(tick);
      else resolve(sums.map((s) => s / Math.max(count, 1)));
    }
    tick();
  });
}

function computeCalibration(cap) {
  const n = cap.neutral.length;
  const deltaLR = cap.left.map((v, i) => Math.abs(v - cap.right[i]));
  let steerAxis = 0;
  deltaLR.forEach((d, i) => { if (d > deltaLR[steerAxis]) steerAxis = i; });

  const used = new Set([steerAxis]);
  function pickAxis(sample, baseline) {
    let best = -1, bestDelta = -1;
    for (let i = 0; i < n; i++) {
      if (used.has(i)) continue;
      const d = Math.abs(sample[i] - baseline[i]);
      if (d > bestDelta) { bestDelta = d; best = i; }
    }
    used.add(best);
    return best;
  }
  const clutchAxis = pickAxis(cap.clutch, cap.neutral);
  const brakeAxis = pickAxis(cap.brake, cap.neutral);
  const throttleAxis = pickAxis(cap.throttle, cap.neutral);

  return {
    steerAxis, steerLeftRaw: cap.left[steerAxis], steerRightRaw: cap.right[steerAxis],
    clutchAxis, clutchRest: cap.neutral[clutchAxis], clutchPressed: cap.clutch[clutchAxis],
    brakeAxis, brakeRest: cap.neutral[brakeAxis], brakePressed: cap.brake[brakeAxis],
    throttleAxis, throttleRest: cap.neutral[throttleAxis], throttlePressed: cap.throttle[throttleAxis],
  };
}

el('cal-capture').addEventListener('click', async () => {
  const btn = el('cal-capture');
  btn.disabled = true;
  const step = CAL_STEPS[calStepIndex];
  calCaptures[step.key] = await sampleAxesAveraged();
  btn.disabled = false;
  calStepIndex++;
  if (calStepIndex >= CAL_STEPS.length) await finishCalibration();
  else renderCalStep();
});

el('cal-skip').addEventListener('click', async () => {
  const saved = await window.g27.getCalibration();
  if (!saved) return;
  state.calibration = saved;
  state.calibrating = false;
  el('overlay-calibration').classList.add('hidden');
  showApp();
});

async function finishCalibration() {
  state.calibration = computeCalibration(calCaptures);
  await window.g27.saveCalibration(state.calibration);
  state.calibrating = false;
  el('overlay-calibration').classList.add('hidden');
  showApp();
}

el('btn-recalibrate').addEventListener('click', startCalibration);

// ==================== Curve editor ====================
const canvas = el('curve-canvas');
const ctx = canvas.getContext('2d');

function kFromCy(cy) {
  const c = clamp(cy, 0.03, 0.97);
  return Math.log(c) / Math.log(0.5);
}
function curveApply01(t) {
  return Math.pow(clamp(t, 0, 1), state.curve.k);
}

function drawCurve() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const gx = (W / 4) * i, gy = (H / 4) * i;
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(W, 0); ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = '#4fd1c5';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const x = i / 60;
    const y = Math.pow(x, state.curve.k);
    const px = x * W, py = H - y * H;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const pcx = 0.5 * W, pcy = H - state.curve.cy * H;
  ctx.beginPath();
  ctx.arc(pcx, pcy, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0d10';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#4fd1c5';
  ctx.stroke();
}

let dragging = false;
function updateFromPointer(e) {
  const rect = canvas.getBoundingClientRect();
  const y = (e.clientY - rect.top) / rect.height;
  const cy = clamp(1 - y, 0.03, 0.97);
  state.curve.cy = cy;
  state.curve.k = kFromCy(cy);
  drawCurve();
}
canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); updateFromPointer(e); });
canvas.addEventListener('pointermove', (e) => { if (dragging) updateFromPointer(e); });
canvas.addEventListener('pointerup', () => (dragging = false));

document.querySelectorAll('.curve-presets button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const presets = { soft: 0.28, linear: 0.5, aggressive: 0.72 };
    state.curve.cy = presets[btn.dataset.preset];
    state.curve.k = kFromCy(state.curve.cy);
    drawCurve();
  });
});

// ==================== Deadzone sliders ====================
function syncDeadzoneUI() {
  ['steer', 'throttle', 'brake', 'clutch'].forEach((key) => {
    const input = el('dz-' + key);
    const label = el('dz-' + key + '-val');
    input.value = state.deadzone[key];
    label.textContent = state.deadzone[key] + '%';
    input.oninput = () => {
      state.deadzone[key] = Number(input.value);
      label.textContent = input.value + '%';
    };
  });
}

// ==================== Tabs ====================
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    el('tab-' + btn.dataset.tab).classList.add('active');
  });
});

// ==================== Profiles ====================
async function refreshProfileList() {
  state.profiles = await window.g27.listProfiles();
  const list = el('profile-list');
  const names = Object.keys(state.profiles);
  if (names.length === 0) {
    list.innerHTML = '<div class="profile-empty">Nenhum perfil ainda.</div>';
    return;
  }
  list.innerHTML = '';
  names.forEach((name) => {
    const chip = document.createElement('div');
    chip.className = 'profile-chip' + (name === state.activeProfile ? ' active' : '');
    chip.innerHTML = `<span>${escapeHtml(name)}</span><span class="del">&times;</span>`;
    chip.addEventListener('click', (e) => {
      if (e.target.classList.contains('del')) return;
      loadProfile(name);
    });
    chip.querySelector('.del').addEventListener('click', async (e) => {
      e.stopPropagation();
      await window.g27.deleteProfile(name);
      if (state.activeProfile === name) state.activeProfile = null;
      refreshProfileList();
    });
    list.appendChild(chip);
  });
}

function loadProfile(name) {
  const p = state.profiles[name];
  if (!p) return;
  state.activeProfile = name;
  state.deadzone = { ...state.deadzone, ...p.deadzone };
  state.curve.cy = p.curve.cy;
  state.curve.k = kFromCy(p.curve.cy);
  syncDeadzoneUI();
  drawCurve();
  refreshProfileList();
}

async function saveCurrentAsProfile(name) {
  const data = { deadzone: state.deadzone, curve: { cy: state.curve.cy } };
  state.profiles = await window.g27.saveProfile(name, data);
  state.activeProfile = name;
  refreshProfileList();
}

el('btn-new-profile').addEventListener('click', () => {
  el('new-profile-row').classList.remove('hidden');
  el('new-profile-name').focus();
});
el('confirm-new-profile').addEventListener('click', confirmNewProfile);
el('new-profile-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmNewProfile(); });
async function confirmNewProfile() {
  const name = el('new-profile-name').value.trim();
  if (!name) return;
  await saveCurrentAsProfile(name);
  el('new-profile-name').value = '';
  el('new-profile-row').classList.add('hidden');
}

// ==================== Window controls ====================
el('btn-min').addEventListener('click', () => window.g27.minimize());
el('btn-close').addEventListener('click', () => window.g27.close());

// ==================== Telemetry render loop ====================
function buildLockStrips() {
  ['lock-strip-left', 'lock-strip-right'].forEach((id) => {
    const strip = el(id);
    strip.innerHTML = '';
    for (let i = 0; i < LEDS_PER_SIDE; i++) {
      const d = document.createElement('div');
      d.className = 'led';
      strip.appendChild(d);
    }
  });
}

function ledColor(fraction) {
  if (fraction < 0.5) return '#4ade80';
  if (fraction < 0.8) return '#fbbf24';
  return '#f87171';
}

function updateLockStrips(intensity) {
  const lit = Math.round(clamp(intensity, 0, 1) * LEDS_PER_SIDE);
  ['lock-strip-left', 'lock-strip-right'].forEach((id) => {
    const leds = el(id).children;
    for (let i = 0; i < LEDS_PER_SIDE; i++) {
      const on = i < lit;
      const color = ledColor(i / LEDS_PER_SIDE);
      leds[i].style.background = on ? color : '#23272e';
      leds[i].style.boxShadow = on ? `0 0 7px ${color}66` : 'none';
    }
  });
}

function pedalNorm(raw, rest, pressed, dzPercent) {
  if (pressed === rest) return 0;
  let t = clamp((raw - rest) / (pressed - rest), 0, 1);
  const dz = dzPercent / 100;
  t = t < dz ? 0 : (t - dz) / (1 - dz);
  return clamp(t, 0, 1);
}
function applyCenterDeadzone(norm, dzFrac) {
  if (Math.abs(norm) < dzFrac) return 0;
  return Math.sign(norm) * ((Math.abs(norm) - dzFrac) / (1 - dzFrac));
}

function renderWheel(norm) {
  const deg = norm * (TOTAL_DEGREES / 2);
  el('wheel-svg').style.transform = `rotate(${deg}deg)`;
  el('angle-value').textContent = `${Math.round(deg)}°`;
}
function renderPedal(name, t) {
  const pct = Math.round(t * 100);
  el(`pedal-${name}`).style.height = pct + '%';
  el(`pedal-${name}-val`).textContent = pct + '%';
}

function showApp() {
  el('app').classList.remove('hidden');
  buildLockStrips();
  requestAnimationFrame(loop);
}

function loop() {
  if (state.gamepadIndex != null && state.calibration && !state.calibrating) {
    const gp = navigator.getGamepads()[state.gamepadIndex];
    if (gp) {
      const cal = state.calibration;
      let steerNorm = mapRange(gp.axes[cal.steerAxis], cal.steerLeftRaw, cal.steerRightRaw, -1, 1);
      steerNorm = clamp(steerNorm, -1, 1);
      steerNorm = applyCenterDeadzone(steerNorm, state.deadzone.steer / 100);

      const throttle = pedalNorm(gp.axes[cal.throttleAxis], cal.throttleRest, cal.throttlePressed, state.deadzone.throttle);
      const brake = pedalNorm(gp.axes[cal.brakeAxis], cal.brakeRest, cal.brakePressed, state.deadzone.brake);
      const clutch = pedalNorm(gp.axes[cal.clutchAxis], cal.clutchRest, cal.clutchPressed, state.deadzone.clutch);

      renderWheel(steerNorm);
      renderPedal('throttle', curveApply01(throttle));
      renderPedal('brake', curveApply01(brake));
      renderPedal('clutch', curveApply01(clutch));
      updateLockStrips(Math.abs(steerNorm));
    }
  }
  requestAnimationFrame(loop);
}

// ==================== Init ====================
(async function init() {
  syncDeadzoneUI();
  drawCurve();
  await refreshProfileList();
  tryConnect();
})();
