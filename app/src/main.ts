import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import catalogData from './catalog.json';
import { DwarfService } from './dwarf';
import {
  applyTheme,
  getLang,
  initUiPrefs,
  setLang,
  t,
  type Lang,
  type Theme,
} from './i18n';
import {
  fetchStackThumbnail,
  hevcSupportHint,
  HevcLivePlayer,
  nativeHevcSupported,
  startProxy,
  stopProxy,
} from './liveview';
import {
  downloadTransferTo,
  type DirEntry,
  fileTypeLabel,
  formatSize,
  listLocalDir,
  listTransferDir,
  localHomeDir,
  pickLocalDir,
} from './transfer';

type CatalogEntry =
  | { id: string; name: string; kind: 'dso'; ra: number; dec: number }
  | { id: string; name: string; kind: 'solar'; solarIndex: number };

const CATALOG = catalogData as CatalogEntry[];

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
const settingsCli = byId('settings-cli');

let liveOn = false;
let proxyPort: number | null = null;
let stackTimer: number | undefined;
let stackObjectUrl: string | null = null;
let lastCliKey = '';

type CliLevel = 'info' | 'ok' | 'error' | 'warn';

function cliLog(text: string, level: CliLevel = 'info'): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const key = `${level}:${trimmed}`;
  if (key === lastCliKey) return;
  lastCliKey = key;

  const line = document.createElement('p');
  line.className = `cli-line is-${level}`;
  const stamp = new Date().toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const time = document.createElement('span');
  time.className = 'cli-time';
  time.textContent = stamp;
  line.append(time, document.createTextNode(trimmed));
  settingsCli.appendChild(line);
  while (settingsCli.children.length > 200) settingsCli.firstElementChild?.remove();
  settingsCli.scrollTop = settingsCli.scrollHeight;
}

const atlasStatus = byId('atlas-status');

function setAtlasStatus(text: string, level: 'error' | 'ok' | 'info' | null = null): void {
  atlasStatus.textContent = text;
  atlasStatus.classList.toggle('is-error', level === 'error');
  atlasStatus.classList.toggle('is-ok', level === 'ok');
  atlasStatus.classList.toggle('is-info', level === 'info');
}

function renderAtlasStatus(parts: {
  connected: boolean;
  calibrationLabel: string | null;
  gotoLabel: string | null;
  stackingLabel: string | null;
  stackingProgress: { stacked: number; total: number } | null;
  deviceAlert: { text: string; level: 'error' | 'ok' | 'info' } | null;
}): void {
  if (!parts.connected) {
    setAtlasStatus('Zum Atlas bitte zuerst verbinden.');
    return;
  }
  if (parts.deviceAlert) {
    setAtlasStatus(parts.deviceAlert.text, parts.deviceAlert.level);
    return;
  }
  const bits = [
    parts.calibrationLabel,
    parts.gotoLabel,
    parts.stackingLabel,
    parts.stackingProgress
      ? `Stack ${parts.stackingProgress.stacked}/${parts.stackingProgress.total}`
      : null,
  ].filter(Boolean);
  setAtlasStatus(
    bits.length ? bits.join(' · ') : 'Verbunden · bereit für Standort / Kalibrierung / GoTo',
    'info',
  );
}

const connectBtn = byId<HTMLButtonElement>('connect');
const disconnectBtn = byId<HTMLButtonElement>('disconnect');

function syncConnectButtons(connected: boolean): void {
  connectBtn.classList.toggle('hidden', connected);
  disconnectBtn.classList.toggle('hidden', !connected);
  connectBtn.toggleAttribute('hidden', connected);
  disconnectBtn.toggleAttribute('hidden', !connected);
}

const dwarf = new DwarfService((status) => {
  let text = status.connected
    ? getLang() === 'en'
      ? `Connected · Battery ${status.battery ?? '–'} % · ${status.temperature ?? '–'} °C`
      : `Verbunden · Akku ${status.battery ?? '–'} % · ${status.temperature ?? '–'} °C`
    : t('status.disconnected');
  if (status.connected && status.stackingProgress) {
    text += ` · Stack ${status.stackingProgress.stacked}/${status.stackingProgress.total}`;
  }
  if (status.connected && status.gotoLabel) text += ` · ${status.gotoLabel}`;
  if (status.connected && status.deviceAlert?.level === 'error') {
    text += ` · ${status.deviceAlert.text}`;
  }
  byId('status').textContent = text;
  syncConnectButtons(status.connected);
  renderAtlasStatus(status);
  if (status.deviceAlert) {
    cliLog(status.deviceAlert.text, status.deviceAlert.level === 'ok' ? 'ok' : status.deviceAlert.level);
  }
});

