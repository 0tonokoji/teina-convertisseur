const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const pkgPath = path.join(rootDir, 'package.json');
const bumpArg = process.argv[2]; // optional: 'patch' | 'minor' | 'major'

function bumpVersion(current, kind) {
  const parts = current.split('.').map(Number);
  if (kind === 'major') return `${parts[0] + 1}.0.0`;
  if (kind === 'minor') return `${parts[0]}.${parts[1] + 1}.0`;
  if (kind === 'patch') return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  return current;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  if (bumpArg && ['patch', 'minor', 'major'].includes(bumpArg)) {
    const nextVersion = bumpVersion(pkg.version, bumpArg);
    pkg.version = nextVersion;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
    console.log(`Version mise à jour : v${nextVersion}`);
  } else {
    console.log(`Publication de la version actuelle : v${pkg.version}`);
  }

  let ghToken = process.env.GH_TOKEN;
  if (!ghToken) {
    try {
      ghToken = execSync('gh auth token', { encoding: 'utf8' }).trim();
    } catch {
      console.error('Erreur : impossible de récupérer le token GitHub via "gh auth token". Connecte-toi avec "gh auth login".');
      process.exit(1);
    }
  }

  const builderBin = path.join(rootDir, 'node_modules', '.bin', 'electron-builder.cmd');
  const res = spawnSync(builderBin, ['--win', '--publish', 'always'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, GH_TOKEN: ghToken }
  });

  if (res.status !== 0) {
    process.exit(res.status || 1);
  }

  console.log(`\n✓ Teina Convertisseur v${pkg.version} publié sur GitHub Releases !`);
  console.log('Tous les utilisateurs installés recevront la mise à jour automatiquement.');
}

main();
