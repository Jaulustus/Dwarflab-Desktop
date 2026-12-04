import type {
  DecoderSnapshot,
  DecoderStats,
  WorkerInbound,
  WorkerOutbound,
} from './hevc-decoder.worker';

export interface SoftwareHevcEvents {
  onReady?: (version: string) => void;
  onFirstFrame?: (
    width: number,
    height: number,
    meanY: number,
    fullRange: boolean,
    stretch: number,
  ) => void;
  onStats?: (stats: DecoderStats) => void;
  onError?: (message: string) => void;
}

export type { DecoderSnapshot };

/**
 * Annex-B-H.265 → Worker (libde265) → RGBA → sichtbares Main-Thread-Canvas.
 * transferControlToOffscreen bleibt in WebView2 oft schwarz (kein Worker-rAF-Commit).
 */
export class SoftwareHevcPlayer {
  private readonly worker: Worker;
  private readonly display: HTMLCanvasElement;
  private readonly displayCtx: CanvasRenderingContext2D;
  private closed = false;
  private imageData: ImageData | null = null;
  private latestStats: DecoderStats | null = null;
  private snapshotWaiters: Array<(snap: DecoderSnapshot) => void> = [];

  constructor(
    private readonly video: HTMLVideoElement,
    container: HTMLElement,
    private readonly events: SoftwareHevcEvents = {},
  ) {
    this.display = document.createElement('canvas');
    this.display.width = 1920;
    this.display.height = 1080;
    this.display.className = 'soft-hevc-display';
    this.display.setAttribute('aria-hidden', 'true');
    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    container.appendChild(this.display);
    const ctx = this.display.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.displayCtx = ctx;

    this.video.style.opacity = '0';
    this.video.style.pointerEvents = 'none';

    this.worker = new Worker(new URL('./hevc-decoder.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (ev: MessageEvent<WorkerOutbound>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => this.fail(ev.message || 'decoder worker crashed');
    this.send({ type: 'init' });
  }

  feed(chunk: Uint8Array): void {
    if (this.closed) return;
    const buffer = chunk.buffer.slice(
      chunk.byteOffset,
      chunk.byteOffset + chunk.byteLength,
    ) as ArrayBuffer;
    this.send({ type: 'data', buffer, sentAt: Date.now() }, [buffer]);
  }

  reset(): void {
    if (this.closed) return;
    this.send({ type: 'reset' });
  }

  /** Aktueller Decoder-Stand für Reconnect-Diagnose. */
  async snapshot(timeoutMs = 400): Promise<DecoderSnapshot | null> {
    if (this.closed) return null;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        const i = this.snapshotWaiters.indexOf(resolve);
        if (i >= 0) this.snapshotWaiters.splice(i, 1);
        resolve(null);
      }, timeoutMs);
      this.snapshotWaiters.push((snap) => {
        window.clearTimeout(timer);
        resolve(snap);
      });
      this.send({ type: 'snapshot' });
    });
  }

  lastStats(): DecoderStats | null {
    return this.latestStats;
  }

  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.send({ type: 'close' });
    } catch {
      // worker already gone
    }
    this.worker.terminate();
    this.video.style.opacity = '';
    this.video.style.pointerEvents = '';
    this.display.remove();
  }

  private onMessage(msg: WorkerOutbound): void {
    if (this.closed) return;
    switch (msg.type) {
      case 'ready':
        this.events.onReady?.(msg.version);
        break;
      case 'first-frame':
        this.events.onFirstFrame?.(
          msg.width,
          msg.height,
          msg.meanY,
          msg.fullRange,
          msg.stretch,
        );
        break;
      case 'frame':
        this.drawFrame(msg.buffer, msg.width, msg.height);
        this.send({ type: 'frame-ack' });
        break;
      case 'stats':
        this.latestStats = msg.stats;
        this.events.onStats?.(msg.stats);
        break;
      case 'snapshot': {
        const waiters = this.snapshotWaiters.splice(0);
        for (const w of waiters) w(msg.snap);
        break;
      }
      case 'error':
        this.fail(msg.message);
        break;
    }
  }

  private drawFrame(buffer: ArrayBuffer, width: number, height: number): void {
    if (this.display.width !== width || this.display.height !== height) {
      this.display.width = width;
      this.display.height = height;
      this.imageData = null;
    }
    if (!this.imageData || this.imageData.width !== width || this.imageData.height !== height) {
      this.imageData = this.displayCtx.createImageData(width, height);
    }
    this.imageData.data.set(new Uint8ClampedArray(buffer));
    this.displayCtx.putImageData(this.imageData, 0, 0);
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.events.onError?.(message);
  }

  private send(message: WorkerInbound, transfer: Transferable[] = []): void {
    this.worker.postMessage(message, transfer);
  }
}
