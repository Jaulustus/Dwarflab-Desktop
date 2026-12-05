/**
 * Lokale Offline-Himmelskarte (ohne Aladin/HiPS).
 * Für DWARF-WLAN ohne Internet: Sterne + Katalog + FOV-Rahmen.
 */

/** Spiegel von atlas-sky — kein Import (Zyklus vermeiden). */
const DWARF3_FOV = {
  tele: { width: 2.95, height: 1.66 },
  wide: { width: 40.48, height: 30.36 },
} as const;

export type FovLens = keyof typeof DWARF3_FOV;

export type OfflineStar = {
  ra: number;
  dec: number;
  mag?: number;
  name?: string;
};

export type OfflineDso = {
  ra: number;
  dec: number;
  name: string;
  majAxArcmin?: number;
  minAxArcmin?: number;
  paDeg?: number;
};

export type OfflineCenterEvent = {
  ra: number;
  dec: number;
  dragging: boolean;
  userMove: boolean;
};

type CenterListener = (ev: OfflineCenterEvent) => void;

const VF_COLOR = '#3dcf9a';
const CACHE_NAME = 'dwarf-aladin-v1';
const ALADIN_SCRIPT_URL = 'https://aladin.cds.unistra.fr/AladinLite/api/v3/latest/aladin.js';
const ALADIN_CACHE_KEY = 'aladin.js';

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let stars: OfflineStar[] = [];
let dsos: OfflineDso[] = [];
let centerRa = 83.8221;
let centerDec = -5.3911;
let targetName = 'M42 Orionnebel';
let fovDeg = 8;
let lens: FovLens = 'tele';
let viewfinder = true;
let active = false;
let dragging = false;
let lastPtr: { x: number; y: number } | null = null;
let listeners: CenterListener[] = [];
let raf = 0;

export function setOfflineSkyData(nextStars: OfflineStar[], nextDsos: OfflineDso[]): void {
  stars = nextStars;
  dsos = nextDsos;
  scheduleDraw();
}

export function onOfflineCenter(fn: CenterListener | null): void {
  listeners = fn ? [fn] : [];
}

function emitCenter(userMove: boolean, isDragging: boolean): void {
  for (const fn of listeners) {
    fn({ ra: centerRa, dec: centerDec, dragging: isDragging, userMove });
  }
}

function wrapRa(ra: number): number {
  let x = ra % 360;
  if (x < 0) x += 360;
  return x;
}

function clampDec(dec: number): number {
  return Math.max(-89.5, Math.min(89.5, dec));
}

function project(ra: number, dec: number, w: number, h: number): { x: number; y: number } | null {
  let dRa = ((ra - centerRa + 540) % 360) - 180;
  const cosDec = Math.max(0.2, Math.cos((centerDec * Math.PI) / 180));
  dRa *= cosDec;
  const dDec = dec - centerDec;
  const half = fovDeg / 2;
  if (Math.abs(dRa) > half * 1.4 || Math.abs(dDec) > half * 1.4) return null;
  const x = w / 2 + (dRa / fovDeg) * w;
  const y = h / 2 - (dDec / fovDeg) * h;
  return { x, y };
}

function starRadius(mag: number | undefined): number {
  const m = mag ?? 4;
  return Math.max(0.8, Math.min(4.5, 3.6 - m * 0.55));
}

