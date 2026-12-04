import { invoke } from '@tauri-apps/api/core';
import JMuxer from 'jmuxer';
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
  return nativeHevcSupported() ? 'native' : 'wasm';
}

export function hevcSupportHint(): string {
  const mode = detectHevcDecoder();
  if (mode === 'wasm') return 'Software-H.265 (WASM) — kein nutzbarer Hardware-Decoder';
  return 'H.265/MSE (Hardware) — Fallback auf Software bei schwarzem Bild';
}

export async function startProxy(host: string): Promise<number> {
  return invoke<number>('liveview_start', { host });
}

export async function stopProxy(): Promise<void> {
  await invoke('liveview_stop');
}

export async function fetchStackThumbnail(host: string): Promise<StackThumb | null> {
  return invoke<StackThumb | null>('stack_latest_thumbnail', { host });
}

/**
 * Live H.265 vom lokalen Proxy.
 * native: jmuxer → MSE; wasm: libde265-Worker → Canvas → captureStream.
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

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly onStatus: (text: string) => void,
  ) {}

  async play(port: number, camera: 'tele' | 'wide'): Promise<void> {
    this.stop();
    this.fellBack = false;
    this.mode = detectHevcDecoder();
    const abort = new AbortController();
    this.abort = abort;
    this.onStatus(this.mode === 'wasm' ? 'Software-Decoder…' : 'Verbinde Stream…');

    const container = this.video.parentElement ?? document.body;
    this.setupDecoder(container, abort);

    const url = `http://127.0.0.1:${port}/${camera}`;
    await this.connectWithRetry(url, abort.signal);
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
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
      this.soft = new SoftwareHevcPlayer(this.video, container, {
        onReady: () => {
          if (!abort.signal.aborted) this.onStatus('Software-Decoder bereit…');
        },
        onFirstFrame: () => {
          if (!abort.signal.aborted) this.onStatus('Live (Software)');
        },
        onError: (message) => {
          if (!abort.signal.aborted) this.onStatus(`Software-Decoder: ${message}`);
        },
      });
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
        this.fallbackToWasm(container, abort, 'Dekodierfehler');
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
      this.fallbackToWasm(container, abort, 'Kein Bild (Hardware)');
    }, 2500);
  }

  private fallbackToWasm(container: HTMLElement, abort: AbortController, reason: string): void {
    if (this.fellBack || abort.signal.aborted) return;
    this.fellBack = true;
    this.mode = 'wasm';
    this.onStatus(`${reason} → Software-Decoder…`);
    this.jmuxer?.destroy();
    this.jmuxer = null;
    if (this.catchup !== undefined) {
      window.clearInterval(this.catchup);
      this.catchup = undefined;
    }
    this.setupDecoder(container, abort);
  }

  private feed(chunk: Uint8Array): void {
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
      try {
        const res = await fetch(url, { signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        if (this.mode === 'native') this.onStatus('Live');
        this.soft?.reset();
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          if (value) {
            this.feed(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
          }
        }
        if (signal.aborted) return;
        this.onStatus('Stream getrennt – reconnect…');
      } catch (error) {
        if (signal.aborted) return;
        this.onStatus(`Warte auf Stream (${attempt + 1}/${max})…`);
        await sleep(Math.min(500 * 2 ** Math.min(attempt, 3), 4000), signal);
        continue;
      }
      await sleep(800, signal);
    }
    if (!signal.aborted) {
      this.onStatus('Stream fehlgeschlagen');
      throw new Error('Livebild konnte nicht gestartet werden');
    }
  }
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
