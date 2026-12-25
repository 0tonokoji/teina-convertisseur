const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const JSZip = require('jszip');
const sharp = require('sharp');

const { convertDocument, renderDocumentToHtml } = require('../src/main/converters/documentConverter');
const { convertImage, getImageThumbnailAndMeta, shutdownImageWorkers } = require('../src/main/converters/imageConverter');

async function createSampleOdt(filePath) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0">
  <office:automatic-styles>
    <style:style style:name="BoldText" style:family="text">
      <style:text-properties fo:font-weight="bold" fo:color="#4f46e5"/>
    </style:style>
  </office:automatic-styles>
  <office:body>
    <office:text>
      <text:h text:outline-level="1">Rapport Teina Convertisseur</text:h>
      <text:p>Ceci est un document <text:span text:style-name="BoldText">ODT de test</text:span> avec un tableau :</text:p>
      <table:table>
        <table:table-row>
          <table:table-cell><text:p>Format</text:p></table:table-cell>
          <table:table-cell><text:p>Statut</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell><text:p>ODT → PDF</text:p></table:table-cell>
          <table:table-cell><text:p>OK</text:p></table:table-cell>
        </table:table-row>
      </table:table>
    </office:text>
  </office:body>
</office:document-content>`
  );
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  await fs.writeFile(filePath, buf);
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'teina-test-'));
  console.log('Dossier de test temporaire :', tmpDir);

  try {
    // 1. Test ODT -> HTML & TXT
    const odtPath = path.join(tmpDir, 'exemple.odt');
    await createSampleOdt(odtPath);
    const odtHtml = await renderDocumentToHtml(odtPath);
    if (!odtHtml.html.includes('Rapport Teina Convertisseur') || !odtHtml.html.includes('<table>')) {
      throw new Error('Échec du parsing ODT.');
    }
    const odtTxtOut = path.join(tmpDir, 'exemple.txt');
    await convertDocument({ inputPath: odtPath, outputPath: odtTxtOut, targetFormat: 'txt' });
    console.log('✓ ODT parsing & conversion TXT OK');

    // 2. Test Markdown -> HTML
    const mdPath = path.join(tmpDir, 'notes.md');
    await fs.writeFile(mdPath, '# Bonjour Teina\n\n- Rapide\n- Simple\n- **Local**', 'utf8');
    const mdOut = path.join(tmpDir, 'notes.html');
    await convertDocument({ inputPath: mdPath, outputPath: mdOut, targetFormat: 'html' });
    console.log('✓ Markdown -> HTML OK');

    // 3. Test Image PNG -> JPEG, WebP, PDF + Thumbnail
    const pngPath = path.join(tmpDir, 'photo.png');
    await sharp({
      create: { width: 640, height: 400, channels: 4, background: { r: 91, g: 94, b: 244, alpha: 1 } }
    })
      .png()
      .toFile(pngPath);

    const thumb = await getImageThumbnailAndMeta(pngPath);
    if (!thumb.thumbnail.startsWith('data:image/jpeg;base64,') || thumb.width !== 640) {
      throw new Error('Échec génération miniature.');
    }
    console.log('✓ Miniature image & métadonnées OK');

    const jpgOut = path.join(tmpDir, 'photo.jpg');
    const jpgRes = await convertImage({ inputPath: pngPath, outputPath: jpgOut, targetFormat: 'jpg', quality: 90 });
    if (jpgRes.size <= 0) throw new Error('JPEG vide');
    console.log(`✓ PNG -> JPEG OK (${jpgRes.size} o)`);

    const webpOut = path.join(tmpDir, 'photo.webp');
    const webpRes = await convertImage({ inputPath: pngPath, outputPath: webpOut, targetFormat: 'webp', quality: 85 });
    if (webpRes.size <= 0) throw new Error('WebP vide');
    console.log(`✓ PNG -> WebP OK (${webpRes.size} o)`);

    const pdfOut = path.join(tmpDir, 'photo.pdf');
    const pdfRes = await convertImage({ inputPath: pngPath, outputPath: pdfOut, targetFormat: 'pdf', quality: 90 });
    const pdfHeader = (await fs.readFile(pdfOut)).subarray(0, 5).toString('ascii');
    if (pdfHeader !== '%PDF-') throw new Error('En-tête PDF invalide');
    console.log(`✓ PNG -> PDF OK (${pdfRes.size} o)`);

    // 4. Batch stress test via Worker Thread pool (10 images)
    const batchStart = Date.now();
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        convertImage({
          inputPath: pngPath,
          outputPath: path.join(tmpDir, `batch-${idx}.jpg`),
          targetFormat: 'jpg',
          quality: 100
        })
      )
    );
    console.log(`✓ Lot de 10 images via Worker Threads OK (${Date.now() - batchStart} ms)`);

    // 5. Verify heic-convert loads cleanly
    const heicConvert = require('heic-convert');
    if (typeof heicConvert !== 'function') throw new Error('heic-convert non chargé');
    console.log('✓ Module heic-convert chargé OK');

    console.log('\nTous les moteurs de conversion ont réussi les tests !');
  } finally {
    await shutdownImageWorkers();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('ERREUR TEST :', err);
  process.exit(1);
});
