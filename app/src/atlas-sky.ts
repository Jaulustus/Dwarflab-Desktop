/**
 * Optionale Himmelskarte (Aladin Lite v3, CDS).
 * Online: Script vom CDS-CDN (oder Cache), HiPS von alasky — nichts davon im Git.
 * Offline / DWARF-WLAN: lokale Sternenkarte (atlas-sky-offline); GoTo bleibt unabhängig.
 *
 * Lizenz: LGPL-3.0-or-later; Logo/Link unten rechts unverändert lassen.
 * Siehe docs/notizen.md („Aladin Lite / HiPS“).
 */

import {
  aladinScriptFromCache,
  centerOfflineSky,
  getOfflineCenter,
  isOfflineSkyActive,
  mountOfflineSky,
  refreshOfflineSkySize,
  setOfflineLens,
  setOfflineTargetName,
  setOfflineViewfinder,
  unmountOfflineSky,
  onOfflineCenter,
} from './atlas-sky-offline';

/** DWARF 3 FOV (öffentliche Specs / App-UI), Grad. */
export const DWARF3_FOV = {
  tele: { width: 2.95, height: 1.66 },
  wide: { width: 40.48, height: 30.36 },
} as const;

export type FovLens = keyof typeof DWARF3_FOV;

const ALADIN_SCRIPT =
  'https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.js';
const DEFAULT_SURVEY = 'P/DSS2/color';
const CREDIT =
  'CDS Aladin Sky Atlas, Unistra/CNRS — DSS colored (STScI/NASA). HiPS online; Logo/Link von Aladin unverändert.';
const CATALOG_CREDIT =
  'Objektkatalog & Größenkreise: OpenNGC (Mattia Verga), CC-BY-SA 4.0 — keine DWARFLAB-App-Daten.';

/** Startziel, wenn noch nichts gewählt (Orionnebel). */
const DEFAULT_TARGET = {
  ra: 83.8221,
  dec: -5.3911,
  name: 'M42 Orionnebel',
} as const;

const VF_COLOR = '#3dcf9a';

type AladinCatalog = {
  removeAll: () => void;
  addSources: (sources: unknown | unknown[]) => void;
  getSources?: () => Array<{ data?: Record<string, unknown>; ra?: number; dec?: number }>;
};

type AladinInstance = {
  gotoRaDec: (ra: number, dec: number) => void;
  setFoV: (fovDeg: number) => void;
  getRaDec?: () => number[];
  getFov?: () => number | number[];
  getFoV?: () => number | number[];
  addOverlay: (overlay: AladinOverlay) => void;
  addCatalog: (catalog: AladinCatalog) => void;
  removeCatalog?: (catalog: AladinCatalog) => void;
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
};

type AladinOverlay = {
  removeAll: () => void;
  addFootprints: (fps: unknown | unknown[]) => void;
  add?: (shape: unknown) => void;
  setColor?: (color: string) => void;
  setLineWidth?: (w: number) => void;
  show?: () => void;
};

type AladinApi = {
  init: Promise<unknown>;
  aladin: (target: string | HTMLElement, opts: Record<string, unknown>) => AladinInstance;
  graphicOverlay: (opts: Record<string, unknown>) => AladinOverlay;
  catalog: (opts: Record<string, unknown>) => AladinCatalog;
  catalogFromSimbad: (
    target: string | { ra: number; dec: number },
    radiusDeg: number,
    options?: Record<string, unknown>,
    success?: (cat: AladinCatalog) => void,
    error?: (err: unknown) => void,
  ) => AladinCatalog;
  source: (ra: number, dec: number, data?: Record<string, unknown>) => unknown;
  polygon: (raDecList: number[][], opts?: Record<string, unknown>) => unknown;
  circle: (ra: number, dec: number, radiusDeg: number, opts?: Record<string, unknown>) => unknown;
  ellipse: (
    ra: number,
    dec: number,
    radiusRaDeg: number,
    radiusDecDeg: number,
    rotationDeg: number,
    opts?: Record<string, unknown>,
  ) => unknown;
};

/** Ausgedehnte DSOs für Größenkreise auf der Karte. */
export type SkySizedObject = {
  ra: number;
  dec: number;
  majAxArcmin: number;
  minAxArcmin?: number;
  paDeg?: number;
};

