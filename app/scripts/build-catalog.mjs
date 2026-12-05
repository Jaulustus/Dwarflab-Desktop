/**
 * Baut app/src/catalog.json aus OpenNGC (CC-BY-SA 4.0).
 * Quelle: https://github.com/mattiaverga/OpenNGC
 * Roh-CSV liegt in .cache/openngc/ (nicht committen).
 */
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(__dirname, '..');
const CACHE = join(APP_ROOT, '.cache', 'openngc');
const OUT = join(APP_ROOT, 'src', 'catalog.json');

const NGC_URL =
  'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv';
const ADD_URL =
  'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/addendum.csv';

const MAG_LIMIT = 12;
const NEBULA_TYPES = new Set(['PN', 'HII', 'Neb', 'EmN', 'RfN', 'SNR', 'Cl+N']);
const GALAXY_TYPES = new Set(['G', 'GGroup', 'GPair', 'GTrpl', 'Gtrpl']);
const CLUSTER_TYPES = new Set(['OCl', 'GCl', '*Ass', 'Cl+N']);

const SOLAR = [
  { id: 'sun', name: 'Sonne', kind: 'solar', type: 'planet', solarIndex: 1 },
  { id: 'moon', name: 'Mond', kind: 'solar', type: 'planet', solarIndex: 2 },
];

/** Bekannte deutsche/common Namen für Messier (Display). */
const MESSER_DE = {
  M1: 'Krebsnebel',
  M3: 'Kugelsternhaufen',
  M5: 'Kugelsternhaufen',
  M8: 'Lagunennebel',
  M13: 'Herkules-Haufen',
  M16: 'Adlernebel',
  M17: 'Omeganebel',
  M20: 'Trifidnebel',
  M27: 'Hantelnebel',
  M31: 'Andromedagalaxie',
  M33: 'Dreiecksgalaxie',
  M42: 'Orionnebel',
  M44: 'Praesepe',
  M45: 'Plejaden',
  M51: 'Whirlpool-Galaxie',
  M57: 'Ringnebel',
  M63: 'Sonnenblumengalaxie',
  M64: 'Black-Eye-Galaxie',
  M65: 'Löwen-Galaxie',
  M66: 'Löwen-Galaxie',
  M74: 'Spiralgalaxie',
  M81: 'Bode-Galaxie',
  M82: 'Zigarrengalaxie',
  M87: 'Virgo-A',
  M97: 'Eulennebel',
  M101: 'Feuerradgalaxie',
  M104: 'Sombrerogalaxie',
  M106: 'Spiralgalaxie',
  M110: 'Andromeda-Begleiter',
};

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download fehlgeschlagen ${url}: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    const row = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? '';
    });
    return row;
  });
}

/** Semikolon-CSV mit möglichen Anführungszeichen. */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQ = !inQ;
      continue;
    }
    if (c === ';' && !inQ) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

function hmsToDeg(hms) {
  const m = String(hms)
    .trim()
    .match(/^(\d+):(\d+):([\d.]+)$/);
  if (!m) return NaN;
  return (Number(m[1]) + Number(m[2]) / 60 + Number(m[3]) / 3600) * 15;
}

function dmsToDeg(dms) {
  const m = String(dms)
    .trim()
    .match(/^([+-]?)(\d+):(\d+):([\d.]+)$/);
  if (!m) return NaN;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 3600);
}

function mapType(t) {
  if (NEBULA_TYPES.has(t)) return 'nebula';
  if (GALAXY_TYPES.has(t)) return 'galaxy';
  if (CLUSTER_TYPES.has(t)) return 'cluster';
  return null;
}

