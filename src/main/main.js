const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const os = require('os');
const crypto = require('crypto');
const JSZip = require('jszip');

const {
  getExtension,
  canonicalFormat,
  isSameFormat,
  getCategory,
  getTargetFormats,
  getDefaultTargetFormat,
  getSupportedExtensions
} = require('./converters/formats');
const { convertDocument, renderDocumentToHtml } = require('./converters/documentConverter');
const {
  convertImage,
  getImageThumbnailAndMeta,
  getImagePreview,
  cancelPendingThumbnails,
  shutdownImageWorkers
} = require('./converters/imageConverter');
const { initAutoUpdater, checkForUpdates, installUpdateNow } = require('./updater');

let mainWindow = null;

function getTitleBarOverlay(theme) {
  const isDark = theme === 'dark';
  return {
    color: isDark ? '#0f1117' : '#f7f8fb',
    symbolColor: isDark ? '#e5e7eb' : '#1f2937',
    height: 40
  };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 880,
    minHeight: 600,
    title: 'Teina Convertisseur',
    icon: path.join(__dirname, '../../assets/icon.ico'),
    backgroundColor: '#f7f8fb',
    titleBarStyle: 'hidden',
    titleBarOverlay: getTitleBarOverlay('light'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

/**
 * Creates a reusable hidden BrowserWindow PDF renderer for a whole batch (avoids spawning a new Chromium process per file).
 */
function createBatchPdfRenderer() {
  let pdfWin = null;

  async function render(html) {
    const tmpFile = path.join(os.tmpdir(), `teina-pdf-${crypto.randomUUID()}.html`);
    await fs.writeFile(tmpFile, html, 'utf8');

    try {
      if (!pdfWin || pdfWin.isDestroyed()) {
        pdfWin = new BrowserWindow({
          show: false,
          width: 794,
          height: 1123,
          webPreferences: {
            sandbox: true,
            javascript: false
          }
        });
      }

      await pdfWin.loadFile(tmpFile);
      await new Promise((resolve) => setTimeout(resolve, 60));
      return await pdfWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: {
          top: 0.45,
          bottom: 0.45,
          left: 0.45,
          right: 0.45
        }
      });
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  }

  function close() {
    if (pdfWin && !pdfWin.isDestroyed()) {
      pdfWin.destroy();
    }
    pdfWin = null;
  }

  return { render, close };
}

/**
 * Computes a collision-free output path in the target directory.
 */
async function buildUniqueOutputPath(inputPath, targetFormat, customOutputDir) {
  const dir = customOutputDir || path.dirname(inputPath);
  await fs.mkdir(dir, { recursive: true });

  const baseName = path.basename(inputPath, path.extname(inputPath));
  const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat;

  let candidate = path.join(dir, `${baseName}.${ext}`);
  let counter = 1;

  while (true) {
    try {
      await fs.access(candidate);
      candidate = path.join(dir, `${baseName} (${counter}).${ext}`);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

// --- IPC Handlers ---

ipcMain.handle('ui:setTheme', (_event, theme) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitleBarOverlay(getTitleBarOverlay(theme));
    mainWindow.setBackgroundColor(theme === 'dark' ? '#0f1117' : '#f7f8fb');
  }
  return true;
});

ipcMain.handle('app:getVersion', () => app.getVersion());
ipcMain.handle('updater:check', () => checkForUpdates(true));
ipcMain.handle('updater:install', () => {
  installUpdateNow();
  return true;
});

ipcMain.handle('dialog:pickFiles', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Sélectionner des fichiers à convertir',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Tous les formats pris en charge', extensions: getSupportedExtensions() },
      { name: 'Documents (ODT, DOCX, MD, TXT, HTML, RTF)', extensions: ['odt', 'docx', 'md', 'markdown', 'txt', 'html', 'htm', 'rtf', 'csv', 'json', 'xml'] },
      { name: 'Images (HEIC, JPEG, PNG, WebP, TIFF, BMP...)', extensions: ['heic', 'heif', 'jpg', 'jpeg', 'png', 'webp', 'avif', 'tiff', 'tif', 'gif', 'bmp', 'svg'] },
      { name: 'Tous les fichiers', extensions: ['*'] }
    ]
  });

  if (result.canceled) return [];
  return result.filePaths;
});

ipcMain.handle('dialog:pickOutputDir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choisir le dossier de destination',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('files:inspect', async (_event, filePaths) => {
  const items = [];
  for (const filePath of filePaths || []) {
    if (!filePath) continue;
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;
      const ext = getExtension(filePath);
      const category = getCategory(ext);
      const targets = getTargetFormats(ext);
      const defaultTarget = getDefaultTargetFormat(ext);

      items.push({
        id: crypto.randomUUID(),
        path: filePath,
        name: path.basename(filePath),
        ext,
        size: stat.size,
        category,
        supported: category !== 'unsupported',
        availableTargets: targets,
        targetFormat: defaultTarget
      });
    } catch {
      // Ignore unreadable paths
    }
  }
  return items;
});

ipcMain.handle('files:thumbnail', async (_event, filePath) => {
  try {
    const ext = getExtension(filePath);
    if (getCategory(ext) === 'image') {
      return await getImageThumbnailAndMeta(filePath, 160);
    }
    return null;
  } catch (err) {
    return { error: err.message };
  }
});

ipcMain.handle('files:cancelThumbnails', () => {
  cancelPendingThumbnails();
  return true;
});

