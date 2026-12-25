const { conversionPool, previewPool } = require('./imageWorkerPool');

async function getImageThumbnailAndMeta(filePath, maxSize = 160) {
  return previewPool.run('thumbnail', { filePath, maxSize });
}

async function getImagePreview(filePath, maxSize = 1400) {
  // User-triggered preview jumps ahead of queued background thumbnails
  return previewPool.run('preview', { filePath, maxSize }, { priority: true });
}

async function convertImage({ inputPath, outputPath, targetFormat, quality = 100 }) {
  return conversionPool.run('convert', { inputPath, outputPath, targetFormat, quality });
}

function cancelPendingThumbnails() {
  previewPool.clearQueue();
}

async function shutdownImageWorkers() {
  await Promise.all([conversionPool.destroy(), previewPool.destroy()]);
}

module.exports = {
  getImageThumbnailAndMeta,
  getImagePreview,
  convertImage,
  cancelPendingThumbnails,
  shutdownImageWorkers
};
