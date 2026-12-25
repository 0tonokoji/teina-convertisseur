const fs = require('fs/promises');
const path = require('path');
const mammoth = require('mammoth');
const { marked } = require('marked');
const { parseOdtBuffer } = require('./odtParser');
const { getExtension } = require('./formats');

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|h[1-6]|li|tr|div|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Basic RTF-to-text/HTML extractor for simple .rtf documents.
 */
function parseSimpleRtf(rtfContent) {
  let text = rtfContent
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '    ')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\{\\\*[^}]*\}/g, '')
    .replace(/\\fonttbl[^}]*\}/g, '')
    .replace(/\\colortbl[^}]*\}/g, '')
    .replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '')
    .trim();

  const paragraphs = text
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`)
    .join('\n');

  return { bodyHtml: paragraphs, plainText: text };
}

function wrapDocumentHtml(title, bodyHtml) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 18mm 18mm 18mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif;
      font-size: 11pt;
      line-height: 1.55;
      color: #1a1d23;
      margin: 0;
      padding: 0;
      background: #ffffff;
    }
    h1, h2, h3, h4, h5, h6 {
      color: #111827;
      margin: 1.1em 0 0.45em;
      line-height: 1.25;
      page-break-after: avoid;
    }
    h1 { font-size: 20pt; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; }
    h2 { font-size: 15.5pt; }
    h3 { font-size: 13pt; }
    p { margin: 0 0 0.65em; }
    ul, ol { margin: 0.4em 0 0.8em; padding-left: 1.6em; }
    li { margin-bottom: 0.25em; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 0.9em 0;
      font-size: 10pt;
    }
    th, td {
      border: 1px solid #d1d5db;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    th, thead td {
      background: #f3f4f6;
      font-weight: 600;
    }
    pre, code {
      font-family: Consolas, 'Cascadia Code', monospace;
      background: #f3f4f6;
      border-radius: 4px;
    }
    code { padding: 1px 4px; font-size: 0.92em; }
    pre {
      padding: 12px 14px;
      overflow-x: auto;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 9.5pt;
      line-height: 1.45;
    }
    blockquote {
      border-left: 3px solid #6366f1;
      margin: 0.8em 0;
      padding: 0.2em 0 0.2em 1em;
      color: #4b5563;
      background: #f9fafb;
    }
    img {
      max-width: 100%;
      height: auto;
      border-radius: 4px;
    }
    a { color: #4f46e5; text-decoration: underline; }
    hr { border: none; border-top: 1px solid #e5e7eb; margin: 1.2em 0; }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

/**
 * Parses a supported document file into full HTML (for preview and PDF export) and plain text.
 */
async function renderDocumentToHtml(filePath) {
  const ext = getExtension(filePath);
  const title = path.basename(filePath, path.extname(filePath));
  const buffer = await fs.readFile(filePath);

  if (ext === 'odt') {
    const { bodyHtml, plainText } = await parseOdtBuffer(buffer);
    return {
      html: wrapDocumentHtml(title, bodyHtml),
      bodyHtml,
      plainText
    };
  }

  if (ext === 'docx') {
    const result = await mammoth.convertToHtml(
      { buffer },
      {
        convertImage: mammoth.images.imgElement(async (image) => {
          const b64 = await image.read('base64');
          return { src: `data:${image.contentType};base64,${b64}` };
        })
      }
    );
    const bodyHtml = result.value || '<p></p>';
    const textResult = await mammoth.extractRawText({ buffer });
    return {
      html: wrapDocumentHtml(title, bodyHtml),
      bodyHtml,
      plainText: (textResult.value || '').trim()
    };
  }

  if (ext === 'md' || ext === 'markdown') {
    const raw = buffer.toString('utf8');
    const bodyHtml = marked.parse(raw);
    return {
      html: wrapDocumentHtml(title, bodyHtml),
      bodyHtml,
      plainText: raw
    };
  }

  if (ext === 'html' || ext === 'htm') {
    const raw = buffer.toString('utf8');
    const isFullDoc = /<html[\s>]/i.test(raw);
    return {
      html: isFullDoc ? raw : wrapDocumentHtml(title, raw),
      bodyHtml: raw,
      plainText: stripHtmlToText(raw)
    };
  }

  if (ext === 'rtf') {
    const raw = buffer.toString('latin1');
    const { bodyHtml, plainText } = parseSimpleRtf(raw);
    return {
      html: wrapDocumentHtml(title, bodyHtml),
      bodyHtml,
      plainText
    };
  }

  // Plain text / code-like formats (txt, csv, json, xml, log)
  const raw = buffer.toString('utf8');
  let bodyHtml;
  if (ext === 'json' || ext === 'xml' || ext === 'csv' || ext === 'log') {
    bodyHtml = `<pre>${escapeHtml(raw)}</pre>`;
  } else {
    bodyHtml = raw
      .split(/\r?\n/)
      .map((line) => `<p>${escapeHtml(line) || '&nbsp;'}</p>`)
      .join('\n');
  }

  return {
    html: wrapDocumentHtml(title, bodyHtml),
    bodyHtml,
    plainText: raw
  };
}

/**
 * Converts a document to PDF (using provided htmlToPdfRenderer), HTML, or TXT.
 */
async function convertDocument({ inputPath, outputPath, targetFormat, htmlToPdfRenderer }) {
  const { html, plainText } = await renderDocumentToHtml(inputPath);

  if (targetFormat === 'pdf') {
    if (typeof htmlToPdfRenderer !== 'function') {
      throw new Error('Moteur PDF indisponible.');
    }
    const pdfBuffer = await htmlToPdfRenderer(html);
    await fs.writeFile(outputPath, pdfBuffer);
    return { outputPath, size: pdfBuffer.length };
  }

  if (targetFormat === 'html') {
    const outBuf = Buffer.from(html, 'utf8');
    await fs.writeFile(outputPath, outBuf);
    return { outputPath, size: outBuf.length };
  }

  if (targetFormat === 'txt') {
    const outBuf = Buffer.from(plainText, 'utf8');
    await fs.writeFile(outputPath, outBuf);
    return { outputPath, size: outBuf.length };
  }

  throw new Error(`Format cible non pris en charge pour les documents : ${targetFormat}`);
}

module.exports = {
  renderDocumentToHtml,
  convertDocument
};