ipcMain.handle('files:preview', async (_event, { filePath, outputPath }) => {
  const targetPath = outputPath || filePath;
  const ext = getExtension(targetPath);

  if (ext === 'pdf') {
    const buf = await fs.readFile(targetPath);
    return {
      kind: 'pdf',
      fileName: path.basename(targetPath),
      dataUrl: `data:application/pdf;base64,${buf.toString('base64')}`
    };
  }

  const category = getCategory(ext);
  if (category === 'image') {
    const preview = await getImagePreview(targetPath, 1400);
    return {
      kind: 'image',
      fileName: path.basename(targetPath),
      ...preview
    };
  }

  if (category === 'document') {
    const { html } = await renderDocumentToHtml(targetPath);
    return {
      kind: 'html',
      fileName: path.basename(targetPath),
      html
    };
  }

  throw new Error('Aperçu non disponible pour ce format.');
});

ipcMain.handle('convert:batch', async (event, { jobs, outputDir, quality = 100, deleteOriginals = false }) => {
  // Pause queued thumbnails so workers focus 100% on conversion
  cancelPendingThumbnails();

  const results = [];
  const pdfRenderer = createBatchPdfRenderer();

  const processJob = async (job) => {
    const startedAt = Date.now();
    const ext = getExtension(job.inputPath);

    // Skip files already in the requested target format
    if (isSameFormat(ext, job.targetFormat)) {
      const skippedPayload = {
        id: job.id,
        status: 'skipped',
        reason: `Déjà au format ${canonicalFormat(job.targetFormat).toUpperCase()}`
      };
      results.push(skippedPayload);
      event.sender.send('conversion:progress', skippedPayload);
      return;
    }

    event.sender.send('conversion:progress', { id: job.id, status: 'converting' });

    try {
      const category = getCategory(ext);
      const outputPath = await buildUniqueOutputPath(job.inputPath, job.targetFormat, outputDir);

      let res;
      if (category === 'document') {
        res = await convertDocument({
          inputPath: job.inputPath,
          outputPath,
          targetFormat: job.targetFormat,
          htmlToPdfRenderer: pdfRenderer.render
        });
      } else if (category === 'image') {
        res = await convertImage({
          inputPath: job.inputPath,
          outputPath,
          targetFormat: job.targetFormat,
          quality
        });
      } else {
        throw new Error(`Format non pris en charge : .${ext}`);
      }

      let originalDeleted = false;
      if (deleteOriginals && path.resolve(res.outputPath) !== path.resolve(job.inputPath)) {
        try {
          await shell.trashItem(job.inputPath);
          originalDeleted = true;
        } catch {
          await fs.unlink(job.inputPath);
          originalDeleted = true;
        }
      }

      const durationMs = Date.now() - startedAt;
      const donePayload = {
        id: job.id,
        status: 'done',
        outputPath: res.outputPath,
        outputSize: res.size,
        durationMs,
        originalDeleted
      };
      results.push(donePayload);
      event.sender.send('conversion:progress', donePayload);
    } catch (err) {
      const errorPayload = {
        id: job.id,
        status: 'error',
        error: err?.message || 'Erreur inconnue pendant la conversion.'
      };
      results.push(errorPayload);
      event.sender.send('conversion:progress', errorPayload);
    }
  };

  try {
    const allJobs = jobs || [];
    const docJobs = allJobs.filter((j) => getCategory(getExtension(j.inputPath)) === 'document');
    const imgJobs = allJobs.filter((j) => getCategory(getExtension(j.inputPath)) !== 'document');

    // Run documents sequentially on the shared hidden PDF window
    for (const job of docJobs) {
      await processJob(job);
    }

    // Run images with bounded concurrency (2 workers) so RAM stays flat & UI stays smooth
    const concurrency = 2;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, imgJobs.length) }, async () => {
      while (cursor < imgJobs.length) {
        const current = imgJobs[cursor++];
        await processJob(current);
      }
    });
    await Promise.all(workers);
  } finally {
    pdfRenderer.close();
  }

  return results;
});

ipcMain.handle('export:zip', async (_event, filePaths) => {
  if (!filePaths || !filePaths.length) return { canceled: true };

  const saveRes = await dialog.showSaveDialog(mainWindow, {
    title: 'Exporter les fichiers convertis en archive ZIP',
    defaultPath: 'Teina-Conversions.zip',
    filters: [{ name: 'Archive ZIP', extensions: ['zip'] }]
  });

  if (saveRes.canceled || !saveRes.filePath) return { canceled: true };

  const zip = new JSZip();
  const usedNames = new Map();

  for (const fp of filePaths) {
    try {
      const buf = await fs.readFile(fp);
      let name = path.basename(fp);
      if (usedNames.has(name)) {
        const count = usedNames.get(name) + 1;
        usedNames.set(name, count);
        const ext = path.extname(name);
        const base = path.basename(name, ext);
        name = `${base} (${count})${ext}`;
      } else {
        usedNames.set(name, 0);
      }
      zip.file(name, buf);
    } catch {
      // skip missing files
    }
  }

  const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await fs.writeFile(saveRes.filePath, zipBuf);
  shell.showItemInFolder(saveRes.filePath);

  return { canceled: false, zipPath: saveRes.filePath, size: zipBuf.length };
});

ipcMain.handle('shell:openFile', async (_event, filePath) => {
  if (!filePath) return false;
  await shell.openPath(filePath);
  return true;
});

ipcMain.handle('shell:showInFolder', async (_event, filePath) => {
  if (!filePath) return false;
  shell.showItemInFolder(filePath);
  return true;
});

app.whenReady().then(() => {
  createWindow();
  initAutoUpdater((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:status', status);
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  shutdownImageWorkers().catch(() => {});
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
