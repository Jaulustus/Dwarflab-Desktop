import { angularSepDeg, formatVisibilityLabel } from './astro-math';

export type CatalogType = 'nebula' | 'galaxy' | 'cluster' | 'planet' | 'comet';
export type CatalogKind = 'dso' | 'solar';

export type CatalogEntry =
  | {
      id: string;
      name: string;
      kind: 'dso';
      type: CatalogType;
      ra: number;
      dec: number;
      mag?: number;
      /** Scheinbare Größe (OpenNGC MajAx), Bogenminuten. */
      majAxArcmin?: number;
      minAxArcmin?: number;
      /** Positionswinkel Grad (OpenNGC PosAng). */
      paDeg?: number;
      aliases?: string[];
    }
  | {
      id: string;
      name: string;
      kind: 'solar';
      type: CatalogType;
      solarIndex: number;
      mag?: number;
      aliases?: string[];
    };

export type SizedDso = Extract<CatalogEntry, { kind: 'dso' }> & {
  majAxArcmin: number;
};

/** DSOs mit bekannter scheinbarer Größe (für Himmelskarten-Kreise). */
export function sizedDsos(catalog: CatalogEntry[]): SizedDso[] {
  const out: SizedDso[] = [];
  for (const e of catalog) {
    if (e.kind !== 'dso') continue;
    if (e.majAxArcmin == null || e.majAxArcmin <= 0) continue;
    out.push(e as SizedDso);
  }
  return out;
}

/** Normalisiert Suche: „NGC 224“, „ngc224“, „M 31“ → vergleichbare Tokens. */
export function normalizeCatalogQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function compactCatalogToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function catalogEntryMatches(entry: CatalogEntry, query: string): boolean {
  const q = normalizeCatalogQuery(query);
  if (!q) return true;
  const qCompact = compactCatalogToken(q);
  const haystacks = [entry.id, entry.name, ...(entry.aliases ?? [])];
  for (const h of haystacks) {
    const full = normalizeCatalogQuery(h);
    if (full.includes(q)) return true;
    if (qCompact.length >= 2 && compactCatalogToken(h).includes(qCompact)) return true;
  }
  // „224“ allein trifft NGC 224 nur mit Präfix-Hinweis nicht — aber „ngc224“ / „m31“ schon oben.
  return false;
}

export function primaryAlias(entry: CatalogEntry): string | null {
  const ngc = entry.aliases?.find((a) => /^ngc\s*\d+/i.test(a));
  if (ngc) return ngc.replace(/\s+/g, ' ');
  const ic = entry.aliases?.find((a) => /^ic\s*\d+/i.test(a));
  if (ic) return ic.replace(/\s+/g, ' ');
  return null;
}

export type CatalogTab = 'recommended' | 'favorites' | 'all';
export type TypeFilter = 'all' | CatalogType;

export type TargetFilters = {
  minAlt: number;
  maxMag: number;
  onlyVisible: boolean;
};

const FAV_KEY = 'atlas-favorites';
const FILTER_KEY = 'atlas-target-filters';

export const TYPE_LABELS: Record<CatalogType, string> = {
  nebula: 'Nebel',
  galaxy: 'Galaxie',
  cluster: 'Sternhaufen',
  planet: 'Planet',
  comet: 'Komet',
};

export function loadFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveFavorites(ids: Set<string>): void {
  localStorage.setItem(FAV_KEY, JSON.stringify([...ids]));
}

export function loadTargetFilters(): TargetFilters {
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (!raw) return { minAlt: 0, maxMag: 15, onlyVisible: false };
    const o = JSON.parse(raw) as Partial<TargetFilters>;
    return {
      minAlt: Number.isFinite(o.minAlt) ? Number(o.minAlt) : 0,
      maxMag: Number.isFinite(o.maxMag) ? Number(o.maxMag) : 15,
      onlyVisible: Boolean(o.onlyVisible),
    };
  } catch {
    return { minAlt: 0, maxMag: 15, onlyVisible: false };
  }
}

export function saveTargetFilters(f: TargetFilters): void {
  localStorage.setItem(FILTER_KEY, JSON.stringify(f));
}