syncConnectButtons(false);

function logLiveStatus(cam: 'Tele' | 'WW', text: string): void {
  const lower = text.toLowerCase();
  if (text === 'Live' || text.startsWith('Live (')) {
    cliLog(`${cam}: ${text}`, 'ok');
    return;
  }
  if (
    lower.includes('fehl') ||
    lower.includes('fehler') ||
    lower.includes('kein') ||
    lower.includes('timeout') ||
    lower.includes('getrennt') ||
    lower.includes('dekodier')
  ) {
    cliLog(`${cam}: ${text}`, 'error');
    return;
  }
  if (lower.includes('warte') || lower.includes('software') || lower.includes('verbinde')) {
    cliLog(`${cam}: ${text}`, 'warn');
  }
}

const telePlayer = new HevcLivePlayer(byId<HTMLVideoElement>('video-tele'), (text) => {
  liveStatus.textContent = `Tele: ${text}`;
  logLiveStatus('Tele', text);
});
const widePlayer = new HevcLivePlayer(byId<HTMLVideoElement>('video-wide'), (text) => {
  // Tele-Status hat Vorrang in der einen Zeile; Wide nur wenn Tele idle wirkt.
  if (!liveStatus.textContent.startsWith('Tele: Live')) {
    liveStatus.textContent = `WW: ${text}`;
  }
  logLiveStatus('WW', text);
});

async function run(action: () => Promise<void>): Promise<void> {
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const text = error instanceof Error ? error.message : String(error);
    message.textContent = text;
    cliLog(text, 'error');
    const transferStatusEl = document.getElementById('transfer-status');
    if (transferStatusEl && !byId('view-transfer').hasAttribute('hidden')) {
      transferStatusEl.textContent = text;
    }
    if (!byId('view-atlas').hasAttribute('hidden')) {
      setAtlasStatus(text, 'error');
    }
  }
}

async function startLive(): Promise<void> {
  if (!isTauri()) throw new Error('Livebild nur in der Desktop-App');
  const host = dwarf.currentHost;
  if (!host) throw new Error('Nicht verbunden');

  const hevcHint = hevcSupportHint();
  cliLog(`Live: ${hevcHint}`, nativeHevcSupported() ? 'info' : 'warn');

  // Kameras erneut öffnen (H.265), falls der Stream nach dem Verbinden nicht lief.
  await dwarf.ensureLiveCameras();

  liveStatus.textContent = 'RTSP-Warmup…';
  cliLog(`Live: Proxy starten (${host})…`, 'info');
  await sleep(RTSP_WARMUP_MS);
  proxyPort = await startProxy(host);
  liveOn = true;
  liveToggle.textContent = t('live.stop');
  startStackPolling();
  cliLog(`Live: Proxy Port ${proxyPort} · Tele/WW verbinden…`, 'info');
  // Beide Streams parallel; Fehler eines Streams soll den anderen nicht killen.
  void telePlayer.play(proxyPort, 'tele').catch((e) => {
    const text = e instanceof Error ? e.message : String(e);
    message.textContent = text;
    cliLog(`Tele: ${text}`, 'error');
  });
  void widePlayer.play(proxyPort, 'wide').catch((e) => {
    const text = e instanceof Error ? e.message : String(e);
    cliLog(`WW: ${text}`, 'error');
  });
  await refreshStack();
}

async function stopLive(): Promise<void> {
  liveOn = false;
  liveToggle.textContent = t('live.start');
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
  liveStatus.textContent = t('live.none');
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
    if (!host) throw new Error('Keine IP-Adresse eingegeben');
    cliLog(`Verbinde mit ${host}…`, 'info');
    try {
      await dwarf.connect(host);
      localStorage.setItem('host', host);
      cliLog(`Verbunden mit ${host}`, 'ok');
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      cliLog(text, 'error');
      throw error;
    }
  });

