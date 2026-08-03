const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const profilesFile = () => path.join(app.getPath('userData'), 'profiles.json');
const calibrationFile = () => path.join(app.getPath('userData'), 'calibration.json');

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return fallback;
  }
}

function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 940,
    minHeight: 620,
    frame: false,
    backgroundColor: '#0b0d10',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- Window controls (frameless window needs manual buttons) ----
ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:close', () => mainWindow?.close());

// ---- Profiles (per-game deadzone + curve settings) ----
ipcMain.handle('profiles:list', () => readJSON(profilesFile(), {}));

ipcMain.handle('profiles:save', (_e, { name, data }) => {
  const all = readJSON(profilesFile(), {});
  all[name] = { ...data, updatedAt: Date.now() };
  writeJSON(profilesFile(), all);
  return all;
});

ipcMain.handle('profiles:delete', (_e, name) => {
  const all = readJSON(profilesFile(), {});
  delete all[name];
  writeJSON(profilesFile(), all);
  return all;
});

// ---- Wheel calibration (axis mapping, persists across sessions) ----
ipcMain.handle('calibration:get', () => readJSON(calibrationFile(), null));

ipcMain.handle('calibration:save', (_e, data) => {
  writeJSON(calibrationFile(), data);
  return data;
});