export type SkyCenterEvent = {
  ra: number;
  dec: number;
  dragging: boolean;
  /** true = Nutzer hat geschwenkt, nicht centerSkyOn */
  userMove: boolean;
  label?: string;
  labelSource?: 'coords' | 'catalog' | 'simbad';
};

type SkyCenterListener = (ev: SkyCenterEvent) => void;

declare global {
  interface Window {
    A?: AladinApi;
  }
}

let aladin: AladinInstance | null = null;
let fovOverlay: AladinOverlay | null = null;
let sizeOverlay: AladinOverlay | null = null;
let targetCatalog: AladinCatalog | null = null;
let scriptPromise: Promise<void> | null = null;
let lastTarget: { ra: number; dec: number; name?: string } | null = null;
let viewfinderOn = true;
let activeLens: FovLens = 'tele';
let vfBoxEl: HTMLElement | null = null;
let listenersBound = false;
let skyCenterListener: SkyCenterListener | null = null;
let suppressCenterUntil = 0;
let simbadTimer: number | null = null;
let simbadSeq = 0;
let simbadCatalog: AladinCatalog | null = null;
let sizedObjects: SkySizedObject[] = [];
let sizePaintTimer: number | null = null;

const SIZE_OVERLAY_LIMIT = 80;
const SIZE_COLOR = '#3dcf9a';

export function setSkyCenterListener(listener: SkyCenterListener | null): void {
  skyCenterListener = listener;
}

export function cancelSimbadLookup(): void {
  simbadSeq += 1;
  if (simbadTimer != null) {
    window.clearTimeout(simbadTimer);
    simbadTimer = null;
  }
}

/** Katalogobjekte mit Größe für Kreise/Ellipsen auf der Himmelskarte. */
export function setSizedSkyObjects(objects: SkySizedObject[]): void {
  sizedObjects = objects;
  schedulePaintSizedObjects();
}

function schedulePaintSizedObjects(): void {
  if (sizePaintTimer != null) window.clearTimeout(sizePaintTimer);
  sizePaintTimer = window.setTimeout(() => {
    sizePaintTimer = null;
    paintSizedObjects();
  }, 120);
}

function angSepApproxDeg(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const dRa =
    Math.min(Math.abs(ra1 - ra2), 360 - Math.abs(ra1 - ra2)) *
    Math.max(0.15, Math.cos((dec1 * Math.PI) / 180));
  const dDec = Math.abs(dec1 - dec2);
  return Math.hypot(dRa, dDec);
}

function paintSizedObjects(): void {
  if (!aladin || !window.A) return;
  if (!sizeOverlay) {
    sizeOverlay = window.A.graphicOverlay({
      name: 'DSO-Größen',
      color: SIZE_COLOR,
      lineWidth: 1.5,
    });
    aladin.addOverlay(sizeOverlay);
  }
  sizeOverlay.removeAll();
  if (!sizedObjects.length) return;

  const center = getMapCenter();
  if (!center) return;
  const map = readMapFovDeg();
  const viewR = Math.hypot(map.width, map.height) * 0.65;

  const candidates: Array<{ o: SkySizedObject; sep: number; radiusDeg: number }> = [];
  for (const o of sizedObjects) {
    const radiusDeg = o.majAxArcmin / 60 / 2;
    if (radiusDeg <= 0) continue;
    const sep = angSepApproxDeg(center.ra, center.dec, o.ra, o.dec);
    if (sep > viewR + radiusDeg) continue;
    // Zu winzig auf dem Screen (< ~4 px bei typischer Breite) überspringen
    const pxFrac = (radiusDeg * 2) / map.width;
    if (pxFrac < 0.008 && o.majAxArcmin < 3) continue;
    candidates.push({ o, sep, radiusDeg });
  }
  candidates.sort((a, b) => a.sep - b.sep);
  const pick = candidates.slice(0, SIZE_OVERLAY_LIMIT);

  const shapes: unknown[] = [];
  for (const { o, radiusDeg } of pick) {
    const minR =
      o.minAxArcmin != null && o.minAxArcmin > 0 ? o.minAxArcmin / 60 / 2 : radiusDeg;
    const opts = { color: SIZE_COLOR, lineWidth: 1.5 };
    if (o.minAxArcmin != null && o.minAxArcmin > 0 && Math.abs(minR - radiusDeg) > 0.0005) {
      shapes.push(
        window.A.ellipse(o.ra, o.dec, radiusDeg, minR, o.paDeg ?? 0, opts),
      );
    } else {
      shapes.push(window.A.circle(o.ra, o.dec, radiusDeg, opts));
    }
  }
  if (!shapes.length) return;
  try {
    sizeOverlay.addFootprints(shapes);
  } catch {
    for (const s of shapes) sizeOverlay.add?.(s);
  }
}