byId('disconnect').onclick = () =>
  run(async () => {
    await stopFocusHold();
    await stopLive();
    dwarf.disconnect();
    cliLog('Getrennt', 'warn');
  });

byId('cli-clear').onclick = () => {
  settingsCli.innerHTML = '';
  lastCliKey = '';
  cliLog('Protokoll geleert', 'info');
};

cliLog('Bereit — Verbindungs- und Gerätefehler erscheinen hier.', 'info');

const uiTheme = byId<HTMLSelectElement>('ui-theme');
const uiLang = byId<HTMLSelectElement>('ui-lang');
const prefs = initUiPrefs();
uiTheme.value = prefs.theme;
uiLang.value = prefs.lang;

uiTheme.onchange = () => {
  applyTheme(uiTheme.value as Theme);
  cliLog(`Darstellung: ${uiTheme.value}`, 'info');
};

uiLang.onchange = () => {
  setLang(uiLang.value as Lang);
  // Live-Button-Text an aktuellen Zustand anpassen
  liveToggle.textContent = liveOn ? t('live.stop') : t('live.start');
  if (!liveOn) liveStatus.textContent = t('live.none');
  if (!dwarf.connected) byId('status').textContent = t('status.disconnected');
  cliLog(`Sprache: ${uiLang.value}`, 'ok');
};

window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (uiTheme.value === 'system') applyTheme('system');
});

byId('photo').onclick = () => run(() => dwarf.takePhoto());
byId('focus').onclick = () => run(() => dwarf.autoFocus());
byId('stop-move').onclick = () => stopMoveUi();

type AppTab = 'live' | 'atlas' | 'transfer' | 'hilfe' | 'einstellungen';

function showTab(tab: AppTab): void {
  void stopFocusHold();
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
    const active = button.dataset['tab'] === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const id of ['live', 'atlas', 'transfer', 'hilfe', 'einstellungen'] as const) {
    const panel = byId(`view-${id}`);
    const active = id === tab;
    panel.classList.toggle('hidden', !active);
    panel.toggleAttribute('hidden', !active);
  }
  if (tab === 'transfer') void run(() => refreshTransferPanes());
  if (tab === 'atlas') {
    renderCatalogList();
    refreshLocMapSize();
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
  button.addEventListener('click', () => showTab(button.dataset['tab'] as AppTab));
}

const ROOT_REMOTE = 'DWARF3';
let remotePath = ROOT_REMOTE;
let localPath = '';
let selectedRemote: DirEntry | null = null;
let selectedLocal: DirEntry | null = null;
const localList = byId('local-list');
const remoteList = byId('remote-list');
const localPathEl = byId<HTMLInputElement>('local-path');
const remotePathEl = byId<HTMLInputElement>('remote-path');
const transferStatus = byId('transfer-status');
const transferQueue = byId('transfer-queue');
const transferFetchBtn = byId<HTMLButtonElement>('transfer-fetch');

function parentLocalPath(path: string): string | null {
  const win = path.includes('\\') || /^[A-Za-z]:/.test(path);
  const parts = path.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 1) return null;
  parts.pop();
  if (win) {
    if (parts.length === 1 && /^[A-Za-z]:$/.test(parts[0])) return `${parts[0]}\\`;
    return parts.join('\\');
  }
  return `/${parts.join('/')}`;
}

function queueLog(line: string): void {
  const li = document.createElement('li');
  const stamp = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  li.textContent = `${stamp}  ${line}`;
  transferQueue.prepend(li);
  while (transferQueue.children.length > 80) transferQueue.lastElementChild?.remove();
}

function syncFetchButton(): void {
  transferFetchBtn.disabled = !selectedRemote || selectedRemote.is_dir || !dwarf.connected;
}

function sortEntries(entries: DirEntry[]): DirEntry[] {
  return [...entries].sort((a, b) => {
    if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
    return a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });
  });
}

