import { formatVisibilityLabel } from './astro-math';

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
    }
  | {
      id: string;
      name: string;
      kind: 'solar';
      type: CatalogType;
      solarIndex: number;
      mag?: number;
    };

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
  const q = opts.query.trim().toLowerCase();
  let list = catalog.filter((e) => {
    if (opts.type !== 'all' && e.type !== opts.type) return false;
    if (opts.tab === 'favorites' && !opts.favorites.has(e.id)) return false;
    if (q && !e.name.toLowerCase().includes(q) && !e.id.toLowerCase().includes(q)) return false;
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

  if (opts.tab === 'recommended') {
    list = list
      .map((e) => ({ e, meta: entryMeta(e, opts.lat, opts.lon) }))
      .filter(({ e, meta }) => e.kind === 'solar' || (meta.visible && (meta.alt ?? 0) >= 15))
      .sort((a, b) => (b.meta.alt ?? -90) - (a.meta.alt ?? -90))
      .slice(0, 20)
      .map(({ e }) => e);
  }

  return list;
}
