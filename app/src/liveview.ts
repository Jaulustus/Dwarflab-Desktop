import { invoke } from '@tauri-apps/api/core';
import JMuxer from 'jmuxer';
import { te, tef } from './i18n';
import { SoftwareHevcPlayer } from './software-hevc';

export type CameraView = 'tele' | 'wide' | 'stack';
export type HevcDecoderMode = 'native' | 'wasm';

export interface StackThumb {
  folder: string;
  jpeg_base64: string;
}

const HEVC_TYPES = [
  'video/mp4; codecs="hvc1.1.6.L120.80"',
  'video/mp4; codecs="hvc1.1.6.L93.B0"',
  'video/mp4; codecs="hev1.1.6.L120.80"',
  'video/mp4; codecs="hev1.1.6.L93.B0"',
];

const HEVC_OVERRIDE_KEY = 'dwarflab.hevcDecoder';

/** True, wenn die Webview HEVC per MSE meldet (kann trotzdem schwarz bleiben). */
export function nativeHevcSupported(): boolean {
  if (typeof MediaSource === 'undefined' || typeof MediaSource.isTypeSupported !== 'function') {
    return false;
  }
  try {
    return HEVC_TYPES.some((t) => MediaSource.isTypeSupported(t));
  } catch {
    return false;
  }
}

export function detectHevcDecoder(): HevcDecoderMode {
  try {
    const override = localStorage.getItem(HEVC_OVERRIDE_KEY);
    if (override === 'native' || override === 'wasm') return override;
  } catch {
    // ignore
  }
  // WebView2 meldet oft HEVC-Support, liefert aber Schwarz oder Farbrauschen.
  // Software-Decoder ist deshalb der Standard; native nur per Override.
  return 'wasm';
}

export function hevcSupportHint(): string {
  const mode = detectHevcDecoder();
  if (mode === 'wasm') {
    return nativeHevcSupported() ? te('live.hevcWasmPrefer') : te('live.hevcWasm');
  }
  return te('live.hevcNative');
}

export async function startProxy(host: string): Promise<number> {
  return invoke<number>('liveview_start', { host });
}

export async function stopProxy(): Promise<void> {
  await invoke('liveview_stop');
}

/** Neue RTSP-Session für eine Kamera anfordern. */
export async function restartStream(camera: 'tele' | 'wide'): Promise<void> {
  await invoke('liveview_restart', { camera });
}

/** Eine Protokollzeile zum RTSP-Zustand im Proxy. */
export async function describeStream(camera: 'tele' | 'wide'): Promise<string> {
  const s = await invoke<{
    phase: string;
    lastError: string;
    sessions: number;
    rtpPackets: number;
    nals: number;
    msSinceNal: number | null;
    clients: number;
  }>('liveview_status', { camera });
  const age = s.msSinceNal == null ? '–' : `${s.msSinceNal} ms`;
  return `RTSP ${camera}: ${s.phase} · Session ${s.sessions} · RTP ${s.rtpPackets} · NAL ${s.nals} · letzte NAL ${age} · Clients ${s.clients} · letzter Fehler: ${s.lastError || '–'}`;
}

export async function fetchStackThumbnail(host: string): Promise<StackThumb | null> {
  return invoke<StackThumb | null>('stack_latest_thumbnail', { host });
}

/**
 * Live H.265 vom lokalen Proxy.
 * native: jmuxer → MSE; wasm: libde265-Worker → sichtbares Canvas (YUV→RGBA).
 * Vorlage: dwarflab-viewer MjpegStream (MIT).
 */