function fillTable(
  tbody: HTMLElement,
  entries: DirEntry[],
  opts: {
    selected: DirEntry | null;
    onSelect: (entry: DirEntry | null) => void;
    onOpenDir: (path: string) => void;
  },
): void {
  tbody.innerHTML = '';
  for (const entry of sortEntries(entries)) {
    const tr = document.createElement('tr');
    if (entry.is_dir) tr.classList.add('dir');
    if (opts.selected?.path === entry.path) tr.classList.add('selected');
    tr.title = entry.path;

    const nameTd = document.createElement('td');
    nameTd.className = 'name';
    nameTd.textContent = entry.is_dir ? `${entry.name}/` : entry.name;

    const sizeTd = document.createElement('td');
    sizeTd.className = 'col-size';
    sizeTd.textContent = formatSize(entry.size, entry.is_dir);

    const typeTd = document.createElement('td');
    typeTd.className = 'col-type';
    typeTd.textContent = fileTypeLabel(entry.name, entry.is_dir);

    tr.append(nameTd, sizeTd, typeTd);
    tr.addEventListener('click', () => {
      tbody.querySelectorAll('tr.selected').forEach((r) => r.classList.remove('selected'));
      tr.classList.add('selected');
      opts.onSelect(entry);
    });
    tr.addEventListener('dblclick', () => {
      if (entry.is_dir) opts.onOpenDir(entry.path);
      else opts.onSelect(entry);
    });
    tbody.appendChild(tr);
  }
}

async function ensureLocalPath(): Promise<void> {
  if (!localPath) localPath = await localHomeDir();
}

async function refreshLocal(): Promise<void> {
  if (!isTauri()) {
    transferStatus.textContent = 'Transfer nur in der Desktop-App';
    return;
  }
  await ensureLocalPath();
  localPathEl.value = localPath;
  selectedLocal = null;
  const entries = await listLocalDir(localPath);
  fillTable(localList, entries, {
    selected: selectedLocal,
    onSelect: (entry) => {
      selectedLocal = entry;
    },
    onOpenDir: (path) => {
      localPath = path;
      void run(() => refreshLocal());
    },
  });
}

async function refreshRemote(): Promise<void> {
  if (!isTauri()) return;
  selectedRemote = null;
  syncFetchButton();
  if (!dwarf.connected || !dwarf.currentHost) {
    remoteList.innerHTML = '';
    remotePathEl.value = ROOT_REMOTE;
    transferStatus.textContent = 'Zum Transfer bitte zuerst verbinden.';
    return;
  }
  remotePathEl.value = remotePath;
  const entries = await listTransferDir(dwarf.currentHost, remotePath);
  fillTable(remoteList, entries, {
    selected: selectedRemote,
    onSelect: (entry) => {
      selectedRemote = entry;
      syncFetchButton();
    },
    onOpenDir: (path) => {
      remotePath = path;
      void run(() => refreshRemote());
    },
  });
  transferStatus.textContent = `Verbunden · Lokal ${localPath} · DWARF ${remotePath}`;
  syncFetchButton();
}

async function fetchSelectedRemote(): Promise<void> {
  if (!selectedRemote || selectedRemote.is_dir || !dwarf.currentHost) return;
  const entry = selectedRemote;
  await ensureLocalPath();
  transferStatus.textContent = `Hole ${entry.name} → ${localPath}`;
  queueLog(`↓ ${entry.path} → ${localPath}`);
  const saved = await downloadTransferTo(dwarf.currentHost, entry.path, localPath);
  transferStatus.textContent = `Gespeichert: ${saved}`;
  queueLog(`OK ${saved}`);
  await refreshLocal();
}

async function refreshTransferPanes(): Promise<void> {
  if (!isTauri()) {
    transferStatus.textContent = 'Transfer nur in der Desktop-App';
    localList.innerHTML = '';
    remoteList.innerHTML = '';
    syncFetchButton();
    return;
  }
  await refreshLocal();
  await refreshRemote();
}

byId('local-refresh').onclick = () => run(() => refreshLocal());
byId('remote-refresh').onclick = () => run(() => refreshRemote());
byId('local-up').onclick = () => {
  const parent = parentLocalPath(localPath);
  if (!parent) return;
  localPath = parent;
  void run(() => refreshLocal());
};
byId('remote-up').onclick = () => {
  if (remotePath === ROOT_REMOTE) return;
  const parts = remotePath.split('/');
  parts.pop();
  remotePath = parts.join('/') || ROOT_REMOTE;
  void run(() => refreshRemote());
};
byId('local-pick').onclick = () =>
  run(async () => {
    localPath = await pickLocalDir();
    await refreshLocal();
  });
