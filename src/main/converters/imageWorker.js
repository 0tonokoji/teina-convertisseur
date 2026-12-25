const { parentPort } = require('worker_threads');
const fs = require('fs/promises');
const sharp = require('sharp');
const heicConvert = require('heic-convert');
const { PDFDocument } = require('pdf-lib');
const { getExtension } = require('./formats');

// Keep memory usage flat across large batches
sharp.cache(false);
sharp.concurrency(2);

async function decodeHeic(rawBuffer, format = 'PNG', quality = 0.92) {
  const decoded = await heicConvert({
    buffer: rawBuffer,
    format,
    quality
  });
  return Buffer.from(decoded);
}

async function handleThumbnail({ filePath, maxSize = 160 }) {
  const ext = getExtension(filePath);
  const rawBuffer = await fs.readFile(filePath);

  // For HEIC thumbnails, JPEG intermediate is 3-4x faster and uses far less RAM than PNG
  const buffer =
    ext === 'heic' || ext === 'heif'
      ? await decodeHeic(rawBuffer, 'JPEG', 0.78)
      : rawBuffer;

  const meta = await sharp(buffer, { failOn: 'none' }).rotate().metadata();
  const thumbBuffer = await sharp(buffer, { failOn: 'none' })
    .rotate()
    .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 75 })
    .toBuffer();

  return {
    width: meta.width || null,
    height: meta.height || null,
    thumbnail: `data:image/jpeg;base64,${thumbBuffer.toString('base64')}`
  };
}

async function handlePreview({ filePath, maxSize = 1400 }) {
  const ext = getExtension(filePath);
  const rawBuffer = await fs.readFile(filePath);

  const buffer =
    ext === 'heic' || ext === 'heif'
      ? await decodeHeic(rawBuffer, 'JPEG', 0.9)
      : rawBuffer;

  const meta = await sharp(buffer, { failOn: 'none' }).rotate().metadata();
  const previewBuffer = await sharp(buffer, { failOn: 'none' })
    .rotate()
    .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .toBuffer();

  return {
    width: meta.width || null,
    height: meta.height || null,
    dataUrl: `data:image/jpeg;base64,${previewBuffer.toString('base64')}`
  };
}

async function handleConvert({ inputPath, outputPath, targetFormat, quality = 100 }) {
  const normalizedFormat = targetFormat === 'jpeg' ? 'jpg' : targetFormat;
  const clampedQuality = Math.min(100, Math.max(20, Number(quality) || 100));
  const ext = getExtension(inputPath);
  const rawBuffer = await fs.readFile(inputPath);

  const isHeic = ext === 'heic' || ext === 'heif';
  let sourceBuffer = rawBuffer;

  if (isHeic) {
    // Use fast JPEG decode when targeting JPEG/PDF, lossless PNG otherwise
    const useJpegIntermediate = normalizedFormat === 'jpg' || normalizedFormat === 'pdf';
    sourceBuffer = await decodeHeic(
      rawBuffer,
      useJpegIntermediate ? 'JPEG' : 'PNG',
      clampedQuality / 100
    );
  }

  if (normalizedFormat === 'pdf') {
    const jpegBuffer = await sharp(sourceBuffer, { failOn: 'none' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: clampedQuality, mozjpeg: true })
      .toBuffer();

    const pdfDoc = await PDFDocument.create();
    const embedded = await pdfDoc.embedJpg(jpegBuffer);
    const { width, height } = embedded.scale(1);

    const maxDim = 842;
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const pageW = Math.round(width * scale);
    const pageH = Math.round(height * scale);

    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });

    const pdfBytes = await pdfDoc.save();
    await fs.writeFile(outputPath, pdfBytes);
    return { outputPath, size: pdfBytes.length };
  }

  let pipeline = sharp(sourceBuffer, { failOn: 'none' }).rotate();

  switch (normalizedFormat) {
    case 'jpg':
      pipeline = pipeline
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: clampedQuality, mozjpeg: true });
      break;
    case 'png':
      pipeline = pipeline.png({ compressionLevel: 6 });
      break;
    case 'webp':
      pipeline = pipeline.webp({ quality: clampedQuality });
      break;
    case 'avif':
      pipeline = pipeline.avif({ quality: Math.min(90, clampedQuality) });
      break;
    case 'tiff':
      pipeline = pipeline.tiff({ quality: clampedQuality });
      break;
    default:
      throw new Error(`Format image cible non pris en charge : ${targetFormat} (source: ${ext})`);
  }

  const outBuffer = await pipeline.toBuffer();
  await fs.writeFile(outputPath, outBuffer);
  return { outputPath, size: outBuffer.length };
}

parentPort.on('message', async (msg) => {
  const { id, task, payload } = msg;
  try {
    let result;
    if (task === 'thumbnail') {
      result = await handleThumbnail(payload);
    } else if (task === 'preview') {
      result = await handlePreview(payload);
    } else if (task === 'convert') {
      result = await handleConvert(payload);
    } else {
      throw new Error(`Tâche worker inconnue : ${task}`);
    }
    parentPort.postMessage({ id, ok: true, result });
  } catch (err) {
    parentPort.postMessage({
      id,
      ok: false,
      error: err?.message || 'Erreur dans le worker image.'
    });
  }
});