export class HevcLivePlayer {
  private abort: AbortController | null = null;
  private jmuxer: JMuxer | null = null;
  private soft: SoftwareHevcPlayer | null = null;
  private catchup: number | undefined;
  private blackWatch: number | undefined;
  private mode: HevcDecoderMode = 'native';
  private fellBack = false;
  /** Erhöhen bricht den aktuellen Fetch ab → Reconnect mit frischen VPS/SPS/PPS. */
  private streamGen = 0;
  private fetchAbort: AbortController | null = null;
  private bytesFed = 0;
  private chunksFed = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly onStatus: (text: string) => void,
    private readonly hooks: {
      onDarkFrame?: (meanY: number) => void;
      /** Keine RTSP-Bytes — Caller soll OPEN_CAMERA / Route neu anstoßen. */
      onSilentRoute?: () => void | Promise<void>;
    } = {},
  ) {}

  async play(port: number, camera: 'tele' | 'wide'): Promise<void> {
    this.stop();
    this.fellBack = false;
    this.streamGen = 0;
    this.mode = detectHevcDecoder();
    const abort = new AbortController();
    this.abort = abort;
    this.onStatus(this.mode === 'wasm' ? te('live.softDecoder') : te('live.connectingStream'));

    const container = this.video.parentElement ?? document.body;
    this.setupDecoder(container, abort);

    const url = `http://127.0.0.1:${port}/${camera}`;
    await this.connectWithRetry(url, abort.signal);
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
    this.fetchAbort?.abort();
    this.fetchAbort = null;
    if (this.catchup !== undefined) {
      window.clearInterval(this.catchup);
      this.catchup = undefined;
    }
    if (this.blackWatch !== undefined) {
      window.clearTimeout(this.blackWatch);
      this.blackWatch = undefined;
    }
    this.jmuxer?.destroy();
    this.jmuxer = null;
    this.soft?.destroy();
    this.soft = null;
    this.video.removeAttribute('src');
    this.video.srcObject = null;
    this.video.load();
  }

  private setupDecoder(container: HTMLElement, abort: AbortController): void {
    this.jmuxer?.destroy();
    this.jmuxer = null;
    this.soft?.destroy();
    this.soft = null;
    if (this.catchup !== undefined) {
      window.clearInterval(this.catchup);
      this.catchup = undefined;
    }
    if (this.blackWatch !== undefined) {
      window.clearTimeout(this.blackWatch);
      this.blackWatch = undefined;
    }

    if (this.mode === 'wasm') {
      let gotFrame = false;
      this.bytesFed = 0;
      this.chunksFed = 0;
      this.soft = new SoftwareHevcPlayer(this.video, container, {
        onReady: () => {
          if (!abort.signal.aborted) this.onStatus(te('live.softReady'));
        },
        onFirstFrame: (width, height, meanY, fullRange, stretch) => {
          gotFrame = true;
          if (abort.signal.aborted) return;
          this.onStatus(te('live.softLive'));
          this.onStatus(
            tef('live.softFrameInfo', {
              w: width,
              h: height,
              mean: meanY.toFixed(1),
              range: fullRange ? 'full' : 'limited',
              stretch: stretch.toFixed(1),
            }),
          );
          if (meanY < 4) {
            this.onStatus(tef('live.softDarkHint', { mean: meanY.toFixed(1) }));
            this.hooks.onDarkFrame?.(meanY);
          }
        },
        onError: (message) => {
          if (!abort.signal.aborted) this.onStatus(tef('live.softError', { msg: message }));
        },
      });
      // Kein erstes Bild → Diagnose + ggf. Tele-Route neu + Stream reconnect.
      this.blackWatch = window.setTimeout(() => {
        void (async () => {
          if (abort.signal.aborted || gotFrame || this.mode !== 'wasm') return;
          const snap = await this.soft?.snapshot();
          const reason = explainNoFrame({
            bytesFed: this.bytesFed,
            chunksFed: this.chunksFed,
            snap: snap ?? null,
          });
          this.onStatus(tef('live.softNoFrameWhy', { reason }));
          if (this.bytesFed <= 0 && (!snap || snap.bytes <= 0)) {
            try {
              await this.hooks.onSilentRoute?.();
            } catch {
              // best-effort
            }
          }
          this.soft?.reset();
          this.streamGen += 1;
          this.fetchAbort?.abort();
          this.fetchAbort = null;
        })();
      }, 8000);
      return;
    }

    this.jmuxer = new JMuxer({
      node: this.video,
      mode: 'video',
      flushingTime: 0,
      fps: 30,
      maxDelay: 100,
      clearBuffer: true,
      debug: false,
      onError: () => {
        if (abort.signal.aborted) return;
        this.fallbackToWasm(container, abort, te('live.decodeErr'));
      },
      ...({ videoCodec: 'H265' } as object),
    });

    this.catchup = window.setInterval(() => {
      const v = this.video;
      if (v.buffered.length > 0 && !v.paused) {
        const end = v.buffered.end(v.buffered.length - 1);
        if (end - v.currentTime > 0.5) v.currentTime = end - 0.05;
      }
    }, 1000);

    // MSE meldet oft „supported“, bleibt aber schwarz — nach 2,5 s auf WASM wechseln.
    this.blackWatch = window.setTimeout(() => {
      if (abort.signal.aborted || this.mode !== 'native') return;
      if (this.video.videoWidth > 0) return;
      this.fallbackToWasm(container, abort, te('live.noImageHw'));
    }, 2500);
  }

  private fallbackToWasm(container: HTMLElement, abort: AbortController, reason: string): void {
    if (this.fellBack || abort.signal.aborted) return;
    this.fellBack = true;
    this.mode = 'wasm';
    this.onStatus(tef('live.toSoft', { reason }));
    this.jmuxer?.destroy();
    this.jmuxer = null;
    if (this.catchup !== undefined) {
      window.clearInterval(this.catchup);
      this.catchup = undefined;
    }
    this.setupDecoder(container, abort);
    // Mitten im Stream fehlen VPS/SPS/PPS — Proxy schickt sie nur bei neuem Connect.
    this.streamGen += 1;
    this.fetchAbort?.abort();
    this.fetchAbort = null;
  }

  private feed(chunk: Uint8Array): void {
    this.bytesFed += chunk.byteLength;
    this.chunksFed += 1;
    if (this.soft) {
      this.soft.feed(chunk);
      return;
    }
    this.jmuxer?.feed({ video: chunk });
  }

  private async connectWithRetry(url: string, signal: AbortSignal): Promise<void> {
    const max = 30;
    for (let attempt = 0; attempt < max; attempt++) {
      if (signal.aborted) return;
      const genAtStart = this.streamGen;
      const fetchAbort = new AbortController();
      this.fetchAbort = fetchAbort;
      const onParentAbort = () => fetchAbort.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      try {
        const res = await fetch(url, { signal: fetchAbort.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        if (this.mode === 'native') this.onStatus('Live');
        else if (this.mode === 'wasm') this.onStatus(te('live.softStream'));
        this.soft?.reset();
        const reader = res.body.getReader();
        for (;;) {
          if (signal.aborted || this.streamGen !== genAtStart) {
            await reader.cancel().catch(() => {});
            break;
          }
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          if (this.streamGen !== genAtStart) {
            await reader.cancel().catch(() => {});
            break;
          }
          if (value) {
            this.feed(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
          }
        }
        if (signal.aborted) return;
        if (this.streamGen !== genAtStart) {
          this.onStatus(te('live.softReconnect'));
          attempt = Math.max(0, attempt - 1); // Reconnect nach Fallback nicht als Fehlversuch zählen
          continue;
        }
        this.onStatus(te('live.streamLost'));
      } catch (error) {
        if (signal.aborted) return;
        if (this.streamGen !== genAtStart) {
          attempt = Math.max(0, attempt - 1);
          continue;
        }
        this.onStatus(tef('live.streamWait', { n: attempt + 1, max }));
        await sleep(Math.min(500 * 2 ** Math.min(attempt, 3), 4000), signal);
        continue;
      } finally {
        signal.removeEventListener('abort', onParentAbort);
        if (this.fetchAbort === fetchAbort) this.fetchAbort = null;
      }
      await sleep(800, signal);
    }
    if (!signal.aborted) {
      this.onStatus(te('live.streamFail'));
      throw new Error(te('live.streamFail'));
    }
  }
}

function explainNoFrame(info: {
  bytesFed: number;
  chunksFed: number;
  snap: {
    ready: boolean;
    decoded: number;
    dropped: number;
    chunks: number;
    bytes: number;
    raps: number;
    skipping: boolean;
    queue: number;
  } | null;
}): string {
  const { bytesFed, chunksFed, snap } = info;
  if (bytesFed <= 0 && (!snap || snap.bytes <= 0)) {
    return 'no RTSP bytes on /tele-or-/wide (proxy/camera route silent)';
  }
  if (snap && snap.raps <= 0) {
    return `got ${snap.bytes || bytesFed} B / ${snap.chunks || chunksFed} chunks but no IRAP/VPS keyframe yet (waiting for random-access point)`;
  }
  if (snap && snap.skipping && snap.decoded <= 0) {
    return `keyframes seen (${snap.raps}) but decoder still skipping (latency/catch-up); dropped=${snap.dropped}`;
  }
  if (snap && snap.decoded <= 0) {
    return `data flowing (${snap.bytes || bytesFed} B, raps=${snap.raps}) but libde265 produced 0 pictures`;
  }
  if (!snap) {
    return `fed ${bytesFed} B / ${chunksFed} chunks; decoder snapshot timed out`;
  }
  return `no first frame after data (bytes=${snap.bytes}, raps=${snap.raps}, decoded=${snap.decoded}, dropped=${snap.dropped})`;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('aborted', 'AbortError'));
      return;
    }
    const t = window.setTimeout(() => resolve(), ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(t);
        reject(new DOMException('aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}