export function applySkyTargetLabel(ra: number, dec: number, name: string): void {
  lastTarget = { ra, dec, name };
  if (isOfflineSkyActive()) {
    setOfflineTargetName(name);
    return;
  }
  paintTargetLabel(ra, dec, name);
  syncCssViewfinder();
}

export function getMapCenter(): { ra: number; dec: number } | null {
  if (isOfflineSkyActive()) return getOfflineCenter();
  if (!aladin?.getRaDec) return lastTarget ? { ra: lastTarget.ra, dec: lastTarget.dec } : null;
  const [ra, dec] = aladin.getRaDec();
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) return null;
  return { ra, dec };
}

function loadAladinScript(): Promise<void> {
  if (window.A) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = (async () => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-aladin-lite="1"]');
    if (existing) {
      if (window.A) return;
      await new Promise<void>((resolve, reject) => {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () =>
          reject(new Error('Aladin Lite Script fehlgeschlagen')),
        );
      });
      return;
    }
    const cached = await aladinScriptFromCache();
    const src = cached ?? ALADIN_SCRIPT;
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.charset = 'utf-8';
      s.dataset.aladinLite = '1';
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error('Aladin Lite nicht erreichbar (Netz/CSP)'));
      };
      document.head.appendChild(s);
    });
  })();
  return scriptPromise;
}

function showOfflineFallback(container: HTMLElement): 'offline-map' {
  aladin = null;
  fovOverlay = null;
  sizeOverlay = null;
  targetCatalog = null;
  listenersBound = false;
  const frame = container.parentElement;
  const canvas =
    frame?.querySelector<HTMLCanvasElement>('#sky-offline-canvas') ??
    (() => {
      const c = document.createElement('canvas');
      c.id = 'sky-offline-canvas';
      c.className = 'sky-offline-map';
      frame?.appendChild(c);
      return c;
    })();
  container.hidden = true;
  if (vfBoxEl) {
    const overlay = vfBoxEl.closest<HTMLElement>('.sky-vf-overlay');
    if (overlay) overlay.hidden = true;
  }
  mountOfflineSky(canvas);
  onOfflineCenter((ev) => {
    if (!skyCenterListener) return;
    skyCenterListener({
      ra: ev.ra,
      dec: ev.dec,
      dragging: ev.dragging,
      userMove: ev.userMove,
    });
  });
  const t = lastTarget ?? DEFAULT_TARGET;
  centerOfflineSky(t.ra, t.dec, t.name, activeLens);
  setOfflineViewfinder(viewfinderOn);
  return 'offline-map';
}

