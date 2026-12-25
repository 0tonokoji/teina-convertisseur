const { app, BrowserWindow } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const JSZip = require('jszip');
const { convertDocument } = require('../src/main/converters/documentConverter');

async function renderHtmlToPdf(html) {
  const tmpHtml = path.join(os.tmpdir(), `teina-e2e-${Date.now()}.html`);
  await fs.writeFile(tmpHtml, html, 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadFile(tmpHtml);
    await new Promise((r) => setTimeout(r, 150));
    return await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
  } finally {
    if (!win.isDestroyed()) win.destroy();
    await fs.unlink(tmpHtml).catch(() => {});
  }
}

app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(async () => {
  const resultFile = path.join(__dirname, 'e2e-result.txt');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'teina-e2e-'));
  try {
    const odtPath = path.join(tmpDir, 'document.odt');
    const zip = new JSZip();
    zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body><office:text><text:h text:outline-level="1">Test Teina PDF</text:h><text:p>Conversion ODT vers PDF réussie.</text:p></office:text></office:body>
</office:document-content>`
    );
    await fs.writeFile(odtPath, await zip.generateAsync({ type: 'nodebuffer' }));

    const pdfPath = path.join(tmpDir, 'document.pdf');
    const res = await convertDocument({
      inputPath: odtPath,
      outputPath: pdfPath,
      targetFormat: 'pdf',
      htmlToPdfRenderer: renderHtmlToPdf
    });

    const header = (await fs.readFile(pdfPath)).subarray(0, 5).toString('ascii');
    await fs.writeFile(resultFile, `OK|${header}|${res.size}`, 'utf8');
  } catch (err) {
    await fs.writeFile(resultFile, `ERR|${err.message}`, 'utf8');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    app.quit();
  }
});
