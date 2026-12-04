/**
 * Software-H.265-Decoder (libde265 → WebAssembly).
 * Vorlage: dwarflab-viewer hevc-decoder.worker.ts (MIT); libde265 WASM ist LGPL-3.0.
 *
 * Dekodiert YUV→RGBA und schickt Pixel an den Main-Thread.
 * Kein OffscreenCanvas-Placeholder (WebView2 aktualisiert den oft nie → Blackscreen).
 */
import createLibde265 from '@yume-chan/libde265';
import type { Decoder, Image as De265Image, MainModule } from '@yume-chan/libde265';
import libde265WasmUrl from '@yume-chan/libde265/libde265.wasm?url';

export type WorkerInbound =
  | { type: 'init' }
  | { type: 'data'; buffer: ArrayBuffer; sentAt: number }
  | { type: 'reset' }
  | { type: 'close' }
  | { type: 'frame-ack' }
  | { type: 'snapshot' };

export interface DecoderStats {
  decoded: number;
  dropped: number;
  latencyMs: number;
  msPerFrame: number;
}

/** Diagnose für Reconnect-Grund (kein First-Frame). */
export interface DecoderSnapshot {
  ready: boolean;
  decoded: number;
  dropped: number;
  chunks: number;
  bytes: number;
  raps: number;
  skipping: boolean;
  queue: number;
  latencyMs: number;
}

export type WorkerOutbound =
  | { type: 'ready'; version: string }
  | {
      type: 'first-frame';
      width: number;
      height: number;
      meanY: number;
      fullRange: boolean;
      stretch: number;
    }
  | {
      type: 'frame';
      buffer: ArrayBuffer;
      width: number;
      height: number;
    }
  | { type: 'stats'; stats: DecoderStats }
  | { type: 'snapshot'; snap: DecoderSnapshot }
  | { type: 'error'; message: string };

const scope = self as unknown as {
  postMessage(message: WorkerOutbound, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent) => void) | null;
  close(): void;
};

const post = (message: WorkerOutbound, transfer?: Transferable[]): void =>
  scope.postMessage(message, transfer);

const MAX_LATENCY_MS = 1000;
const STATS_INTERVAL_MS = 1000;

interface QueuedChunk {
  data: Uint8Array;
  sentAt: number;
}

let libde265: MainModule | null = null;
let decoder: Decoder | null = null;

let queue: QueuedChunk[] = [];
let pumping = false;
let skipping = true;
let closed = false;
/** Main-Thread noch am Zeichnen — nur neuesten Frame halten. */
let frameInFlight = false;
let pendingRgba: { buffer: ArrayBuffer; width: number; height: number } | null = null;

let seq = 0n;
let decoded = 0;
let dropped = 0;
let latencyMs = 0;
let announcedFirstFrame = false;
let windowFrames = 0;
let windowMs = 0;
let lastStatsAt = 0;
let chunksIn = 0;
let bytesIn = 0;
let rapsIn = 0;

function hasRandomAccessPoint(chunk: Uint8Array): boolean {
  const n = chunk.length;
  for (let i = 0; i + 3 < n; i++) {
    if (chunk[i] === 0 && chunk[i + 1] === 0 && chunk[i + 2] === 1) {
      const nalType = (chunk[i + 3]! >> 1) & 0x3f;
      if ((nalType >= 16 && nalType <= 21) || nalType === 32) return true;
      i += 2;
    }
  }
  return false;
}

const yieldThen = (() => {
  const channel = new MessageChannel();
  let pending: (() => void) | null = null;
  channel.port1.onmessage = () => {
    const fn = pending;
    pending = null;
    fn?.();
  };
  return (fn: () => void) => {
    pending = fn;
    channel.port2.postMessage(null);
  };
})();

/**
 * Sanfter Live-Preview-Stretch für dunkle Astro-Frames.
 * meanY≈1–5 → leicht anheben (Sterne/Szene), nicht ×40 zu Schnee aufblasen.
 */