export function entryMeta(
  entry: CatalogEntry,
  lat: number | null,
  lon: number | null,
): { text: string; alt: number | null; visible: boolean } {
  if (entry.kind !== 'dso' || lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    if (entry.kind === 'solar') return { text: 'Sonnensystem', alt: null, visible: true };
    return {
      text: `RA ${entry.ra.toFixed(2)}° · Dec ${entry.dec.toFixed(2)}°`,
      alt: null,
      visible: true,
    };
  }
  return formatVisibilityLabel(entry.ra, entry.dec, lat, lon);
}

export function filterCatalog(
  catalog: CatalogEntry[],
  opts: {
    tab: CatalogTab;
    type: TypeFilter;
    query: string;
    favorites: Set<string>;
    filters: TargetFilters;
    lat: number | null;
    lon: number | null;
  },
): CatalogEntry[] {
  const q = normalizeCatalogQuery(opts.query);
  let list = catalog.filter((e) => {
    if (opts.type !== 'all' && e.type !== opts.type) return false;
    if (opts.tab === 'favorites' && !opts.favorites.has(e.id)) return false;
    if (q && !catalogEntryMatches(e, q)) return false;
    if (e.kind === 'dso' && e.mag != null && e.mag > opts.filters.maxMag) return false;
    if (e.kind === 'dso' && opts.lat != null && opts.lon != null) {
      const meta = entryMeta(e, opts.lat, opts.lon);
      if (opts.filters.onlyVisible && !meta.visible) return false;
      if (meta.alt != null && meta.alt < opts.filters.minAlt) return false;
    } else if (opts.filters.onlyVisible && e.kind === 'dso') {
      return false;
    }
    return true;
  });

  // Bei aktiver Suche: gesamten Katalog durchsuchen (nicht nur Empfohlen-Top-20).
  if (opts.tab === 'recommended' && !q) {
    list = list
      .map((e) => ({ e, meta: entryMeta(e, opts.lat, opts.lon) }))
      .filter(({ e, meta }) => e.kind === 'solar' || (meta.visible && (meta.alt ?? 0) >= 15))
      .sort((a, b) => (b.meta.alt ?? -90) - (a.meta.alt ?? -90))
      .slice(0, 20)
      .map(({ e }) => e);
  } else if (q) {
    list = list
      .map((e) => ({ e, meta: entryMeta(e, opts.lat, opts.lon) }))
      .sort((a, b) => {
        const av = a.meta.visible ? 0 : 1;
        const bv = b.meta.visible ? 0 : 1;
        if (av !== bv) return av - bv;
        return (b.meta.alt ?? -90) - (a.meta.alt ?? -90);
      })
      .map(({ e }) => e);
  }

  return list;
}

/** Nächstes DSO im lokalen Katalog (max. Abstand in Grad). */
export function nearestCatalogDso(
  catalog: CatalogEntry[],
  ra: number,
  dec: number,
  maxSepDeg: number,
): { entry: Extract<CatalogEntry, { kind: 'dso' }>; sepDeg: number } | null {
  let best: { entry: Extract<CatalogEntry, { kind: 'dso' }>; sepDeg: number } | null = null;
  for (const e of catalog) {
    if (e.kind !== 'dso') continue;
    const sepDeg = angularSepDeg(ra, dec, e.ra, e.dec);
    if (sepDeg > maxSepDeg) continue;
    if (!best || sepDeg < best.sepDeg) best = { entry: e, sepDeg };
  }
  return best;
}

export type BrightStar = {
  id: string;
  name: string;
  ra: number;
  dec: number;
  mag: number;
  aliases?: string[];
};

/** Nächster Hellstern (lokal, ohne Netz). Hellere Sterne: etwas größerer Fangradius. */
export function nearestBrightStar(
  stars: BrightStar[],
  ra: number,
  dec: number,
  maxSepDeg = 0.35,
): { star: BrightStar; sepDeg: number } | null {
  let best: { star: BrightStar; sepDeg: number } | null = null;
  for (const s of stars) {
    const sepDeg = angularSepDeg(ra, dec, s.ra, s.dec);
    const reach = Math.min(maxSepDeg, Math.max(0.08, 0.35 - s.mag * 0.04));
    if (sepDeg > reach) continue;
    if (!best || sepDeg < best.sepDeg) best = { star: s, sepDeg };
  }
  return best;
}