transferFetchBtn.onclick = () => run(() => fetchSelectedRemote());
syncFetchButton();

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

let focusHolding = false;

async function stopFocusHold(): Promise<void> {
  if (!focusHolding) return;
  focusHolding = false;
  await dwarf.focusHoldStop().catch(() => {});
}

function bindFocusButton(button: HTMLButtonElement, direction: 0 | 1): void {
  let holdTimer: number | undefined;
  const clearHoldTimer = () => {
    if (holdTimer !== undefined) {
      window.clearTimeout(holdTimer);
      holdTimer = undefined;
    }
  };

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    clearHoldTimer();
    void run(() => dwarf.focusStep(direction));
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined;
      focusHolding = true;
      void run(() => dwarf.focusHoldStart(direction));
    }, 350);
  });

  const end = () => {
    clearHoldTimer();
    void stopFocusHold();
  };
  button.addEventListener('pointerup', end);
  button.addEventListener('pointercancel', end);
  button.addEventListener('lostpointercapture', end);
}

bindFocusButton(byId<HTMLButtonElement>('focus-near'), 0);
bindFocusButton(byId<HTMLButtonElement>('focus-far'), 1);

const locLat = byId<HTMLInputElement>('loc-lat');
const locLon = byId<HTMLInputElement>('loc-lon');
const locAlt = byId<HTMLInputElement>('loc-alt');
const catalogSearch = byId<HTMLInputElement>('catalog-search');
const catalogList = byId('catalog-list');
const gotoRa = byId<HTMLInputElement>('goto-ra');
const gotoDec = byId<HTMLInputElement>('goto-dec');

let selectedCatalog: CatalogEntry | null = null;

const DEFAULT_MAP_CENTER: L.LatLngExpression = [51.16, 10.45];
const DEFAULT_MAP_ZOOM = 5;
let locMap: L.Map | null = null;
let locMarker: L.CircleMarker | null = null;
let syncingFromMap = false;

function loadLocationForm(): void {
  locLat.value = localStorage.getItem('loc-lat') ?? '';
  locLon.value = localStorage.getItem('loc-lon') ?? '';
  locAlt.value = localStorage.getItem('loc-alt') ?? '';
}

function readLocation(): { lat: number; lon: number; alt?: number } {
  const lat = Number(locLat.value);
  const lon = Number(locLon.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Bitte gültige Breite und Länge eingeben');
  }
  const altRaw = locAlt.value.trim();
  const alt = altRaw === '' ? undefined : Number(altRaw);
  if (alt !== undefined && !Number.isFinite(alt)) throw new Error('Höhe ist ungültig');
  return { lat, lon, alt };
}

function persistLocation(): void {
  localStorage.setItem('loc-lat', locLat.value.trim());
  localStorage.setItem('loc-lon', locLon.value.trim());
  localStorage.setItem('loc-alt', locAlt.value.trim());
}

function applyLocationToForm(
  lat: number,
  lon: number,
  alt?: number,
  opts?: { pan?: boolean; clearAlt?: boolean },
): void {
  syncingFromMap = true;
  locLat.value = lat.toFixed(6);
  locLon.value = lon.toFixed(6);
  if (alt != null) locAlt.value = alt.toFixed(0);
  else if (opts?.clearAlt) locAlt.value = '';
  syncingFromMap = false;
  persistLocation();
  setLocMarker(lat, lon, opts?.pan !== false);
}

