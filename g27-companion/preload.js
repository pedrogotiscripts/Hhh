const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('g27', {
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),

  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  saveProfile: (name, data) => ipcRenderer.invoke('profiles:save', { name, data }),
  deleteProfile: (name) => ipcRenderer.invoke('profiles:delete', name),

  getCalibration: () => ipcRenderer.invoke('calibration:get'),
  saveCalibration: (data) => ipcRenderer.invoke('calibration:save', data),
});
