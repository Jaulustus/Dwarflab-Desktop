import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { DwarfService } from './dwarf';
import { fetchStackThumbnail, HevcLivePlayer, startProxy, stopProxy } from './liveview';

const REPEAT_MS = 200;
const STRENGTH = 0.3;
const RTSP_WARMUP_MS = 2500;
const STACK_POLL_MS = 5000;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = byId('message');
const liveStatus = byId('live-status');
const stackImage = byId<HTMLImageElement>('stack-image');
const stackMeta = byId('stack-meta');
const liveToggle = byId<HTMLButtonElement>('live-toggle');

let liveOn = false;
let proxyPort: number | null = null;
let stackTimer: number | undefined;
let stackObjectUrl: string | null = null;

const dwarf = new DwarfService(({ connected, battery, temperature, stackingProgress }) => {
  let text = connected
    ? `Verbunden · Akku ${battery ?? '–'} % · ${temperature ?? '–'} °C`
    : 'Nicht verbunden';
  if (connected && stackingProgress) {
    text += ` · Stack ${stackingProgress.stacked}/${stackingProgress.total}`;
  }
  byId('status').textContent = text;
});

const telePlayer = new HevcLivePlayer(byId<HTMLVideoElement>('video-tele'), (text) => {
  liveStatus.textContent = `Tele: ${text}`;
});
const widePlayer = new HevcLivePlayer(byId<HTMLVideoElement>('video-wide'), (text) => {
  // Tele-Status hat Vorrang in der einen Zeile; Wide nur wenn Tele idle wirkt.
  if (!liveStatus.textContent.startsWith('Tele: Live')) {
    liveStatus.textContent = `WW: ${text}`;
  }
});

async function run(action: () => Promise<void>): Promise<void> {
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    message.textContent = error instanceof Error ? error.message : String(error);
  }
}

async function startLive(): Promise<void> {
  if (!isTauri()) throw new Error('Livebild nur in der Desktop-App');
  const host = dwarf.currentHost;
  if (!host) throw new Error('Nicht verbunden');

  liveStatus.textContent = 'RTSP-Warmup…';
  await sleep(RTSP_WARMUP_MS);
  proxyPort = await startProxy(host);
  liveOn = true;
  liveToggle.textContent = 'Live stoppen';
  startStackPolling();
  // Beide Streams parallel; Fehler eines Streams soll den anderen nicht killen.
  void telePlayer.play(proxyPort, 'tele').catch((e) => {
    message.textContent = e instanceof Error ? e.message : String(e);
  });
  void widePlayer.play(proxyPort, 'wide').catch(() => {});
  await refreshStack();
}

async function stopLive(): Promise<void> {
  liveOn = false;
  liveToggle.textContent = 'Live starten';
  stopStackPolling();
  telePlayer.stop();
  widePlayer.stop();
  if (isTauri()) {
    try {
      await stopProxy();
    } catch {
      // Proxy war ggf. schon weg
    }
  }
  proxyPort = null;
  liveStatus.textContent = 'Kein Livebild';
}

async function refreshStack(): Promise<void> {
  const host = dwarf.currentHost;
  if (!host || !isTauri()) return;
  const thumb = await fetchStackThumbnail(host);
  if (!thumb) {
    stackMeta.textContent = 'Noch kein Stack-Vorschaubild';
    return;
  }
  const bytes = Uint8Array.from(atob(thumb.jpeg_base64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  if (stackObjectUrl) URL.revokeObjectURL(stackObjectUrl);
  stackObjectUrl = URL.createObjectURL(blob);
  stackImage.src = stackObjectUrl;
  stackMeta.textContent = thumb.folder;
}

function startStackPolling(): void {
  stopStackPolling();
  stackTimer = window.setInterval(() => {
    void run(() => refreshStack());
  }, STACK_POLL_MS);
}

function stopStackPolling(): void {
  if (stackTimer !== undefined) {
    window.clearInterval(stackTimer);
    stackTimer = undefined;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const hostInput = byId<HTMLInputElement>('host');
hostInput.value = localStorage.getItem('host') ?? hostInput.value;

byId('connect').onclick = () =>
  run(async () => {
    const host = hostInput.value.trim();
    await dwarf.connect(host);
    localStorage.setItem('host', host);
  });

byId('disconnect').onclick = () =>
  run(async () => {
    await stopLive();
    dwarf.disconnect();
  });

byId('photo').onclick = () => run(() => dwarf.takePhoto());
byId('focus').onclick = () => run(() => dwarf.autoFocus());
byId('stop-move').onclick = () => stopMoveUi();

type CamTarget = 'tele' | 'wide';
let camTarget: CamTarget = 'tele';

const autoParams = byId<HTMLInputElement>('auto-params');
const exposure = byId<HTMLInputElement>('exposure');
const gain = byId<HTMLInputElement>('gain');
const filter = byId<HTMLSelectElement>('filter');
const expVal = byId('exp-val');
const gainVal = byId('gain-val');

function syncManualEnabled(): void {
  const manual = !autoParams.checked;
  exposure.disabled = !manual;
  gain.disabled = !manual;
  // Filter bleibt bedienbar (Tele); bei Wide ausgegraut.
  filter.disabled = camTarget === 'wide';
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-cam-target]')) {
  button.addEventListener('click', () => {
    camTarget = button.dataset['camTarget'] as CamTarget;
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-cam-target]')) {
      b.classList.toggle('active', b.dataset['camTarget'] === camTarget);
    }
    syncManualEnabled();
  });
}

autoParams.onchange = () =>
  run(async () => {
    if (autoParams.checked) {
      await dwarf.setAutoParams(camTarget);
    } else {
      await dwarf.setExposureMode(camTarget, 1);
    }
    syncManualEnabled();
  });

exposure.oninput = () => {
  expVal.textContent = exposure.value;
};
exposure.onchange = () =>
  run(async () => {
    await dwarf.setExposureMode(camTarget, 1);
    await dwarf.setExposure(camTarget, Number(exposure.value));
    autoParams.checked = false;
    syncManualEnabled();
  });

gain.oninput = () => {
  gainVal.textContent = gain.value;
};
gain.onchange = () =>
  run(async () => {
    await dwarf.setExposureMode(camTarget, 1);
    await dwarf.setGain(camTarget, Number(gain.value));
    autoParams.checked = false;
    syncManualEnabled();
  });

filter.onchange = () =>
  run(async () => {
    await dwarf.setFilter(Number(filter.value));
  });

syncManualEnabled();

liveToggle.onclick = () =>
  run(async () => {
    if (liveOn) await stopLive();
    else await startLive();
  });

let repeat: number | undefined;

function stopMoveUi(): void {
  if (repeat === undefined) return;
  window.clearInterval(repeat);
  repeat = undefined;
  void run(() => dwarf.stopMove());
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-angle]')) {
  const angle = Number(button.dataset['angle']);
  button.addEventListener('pointerdown', (event) => {
    stopMoveUi();
    button.setPointerCapture(event.pointerId);
    const send = () => void run(() => dwarf.move(angle, STRENGTH));
    send();
    repeat = window.setInterval(send, REPEAT_MS);
  });
  button.addEventListener('pointerup', stopMoveUi);
  button.addEventListener('pointercancel', stopMoveUi);
  button.addEventListener('lostpointercapture', stopMoveUi);
}
window.addEventListener('blur', stopMoveUi);

if (isTauri()) {
  void getCurrentWindow().onCloseRequested(async () => {
    stopMoveUi();
    await stopLive().catch(() => {});
    dwarf.stopMove().catch(() => {});
    dwarf.disconnect();
  });
}
