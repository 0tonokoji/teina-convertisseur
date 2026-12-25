const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const SOURCE_IMAGE =
  process.argv[2] ||
  'C:/Users/Arka/.gemini/antigravity/brain/d611fba8-c1cf-449b-bcef-ca2aca159d51/.user_uploaded/media_1798228762711_eaca8148.webp';

async function makeRoundedPng(inputPath, size) {
  const radius = Math.round(size * 0.22);
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`
  );

  return sharp(inputPath)
    .resize(size, size, { fit: 'cover', position: 'center' })
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
}

function buildIcoFromPngBuffers(entries) {
  // entries: [{ size, buffer }]
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);              // Reserved
  header.writeUInt16LE(1, 2);              // Type = ICO
  header.writeUInt16LE(entries.length, 4); // Image count

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, buffer } of entries) {
    const dir = Buffer.alloc(16);
    dir.writeUInt8(size >= 256 ? 0 : size, 0); // Width
    dir.writeUInt8(size >= 256 ? 0 : size, 1); // Height
    dir.writeUInt8(0, 2);                      // Color palette
    dir.writeUInt8(0, 3);                      // Reserved
    dir.writeUInt16LE(1, 4);                   // Color planes
    dir.writeUInt16LE(32, 6);                  // Bits per pixel
    dir.writeUInt32LE(buffer.length, 8);       // Image size
    dir.writeUInt32LE(offset, 12);             // Offset
    dirEntries.push(dir);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.buffer)]);
}

async function main() {
  const assetsDir = path.join(__dirname, '..', 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const sizes = [256, 128, 64, 48, 32, 16];
  const entries = [];
  for (const size of sizes) {
    const buffer = await makeRoundedPng(SOURCE_IMAGE, size);
    entries.push({ size, buffer });
  }

  const icoPath = path.join(assetsDir, 'icon.ico');
  fs.writeFileSync(icoPath, buildIcoFromPngBuffers(entries));

  const logoPath = path.join(assetsDir, 'logo.png');
  const logo128 = entries.find((e) => e.size === 128).buffer;
  fs.writeFileSync(logoPath, logo128);

  console.log('Icon ICO created:', icoPath);
  console.log('Logo PNG created:', logoPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