function computeStretch(
  yPlane: Uint8Array,
  yStride: number,
  width: number,
  height: number,
): { black: number; scale: number; meanY: number } {
  let sum = 0;
  let count = 0;
  let maxY = 0;
  const stepY = Math.max(1, Math.floor(height / 48));
  const stepX = Math.max(1, Math.floor(width / 48));
  for (let row = 0; row < height; row += stepY) {
    const base = row * yStride;
    for (let col = 0; col < width; col += stepX) {
      const v = yPlane[base + col]!;
      sum += v;
      count++;
      if (v > maxY) maxY = v;
    }
  }
  const meanY = count ? sum / count : 0;
  // Hell genug → unverändert.
  if (meanY >= 28) return { black: 0, scale: 1, meanY };

  // Black leicht unter dem Mittel, Zielhelligkeit ~55 (nicht Vollaussteuerung).
  const black = Math.max(0, Math.floor(meanY * 0.35));
  const span = Math.max(maxY - black, meanY * 2, 1);
  const target = 55;
  // Hart deckeln — sonst wird Sensorrauschen zu TV-Schnee.
  const scale = Math.min(12, Math.max(1, target / Math.max(0.75, meanY - black)));
  // Wenn es echte Highlights gibt (Sterne), etwas mehr Kopfraum nutzen.
  const highlightScale = Math.min(10, 220 / Math.max(1, span));
  return { black, scale: Math.min(scale, Math.max(1.2, highlightScale)), meanY };
}