function draw(): void {
  if (!canvas || !ctx || !active) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 640;
  const cssH = canvas.clientHeight || 360;
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = ctx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);

  // Himmel
  const grad = g.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
  grad.addColorStop(0, '#122018');
  grad.addColorStop(1, '#060a08');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // Gitter
  g.strokeStyle = 'rgba(100, 140, 120, 0.22)';
  g.lineWidth = 1 * dpr;
  const step = fovDeg > 25 ? 10 : fovDeg > 10 ? 5 : 2;
  const ra0 = Math.floor(centerRa / step) * step - step * 3;
  for (let ra = ra0; ra < centerRa + step * 4; ra += step) {
    const a = project(wrapRa(ra), centerDec - fovDeg, w, h);
    const b = project(wrapRa(ra), centerDec + fovDeg, w, h);
    if (!a || !b) continue;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
  const dec0 = Math.floor(centerDec / step) * step - step * 3;
  for (let dec = dec0; dec < centerDec + step * 4; dec += step) {
    if (dec < -90 || dec > 90) continue;
    g.beginPath();
    let started = false;
    for (let ra = centerRa - fovDeg * 1.2; ra <= centerRa + fovDeg * 1.2; ra += fovDeg / 40) {
      const p = project(wrapRa(ra), dec, w, h);
      if (!p) {
        started = false;
        continue;
      }
      if (!started) {
        g.moveTo(p.x, p.y);
        started = true;
      } else g.lineTo(p.x, p.y);
    }
    g.stroke();
  }

  // Sterne
  for (const s of stars) {
    const p = project(s.ra, s.dec, w, h);
    if (!p) continue;
    const r = starRadius(s.mag) * dpr;
    g.fillStyle = '#e8f5ee';
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fill();
    if (s.name && (s.mag ?? 99) <= 1.8 && fovDeg < 40) {
      g.fillStyle = 'rgba(200, 230, 210, 0.85)';
      g.font = `${11 * dpr}px system-ui, sans-serif`;
      g.fillText(s.name, p.x + 5 * dpr, p.y - 4 * dpr);
    }
  }

  // DSOs
  g.font = `${10 * dpr}px system-ui, sans-serif`;
  for (const d of dsos) {
    const p = project(d.ra, d.dec, w, h);
    if (!p) continue;
    const maj = Math.max(2, ((d.majAxArcmin ?? 6) / 60 / fovDeg) * Math.min(w, h) * 0.5);
    const min = Math.max(2, ((d.minAxArcmin ?? d.majAxArcmin ?? 6) / 60 / fovDeg) * Math.min(w, h) * 0.5);
    g.strokeStyle = 'rgba(120, 180, 255, 0.55)';
    g.lineWidth = 1.2 * dpr;
    g.beginPath();
    g.ellipse(p.x, p.y, maj, min, ((d.paDeg ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
    g.stroke();
    if (fovDeg < 35) {
      g.fillStyle = 'rgba(160, 200, 255, 0.9)';
      g.fillText(d.name, p.x + 6 * dpr, p.y - 6 * dpr);
    }
  }

  // Viewfinder
  if (viewfinder) {
    const cam = DWARF3_FOV[lens];
    const boxW = (cam.width / fovDeg) * w;
    const boxH = (cam.height / fovDeg) * h;
    const x = w / 2 - boxW / 2;
    const y = h / 2 - boxH / 2;
    g.strokeStyle = VF_COLOR;
    g.lineWidth = 2 * dpr;
    g.strokeRect(x, y, boxW, boxH);
    const cross = 11 * dpr;
    g.beginPath();
    g.moveTo(w / 2, h / 2 - cross);
    g.lineTo(w / 2, h / 2 + cross);
    g.moveTo(w / 2 - cross, h / 2);
    g.lineTo(w / 2 + cross, h / 2);
    g.stroke();
    g.fillStyle = VF_COLOR;
    g.font = `600 ${12 * dpr}px system-ui, sans-serif`;
    const label = targetName.trim() || 'Kartenmitte';
    const tw = g.measureText(label).width;
    g.fillStyle = 'rgba(8, 20, 14, 0.82)';
    g.fillRect(w / 2 - tw / 2 - 6 * dpr, y - 22 * dpr, tw + 12 * dpr, 18 * dpr);
    g.strokeStyle = VF_COLOR;
    g.strokeRect(w / 2 - tw / 2 - 6 * dpr, y - 22 * dpr, tw + 12 * dpr, 18 * dpr);
    g.fillStyle = VF_COLOR;
    g.fillText(label, w / 2 - tw / 2, y - 9 * dpr);
  }

  // Badge
  g.fillStyle = 'rgba(0, 0, 0, 0.55)';
  g.fillRect(8 * dpr, 8 * dpr, 148 * dpr, 22 * dpr);
  g.fillStyle = '#9ecbb8';
  g.font = `${11 * dpr}px system-ui, sans-serif`;
  g.fillText('Offline-Karte (lokal)', 14 * dpr, 23 * dpr);
}

function scheduleDraw(): void {
  if (raf) return;
  raf = window.requestAnimationFrame(() => {
    raf = 0;
    draw();
  });
}

function onPointerDown(ev: PointerEvent): void {
  if (!canvas) return;
  dragging = true;
  lastPtr = { x: ev.clientX, y: ev.clientY };
  canvas.setPointerCapture(ev.pointerId);
}

function onPointerMove(ev: PointerEvent): void {
  if (!dragging || !lastPtr || !canvas) return;
  const dx = ev.clientX - lastPtr.x;
  const dy = ev.clientY - lastPtr.y;
  lastPtr = { x: ev.clientX, y: ev.clientY };
  const cosDec = Math.max(0.2, Math.cos((centerDec * Math.PI) / 180));
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;
  centerRa = wrapRa(centerRa - (dx / w) * fovDeg / cosDec);
  centerDec = clampDec(centerDec + (dy / h) * fovDeg);
  scheduleDraw();
  emitCenter(true, true);
}

function onPointerUp(ev: PointerEvent): void {
  if (!dragging) return;
  dragging = false;
  lastPtr = null;
  try {
    canvas?.releasePointerCapture(ev.pointerId);
  } catch {
    /* ignore */
  }
  emitCenter(true, false);
}

function onWheel(ev: WheelEvent): void {
  ev.preventDefault();
  const factor = ev.deltaY > 0 ? 1.12 : 1 / 1.12;
  fovDeg = Math.max(1.2, Math.min(80, fovDeg * factor));
  scheduleDraw();
}

export function mountOfflineSky(el: HTMLCanvasElement): void {
  canvas = el;
  ctx = el.getContext('2d');
  active = true;
  el.hidden = false;
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerUp);
  el.addEventListener('wheel', onWheel, { passive: false });
  scheduleDraw();
}

export function unmountOfflineSky(): void {
  if (!canvas) return;
  canvas.removeEventListener('pointerdown', onPointerDown);
  canvas.removeEventListener('pointermove', onPointerMove);
  canvas.removeEventListener('pointerup', onPointerUp);
  canvas.removeEventListener('pointercancel', onPointerUp);
  canvas.removeEventListener('wheel', onWheel);
  canvas.hidden = true;
  active = false;
  canvas = null;
  ctx = null;
}

export function isOfflineSkyActive(): boolean {
  return active;
}

export function centerOfflineSky(ra: number, dec: number, name?: string, lensMode?: FovLens): void {
  centerRa = wrapRa(ra);
  centerDec = clampDec(dec);
  if (name != null) targetName = name;
  if (lensMode) {
    lens = lensMode;
    const f = DWARF3_FOV[lens];
    fovDeg = Math.max(f.width, f.height) * (lens === 'tele' ? 2.4 : 1.35);
  }
  scheduleDraw();
}

export function setOfflineLens(next: FovLens): void {
  lens = next;
  const f = DWARF3_FOV[lens];
  fovDeg = Math.max(f.width, f.height) * (lens === 'tele' ? 2.4 : 1.35);
  scheduleDraw();
}

export function setOfflineViewfinder(on: boolean): void {
  viewfinder = on;
  scheduleDraw();
}

export function setOfflineTargetName(name: string): void {
  targetName = name;
  scheduleDraw();
}

export function getOfflineCenter(): { ra: number; dec: number } {
  return { ra: centerRa, dec: centerDec };
}

export function refreshOfflineSkySize(): void {
  scheduleDraw();
}

/** Speichert Aladin-Skript im Cache Storage (kein HiPS — Foto-Himmel bleibt online). */
export async function downloadAladinOfflinePack(
  onProgress?: (msg: string) => void,
): Promise<{ ok: boolean; message: string }> {
  onProgress?.('Lade Aladin Lite …');
  try {
    const res = await fetch(ALADIN_SCRIPT_URL, { cache: 'no-store' });
    if (!res.ok) return { ok: false, message: `Download fehlgeschlagen (${res.status})` };
    const buf = await res.arrayBuffer();
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      ALADIN_CACHE_KEY,
      new Response(buf, {
        headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
      }),
    );
    localStorage.setItem('dwarf.aladinCached', String(Date.now()));
    onProgress?.('Aladin-Skript gespeichert.');
    return {
      ok: true,
      message:
        'Aladin-Skript offline gesichert. Foto-Himmel (DSS-Kacheln) braucht weiter Internet — ohne Netz nutzt die App die lokale Sternenkarte.',
    };
  } catch (e) {
    return {
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function hasAladinOfflinePack(): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(ALADIN_CACHE_KEY)) != null;
  } catch {
    return false;
  }
}

/** Liefert Blob-URL für gecachtes Aladin-Skript, sonst null. */
export async function aladinScriptFromCache(): Promise<string | null> {
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(ALADIN_CACHE_KEY);
    if (!hit) return null;
    const blob = await hit.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export { ALADIN_SCRIPT_URL };
