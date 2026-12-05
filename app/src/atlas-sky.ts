/**
 * Optionale Himmelskarte (Aladin Lite v3, CDS).
 * Online: Script vom CDS-CDN, HiPS von alasky — nichts davon im Git.
 * Offline: Karte ausblenden; GoTo über Katalog bleibt unabhängig.
 *
 * Lizenz: LGPL-3.0-or-later; Logo/Link unten rechts unverändert lassen.
 * Siehe docs/notizen.md („Aladin Lite / HiPS“).
 */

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

type AladinInstance = {
  gotoRaDec: (ra: number, dec: number) => void;
  setFoV: (fovDeg: number) => void;
  addOverlay: (overlay: AladinOverlay) => void;
};

type AladinOverlay = {
  removeAll: () => void;
  addFootprints: (fps: unknown[]) => void;
  add?: (shape: unknown) => void;
};

type AladinApi = {
  init: Promise<unknown>;
  aladin: (target: string | HTMLElement, opts: Record<string, unknown>) => AladinInstance;
  graphicOverlay: (opts: Record<string, unknown>) => AladinOverlay;
  polygon: (raDecList: number[][]) => unknown;
};

declare global {
  interface Window {
    A?: AladinApi;
  }
}

let aladin: AladinInstance | null = null;
let fovOverlay: AladinOverlay | null = null;
let scriptPromise: Promise<void> | null = null;
let lastTarget: { ra: number; dec: number; name?: string } | null = null;
let viewfinderOn = true;
let activeLens: FovLens = 'tele';

function loadAladinScript(): Promise<void> {
  if (window.A) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-aladin-lite="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Aladin Lite Script fehlgeschlagen')));
      if (window.A) resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = ALADIN_SCRIPT;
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
  return scriptPromise;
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

function paintFov(ra: number, dec: number): void {
  if (!aladin || !window.A || !viewfinderOn) {
    fovOverlay?.removeAll();
    return;
  }
  if (!fovOverlay) {
    fovOverlay = window.A.graphicOverlay({
      name: 'Viewfinder',
      color: '#3dcf9a',
      lineWidth: 2,
    });
    aladin.addOverlay(fovOverlay);
  }
  fovOverlay.removeAll();
  const poly = window.A.polygon(fovPolygon(ra, dec));
  if (typeof fovOverlay.addFootprints === 'function') {
    fovOverlay.addFootprints([poly]);
  } else if (typeof fovOverlay.add === 'function') {
    fovOverlay.add(poly);
  }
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
  if (aladin && lastTarget) {
    aladin.setFoV(Math.max(currentFov().width, currentFov().height) * (lens === 'tele' ? 2.4 : 1.35));
    paintFov(lastTarget.ra, lastTarget.dec);
  }
}

export function setViewfinderVisible(on: boolean): void {
  viewfinderOn = on;
  if (!on) {
    fovOverlay?.removeAll();
    return;
  }
  if (lastTarget) paintFov(lastTarget.ra, lastTarget.dec);
}

export function isViewfinderVisible(): boolean {
  return viewfinderOn;
}

export async function ensureSkyMap(container: HTMLElement): Promise<'ready' | 'offline' | 'error'> {
  const online = await probeSkyOnline();
  if (!online) {
    aladin = null;
    fovOverlay = null;
    return 'offline';
  }
  try {
    await loadAladinScript();
    const A = window.A;
    if (!A) throw new Error('Aladin API fehlt nach Script-Load');
    await A.init;
    if (!aladin) {
      aladin = A.aladin(container, {
        survey: DEFAULT_SURVEY,
        fov: Math.max(DWARF3_FOV.tele.width, DWARF3_FOV.tele.height) * 3,
        cooFrame: 'ICRSd',
        showReticle: true,
        showZoomControl: true,
        showFullscreenControl: false,
        showLayersControl: false,
        showGotoControl: false,
        showShareControl: false,
        showSimbadPointerControl: false,
        showCooGridControl: true,
        showFrame: true,
      });
    }
    if (lastTarget) {
      centerSkyOn(lastTarget.ra, lastTarget.dec, lastTarget.name);
    } else {
      aladin.gotoRaDec(83.8221, -5.3911);
      aladin.setFoV(Math.max(DWARF3_FOV.tele.width, DWARF3_FOV.tele.height) * 3);
    }
    return 'ready';
  } catch {
    aladin = null;
    fovOverlay = null;
    return 'error';
  }
}

export function centerSkyOn(ra: number, dec: number, name?: string): void {
  lastTarget = { ra, dec, name };
  if (!aladin) return;
  aladin.gotoRaDec(ra, dec);
  const f = currentFov();
  aladin.setFoV(Math.max(f.width, f.height) * (activeLens === 'tele' ? 2.4 : 1.35));
  paintFov(ra, dec);
}

export function clearSkyTarget(): void {
  lastTarget = null;
  fovOverlay?.removeAll();
}

export function skyCreditText(): string {
  return CREDIT;
}

export function refreshSkyMapSize(): void {
  if (aladin && lastTarget) {
    aladin.gotoRaDec(lastTarget.ra, lastTarget.dec);
  }
}

export function isSkyMapReady(): boolean {
  return aladin != null;
}