/** Geländehöhe über API (Open-Elevation, Fallback OpenTopoData). */
async function fetchElevationMeters(lat: number, lon: number): Promise<number> {
  const tryOpenElevation = async (): Promise<number | null> => {
    const res = await fetch(
      `https://api.open-elevation.com/api/v1/lookup?locations=${lat},${lon}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: { elevation?: number }[] };
    const el = data.results?.[0]?.elevation;
    return el != null && Number.isFinite(el) ? el : null;
  };
  const tryOpenTopo = async (): Promise<number | null> => {
    const res = await fetch(
      `https://api.opentopodata.org/v1/aster30m?locations=${lat},${lon}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: { elevation?: number | null }[] };
    const el = data.results?.[0]?.elevation;
    return el != null && Number.isFinite(el) ? el : null;
  };

  const primary = await tryOpenElevation().catch(() => null);
  if (primary != null) return primary;
  const fallback = await tryOpenTopo().catch(() => null);
  if (fallback != null) return fallback;
  throw new Error('Höhe konnte nicht ermittelt werden');
}

async function fillElevationFor(lat: number, lon: number): Promise<number> {
  setAtlasStatus(`Höhe für ${lat.toFixed(4)}, ${lon.toFixed(4)} wird ermittelt…`);
  const alt = await fetchElevationMeters(lat, lon);
  locAlt.value = Math.round(alt).toString();
  persistLocation();
  return alt;
}

function setLocMarker(lat: number, lon: number, pan: boolean): void {
  if (!locMap) return;
  const ll: L.LatLngExpression = [lat, lon];
  if (!locMarker) {
    locMarker = L.circleMarker(ll, {
      radius: 8,
      color: '#7eb8d8',
      weight: 2,
      fillColor: '#2a6f97',
      fillOpacity: 0.95,
    }).addTo(locMap);
  } else {
    locMarker.setLatLng(ll);
  }
  if (pan) locMap.setView(ll, Math.max(locMap.getZoom(), 11));
}

function refreshLocMapSize(): void {
  if (!locMap) return;
  requestAnimationFrame(() => {
    locMap?.invalidateSize();
    const lat = Number(locLat.value);
    const lon = Number(locLon.value);
    if (Number.isFinite(lat) && Number.isFinite(lon)) setLocMarker(lat, lon, false);
  });
}

function initLocMap(): void {
  const el = byId('loc-map');
  locMap = L.map(el, {
    center: DEFAULT_MAP_CENTER,
    zoom: DEFAULT_MAP_ZOOM,
    scrollWheelZoom: true,
  });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(locMap);

  locMap.on('click', (event: L.LeafletMouseEvent) => {
    const { lat, lng } = event.latlng;
    applyLocationToForm(lat, lng, undefined, { clearAlt: true });
    void run(async () => {
      const alt = await fillElevationFor(lat, lng);
      setAtlasStatus(`Karte: ${lat.toFixed(4)}, ${lng.toFixed(4)}, ${Math.round(alt)} m — noch an Gerät senden`);
    });
  });

  const lat = Number(locLat.value);
  const lon = Number(locLon.value);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    setLocMarker(lat, lon, true);
  }
}

function syncMapFromInputs(): void {
  if (syncingFromMap) return;
  const lat = Number(locLat.value);
  const lon = Number(locLon.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  setLocMarker(lat, lon, true);
  persistLocation();
  void run(async () => {
    const alt = await fillElevationFor(lat, lon);
    setAtlasStatus(`Koordinaten: ${lat.toFixed(4)}, ${lon.toFixed(4)}, ${Math.round(alt)} m`);
  });
}

function readPcLocation(): Promise<{ lat: number; lon: number; alt?: number }> {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('Standort vom PC wird hier nicht unterstützt'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, altitude } = pos.coords;
        resolve({
          lat: latitude,
          lon: longitude,
          alt: altitude != null && Number.isFinite(altitude) ? altitude : undefined,
        });
      },
      (err) => {
        const hints: Record<number, string> = {
          1: 'Standortzugriff verweigert — bitte in Windows/Browser erlauben',
          2: 'Standort nicht verfügbar',
          3: 'Standort-Zeitüberschreitung',
        };
        reject(new Error(hints[err.code] ?? err.message));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60_000 },
    );
  });
}

function formatCoords(entry: CatalogEntry): string {
  if (entry.kind === 'solar') return 'Sonnensystem';
  return `RA ${entry.ra.toFixed(3)}° · Dec ${entry.dec.toFixed(3)}°`;
}