function parseNum(s) {
  if (s == null || s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function formatName(name) {
  // NGC0224 → NGC 224, IC434 → IC 434
  const m = name.match(/^(NGC|IC)0*(\d+[A-Za-z]*)$/i);
  if (m) return `${m[1].toUpperCase()} ${m[2]}`;
  return name;
}

function messierId(mField) {
  if (!mField) return null;
  const n = Number(String(mField).trim());
  if (!Number.isFinite(n) || n < 1) return null;
  return `m${n}`;
}

function messierAlias(mField) {
  if (!mField) return null;
  const n = Number(String(mField).trim());
  if (!Number.isFinite(n) || n < 1) return null;
  return `M${n}`;
}

function buildAliases(row, displayName) {
  const aliases = new Set();
  const m = messierAlias(row.M);
  if (m) aliases.add(m);
  const common = String(row['Common names'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const c of common) aliases.add(c);
  const identifiers = String(row.Identifiers || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const id of identifiers.slice(0, 6)) {
    if (/^(NGC|IC|M)\b/i.test(id) || /messier/i.test(id)) aliases.add(id);
  }
  // Display-Name nicht doppelt
  aliases.delete(displayName);
  return [...aliases];
}

function rowToEntry(row) {
  const typeCode = row.Type?.trim();
  if (!typeCode || typeCode === '**' || typeCode === 'NonEx' || typeCode === 'Dup') return null;
  const catalogType = mapType(typeCode);
  if (!catalogType) return null;

  const ra = hmsToDeg(row.RA);
  const dec = dmsToDeg(row.Dec);
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) return null;

  const vMag = parseNum(row['V-Mag']);
  const bMag = parseNum(row['B-Mag']);
  const mag = vMag ?? bMag;
  const majAx = parseNum(row.MajAx);
  const minAx = parseNum(row.MinAx);
  const pa = parseNum(row.PosAng);

  const isNebLike = NEBULA_TYPES.has(typeCode);
  const brightEnough = mag != null && mag <= MAG_LIMIT;
  const nebWithSize = isNebLike && majAx != null && majAx > 0;
  const messier = Boolean(row.M && String(row.M).trim());
  if (!brightEnough && !nebWithSize && !messier) return null;
  // Sehr schwache Galaxien ohne Messier rausfiltern
  if (catalogType === 'galaxy' && mag != null && mag > MAG_LIMIT && !messier) return null;

  const rawName = String(row.Name || '').trim();
  if (!rawName) return null;
  const pretty = formatName(rawName);
  const mid = messierId(row.M);
  const mLabel = messierAlias(row.M);
  const de = mLabel && MESSER_DE[mLabel] ? MESSER_DE[mLabel] : null;
  const commonFirst = String(row['Common names'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)[0];

  let id = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '');
  let name = pretty;
  if (mid) {
    id = mid;
    name = de ? `${mLabel} ${de}` : commonFirst ? `${mLabel} ${commonFirst}` : `${mLabel} ${pretty}`;
  }

  const aliases = buildAliases(row, name);
  if (mid && pretty && !aliases.includes(pretty)) aliases.unshift(pretty);

  /** @type {Record<string, unknown>} */
  const entry = {
    id,
    name,
    kind: 'dso',
    type: catalogType,
    ra: Number(ra.toFixed(4)),
    dec: Number(dec.toFixed(4)),
  };
  if (mag != null) entry.mag = Number(mag.toFixed(2));
  if (majAx != null && majAx > 0) entry.majAxArcmin = Number(majAx.toFixed(2));
  if (minAx != null && minAx > 0) entry.minAxArcmin = Number(minAx.toFixed(2));
  if (pa != null) entry.paDeg = Math.round(pa);
  if (aliases.length) entry.aliases = aliases;
  return entry;
}

function dedupePreferMessier(entries) {
  const byId = new Map();
  const byCoord = new Map();

  const coordKey = (e) => `${e.ra.toFixed(3)}:${e.dec.toFixed(3)}`;

  for (const e of entries) {
    const existing = byId.get(e.id);
    if (!existing) {
      byId.set(e.id, e);
      continue;
    }
    // Messier-ID gewinnt; sonst mehr Aliase / Größe
    const score = (x) =>
      (x.id.startsWith('m') ? 100 : 0) +
      (x.majAxArcmin ? 10 : 0) +
      (x.aliases?.length ?? 0) +
      (x.mag != null ? 1 : 0);
    if (score(e) > score(existing)) byId.set(e.id, e);
  }

  const list = [...byId.values()];
  // NGC-Duplikate zu Messier: gleiche Koordinaten → Messier behalten
  const out = [];
  for (const e of list) {
    const key = coordKey(e);
    const prev = byCoord.get(key);
    if (!prev) {
      byCoord.set(key, e);
      out.push(e);
      continue;
    }
    if (e.id.startsWith('m') && !prev.id.startsWith('m')) {
      const idx = out.indexOf(prev);
      if (idx >= 0) out[idx] = e;
      byCoord.set(key, e);
    } else if (!e.id.startsWith('m') && prev.id.startsWith('m')) {
      // drop e
      const aliases = new Set([...(prev.aliases ?? []), e.name, ...(e.aliases ?? [])]);
      prev.aliases = [...aliases].filter((a) => a !== prev.name);
      if (e.majAxArcmin && !prev.majAxArcmin) prev.majAxArcmin = e.majAxArcmin;
      if (e.minAxArcmin && !prev.minAxArcmin) prev.minAxArcmin = e.minAxArcmin;
    }
  }
  return out;
}

async function main() {
  await mkdir(CACHE, { recursive: true });
  const ngcPath = join(CACHE, 'NGC.csv');
  const addPath = join(CACHE, 'addendum.csv');

  console.log('Lade OpenNGC NGC.csv…');
  await download(NGC_URL, ngcPath);
  console.log('Lade OpenNGC addendum.csv…');
  await download(ADD_URL, addPath);

  const ngcRows = parseCsv(await readFile(ngcPath, 'utf8'));
  const addRows = parseCsv(await readFile(addPath, 'utf8'));

  const built = [];
  for (const row of [...ngcRows, ...addRows]) {
    const e = rowToEntry(row);
    if (e) built.push(e);
  }

  const dso = dedupePreferMessier(built);
  dso.sort((a, b) => {
    const am = a.id.startsWith('m') ? 0 : 1;
    const bm = b.id.startsWith('m') ? 0 : 1;
    if (am !== bm) return am - bm;
    return a.name.localeCompare(b.name, 'en');
  });

  const catalog = [...SOLAR, ...dso];
  await writeFile(OUT, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  console.log(
    `Geschrieben: ${OUT} (${catalog.length} Einträge, davon ${dso.length} DSO, OpenNGC CC-BY-SA 4.0)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