export async function probeSkyOnline(timeoutMs = 4000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('https://alasky.cds.unistra.fr/DSS/DSSColor/properties', {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function currentFov() {
  return DWARF3_FOV[activeLens];
}

function readMapFovDeg(): { width: number; height: number } {
  const raw = aladin?.getFov?.() ?? aladin?.getFoV?.();
  if (Array.isArray(raw) && raw.length >= 1) {
    const w = Number(raw[0]) || 10;
    const h = Number(raw[1]) || w * 0.55;
    return { width: Math.max(0.05, w), height: Math.max(0.05, h) };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return { width: raw, height: raw * 0.55 };
  }
  const f = currentFov();
  return {
    width: Math.max(f.width, f.height) * (activeLens === 'tele' ? 2.4 : 1.35),
    height: Math.max(f.width, f.height) * (activeLens === 'tele' ? 2.4 : 1.35) * 0.55,
  };
}

function fovPolygon(ra: number, dec: number): number[][] {
  const fov = currentFov();
  const halfH = fov.height / 2;
  const cosDec = Math.max(0.15, Math.cos((dec * Math.PI) / 180));
  const halfW = fov.width / 2 / cosDec;
  return [
    [ra - halfW, dec - halfH],
    [ra + halfW, dec - halfH],
    [ra + halfW, dec + halfH],
    [ra - halfW, dec + halfH],
    [ra - halfW, dec - halfH],
  ];
}

function ensureCssViewfinder(container: HTMLElement): void {
  const frame = container.parentElement;
  if (!frame) return;
  let overlay = frame.querySelector<HTMLElement>('.sky-vf-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'sky-vf-overlay';
    overlay.innerHTML =
      '<div class="sky-vf-box" aria-hidden="true"><span class="sky-vf-cross"></span><span class="sky-vf-label"></span></div>';
    frame.appendChild(overlay);
  }
  vfBoxEl = overlay.querySelector('.sky-vf-box');
  overlay.hidden = false;
  if (vfBoxEl) vfBoxEl.hidden = !viewfinderOn;
  const label = overlay.querySelector<HTMLElement>('.sky-vf-label');
  if (label) label.textContent = lastTarget?.name?.trim() || 'Kartenmitte';
}

function syncCssViewfinder(): void {
  if (!vfBoxEl) return;
  vfBoxEl.hidden = !viewfinderOn;
  const label = vfBoxEl.querySelector<HTMLElement>('.sky-vf-label');
  if (label) label.textContent = lastTarget?.name?.trim() || 'Kartenmitte';
  if (!viewfinderOn) return;

  const cam = currentFov();
  const map = readMapFovDeg();
  const wPct = Math.min(92, Math.max(6, (cam.width / map.width) * 100));
  const hPct = Math.min(92, Math.max(6, (cam.height / map.height) * 100));
  vfBoxEl.style.width = `${wPct}%`;
  vfBoxEl.style.height = `${hPct}%`;
}

function paintAladinFov(ra: number, dec: number): void {
  if (!aladin || !window.A || !viewfinderOn) {
    fovOverlay?.removeAll();
    return;
  }
  if (!fovOverlay) {
    fovOverlay = window.A.graphicOverlay({
      name: 'Viewfinder',
      color: VF_COLOR,
      lineWidth: 2,
    });
    aladin.addOverlay(fovOverlay);
  } else {
    fovOverlay.setColor?.(VF_COLOR);
    fovOverlay.setLineWidth?.(2);
    fovOverlay.show?.();
  }
  fovOverlay.removeAll();
  const poly = window.A.polygon(fovPolygon(ra, dec), { color: VF_COLOR, lineWidth: 2 });
  try {
    fovOverlay.addFootprints([poly]);
  } catch {
    fovOverlay.add?.(poly);
  }
}

function paintTargetLabel(ra: number, dec: number, name?: string): void {
  if (!aladin || !window.A) return;
  if (!targetCatalog) {
    targetCatalog = window.A.catalog({
      name: 'Ziel',
      color: VF_COLOR,
      sourceSize: 18,
      shape: 'cross',
      displayLabel: true,
      labelColumn: 'name',
      labelColor: VF_COLOR,
      labelFont: '600 14px Segoe UI, sans-serif',
    });
    aladin.addCatalog(targetCatalog);
  }
  targetCatalog.removeAll();
  const label = (name ?? '').trim() || `${ra.toFixed(2)}° / ${dec.toFixed(2)}°`;
  targetCatalog.addSources(window.A.source(ra, dec, { name: label }));
}

function simbadMainId(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  const raw =
    data['main_id'] ??
    data['MAIN_ID'] ??
    data['mainId'] ??
    data['name'] ??
    data['NAME'];
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function lookupSimbadNear(ra: number, dec: number): void {
  if (!window.A?.catalogFromSimbad || !aladin) return;
  const map = readMapFovDeg();
  const radius = Math.min(0.25, Math.max(0.03, map.width * 0.04));
  const seq = ++simbadSeq;
  try {
    window.A.catalogFromSimbad(
      { ra, dec },
      radius,
      { limit: 8, orderBy: 'nb_ref', name: 'SimbadPeek' },
      (cat) => {
        if (seq !== simbadSeq) return;
        const sources = cat.getSources?.() ?? [];
        let bestName: string | null = null;
        let bestSep = Infinity;
        for (const s of sources) {
          const name = simbadMainId(s.data);
          if (!name) continue;
          const sRa = Number(s.ra ?? s.data?.['ra'] ?? s.data?.['RA']);
          const sDec = Number(s.dec ?? s.data?.['dec'] ?? s.data?.['DEC']);
          if (!Number.isFinite(sRa) || !Number.isFinite(sDec)) {
            if (!bestName) bestName = name;
            continue;
          }
          const dRa = Math.min(Math.abs(sRa - ra), 360 - Math.abs(sRa - ra)) * Math.cos((dec * Math.PI) / 180);
          const dDec = Math.abs(sDec - dec);
          const sep = Math.hypot(dRa, dDec);
          if (sep < bestSep) {
            bestSep = sep;
            bestName = name;
          }
        }
        if (simbadCatalog && aladin?.removeCatalog) {
          try {
            aladin.removeCatalog(simbadCatalog);
          } catch {
            /* ignore */
          }
        }
        // Katalog nicht auf der Karte behalten — nur Name nutzen
        cat.removeAll();
        simbadCatalog = null;
        if (!bestName) return;
        const center = getMapCenter();
        if (!center) return;
        // Nur übernehmen, wenn Nutzer nicht schon weit weggeschwenkt hat
        const drift = Math.hypot(
          Math.min(Math.abs(center.ra - ra), 360 - Math.abs(center.ra - ra)),
          Math.abs(center.dec - dec),
        );
        if (drift > radius * 2) return;
        applySkyTargetLabel(center.ra, center.dec, bestName);
        skyCenterListener?.({
          ra: center.ra,
          dec: center.dec,
          dragging: false,
          userMove: true,
          label: bestName,
          labelSource: 'simbad',
        });
      },
      () => {
        /* SIMBAD optional */
      },
    );
  } catch {
    /* optional */
  }
}

function emitCenter(ra: number, dec: number, dragging: boolean, userMove: boolean): void {
  syncCssViewfinder();
  if (!userMove) return;

  const coordsLabel = `RA ${ra.toFixed(3)}° · Dec ${dec.toFixed(3)}°`;
  lastTarget = { ra, dec, name: coordsLabel };
  paintTargetLabel(ra, dec, coordsLabel);
  syncCssViewfinder();
  skyCenterListener?.({
    ra,
    dec,
    dragging,
    userMove: true,
    label: coordsLabel,
    labelSource: 'coords',
  });

  if (!dragging) {
    if (simbadTimer != null) window.clearTimeout(simbadTimer);
    simbadTimer = window.setTimeout(() => lookupSimbadNear(ra, dec), 450);
  }
}

function bindAladinListeners(): void {
  if (!aladin || listenersBound) return;
  listenersBound = true;
  aladin.on?.('zoomChanged', () => {
    syncCssViewfinder();
    schedulePaintSizedObjects();
  });
  aladin.on?.('resize', () => {
    syncCssViewfinder();
    schedulePaintSizedObjects();
  });
  aladin.on?.('positionChanged', (raw) => {
    syncCssViewfinder();
    schedulePaintSizedObjects();
    const p = raw as { ra?: number; dec?: number; dragging?: boolean };
    const ra = Number(p.ra);
    const dec = Number(p.dec);
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) return;
    const userMove = Date.now() >= suppressCenterUntil;
    emitCenter(ra, dec, Boolean(p.dragging), userMove);
  });
}

function paintAll(): void {
  if (!lastTarget) return;
  // Nur ein Kamerarahmen: CSS-Viewfinder (Bildschirmmitte).
  // Aladin-Polygon zusätzlich → wirkte wie „zwei Rahmen“.
  fovOverlay?.removeAll();
  paintTargetLabel(lastTarget.ra, lastTarget.dec, lastTarget.name);
  syncCssViewfinder();
}

export function fovLabel(): string {
  const f = currentFov();
  return `${f.width.toFixed(2)}° × ${f.height.toFixed(2)}°`;
}

export function getFovLens(): FovLens {
  return activeLens;
}

export function setFovLens(lens: FovLens): void {
  activeLens = lens;
  if (isOfflineSkyActive()) {
    setOfflineLens(lens);
    return;
  }
  if (aladin && lastTarget) {
    aladin.setFoV(Math.max(currentFov().width, currentFov().height) * (lens === 'tele' ? 2.4 : 1.35));
    paintAll();
  } else {
    syncCssViewfinder();
  }
}

export function setViewfinderVisible(on: boolean): void {
  viewfinderOn = on;
  if (isOfflineSkyActive()) {
    setOfflineViewfinder(on);
    return;
  }
  if (!on) {
    fovOverlay?.removeAll();
    targetCatalog?.removeAll();
    syncCssViewfinder();
    return;
  }
  paintAll();
}

export function isViewfinderVisible(): boolean {
  return viewfinderOn;
}

export async function ensureSkyMap(
  container: HTMLElement,
): Promise<'ready' | 'offline-map' | 'error'> {
  const online = await probeSkyOnline();
  if (!online) {
    return showOfflineFallback(container);
  }
  try {
    unmountOfflineSky();
    onOfflineCenter(null);
    container.hidden = false;
    await loadAladinScript();
    const A = window.A;
    if (!A) throw new Error('Aladin API fehlt nach Script-Load');
    await A.init;
    ensureCssViewfinder(container);
    if (!aladin) {
      aladin = A.aladin(container, {
        survey: DEFAULT_SURVEY,
        fov: Math.max(DWARF3_FOV.tele.width, DWARF3_FOV.tele.height) * 3,
        cooFrame: 'ICRSd',
        showReticle: true,
        reticleColor: VF_COLOR,
        reticleSize: 28,
        showZoomControl: true,
        showFullscreenControl: false,
        showLayersControl: false,
        showGotoControl: false,
        showShareControl: false,
        showSimbadPointerControl: false,
        showCooGridControl: true,
        showFrame: true,
      });
      listenersBound = false;
    }
    bindAladinListeners();
    if (lastTarget) {
      centerSkyOn(lastTarget.ra, lastTarget.dec, lastTarget.name);
    } else {
      centerSkyOn(DEFAULT_TARGET.ra, DEFAULT_TARGET.dec, DEFAULT_TARGET.name);
    }
    requestAnimationFrame(() => {
      syncCssViewfinder();
      schedulePaintSizedObjects();
    });
    return 'ready';
  } catch {
    return showOfflineFallback(container);
  }
}

export function centerSkyOn(ra: number, dec: number, name?: string): void {
  suppressCenterUntil = Date.now() + 500;
  lastTarget = { ra, dec, name };
  if (isOfflineSkyActive()) {
    centerOfflineSky(ra, dec, name, activeLens);
    return;
  }
  if (!aladin) {
    syncCssViewfinder();
    return;
  }
  aladin.gotoRaDec(ra, dec);
  const f = currentFov();
  aladin.setFoV(Math.max(f.width, f.height) * (activeLens === 'tele' ? 2.4 : 1.35));
  paintAll();
  requestAnimationFrame(() => syncCssViewfinder());
}

export function clearSkyTarget(): void {
  lastTarget = null;
  fovOverlay?.removeAll();
  targetCatalog?.removeAll();
  syncCssViewfinder();
}

export function getSkyTargetName(): string | null {
  return lastTarget?.name ?? null;
}

export function skyCreditText(): string {
  return CREDIT;
}

export function catalogCreditText(): string {
  return CATALOG_CREDIT;
}

export function refreshSkyMapSize(): void {
  if (isOfflineSkyActive()) {
    refreshOfflineSkySize();
    return;
  }
  if (aladin && lastTarget) {
    aladin.gotoRaDec(lastTarget.ra, lastTarget.dec);
  }
  syncCssViewfinder();
  schedulePaintSizedObjects();
}

export function isSkyMapReady(): boolean {
  return aladin != null || isOfflineSkyActive();
}

export function isSkyMapOfflineMode(): boolean {
  return isOfflineSkyActive();
}
