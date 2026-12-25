const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

let currentStatus = { state: 'idle' };
let sendFn = null;

function emitStatus(payload) {
  currentStatus = payload;
  if (typeof sendFn === 'function') {
    sendFn(payload);
  }
}

function initAutoUpdater(sendToRenderer) {
  sendFn = sendToRenderer;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    emitStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    emitStatus({
      state: 'available',
      version: info?.version || ''
    });
  });

  autoUpdater.on('update-not-available', () => {
    emitStatus({ state: 'up-to-date', version: app.getVersion() });
  });

  autoUpdater.on('download-progress', (progress) => {
    emitStatus({
      state: 'downloading',
      percent: Math.round(progress?.percent || 0),
      bytesPerSecond: progress?.bytesPerSecond || 0
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitStatus({
      state: 'downloaded',
      version: info?.version || ''
    });
  });

  autoUpdater.on('error', (err) => {
    emitStatus({
      state: 'error',
      message: err?.message || 'Erreur lors de la vérification des mises à jour.'
    });
  });

  // Automatically check 3 seconds after launch in packaged builds
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 3000);
  }
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged) {
    emitStatus({
      state: 'dev',
      version: app.getVersion(),
      message: 'Les mises à jour automatiques s’activent dans la version installée (.exe).'
    });
    return currentStatus;
  }

  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    if (manual) {
      emitStatus({
        state: 'error',
        message: err?.message || 'Impossible de contacter GitHub pour les mises à jour.'
      });
    }
  }
  return currentStatus;
}

function installUpdateNow() {
  if (app.isPackaged) {
    autoUpdater.quitAndInstall(false, true);
  }
}

module.exports = {
  initAutoUpdater,
  checkForUpdates,
  installUpdateNow
};
