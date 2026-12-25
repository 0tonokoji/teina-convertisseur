const path = require('path');

const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'odt',
  'docx',
  'md',
  'markdown',
  'txt',
  'html',
  'htm',
  'rtf',
  'csv',
  'json',
  'xml',
  'log'
]);

const IMAGE_EXTENSIONS = new Set([
  'heic',
  'heif',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'avif',
  'tiff',
  'tif',
  'gif',
  'bmp',
  'svg'
]);

const FORMAT_META = {
  pdf: { label: 'PDF', ext: 'pdf', mime: 'application/pdf', category: 'document' },
  html: { label: 'HTML', ext: 'html', mime: 'text/html', category: 'document' },
  txt: { label: 'TXT', ext: 'txt', mime: 'text/plain', category: 'document' },
  jpg: { label: 'JPEG', ext: 'jpg', mime: 'image/jpeg', category: 'image' },
  png: { label: 'PNG', ext: 'png', mime: 'image/png', category: 'image' },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', category: 'image' },
  avif: { label: 'AVIF', ext: 'avif', mime: 'image/avif', category: 'image' },
  tiff: { label: 'TIFF', ext: 'tiff', mime: 'image/tiff', category: 'image' }
};

function getExtension(filePath) {
  return path.extname(filePath || '').replace(/^\./, '').toLowerCase();
}

function canonicalFormat(ext) {
  const normalized = (ext || '').toLowerCase();
  if (normalized === 'jpeg') return 'jpg';
  if (normalized === 'tif') return 'tiff';
  if (normalized === 'htm') return 'html';
  if (normalized === 'markdown') return 'md';
  return normalized;
}

function isSameFormat(sourceExt, targetFormat) {
  return canonicalFormat(sourceExt) === canonicalFormat(targetFormat);
}

function getCategory(ext) {
  const normalized = (ext || '').toLowerCase();
  if (DOCUMENT_EXTENSIONS.has(normalized)) return 'document';
  if (IMAGE_EXTENSIONS.has(normalized)) return 'image';
  return 'unsupported';
}

function getTargetFormats(sourceExt) {
  const ext = (sourceExt || '').toLowerCase();
  const category = getCategory(ext);

  if (category === 'document') {
    if (ext === 'pdf') return ['pdf'];
    return ['pdf', 'html', 'txt'];
  }

  if (category === 'image') {
    return ['jpg', 'png', 'webp', 'pdf', 'avif', 'tiff'];
  }

  return [];
}

function getDefaultTargetFormat(sourceExt) {
  const ext = (sourceExt || '').toLowerCase();
  const category = getCategory(ext);

  if (category === 'document') return 'pdf';
  if (category === 'image') return 'jpg';
  return null;
}

function getSupportedExtensions() {
  return [...DOCUMENT_EXTENSIONS, ...IMAGE_EXTENSIONS];
}

module.exports = {
  DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  FORMAT_META,
  getExtension,
  canonicalFormat,
  isSameFormat,
  getCategory,
  getTargetFormats,
  getDefaultTargetFormat,
  getSupportedExtensions
};
