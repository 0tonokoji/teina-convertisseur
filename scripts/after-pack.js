const path = require('path');
const { rcedit } = require('rcedit');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const iconPath = path.join(context.packager.projectDir, 'assets', 'icon.ico');
  const version = context.packager.appInfo.version;

  console.log(`  • embedding Teina icon into ${path.basename(exePath)} via rcedit`);
  await rcedit(exePath, {
    icon: iconPath,
    'version-string': {
      ProductName: 'Teina Convertisseur',
      FileDescription: 'Teina Convertisseur',
      CompanyName: '0tonokoji',
      InternalName: 'Teina Convertisseur',
      OriginalFilename: 'Teina Convertisseur.exe'
    },
    'file-version': version,
    'product-version': version
  });
};
