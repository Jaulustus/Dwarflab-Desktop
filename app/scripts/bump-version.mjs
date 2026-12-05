/**
 * Versionsbump: Patch 0–9, dann Minor++, bei Minor>9 Major++.
 * Schreibt package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml.
 *
 * Usage: node scripts/bump-version.mjs [--set 1.0.0]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP = join(__dirname, '..');

function parseVer(s) {
  const m = String(s).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Ungültige Version: ${s}`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function formatVer(v) {
  return `${v.major}.${v.minor}.${v.patch}`;
}

/** 1.0.9 → 1.1.0; 1.9.9 → 2.0.0 */
export function bumpVersion(ver) {
  const v = typeof ver === 'string' ? parseVer(ver) : { ...ver };
  v.patch += 1;
  if (v.patch > 9) {
    v.patch = 0;
    v.minor += 1;
  }
  if (v.minor > 9) {
    v.minor = 0;
    v.major += 1;
  }
  return formatVer(v);
}

async function readPackageVersion() {
  const pkg = JSON.parse(await readFile(join(APP, 'package.json'), 'utf8'));
  return String(pkg.version);
}

async function writeAll(version) {
  const pkgPath = join(APP, 'package.json');
  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  pkg.version = version;
  await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  const confPath = join(APP, 'src-tauri', 'tauri.conf.json');
  const conf = JSON.parse(await readFile(confPath, 'utf8'));
  conf.version = version;
  await writeFile(confPath, `${JSON.stringify(conf, null, 2)}\n`, 'utf8');

  const cargoPath = join(APP, 'src-tauri', 'Cargo.toml');
  let cargo = await readFile(cargoPath, 'utf8');
  cargo = cargo.replace(/^version\s*=\s*"[^"]+"/m, `version = "${version}"`);
  await writeFile(cargoPath, cargo, 'utf8');
}

async function main() {
  const setIdx = process.argv.indexOf('--set');
  let next;
  if (setIdx >= 0 && process.argv[setIdx + 1]) {
    next = formatVer(parseVer(process.argv[setIdx + 1]));
  } else {
    const cur = await readPackageVersion();
    next = bumpVersion(cur);
    console.log(`${cur} → ${next}`);
  }
  await writeAll(next);
  console.log(`Version gesetzt: ${next}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
