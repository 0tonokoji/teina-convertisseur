const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('teinaAPI', {
  // File paths from drag-and-drop File objects (Electron 32+ safe API)
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file?.path || '';
    }
  },

  // Native dialogs
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),
  pickOutputDir: () => ipcRenderer.invoke('dialog:pickOutputDir'),

  // File inspection & thumbnails
  inspectFiles: (filePaths) => ipcRenderer.invoke('files:inspect', filePaths),
  getThumbnail: (filePath) => ipcRenderer.invoke('files:thumbnail', filePath),
  cancelThumbnails: () => ipcRenderer.invoke('files:cancelThumbnails'),
  getPreview: (payload) => ipcRenderer.invoke('files:preview', payload),

  // Conversions
  convertBatch: (payload) => ipcRenderer.invoke('convert:batch', payload),
  exportZip: (filePaths) => ipcRenderer.invoke('export:zip', filePaths),

  // Shell & UI helpers
  openFile: (filePath) => ipcRenderer.invoke('shell:openFile', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  setTheme: (theme) => ipcRenderer.invoke('ui:setTheme', theme),

  // Auto-updater
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  installUpdateNow: () => ipcRenderer.invoke('updater:install'),
  onUpdaterStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },

  // Progress listener
  onConversionProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('conversion:progress', handler);
    return () => ipcRenderer.removeListener('conversion:progress', handler);
  }
});