/** YUV 4:2:0 → RGBA. Optionaler Preview-Stretch (Astro). */
function yuv420ToRgba(
  yPlane: Uint8Array,
  yStride: number,
  uPlane: Uint8Array,
  uStride: number,
  vPlane: Uint8Array,
  vStride: number,
  width: number,
  height: number,
  fullRange: boolean,
  stretchBlack: number,
  stretchScale: number,
  out: Uint8ClampedArray,
): void {
  const stretch = stretchScale !== 1 || stretchBlack !== 0;
  for (let row = 0; row < height; row++) {
    const yRow = row * yStride;
    const uRow = (row >> 1) * uStride;
    const vRow = (row >> 1) * vStride;
    const outRow = row * width * 4;
    for (let col = 0; col < width; col++) {
      let y = yPlane[yRow + col]!;
      if (stretch) {
        y = Math.round((y - stretchBlack) * stretchScale);
        if (y < 0) y = 0;
        else if (y > 255) y = 255;
      }
      const u = uPlane[uRow + (col >> 1)]! - 128;
      const v = vPlane[vRow + (col >> 1)]! - 128;
      let r: number;
      let g: number;
      let b: number;
      if (fullRange || stretch) {
        // Nach Stretch immer full-range behandeln.
        r = y + ((359 * v + 128) >> 8);
        g = y - ((88 * u + 183 * v + 128) >> 8);
        b = y + ((454 * u + 128) >> 8);
      } else {
        const yy = y < 16 ? 0 : y > 235 ? 219 : y - 16;
        r = (298 * yy + 409 * v + 128) >> 8;
        g = (298 * yy - 100 * u - 208 * v + 128) >> 8;
        b = (298 * yy + 516 * u + 128) >> 8;
      }
      const o = outRow + col * 4;
      out[o] = r < 0 ? 0 : r > 255 ? 255 : r;
      out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      out[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      out[o + 3] = 255;
    }
  }
}

function flushPendingFrame(): void {
  if (frameInFlight || !pendingRgba) return;
  const frame = pendingRgba;
  pendingRgba = null;
  frameInFlight = true;
  post(
    { type: 'frame', buffer: frame.buffer, width: frame.width, height: frame.height },
    [frame.buffer],
  );
}

function paint(image: De265Image): void {
  if (image.chromaFormat !== 1 || image.getBitsPerPixel(0) !== 8) {
    throw new Error(
      `unsupported picture format (chroma=${image.chromaFormat}, bits=${image.getBitsPerPixel(0)})`,
    );
  }
  const y = image.getImagePlane(0);
  const u = image.getImagePlane(1);
  const v = image.getImagePlane(2);
  const width = image.getWidth(0);
  const height = image.getHeight(0);
  const fullRange = image.isFullRange;

  const stretch = computeStretch(y.bytes, y.stride, width, height);
  const pixels = width * height * 4;
  const buffer = new ArrayBuffer(pixels);
  const rgba = new Uint8ClampedArray(buffer);
  yuv420ToRgba(
    y.bytes,
    y.stride,
    u.bytes,
    u.stride,
    v.bytes,
    v.stride,
    width,
    height,
    fullRange,
    stretch.black,
    stretch.scale,
    rgba,
  );

  decoded++;
  if (!announcedFirstFrame) {
    announcedFirstFrame = true;
    post({
      type: 'first-frame',
      width,
      height,
      meanY: stretch.meanY,
      fullRange,
      stretch: stretch.scale,
    });
  }

  // Nur den neuesten Frame behalten, wenn Main-Thread noch zeichnet.
  pendingRgba = { buffer, width, height };
  flushPendingFrame();
}

function drainPictures(): void {
  if (!decoder) return;
  let image: De265Image | null;
  while ((image = decoder.getNextPicture())) {
    try {
      paint(image);
    } finally {
      image.delete();
    }
  }
}

function decodeChunk(chunk: Uint8Array): void {
  if (!decoder || !libde265) return;
  const t0 = performance.now();
  decoder.pushData(chunk, seq++);
  for (;;) {
    const result = decoder.decode();
    drainPictures();
    if (!libde265.isOk(result.error)) break;
    if (!result.more) break;
  }
  windowMs += performance.now() - t0;
  windowFrames++;
}

function maybePostStats(): void {
  const now = performance.now();
  if (now - lastStatsAt < STATS_INTERVAL_MS) return;
  lastStatsAt = now;
  post({
    type: 'stats',
    stats: {
      decoded,
      dropped,
      latencyMs,
      msPerFrame: windowFrames ? windowMs / windowFrames : 0,
    },
  });
  windowFrames = 0;
  windowMs = 0;
}

function processChunk(item: QueuedChunk): void {
  const age = Date.now() - item.sentAt;
  latencyMs = age;
  chunksIn++;
  bytesIn += item.data.byteLength;
  const keyframe = hasRandomAccessPoint(item.data);
  if (keyframe) rapsIn++;

  if (keyframe) {
    if (skipping) decoder?.reset();
    skipping = age > MAX_LATENCY_MS;
    decodeChunk(item.data);
    return;
  }
  if (skipping) {
    dropped++;
    return;
  }
  decodeChunk(item.data);
}

function currentSnapshot(): DecoderSnapshot {
  return {
    ready: !!decoder && !!libde265,
    decoded,
    dropped,
    chunks: chunksIn,
    bytes: bytesIn,
    raps: rapsIn,
    skipping,
    queue: queue.length,
    latencyMs,
  };
}

function pump(): void {
  if (pumping || closed || !decoder) return;
  const item = queue.shift();
  if (!item) return;
  pumping = true;
  try {
    processChunk(item);
    maybePostStats();
  } catch (err) {
    post({ type: 'error', message: (err as Error).message ?? String(err) });
    closed = true;
    return;
  } finally {
    pumping = false;
  }
  if (queue.length > 0) yieldThen(pump);
}

async function init(): Promise<void> {
  try {
    libde265 = await createLibde265({
      locateFile: (file: string) => (file.endsWith('.wasm') ? libde265WasmUrl : file),
    });
    decoder = new libde265.Decoder();
    const version = `${libde265.get_version_major()}.${libde265.get_version_minor()}.${libde265.get_version_maintenance()}`;
    post({ type: 'ready', version });
    lastStatsAt = performance.now();
    pump();
  } catch (err) {
    post({
      type: 'error',
      message: `libde265 failed to load: ${(err as Error).message ?? String(err)}`,
    });
  }
}

scope.onmessage = (ev: MessageEvent) => {
  const msg = ev.data as WorkerInbound;
  switch (msg.type) {
    case 'init':
      void init();
      break;
    case 'data':
      if (closed) break;
      queue.push({ data: new Uint8Array(msg.buffer), sentAt: msg.sentAt });
      pump();
      break;
    case 'frame-ack':
      frameInFlight = false;
      flushPendingFrame();
      break;
    case 'snapshot':
      post({ type: 'snapshot', snap: currentSnapshot() });
      break;
    case 'reset':
      queue = [];
      skipping = true;
      announcedFirstFrame = false;
      decoded = 0;
      dropped = 0;
      chunksIn = 0;
      bytesIn = 0;
      rapsIn = 0;
      pendingRgba = null;
      frameInFlight = false;
      try {
        decoder?.reset();
      } catch {
        // ignore
      }
      break;
    case 'close':
      closed = true;
      queue = [];
      pendingRgba = null;
      decoder?.delete();
      decoder = null;
      scope.close();
      break;
  }
};
