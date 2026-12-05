/**
 * OBS-Browserquellen: JPEG-Frames an die localhost-Bridge pushen.
 * Atlas = nur Himmelskarte; Standort/Koordinaten erscheinen nicht.
 */

import { invoke, isTauri } from '@tauri-apps/api/core';
import { isOfflineSkyActive } from './atlas-sky-offline';

const KEY_ENABLED = 'obs.enabled';
let timer: number | null = null;
let enabled = false;

export function loadObsEnabled(): boolean {
  try {
    return localStorage.getItem(KEY_ENABLED) === '1';
  } catch {
    return false;
  }
}

export function saveObsEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY_ENABLED, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export function obsUrls(port = 47830): { live: string; atlas: string; index: string } {
  const base = `http://127.0.0.1:${port}`;
  return {
    index: `${base}/obs`,
    live: `${base}/obs/live`,
    atlas: `${base}/obs/atlas`,
  };
}

function feedToJpeg(video: HTMLVideoElement, quality = 0.72): string | null {
  // Software-HEVC zeichnet auf Canvas neben dem <video>
  const softCanvas = video.parentElement?.querySelector('canvas');
  if (softCanvas instanceof HTMLCanvasElement && softCanvas.width > 0) {
    return canvasToJpeg(softCanvas, quality);
  }
  if (!video.videoWidth || !video.videoHeight) return null;
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(video, 0, 0);
  } catch {
    return null;
  }
  const data = c.toDataURL('image/jpeg', quality);
  return data.replace(/^data:image\/jpeg;base64,/, '');
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.82): string | null {
  if (!canvas.width || !canvas.height) return null;
  const data = canvas.toDataURL('image/jpeg', quality);
  return data.replace(/^data:image\/jpeg;base64,/, '');
}

/** Aladin oder Offline-Canvas → JPEG (ohne Standort/Koordinaten-UI). */
async function captureAtlasJpeg(): Promise<string | null> {
  const offline = document.getElementById('sky-offline-canvas') as HTMLCanvasElement | null;
  if (offline && isOfflineSkyActive() && !offline.hidden) {
    return canvasToJpeg(offline);
  }
  const aladinHost = document.getElementById('aladin-lite-div');
  if (!aladinHost || aladinHost.hidden) return null;
  // Aladin Lite: getViewDataURL falls vorhanden
  const A = (window as unknown as { A?: { aladin?: unknown } }).A;
  const inst = (
    aladinHost as unknown as {
      __aladin?: { getViewDataURL?: (opts?: { format?: string }) => string };
    }
  ).__aladin;
  // Fallback: internes Canvas suchen
  const cvs =
    aladinHost.querySelector('canvas') ||
    aladinHost.parentElement?.querySelector('.aladin-map canvas');
  if (cvs instanceof HTMLCanvasElement) {
    try {
      return canvasToJpeg(cvs);
    } catch {
      /* tainted / webgl */
    }
  }
  void A;
  void inst;
  // Letzter Versuch: sky-map-frame inkl. CSS-Viewfinder (ohne Standort-Sidebar)
  const frame = document.querySelector('.sky-map-frame') as HTMLElement | null;
  if (!frame) return null;
  try {
    const rect = frame.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;
    const c = document.createElement('canvas');
    c.width = Math.round(rect.width);
    c.height = Math.round(rect.height);
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    const nested = frame.querySelectorAll('canvas');
    for (const n of nested) {
      try {
        ctx.drawImage(n, 0, 0, c.width, c.height);
      } catch {
        /* ignore */
      }
    }
    return canvasToJpeg(c);
  } catch {
    return null;
  }
}

async function push(kind: string, b64: string | null): Promise<void> {
  if (!b64 || !isTauri()) return;
  try {
    await invoke('obs_push_frame', { kind, jpegBase64: b64 });
  } catch {
    /* ignore */
  }
}

async function tick(): Promise<void> {
  if (!enabled) return;
  const tele = document.getElementById('video-tele') as HTMLVideoElement | null;
  const wide = document.getElementById('video-wide') as HTMLVideoElement | null;
  if (tele) await push('tele', feedToJpeg(tele));
  if (wide) await push('wide', feedToJpeg(wide));
  await push('atlas', await captureAtlasJpeg());
}

export async function setObsCaptureEnabled(on: boolean): Promise<void> {
  enabled = on;
  saveObsEnabled(on);
  if (isTauri()) {
    try {
      await invoke('obs_set_enabled', { enabled: on });
    } catch {
      /* ignore */
    }
  }
  if (timer != null) {
    window.clearInterval(timer);
    timer = null;
  }
  if (on) {
    timer = window.setInterval(() => {
      void tick();
    }, 450);
    void tick();
  }
}

export function initObsCapture(): void {
  const on = loadObsEnabled();
  void setObsCaptureEnabled(on);
}
