import { invoke } from '@tauri-apps/api/core';
import JMuxer from 'jmuxer';

export type CameraView = 'tele' | 'wide' | 'stack';

export interface StackThumb {
  folder: string;
  jpeg_base64: string;
}

const HEVC_TYPES = [
  'video/mp4; codecs="hvc1.1.6.L120.80"',
  'video/mp4; codecs="hvc1.1.6.L93.B0"',
];

/** True, wenn die Webview HEVC per MSE hardwareseitig kann (wie dwarflab-viewer). */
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
 * Spielt Annex-B-H.265 vom lokalen Proxy in ein <video> (jmuxer → fMP4 → MSE).
 * Vorlage: dwarflab-viewer MjpegStream (MIT).
 */
export class HevcLivePlayer {
  private abort: AbortController | null = null;
  private jmuxer: JMuxer | null = null;
  private catchup: number | undefined;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly onStatus: (text: string) => void,
  ) {}

  async play(port: number, camera: 'tele' | 'wide'): Promise<void> {
    this.stop();
    if (!nativeHevcSupported()) {
      this.onStatus('Kein H.265-Hardwaredecoder in der Webview');
      throw new Error(
        'Diese Webview kann H.265 nicht dekodieren. Bitte HEVC-Codec-Paket installieren oder später Software-Decoder nutzen.',
      );
    }

    const abort = new AbortController();
    this.abort = abort;
    this.onStatus('Verbinde Stream…');

    this.jmuxer = new JMuxer({
      node: this.video,
      mode: 'video',
      flushingTime: 0,
      fps: 30,
      maxDelay: 100,
      clearBuffer: true,
      debug: false,
      onError: () => {
        if (!abort.signal.aborted) this.onStatus('Dekodierfehler');
      },
      // Runtime-Option der jmuxer-Lib; fehlt in den Typdefinitionen.
      ...({ videoCodec: 'H265' } as object),
    });

    this.catchup = window.setInterval(() => {
      const v = this.video;
      if (v.buffered.length > 0 && !v.paused) {
        const end = v.buffered.end(v.buffered.length - 1);
        if (end - v.currentTime > 0.5) v.currentTime = end - 0.05;
      }
    }, 1000);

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
    this.jmuxer?.destroy();
    this.jmuxer = null;
    this.video.removeAttribute('src');
    this.video.load();
  }

  private async connectWithRetry(url: string, signal: AbortSignal): Promise<void> {
    const max = 20;
    for (let attempt = 0; attempt < max; attempt++) {
      if (signal.aborted) return;
      try {
        const res = await fetch(url, { signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        this.onStatus('Live');
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done || signal.aborted) break;
          if (value) {
            this.jmuxer?.feed({
              video: new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
            });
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