function renderCatalogList(): void {
  const q = catalogSearch.value.trim().toLowerCase();
  const items = CATALOG.filter((e) => !q || e.name.toLowerCase().includes(q) || e.id.includes(q));
  catalogList.innerHTML = '';
  for (const entry of items) {
    const li = document.createElement('li');
    li.role = 'option';
    li.classList.toggle('selected', selectedCatalog?.id === entry.id);
    li.innerHTML = `<span>${entry.name}</span><span class="coords">${formatCoords(entry)}</span>`;
    li.onclick = () => {
      selectedCatalog = entry;
      if (entry.kind === 'dso') {
        gotoRa.value = String(entry.ra);
        gotoDec.value = String(entry.dec);
      } else {
        gotoRa.value = '';
        gotoDec.value = '';
      }
      renderCatalogList();
    };
    catalogList.appendChild(li);
  }
}

loadLocationForm();
initLocMap();
renderCatalogList();
catalogSearch.oninput = () => renderCatalogList();
locLat.onchange = () => syncMapFromInputs();
locLon.onchange = () => syncMapFromInputs();

byId('loc-from-pc').onclick = () =>
  run(async () => {
    setAtlasStatus('Hole Standort vom PC…');
    const pc = await readPcLocation();
    let { lat, lon, alt } = pc;
    applyLocationToForm(lat, lon, alt, { clearAlt: alt == null });
    if (alt == null) alt = await fillElevationFor(lat, lon);
    if (dwarf.connected) {
      await dwarf.setLocation(lon, lat, alt);
      setAtlasStatus(`PC-Standort gesendet: ${lat.toFixed(4)}, ${lon.toFixed(4)}, ${Math.round(alt)} m`);
    } else {
      setAtlasStatus(`PC-Standort geladen: ${lat.toFixed(4)}, ${lon.toFixed(4)}, ${Math.round(alt)} m — noch an Gerät senden`);
    }
  });

byId('loc-save').onclick = () =>
  run(async () => {
    const { lat, lon, alt } = readLocation();
    persistLocation();
    await dwarf.setLocation(lon, lat, alt);
    setAtlasStatus(`Standort gesendet: ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
  });

byId('calib-start').onclick = () =>
  run(async () => {
    const { lat, lon } = readLocation();
    persistLocation();
    await dwarf.setLocation(lon, lat);
    await dwarf.startCalibration(lon, lat);
    setAtlasStatus('Kalibrierung gestartet…');
  });

byId('calib-stop').onclick = () =>
  run(async () => {
    await dwarf.stopCalibration();
    setAtlasStatus('Kalibrierung gestoppt');
  });

byId('goto-start').onclick = () =>
  run(async () => {
    const { lat, lon } = readLocation();
    persistLocation();
    if (selectedCatalog?.kind === 'solar') {
      await dwarf.gotoSolarSystem(selectedCatalog.solarIndex, lon, lat, selectedCatalog.name);
      setAtlasStatus(`GoTo ${selectedCatalog.name}…`);
      return;
    }
    const ra = Number(gotoRa.value);
    const dec = Number(gotoDec.value);
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) {
      throw new Error('Bitte Objekt wählen oder RA/Dec eingeben');
    }
    const name = selectedCatalog?.kind === 'dso' ? selectedCatalog.name : 'Manuell';
    await dwarf.gotoDSO(ra, dec, name);
    setAtlasStatus(`GoTo ${name}…`);
  });

byId('goto-stop').onclick = () =>
  run(async () => {
    await dwarf.stopGoto();
    setAtlasStatus('GoTo gestoppt');
  });

byId('stack-start').onclick = () =>
  run(async () => {
    const irIndex = Number(filter.value);
    await dwarf.startLiveStacking(Number.isFinite(irIndex) ? irIndex : -1);
    setAtlasStatus(`Live-Stacking gestartet (Filter ${filter.value})`);
  });

byId('stack-stop').onclick = () =>
  run(async () => {
    await dwarf.stopLiveStacking();
    setAtlasStatus('Live-Stacking gestoppt');
  });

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
window.addEventListener('blur', () => {
  stopMoveUi();
  void stopFocusHold();
});

if (isTauri()) {
  void getCurrentWindow().onCloseRequested(async () => {
    stopMoveUi();
    await stopFocusHold();
    await stopLive().catch(() => {});
    dwarf.stopMove().catch(() => {});
    dwarf.disconnect();
  });
}
