import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  TYPE_LABELS,
  entryMeta,
  filterCatalog,
  loadFavorites,
  loadTargetFilters,
  nearestBrightStar,
  nearestCatalogDso,
  primaryAlias,
  saveFavorites,
  saveTargetFilters,
  sizedDsos,
  type BrightStar,
  type CatalogEntry,
  type CatalogTab,
  type TargetFilters,
  type TypeFilter,
} from './atlas-catalog';
import brightStarsData from './bright-stars.json';
import {
  applySkyTargetLabel,
  cancelSimbadLookup,
  centerSkyOn,
  clearSkyTarget,
  DWARF3_FOV,
  ensureSkyMap,
  fovLabel,
  getFovLens,
  isSkyMapReady,
  isViewfinderVisible,
  refreshSkyMapSize,
  setFovLens,
  setSizedSkyObjects,
  setSkyCenterListener,
  setViewfinderVisible,
  catalogCreditText,
  isSkyMapOfflineMode,
  skyCreditText,
  type FovLens,
  type SkyCenterEvent,
} from './atlas-sky';
import {
  downloadAladinOfflinePack,
  hasAladinOfflinePack,
  setOfflineSkyData,
} from './atlas-sky-offline';
import {
  applyBrandTheme,
  loadBrandTheme,
  readLogoFile,
  resetBrandTheme,
  saveBrandTheme,
  type BrandTheme,
} from './brand-theme';
import catalogData from './catalog.json';
import {
  initObsCapture,
  loadObsEnabled,
  obsUrls,
  setObsCaptureEnabled,
} from './obs-overlay';
import { formatThrownDeviceError } from './dwarf-errors';
import {
  COUNT_DEFAULT,
  COUNT_MAX,
  COUNT_MIN,
  DEFAULT_GAIN_STEP,
  estimateCaptureSeconds,
  exposuresFor,
  formatEstimatedTime,
  GAINS,
  TELE_DEFAULT_EXP_STEP,
  TELE_EXPOSURES,
  WIDE_DEFAULT_EXP_STEP,
  WIDE_DEFAULT_GAIN_STEP,
  WIDE_EXPOSURES,
} from './camera-params';
import {
  DIAG_CMD_FLAGS,
  DIAG_FLAG_LABELS,
  type DiagCmdFlag,
  type DiagLivePrefs,
  loadDiagLivePrefs,
  saveDiagLivePrefs,
} from './diag-live';
import { DwarfService } from './dwarf';
import {
  applyTheme,
  getLang,
  initUiPrefs,
  setLang,
  t,
  te,
  tef,
  type Lang,
  type Theme,
} from './i18n';
import {
  fetchStackThumbnail,
  hevcSupportHint,
  HevcLivePlayer,
  startProxy,
  describeStream,
  restartStream,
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

const CATALOG = catalogData as CatalogEntry[];
const BRIGHT_STARS = brightStarsData as BrightStar[];
setSizedSkyObjects(
  sizedDsos(CATALOG).map((e) => ({
    ra: e.ra,
    dec: e.dec,
    majAxArcmin: e.majAxArcmin,
    minAxArcmin: e.minAxArcmin,
    paDeg: e.paDeg,
  })),
);
setOfflineSkyData(
  BRIGHT_STARS.map((s) => ({ ra: s.ra, dec: s.dec, mag: s.mag, name: s.name })),
  sizedDsos(CATALOG).map((e) => ({
    ra: e.ra,
    dec: e.dec,
    name: e.name,
    majAxArcmin: e.majAxArcmin,
    minAxArcmin: e.minAxArcmin,
    paDeg: e.paDeg,
  })),
);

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
const liveCli = byId('live-cli');

let liveOn = false;
let proxyPort: number | null = null;
let stackTimer: number | undefined;
let stackObjectUrl: string | null = null;
let lastCliKey = '';

type CliLevel = 'info' | 'ok' | 'error' | 'warn';

function appendCliLine(container: HTMLElement, stamp: string, text: string, level: CliLevel): void {
  const line = document.createElement('p');
  line.className = `cli-line is-${level}`;
  const time = document.createElement('span');
  time.className = 'cli-time';
  time.textContent = stamp;
  line.append(time, document.createTextNode(text));
  container.appendChild(line);
  while (container.children.length > 200) container.firstElementChild?.remove();
  container.scrollTop = container.scrollHeight;
}

function clearCliPanels(): void {
  settingsCli.innerHTML = '';
  liveCli.innerHTML = '';
  lastCliKey = '';
  if (isTauri()) void invoke('ai_bridge_clear_log').catch(() => {});
}

function cliLog(text: string, level: CliLevel = 'info'): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const key = `${level}:${trimmed}`;
  if (key === lastCliKey) return;
  lastCliKey = key;

  const stamp = new Date().toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  appendCliLine(settingsCli, stamp, trimmed, level);
  appendCliLine(liveCli, stamp, trimmed, level);
  if (isTauri()) {
    void invoke('ai_bridge_log', { level, text: trimmed, t: stamp }).catch(() => {});
  }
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

/** Live-Start entfällt (passiert beim Verbinden) — nur Stop sichtbar, wenn Live läuft. */
function syncLiveToggleButton(): void {
  liveToggle.textContent = t('live.stop');
  liveToggle.classList.toggle('hidden', !liveOn);
  liveToggle.toggleAttribute('hidden', !liveOn);
}

let lastCalibrated = false;
let lastCalibrationLabel: string | null = null;
let lastLoggedDeviceAlert = '';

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
    const alertKey = `${status.deviceAlert.level}:${status.deviceAlert.text}`;
    if (alertKey !== lastLoggedDeviceAlert) {
      lastLoggedDeviceAlert = alertKey;
      cliLog(
        status.deviceAlert.text,
        status.deviceAlert.level === 'ok' ? 'ok' : status.deviceAlert.level,
      );
    }
  }
  // Kalibrierung belegt die Tele-Kamera → Live fällt aus.
  // Nach Erfolg ODER Fehlschlag wieder zum Livebild.
  if (status.calibrated && !lastCalibrated) {
    void restoreLiveAfterAstro('erfolgreicher Kalibrierung');
  }
  if (
    status.calibrationLabel === 'Kalibrierung: fehlgeschlagen' &&
    lastCalibrationLabel !== status.calibrationLabel
  ) {
    void restoreLiveAfterAstro('fehlgeschlagener Kalibrierung');
  }
  lastCalibrated = status.calibrated;
  lastCalibrationLabel = status.calibrationLabel;
  if (isTauri()) {
    void invoke('ai_bridge_update', {
      connected: status.connected,
      host: dwarf.currentHost,
      battery: status.battery,
      temperature: status.temperature,
      live: liveOn,
      statusText: text,
    }).catch(() => {});
  }
});

syncConnectButtons(false);

function logLiveStatus(cam: 'T' | 'W', text: string): void {
  const lower = text.toLowerCase();
  if (text === 'Live' || text.startsWith('Live (') || lower.includes('live (software)')) {
    cliLog(`${cam}: ${text}`, 'ok');
    return;
  }
  if (
    lower.includes('fail') ||
    lower.includes('fehl') ||
    lower.includes('error') ||
    lower.includes('kein') ||
    lower.includes('no image') ||
    lower.includes('timeout') ||
    lower.includes('getrennt') ||
    lower.includes('disconnect') ||
    lower.includes('dekodier') ||
    lower.includes('decode')
  ) {
    cliLog(`${cam}: ${text}`, 'error');
    return;
  }
  if (
    lower.includes('warte') ||
    lower.includes('wait') ||
    lower.includes('software') ||
    lower.includes('verbinde') ||
    lower.includes('connect')
  ) {
    cliLog(`${cam}: ${text}`, 'warn');
  }
}

let teleLiveLabel = '';
let wideLiveLabel = '';

function syncLiveStatusLine(): void {
  if (teleLiveLabel) liveStatus.textContent = `T: ${teleLiveLabel}`;
  else if (wideLiveLabel) liveStatus.textContent = `W: ${wideLiveLabel}`;
  else liveStatus.textContent = t('live.none');
}

async function boostLiveIfStillDark(cam: 'tele' | 'wide', meanY: number): Promise<void> {
  if (!liveOn || livePreviewBoosted) return;
  livePreviewBoosted = true;
  cliLog(tef('live.previewBoost', { cam, mean: meanY.toFixed(1) }), 'warn');
  try {
    await applyInAppLivePreview('boost');
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    cliLog(tef('live.previewFail', { msg: text }), 'warn');
  }
}

async function logStream(camera: 'tele' | 'wide'): Promise<void> {
  try {
    cliLog(await describeStream(camera), 'info');
  } catch (error) {
    cliLog(error instanceof Error ? error.message : String(error), 'warn');
  }
}

let liveRestoreBusy = false;

/** Nach Kalibrierung (ok/fail): zum Live-Tab und Kamerabild wiederherstellen. */
async function restoreLiveAfterAstro(reason: string): Promise<void> {
  if (liveRestoreBusy) return;
  liveRestoreBusy = true;
  // Immer zurück zur Kamera-Ansicht (Atlas → Live).
  showTab('live');
  cliLog(`Zurück zum Livebild nach ${reason}…`, 'info');
  try {
    if (!dwarf.connected) return;
    if (!liveOn || !proxyPort) {
      await startLive();
      cliLog(`Live nach ${reason} gestartet`, 'ok');
      return;
    }
    await dwarf.goLive();
    cliLog(await dwarf.rearmStreams('both'), 'info');
    await sleep(RTSP_WARMUP_MS);
    await restartStream('wide');
    await sleep(400);
    await restartStream('tele');
    await sleep(800);
    await dwarf.kickTeleRtsp(previewExpIndex('tele', '0.5'), 120, { alreadyPrimed: true });
    cliLog(`Live nach ${reason} neu gestartet`, 'ok');
  } catch (error) {
    cliLog(
      `Live nach ${reason} nicht wiederhergestellt: ${
        error instanceof Error ? error.message : String(error)
      }`,
      'warn',
    );
  } finally {
    liveRestoreBusy = false;
  }
}

const telePlayer = new HevcLivePlayer(
  byId<HTMLVideoElement>('video-tele'),
  (text) => {
    teleLiveLabel = text;
    syncLiveStatusLine();
    logLiveStatus('T', text);
  },
  {
    onDarkFrame: (meanY) => {
      void boostLiveIfStillDark('tele', meanY);
    },
    onSilentRoute: async () => {
      await logStream('tele');
      cliLog(te('live.rearmTele'), 'warn');
      cliLog(await dwarf.rearmStreams('tele'), 'info');
      await sleep(RTSP_WARMUP_MS);
      await restartStream('tele');
      await sleep(800);
      try {
        await dwarf.kickTeleRtsp(previewExpIndex('tele', '0.5'), 120);
      } catch {
        // best-effort
      }
      window.setTimeout(() => {
        if (liveOn) void logStream('tele');
      }, 8000);
    },
  },
);
const widePlayer = new HevcLivePlayer(
  byId<HTMLVideoElement>('video-wide'),
  (text) => {
    wideLiveLabel = text;
    syncLiveStatusLine();
    logLiveStatus('W', text);
  },
  {
    onDarkFrame: (meanY) => {
      void boostLiveIfStillDark('wide', meanY);
    },
  },
);

async function run(action: () => Promise<void>): Promise<void> {
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    const text = formatThrownDeviceError(error);
    message.textContent = text;
    cliLog(text, 'error');
    // Atlas-Leiste: deviceAlert setzen, sonst überschreibt renderAtlasStatus
    // gleich wieder z. B. „Standort übernommen“ und der Fehler verschwindet.
    dwarf.reportError(text);
    const transferStatusEl = document.getElementById('transfer-status');
    if (transferStatusEl && !byId('view-transfer').hasAttribute('hidden')) {
      transferStatusEl.textContent = text;
    }
  }
}

/** Einmaliger Boost, wenn First-Frame noch zu dunkel ist. */
let livePreviewBoosted = false;

function previewExpIndex(target: 'tele' | 'wide', label: string): number {
  const table = target === 'tele' ? TELE_EXPOSURES : WIDE_EXPOSURES;
  const idx = table.findIndex((e) => e.label === label);
  return idx >= 0 ? table[idx]!.value : table[0]!.value;
}

function previewExpStep(target: 'tele' | 'wide', label: string): number {
  const table = target === 'tele' ? TELE_EXPOSURES : WIDE_EXPOSURES;
  const idx = table.findIndex((e) => e.label === label);
  return Math.max(0, idx);
}

/** Live-Vorschau in der App: V3-Belichtung setzen + UI angleichen. */
async function applyInAppLivePreview(level: 'normal' | 'boost' = 'normal'): Promise<void> {
  if (dwarf.diagPrefs.watchOnly) {
    cliLog('diag: watch-only — skip live preview exposure/mode', 'warn');
    return;
  }
  const teleLabel = level === 'boost' ? '2' : '0.5';
  const wideLabel = level === 'boost' ? '1' : '1/15';
  const teleGain = 120;
  const wideGain = 80;
  const teleExpFinal = previewExpIndex('tele', teleLabel);
  // Tele vor Proxy auf Wake-Wert (nicht Ziel): nach T-Connect einmal auf Final = echter Sprung.
  const teleExpPrime =
    teleExpFinal >= 42 ? teleExpFinal - 42 : Math.min(150, teleExpFinal + 42);
  const wideExp = previewExpIndex('wide', wideLabel);
  await dwarf.applyLivePreviewExposure({
    teleExpIndex: teleExpPrime,
    wideExpIndex: wideExp,
    teleGain,
    wideGain,
    // Mode/Tech schon in ensureLiveCameras — nicht nochmal umschalten.
    switchMode: false,
  });
  camState.tele.auto = false;
  camState.tele.expStep = previewExpStep('tele', teleLabel);
  camState.tele.gainStep = Math.max(0, GAINS.findIndex((g) => g.label === String(teleGain)));
  camState.wide.auto = false;
  camState.wide.expStep = previewExpStep('wide', wideLabel);
  camState.wide.gainStep = Math.max(0, GAINS.findIndex((g) => g.label === String(wideGain)));
  syncCamControlsFromState();
  cliLog(
    tef('live.previewApplied', {
      level,
      tele: teleLabel,
      wide: wideLabel,
      tg: teleGain,
      wg: wideGain,
    }),
    'ok',
  );
}

async function startLive(): Promise<void> {
  if (!isTauri()) throw new Error('Livebild nur in der Desktop-App');
  const host = dwarf.currentHost;
  if (!host) throw new Error('Nicht verbunden');

  const hevcHint = hevcSupportHint();
  cliLog(tef('cli.liveHevc', { hint: hevcHint }), 'warn');
  if (dwarf.diagPrefs.watchOnly) {
    cliLog(
      'diag: watch-only ON — no camera/mode/exposure commands (phone LIVE may be required for tele RTSP)',
      'warn',
    );
  }

  livePreviewBoosted = false;
  // Ein Durchlauf: Mode/Tech/Open → Belichtung (ohne erneuten Mode-Switch) → Proxy.
  // Kein zweites OPEN_CAMERA/rearm direkt danach (Log: Doppelbefehle + 454 trotz code=0).
  await dwarf.ensureLiveCameras();
  try {
    await applyInAppLivePreview('normal');
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    cliLog(tef('live.previewFail', { msg: text }), 'warn');
  }
  await sleep(RTSP_WARMUP_MS);

  liveStatus.textContent = te('live.warmup');
  cliLog(tef('cli.liveProxy', { host }), 'info');
  proxyPort = await startProxy(host);
  cliLog(tef('cli.liveWarm', { port: proxyPort }), 'info');
  await sleep(RTSP_WARMUP_MS);
  liveOn = true;
  syncLiveToggleButton();
  startStackPolling();
  if (isTauri()) {
    void invoke('ai_bridge_update', {
      connected: dwarf.connected,
      host: dwarf.currentHost,
      battery: null,
      temperature: null,
      live: true,
      statusText: byId('status').textContent ?? '',
    }).catch(() => {});
  }
  cliLog(te('cli.liveConnect'), 'info');
  // W zuerst (meist sofort da), dann T.
  void widePlayer.play(proxyPort, 'wide').catch((e) => {
    const text = e instanceof Error ? e.message : String(e);
    cliLog(`W: ${text}`, 'error');
  });
  await sleep(600);
  void telePlayer.play(proxyPort, 'tele').catch((e) => {
    const text = e instanceof Error ? e.message : String(e);
    message.textContent = text;
    cliLog(`T: ${text}`, 'error');
  });
  // Einmaliger Settle auf Ziel-Belichtung, während T schon am Proxy hängt (Log 18:39: 69→Live).
  void (async () => {
    await sleep(800);
    if (!liveOn) return;
    try {
      const exp = previewExpIndex('tele', '0.5');
      await dwarf.kickTeleRtsp(exp, 120, { alreadyPrimed: true });
    } catch (error) {
      cliLog(
        tef('live.previewFail', {
          msg: error instanceof Error ? error.message : String(error),
        }),
        'warn',
      );
    }
  })();
  await refreshStack();
}

async function stopLive(): Promise<void> {
  liveOn = false;
  syncLiveToggleButton();
  stopStackPolling();
  telePlayer.stop();
  widePlayer.stop();
  teleLiveLabel = '';
  wideLiveLabel = '';
  syncLiveStatusLine();
  if (isTauri()) {
    void invoke('ai_bridge_update', {
      connected: dwarf.connected,
      host: dwarf.currentHost,
      battery: null,
      temperature: null,
      live: false,
      statusText: byId('status').textContent ?? '',
    }).catch(() => {});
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
    cliLog(tef('cli.connecting', { host }), 'info');
    try {
      await dwarf.connect(host);
      localStorage.setItem('host', host);
      cliLog(tef('cli.connected', { host }), 'ok');
      // Live startet automatisch; per „Live stoppen“ wieder aus.
      if (!liveOn) {
        cliLog(te('cli.autoLive'), 'info');
        await startLive();
      }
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
    cliLog(te('cli.disconnected'), 'warn');
  });

function onCliClear(): void {
  clearCliPanels();
  cliLog(te('cli.cleared'), 'info');
}

function cliPanelPlainText(container: HTMLElement): string {
  return Array.from(container.querySelectorAll('.cli-line'))
    .map((el) => el.textContent?.trim() ?? '')
    .filter(Boolean)
    .join('\n');
}

async function onCliCopy(): Promise<void> {
  const text = cliPanelPlainText(liveCli) || cliPanelPlainText(settingsCli);
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    cliLog(te('cli.copied'), 'ok');
  } catch {
    cliLog(te('cli.copyFail'), 'error');
  }
}

byId('cli-clear').onclick = () => onCliClear();
byId('cli-clear-live').onclick = () => onCliClear();
byId('cli-copy').onclick = () => void onCliCopy();
byId('cli-copy-live').onclick = () => void onCliCopy();

cliLog(te('cli.ready'), 'info');
if (isTauri()) {
  void invoke<number>('ai_bridge_port')
    .then((port) => {
      const hint = byId('ai-port-hint');
      hint.textContent = `AI :${port}`;
      hint.title = `http://127.0.0.1:${port}/status`;
      cliLog(tef('cli.aiBridge', { port }), 'info');
    })
    .catch(() => {});
}

const uiTheme = byId<HTMLSelectElement>('ui-theme');
const uiLang = byId<HTMLSelectElement>('ui-lang');
const prefs = initUiPrefs();
uiTheme.value = prefs.theme;
{
  const brand = loadBrandTheme();
  applyBrandTheme(brand);
  const accent = byId<HTMLInputElement>('brand-accent');
  const bg = byId<HTMLInputElement>('brand-bg');
  const panel = byId<HTMLInputElement>('brand-panel');
  const text = byId<HTMLInputElement>('brand-text');
  accent.value = brand.accent;
  bg.value = brand.bg;
  panel.value = brand.panel;
  text.value = brand.text;
  byId('brand-apply').onclick = () =>
    run(async () => {
      const next: BrandTheme = {
        accent: accent.value,
        bg: bg.value,
        panel: panel.value,
        text: text.value,
        logoDataUrl: loadBrandTheme().logoDataUrl,
      };
      saveBrandTheme(next);
      applyBrandTheme(next);
      cliLog(t('settings.brand.apply'), 'ok');
    });
  byId('brand-reset').onclick = () =>
    run(async () => {
      const next = resetBrandTheme();
      accent.value = next.accent;
      bg.value = next.bg;
      panel.value = next.panel;
      text.value = next.text;
      byId<HTMLInputElement>('brand-logo').value = '';
      applyTheme(uiTheme.value as Theme);
      cliLog(t('settings.brand.reset'), 'ok');
    });
  byId<HTMLInputElement>('brand-logo').onchange = () =>
    run(async () => {
      const input = byId<HTMLInputElement>('brand-logo');
      const file = input.files?.[0];
      if (!file) return;
      const dataUrl = await readLogoFile(file);
      const next = { ...loadBrandTheme(), logoDataUrl: dataUrl };
      saveBrandTheme(next);
      applyBrandTheme(next);
      cliLog(t('settings.brand.logo'), 'ok');
    });
}

{
  const KEY = 'dwarf.settingsSections';
  let saved: Record<string, boolean> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, boolean>;
  } catch {
    saved = {};
  }
  for (const el of document.querySelectorAll<HTMLDetailsElement>('details.settings-block[data-settings-section]')) {
    const id = el.dataset['settingsSection'];
    if (!id) continue;
    if (Object.prototype.hasOwnProperty.call(saved, id)) {
      el.open = Boolean(saved[id]);
    }
    el.addEventListener('toggle', () => {
      saved[id] = el.open;
      try {
        localStorage.setItem(KEY, JSON.stringify(saved));
      } catch {
        /* ignore */
      }
    });
  }
}

{
  const urls = obsUrls();
  byId<HTMLInputElement>('obs-url-live').value = urls.live;
  byId<HTMLInputElement>('obs-url-atlas').value = urls.atlas;
  const obsEn = byId<HTMLInputElement>('obs-enabled');
  obsEn.checked = loadObsEnabled();
  initObsCapture();
  obsEn.onchange = () =>
    run(async () => {
      await setObsCaptureEnabled(obsEn.checked);
      cliLog(
        obsEn.checked ? `${t('settings.obs.enable')}: ${urls.index}` : t('settings.obs.enable'),
        obsEn.checked ? 'ok' : 'warn',
      );
    });
  byId('obs-copy-live').onclick = () =>
    run(async () => {
      await navigator.clipboard.writeText(urls.live);
      cliLog(urls.live, 'ok');
    });
  byId('obs-copy-atlas').onclick = () =>
    run(async () => {
      await navigator.clipboard.writeText(urls.atlas);
      cliLog(urls.atlas, 'ok');
    });
}
uiLang.value = prefs.lang;

dwarf.setCommandLog((line) => cliLog(line, 'info'));

const diagWatchOnly = byId<HTMLInputElement>('diag-watch-only');
const diagFlagsWrap = byId('diag-flags');
const diagFlagList = byId('diag-flag-list');
let diagPrefs: DiagLivePrefs = loadDiagLivePrefs();
dwarf.setDiagPrefs(diagPrefs);

function persistDiagPrefs(): void {
  saveDiagLivePrefs(diagPrefs);
  dwarf.setDiagPrefs(diagPrefs);
  cliLog(
    diagPrefs.watchOnly
      ? 'diag: watch-only ON (camera commands gated)'
      : 'diag: watch-only OFF (normal camera commands)',
    'warn',
  );
}

function syncDiagFlagsUi(): void {
  diagWatchOnly.checked = diagPrefs.watchOnly;
  diagFlagsWrap.classList.toggle('hidden', !diagPrefs.watchOnly);
  diagFlagsWrap.hidden = !diagPrefs.watchOnly;
  diagFlagList.innerHTML = '';
  if (!diagPrefs.watchOnly) return;
  for (const flag of DIAG_CMD_FLAGS) {
    const row = document.createElement('div');
    row.className = 'diag-flag-row';
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!diagPrefs.flags[flag];
    cb.onchange = () => {
      diagPrefs.flags[flag] = cb.checked;
      persistDiagPrefs();
    };
    label.append(cb, document.createTextNode(` ${DIAG_FLAG_LABELS[flag]}`));
    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.textContent = t('settings.diag.sendNow');
    sendBtn.onclick = () =>
      run(async () => {
        if (!dwarf.connected) throw new Error('Nicht verbunden');
        cliLog(`diag probe: ${DIAG_FLAG_LABELS[flag]}…`, 'warn');
        cliLog(await dwarf.runDiagProbe(flag as DiagCmdFlag), 'info');
        await logStream('tele');
      });
    row.append(label, sendBtn);
    diagFlagList.append(row);
  }
}

diagWatchOnly.onchange = () => {
  diagPrefs.watchOnly = diagWatchOnly.checked;
  if (diagPrefs.watchOnly) {
    // Frischer Watch-Only-Start: alle Flags aus, User schaltet gezielt zu.
    for (const flag of DIAG_CMD_FLAGS) diagPrefs.flags[flag] = false;
  } else {
    for (const flag of DIAG_CMD_FLAGS) diagPrefs.flags[flag] = true;
  }
  persistDiagPrefs();
  syncDiagFlagsUi();
};
syncDiagFlagsUi();

type UpdateStatusDto = {
  appVersion: string;
  ahead: number;
  hasPrevious: boolean;
  lastCheckUnix: number | null;
  tools: { ok: boolean; missing: string[] };
  headShort: string | null;
  remoteShort: string | null;
};

type UpdateCheckDto = {
  ahead: number;
  headShort: string;
  remoteShort: string;
  log: string[];
  tools: { ok: boolean; missing: string[] };
};

type UpdateApplyDto = {
  version: string;
  log: string[];
  currentExe: string;
};

const updateDot = byId('update-dot');
const updateStatusLabel = byId('update-status-label');
const updateVersionLine = byId('update-version-line');
const updateCheckLine = byId('update-check-line');
const updateToolsLine = byId('update-tools-line');
const updateLog = byId('update-log');
const updateCheckBtn = byId<HTMLButtonElement>('update-check-btn');
const updateApplyBtn = byId<HTMLButtonElement>('update-apply-btn');
const updateRollbackBtn = byId<HTMLButtonElement>('update-rollback-btn');
const updateAutoCheck = byId<HTMLInputElement>('update-auto-check');

const UPDATE_AUTO_KEY = 'dwarf-update-auto-check';
const UPDATE_AUTO_MS = 5 * 60 * 1000;
let updateBusy = false;
let updateAutoTimer: number | null = null;
let updateBusyTimer: number | null = null;
let updateBusyStarted = 0;
let updateProgressUnlisten: UnlistenFn | null = null;

function formatUpdateElapsed(ms: number): string {
  const sec = Math.floor(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')} Min` : `${s}s`;
}

function setUpdateBusyUi(on: boolean, label?: string): void {
  updateBusy = on;
  updateLog.classList.toggle('is-busy', on);
  updateCheckBtn.disabled = on;
  updateApplyBtn.disabled = on || updateApplyBtn.disabled;
  updateRollbackBtn.disabled = on || updateRollbackBtn.disabled;
  if (updateBusyTimer != null) {
    window.clearInterval(updateBusyTimer);
    updateBusyTimer = null;
  }
  if (!on) {
    updateDot.classList.remove('is-busy');
    return;
  }
  updateBusyStarted = Date.now();
  updateDot.className = 'update-dot is-busy';
  const tick = () => {
    const elapsed = formatUpdateElapsed(Date.now() - updateBusyStarted);
    updateStatusLabel.textContent = label?.trim()
      ? `${label} · ${elapsed}`
      : tef('settings.updates.working', { elapsed });
  };
  tick();
  updateBusyTimer = window.setInterval(tick, 1000);
}

async function bindUpdateProgress(): Promise<void> {
  if (!isTauri() || updateProgressUnlisten) return;
  updateProgressUnlisten = await listen<string>('update-progress', (ev) => {
    const line = typeof ev.payload === 'string' ? ev.payload : String(ev.payload);
    if (!line.trim()) return;
    appendUpdateLog([line]);
    // Kurzstatus: Phasen (①…) oder letzte sinnvolle Zeile
    const short =
      line.length > 72 ? `${line.slice(0, 70)}…` : line;
    if (updateBusy) {
      const elapsed = formatUpdateElapsed(Date.now() - updateBusyStarted);
      updateStatusLabel.textContent = `${short} · ${elapsed}`;
    }
  });
}

function loadUpdateAutoPref(): boolean {
  try {
    const raw = localStorage.getItem(UPDATE_AUTO_KEY);
    if (raw == null) return true;
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

function saveUpdateAutoPref(on: boolean): void {
  try {
    localStorage.setItem(UPDATE_AUTO_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function appendUpdateLog(lines: string[]): void {
  const prev = updateLog.textContent?.trim() ? `${updateLog.textContent.trim()}\n` : '';
  updateLog.textContent = prev + lines.join('\n');
  updateLog.scrollTop = updateLog.scrollHeight;
}

function formatLastCheck(unix: number | null): string {
  if (unix == null || unix <= 0) return '';
  const d = new Date(unix * 1000);
  return d.toLocaleString();
}

function paintUpdateStatus(st: UpdateStatusDto, aheadOverride?: number): void {
  const ahead = aheadOverride ?? st.ahead;
  updateVersionLine.textContent = `Version ${st.appVersion}`;
  const checked = formatLastCheck(st.lastCheckUnix);
  updateCheckLine.textContent = checked ? `Zuletzt geprüft: ${checked}` : '';
  if (!st.tools.ok) {
    updateToolsLine.textContent = `Fehlt: ${st.tools.missing.join(', ')}`;
    if (!updateBusy) updateDot.className = 'update-dot is-err';
  } else {
    updateToolsLine.textContent = 'Werkzeuge: git, node, npm, rust ok';
  }
  if (updateBusy) {
    updateApplyBtn.disabled = true;
    updateRollbackBtn.disabled = true;
    updateCheckBtn.disabled = true;
    return;
  }
  if (ahead > 0) {
    updateStatusLabel.textContent = tef('settings.updates.available', { n: ahead });
    updateDot.className = 'update-dot is-pending';
    updateApplyBtn.disabled = !st.tools.ok;
  } else {
    updateStatusLabel.textContent = t('settings.updates.current');
    if (st.tools.ok) updateDot.className = 'update-dot is-ok';
    updateApplyBtn.disabled = true;
  }
  updateRollbackBtn.disabled = !st.hasPrevious;
}

async function refreshUpdateStatus(): Promise<UpdateStatusDto | null> {
  if (!isTauri()) {
    updateStatusLabel.textContent = 'Nur in der Desktop-App';
    updateDot.className = 'update-dot';
    updateCheckBtn.disabled = true;
    updateApplyBtn.disabled = true;
    updateRollbackBtn.disabled = true;
    updateAutoCheck.disabled = true;
    return null;
  }
  try {
    const st = await invoke<UpdateStatusDto>('update_status');
    paintUpdateStatus(st);
    return st;
  } catch (e) {
    updateStatusLabel.textContent = e instanceof Error ? e.message : String(e);
    updateDot.className = 'update-dot is-err';
    return null;
  }
}

async function runUpdateApply(): Promise<void> {
  await bindUpdateProgress();
  setUpdateBusyUi(true, t('settings.updates.applying'));
  appendUpdateLog(['———', t('settings.updates.applying')]);
  try {
    const res = await invoke<UpdateApplyDto>('update_apply');
    appendUpdateLog([`Neue Version ${res.version} — installiert, starte neu …`]);
    await invoke('update_relaunch_current');
  } catch (e) {
    appendUpdateLog([e instanceof Error ? e.message : String(e)]);
    throw e;
  } finally {
    setUpdateBusyUi(false);
    await refreshUpdateStatus();
  }
}

async function runUpdateCheck(opts: { silent: boolean }): Promise<void> {
  if (!isTauri() || updateBusy) return;
  setUpdateBusyUi(true, t('settings.updates.checking'));
  if (!opts.silent) appendUpdateLog([t('settings.updates.checking')]);
  else appendUpdateLog([t('settings.updates.autoCheck')]);
  try {
    const res = await invoke<UpdateCheckDto>('update_check');
    if (!opts.silent || res.ahead > 0) appendUpdateLog(res.log);
    else appendUpdateLog([`Auto-Check: aktuell (${res.headShort})`]);
    setUpdateBusyUi(false);
    const st = await refreshUpdateStatus();
    if (st) paintUpdateStatus(st, res.ahead);
    // Jedes verfügbare Update sofort installieren (nicht nur anzeigen)
    if (res.ahead > 0 && !updateBusy) {
      appendUpdateLog([t('settings.updates.autoApply')]);
      await runUpdateApply();
    }
  } catch (e) {
    appendUpdateLog([e instanceof Error ? e.message : String(e)]);
    setUpdateBusyUi(false);
    if (!opts.silent) throw e;
  } finally {
    if (updateBusy) setUpdateBusyUi(false);
    await refreshUpdateStatus();
  }
}

function stopUpdateAutoTimer(): void {
  if (updateAutoTimer != null) {
    window.clearInterval(updateAutoTimer);
    updateAutoTimer = null;
  }
}

function startUpdateAutoTimer(): void {
  stopUpdateAutoTimer();
  if (!isTauri() || !updateAutoCheck.checked) return;
  updateAutoTimer = window.setInterval(() => {
    void runUpdateCheck({ silent: true });
  }, UPDATE_AUTO_MS);
}

updateAutoCheck.checked = loadUpdateAutoPref();
updateAutoCheck.onchange = () => {
  saveUpdateAutoPref(updateAutoCheck.checked);
  startUpdateAutoTimer();
};

updateCheckBtn.onclick = () =>
  run(async () => {
    await runUpdateCheck({ silent: false });
  });

updateApplyBtn.onclick = () =>
  run(async () => {
    if (updateBusy) return;
    await runUpdateApply();
  });

updateRollbackBtn.onclick = () =>
  run(async () => {
    if (updateBusy) return;
    setUpdateBusyUi(true, t('settings.updates.rollbacking'));
    appendUpdateLog([t('settings.updates.rollbacking')]);
    try {
      const res = await invoke<UpdateApplyDto>('update_rollback');
      appendUpdateLog(res.log);
      appendUpdateLog(['Starte vorherige Version …']);
      await invoke('update_relaunch_current');
    } catch (e) {
      appendUpdateLog([e instanceof Error ? e.message : String(e)]);
      throw e;
    } finally {
      setUpdateBusyUi(false);
      await refreshUpdateStatus();
    }
  });

void bindUpdateProgress();
void refreshUpdateStatus().then(() => {
  startUpdateAutoTimer();
  // Erster Auto-Check nach kurzer Pause (nicht sofort mit Start kollidieren)
  if (isTauri() && updateAutoCheck.checked) {
    window.setTimeout(() => void runUpdateCheck({ silent: true }), 15_000);
  }
});

uiTheme.onchange = () => {
  applyTheme(uiTheme.value as Theme);
  cliLog(tef('cli.theme', { theme: uiTheme.value }), 'info');
};

uiLang.onchange = () => {
  setLang(uiLang.value as Lang);
  syncLiveToggleButton();
  if (!liveOn) liveStatus.textContent = t('live.none');
  if (!dwarf.connected) byId('status').textContent = t('status.disconnected');
  syncCamLabels();
  syncShutterUi();
  syncDiagFlagsUi();
  cliLog(tef('cli.lang', { lang: uiLang.value }), 'ok');
};

window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (uiTheme.value === 'system') applyTheme('system');
});

const photoBtn = byId<HTMLButtonElement>('photo');
const shutterHint = byId('shutter-hint');

function syncShutterUi(): void {
  const capturing = dwarf.isCapturing;
  const count = camState[camTarget].count;
  photoBtn.classList.toggle('is-capturing', capturing);
  if (capturing) shutterHint.textContent = t('photo.stackStop');
  else if (count <= 1) shutterHint.textContent = t('photo.hint');
  else shutterHint.textContent = t('photo.stackStart');
}

photoBtn.onclick = () =>
  run(async () => {
    const irIndex = Number(filter.value);
    const result = await dwarf.shutter(camTarget, irIndex);
    syncShutterUi();
    if (result === 'photo') {
      cliLog(tef('cli.shutterPhoto', { cam: camTarget === 'tele' ? 'T' : 'W' }), 'ok');
    } else if (result === 'stack-start') {
      cliLog(tef('cli.shutterStackStart', { count: camState[camTarget].count }), 'ok');
    } else {
      cliLog(te('cli.shutterStackStop'), 'warn');
    }
  });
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
    void syncSkyMapPanel();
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

interface CamUiState {
  auto: boolean;
  expStep: number;
  gainStep: number;
  count: number;
}

const camState: Record<CamTarget, CamUiState> = {
  tele: {
    auto: true,
    expStep: Math.max(0, TELE_DEFAULT_EXP_STEP),
    gainStep: Math.max(0, DEFAULT_GAIN_STEP),
    count: COUNT_DEFAULT,
  },
  wide: {
    auto: true,
    expStep: Math.max(0, WIDE_DEFAULT_EXP_STEP),
    gainStep: Math.max(0, WIDE_DEFAULT_GAIN_STEP),
    count: 1,
  },
};

let camTarget: CamTarget = 'tele';

const autoParams = byId<HTMLInputElement>('auto-params');
const exposure = byId<HTMLInputElement>('exposure');
const gain = byId<HTMLInputElement>('gain');
const countInput = byId<HTMLInputElement>('count');
const filter = byId<HTMLSelectElement>('filter');
const filterRow = byId('filter-row');
const expVal = byId('exp-val');
const gainVal = byId('gain-val');
const countVal = byId('count-val');
const estTime = byId('est-time');
const expAutoBtn = byId<HTMLButtonElement>('exp-auto');

function clampStep(step: number, max: number): number {
  return Math.max(0, Math.min(max, step));
}

function clampCount(n: number): number {
  return Math.max(COUNT_MIN, Math.min(COUNT_MAX, Math.round(n)));
}

function syncCamLabels(): void {
  const state = camState[camTarget];
  const exps = exposuresFor(camTarget);
  const exp = exps[clampStep(state.expStep, exps.length - 1)]!;
  const g = GAINS[clampStep(state.gainStep, GAINS.length - 1)]!;
  expVal.textContent = state.auto ? 'Auto' : exp.label;
  gainVal.textContent = g.label;
  countVal.textContent = String(state.count);
  const seconds = estimateCaptureSeconds(exp.seconds, state.count, state.auto);
  estTime.textContent = `${t('est.time')}: ${formatEstimatedTime(seconds)}`;
  expAutoBtn.classList.toggle('active', state.auto);
}

function syncCamControlsFromState(): void {
  const state = camState[camTarget];
  const exps = exposuresFor(camTarget);
  exposure.max = String(exps.length - 1);
  exposure.value = String(clampStep(state.expStep, exps.length - 1));
  gain.max = String(GAINS.length - 1);
  gain.value = String(clampStep(state.gainStep, GAINS.length - 1));
  countInput.value = String(state.count);
  autoParams.checked = state.auto;
  // Slider bleiben immer bedienbar — Verschieben schaltet Auto aus.
  exposure.disabled = false;
  gain.disabled = false;
  filterRow.classList.toggle('hidden', camTarget === 'wide');
  filter.disabled = camTarget === 'wide';
  dwarf.setShotCountLocal(state.count);
  syncCamLabels();
  syncShutterUi();
}

function applyCamTarget(next: CamTarget): void {
  camTarget = next;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-cam-target]')) {
    b.classList.toggle('active', b.dataset['camTarget'] === camTarget);
  }
  syncCamControlsFromState();
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-cam-target]')) {
  button.addEventListener('click', () => {
    applyCamTarget(button.dataset['camTarget'] as CamTarget);
  });
}

autoParams.onchange = () =>
  run(async () => {
    const state = camState[camTarget];
    state.auto = autoParams.checked;
    if (state.auto) {
      await dwarf.setAutoParams(camTarget);
    } else {
      await dwarf.setExposureMode(camTarget, 1);
      const exps = exposuresFor(camTarget);
      const exp = exps[clampStep(state.expStep, exps.length - 1)]!;
      const g = GAINS[clampStep(state.gainStep, GAINS.length - 1)]!;
      await dwarf.setExposure(camTarget, exp.value);
      await dwarf.setGain(camTarget, g.value);
    }
    syncCamControlsFromState();
  });

expAutoBtn.onclick = () => {
  autoParams.checked = true;
  autoParams.dispatchEvent(new Event('change'));
};

exposure.oninput = () => {
  const state = camState[camTarget];
  state.expStep = Number(exposure.value);
  state.auto = false;
  autoParams.checked = false;
  syncCamLabels();
};
exposure.onchange = () =>
  run(async () => {
    const state = camState[camTarget];
    state.expStep = Number(exposure.value);
    state.auto = false;
    autoParams.checked = false;
    const exps = exposuresFor(camTarget);
    const exp = exps[clampStep(state.expStep, exps.length - 1)]!;
    await dwarf.setExposureMode(camTarget, 1);
    await dwarf.setExposure(camTarget, exp.value);
    syncCamControlsFromState();
  });

gain.oninput = () => {
  const state = camState[camTarget];
  state.gainStep = Number(gain.value);
  state.auto = false;
  autoParams.checked = false;
  syncCamLabels();
};
gain.onchange = () =>
  run(async () => {
    const state = camState[camTarget];
    state.gainStep = Number(gain.value);
    state.auto = false;
    autoParams.checked = false;
    const g = GAINS[clampStep(state.gainStep, GAINS.length - 1)]!;
    await dwarf.setExposureMode(camTarget, 1);
    await dwarf.setGain(camTarget, g.value);
    syncCamControlsFromState();
  });

function applyCount(raw: number): void {
  const state = camState[camTarget];
  state.count = clampCount(raw);
  countInput.value = String(state.count);
  dwarf.setShotCountLocal(state.count);
  syncCamLabels();
  syncShutterUi();
}

countInput.oninput = () => applyCount(Number(countInput.value));
countInput.onchange = () =>
  run(async () => {
    applyCount(Number(countInput.value));
    await dwarf.setBurstCount(camTarget, camState[camTarget].count);
  });

byId<HTMLButtonElement>('count-dec').onclick = () =>
  run(async () => {
    applyCount(camState[camTarget].count - 1);
    await dwarf.setBurstCount(camTarget, camState[camTarget].count);
  });
byId<HTMLButtonElement>('count-inc').onclick = () =>
  run(async () => {
    applyCount(camState[camTarget].count + 1);
    await dwarf.setBurstCount(camTarget, camState[camTarget].count);
  });

filter.onchange = () =>
  run(async () => {
    await dwarf.setFilter(Number(filter.value));
  });

syncCamControlsFromState();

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
const catalogTypeFilters = byId('catalog-type-filters');
const gotoRa = byId<HTMLInputElement>('goto-ra');
const gotoDec = byId<HTMLInputElement>('goto-dec');
const skyMapEl = byId('aladin-lite-div');
const skyOfflineHint = byId('sky-offline-hint');
const skyCredit = byId('sky-credit');
const skyCatalogCredit = byId('sky-catalog-credit');
const skyFovLabel = byId('sky-fov-label');
const skyViewfinder = byId<HTMLInputElement>('sky-viewfinder');
const skyTargetBar = byId('sky-target-bar');
const skyTargetName = byId('sky-target-name');
const skyTargetMeta = byId('sky-target-meta');
const filterMinAlt = byId<HTMLInputElement>('filter-min-alt');
const filterMinAltOut = byId('filter-min-alt-out');
const filterMaxMag = byId<HTMLInputElement>('filter-max-mag');
const filterMaxMagOut = byId('filter-max-mag-out');
const filterOnlyVisible = byId<HTMLInputElement>('filter-only-visible');

let selectedCatalog: CatalogEntry | null = null;
let catalogTab: CatalogTab = 'recommended';
let catalogType: TypeFilter = 'all';
let favorites = loadFavorites();
let targetFilters: TargetFilters = loadTargetFilters();
let skySyncRunning = false;

function observerLatLon(): { lat: number | null; lon: number | null } {
  const lat = Number(locLat.value);
  const lon = Number(locLon.value);
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
  };
}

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
      color: '#e24b3d',
      weight: 2,
      fillColor: '#a03028',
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

function updateSkyTargetBar(entry: CatalogEntry | null): void {
  if (!entry) {
    skyTargetBar.hidden = true;
    return;
  }
  const { lat, lon } = observerLatLon();
  const meta = entryMeta(entry, lat, lon);
  const alias = primaryAlias(entry);
  skyTargetBar.hidden = false;
  skyTargetName.textContent = entry.name;
  const type = TYPE_LABELS[entry.type] ?? entry.type;
  const mag = entry.mag != null ? `mag ${entry.mag}` : null;
  const vis =
    entry.kind === 'solar'
      ? 'Sonnensystem'
      : lat == null || lon == null
        ? 'Standort fehlt'
        : meta.visible
          ? `Sichtbar · ∠ ${Math.round(meta.alt ?? 0)}°`
          : 'Nicht sichtbar';
  skyTargetMeta.textContent = [alias, type, mag, vis].filter(Boolean).join(' · ');
}

function updateSkyTargetBarManual(name: string, meta: string): void {
  skyTargetBar.hidden = false;
  skyTargetName.textContent = name;
  skyTargetMeta.textContent = meta;
}

/** Kartenmitte nach Schwenken: Katalogtreffer oder SIMBAD / Koordinaten. */
function onSkyCenterChanged(ev: SkyCenterEvent): void {
  if (!ev.userMove) return;

  gotoRa.value = String(Number(ev.ra.toFixed(6)));
  gotoDec.value = String(Number(ev.dec.toFixed(6)));

  if (ev.labelSource === 'simbad' && ev.label) {
    selectedCatalog = null;
    applySkyTargetLabel(ev.ra, ev.dec, ev.label);
    updateSkyTargetBarManual(ev.label, `SIMBAD · RA ${ev.ra.toFixed(3)}° · Dec ${ev.dec.toFixed(3)}°`);
    renderCatalogList();
    return;
  }

  const fov = DWARF3_FOV[getFovLens()];
  const maxSep = Math.max(0.35, Math.min(fov.width, fov.height) * 0.6);
  const hit = nearestCatalogDso(CATALOG, ev.ra, ev.dec, maxSep);
  if (hit) {
    cancelSimbadLookup();
    selectedCatalog = hit.entry;
    applySkyTargetLabel(ev.ra, ev.dec, hit.entry.name);
    updateSkyTargetBar(hit.entry);
    skyTargetMeta.textContent = `${skyTargetMeta.textContent} · unter Fadenkreuz`;
    renderCatalogList();
    return;
  }

  const starHit = nearestBrightStar(BRIGHT_STARS, ev.ra, ev.dec);
  if (starHit) {
    cancelSimbadLookup();
    selectedCatalog = null;
    const alias = starHit.star.aliases?.[0];
    const label = alias ? `${starHit.star.name} (${alias})` : starHit.star.name;
    applySkyTargetLabel(ev.ra, ev.dec, label);
    updateSkyTargetBarManual(
      label,
      `Stern · mag ${starHit.star.mag.toFixed(2)} · lokal · RA ${ev.ra.toFixed(3)}° · Dec ${ev.dec.toFixed(3)}°`,
    );
    renderCatalogList();
    return;
  }

  selectedCatalog = null;
  const coords = ev.label ?? `RA ${ev.ra.toFixed(3)}° · Dec ${ev.dec.toFixed(3)}°`;
  applySkyTargetLabel(ev.ra, ev.dec, coords);
  updateSkyTargetBarManual(
    coords,
    ev.dragging ? 'Kartenmitte…' : 'Kartenmitte · kein lokaler Treffer — SIMBAD folgt',
  );
  renderCatalogList();
}

function selectCatalogEntry(entry: CatalogEntry): void {
  selectedCatalog = entry;
  if (entry.kind === 'dso') {
    gotoRa.value = String(entry.ra);
    gotoDec.value = String(entry.dec);
    if (isSkyMapReady()) centerSkyOn(entry.ra, entry.dec, entry.name);
  } else {
    gotoRa.value = '';
    gotoDec.value = '';
    clearSkyTarget();
  }
  updateSkyTargetBar(entry);
  renderCatalogList();
}

function toggleFavorite(id: string, event: Event): void {
  event.stopPropagation();
  if (favorites.has(id)) favorites.delete(id);
  else favorites.add(id);
  saveFavorites(favorites);
  renderCatalogList();
}

function renderCatalogList(): void {
  const { lat, lon } = observerLatLon();
  const items = filterCatalog(CATALOG, {
    tab: catalogTab,
    type: catalogType,
    query: catalogSearch.value,
    favorites,
    filters: targetFilters,
    lat,
    lon,
  });
  catalogList.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'catalog-empty';
    empty.textContent = catalogSearch.value.trim()
      ? 'Keine Treffer für diese Suche'
      : catalogTab === 'favorites'
        ? 'Keine Favoriten — Herz in der Liste tippen'
        : catalogTab === 'recommended'
          ? 'Keine Empfehlungen (Standort setzen oder Filter lockern)'
          : 'Keine Treffer';
    empty.setAttribute('aria-disabled', 'true');
    catalogList.appendChild(empty);
    return;
  }
  for (const entry of items) {
    const li = document.createElement('li');
    li.role = 'option';
    li.setAttribute('aria-selected', selectedCatalog?.id === entry.id ? 'true' : 'false');
    li.classList.toggle('selected', selectedCatalog?.id === entry.id);
    const meta = entryMeta(entry, lat, lon);
    const fav = favorites.has(entry.id);
    const type = TYPE_LABELS[entry.type] ?? '';
    const alias = primaryAlias(entry);
    const hasLoc = lat != null && lon != null;
    const visClass =
      entry.kind === 'solar' ? 'is-up' : !hasLoc ? 'is-down' : meta.visible ? 'is-up' : 'is-down';
    const visLabel =
      entry.kind === 'solar'
        ? 'Sonnensystem'
        : !hasLoc
          ? 'Standort fehlt'
          : meta.visible
            ? 'Sichtbar'
            : 'Nicht sichtbar';
    const windowHint =
      entry.kind === 'dso' && meta.visible && meta.text.includes('–')
        ? meta.text.split('·')[0]?.trim()
        : null;
    const bits = [
      `<span class="catalog-vis ${visClass}">${visLabel}</span>`,
      alias,
      type,
      entry.mag != null ? `mag ${entry.mag}` : null,
      hasLoc && meta.alt != null ? `∠ ${Math.round(meta.alt)}°` : null,
      windowHint,
    ].filter(Boolean);
    li.innerHTML = `<div class="catalog-row"><div class="catalog-main"><span class="catalog-name">${entry.name}</span><span class="coords">${bits.join(' · ')}</span></div><button type="button" class="catalog-fav" title="Favorit" aria-pressed="${fav ? 'true' : 'false'}">${fav ? '♥' : '♡'}</button></div>`;
    li.onclick = () => selectCatalogEntry(entry);
    li.querySelector('.catalog-fav')?.addEventListener('click', (ev) => toggleFavorite(entry.id, ev));
    catalogList.appendChild(li);
  }
}

function setSkyPanelVisible(visible: boolean, hint: string): void {
  const offlineCanvas = byId<HTMLCanvasElement>('sky-offline-canvas');
  const offlineMode = isSkyMapOfflineMode();
  // Aladin nur online zeigen; Offline nutzt Canvas
  skyMapEl.toggleAttribute('hidden', !visible || offlineMode);
  offlineCanvas.toggleAttribute('hidden', !visible || !offlineMode);
  skyCredit.toggleAttribute('hidden', !visible || offlineMode);
  skyCatalogCredit.toggleAttribute('hidden', !visible);
  const showHint = !visible || Boolean(hint);
  skyOfflineHint.hidden = !showHint;
  skyOfflineHint.textContent = hint || (visible ? '' : '…');
  if (visible) {
    skyCredit.textContent = skyCreditText();
    skyCatalogCredit.textContent = catalogCreditText();
    skyFovLabel.textContent = fovLabel();
    skyViewfinder.checked = isViewfinderVisible();
  }
}

async function syncSkyMapPanel(): Promise<void> {
  if (skySyncRunning) return;
  skySyncRunning = true;
  try {
    setSkyPanelVisible(false, 'Himmelskarte wird geladen…');
    const status = await ensureSkyMap(skyMapEl);
    if (status === 'ready' || status === 'offline-map') {
      const offline = status === 'offline-map' || isSkyMapOfflineMode();
      setSkyPanelVisible(
        true,
        offline
          ? 'Offline-Karte (lokal): Sterne & Katalog. Foto-Himmel (Aladin/DSS) braucht Internet — zu Hause „Offline sichern“ tippen.'
          : '',
      );
      setFovLens(getFovLens());
      if (selectedCatalog?.kind === 'dso') {
        centerSkyOn(selectedCatalog.ra, selectedCatalog.dec, selectedCatalog.name);
        updateSkyTargetBar(selectedCatalog);
      } else if (selectedCatalog) {
        updateSkyTargetBar(selectedCatalog);
      } else {
        skyTargetBar.hidden = false;
        skyTargetName.textContent = 'M42 Orionnebel';
        skyTargetMeta.textContent = 'Nebel · Standardansicht';
      }
      requestAnimationFrame(() => refreshSkyMapSize());
      return;
    }
    setSkyPanelVisible(
      false,
      'Himmelskarte nicht verfügbar. Katalog-Suche und GoTo bleiben nutzbar.',
    );
  } finally {
    skySyncRunning = false;
  }
}

function syncTargetFilterUi(): void {
  filterMinAlt.value = String(targetFilters.minAlt);
  filterMinAltOut.textContent = `${targetFilters.minAlt}°`;
  filterMaxMag.value = String(targetFilters.maxMag);
  filterMaxMagOut.textContent = String(targetFilters.maxMag);
  filterOnlyVisible.checked = targetFilters.onlyVisible;
}

function applyTargetFiltersFromUi(): void {
  targetFilters = {
    minAlt: Number(filterMinAlt.value) || 0,
    maxMag: Number(filterMaxMag.value) || 15,
    onlyVisible: filterOnlyVisible.checked,
  };
  filterMinAltOut.textContent = `${targetFilters.minAlt}°`;
  filterMaxMagOut.textContent = String(targetFilters.maxMag);
  saveTargetFilters(targetFilters);
  renderCatalogList();
}

async function runGotoSelected(): Promise<void> {
  const { lat, lon } = readLocation();
  persistLocation();
  await dwarf.setLocation(lon, lat, Number(locAlt.value) || undefined);
  if (selectedCatalog?.kind === 'solar') {
    setAtlasStatus(`GoTo ${selectedCatalog.name}… (kalibriert ggf. automatisch)`);
    await dwarf.gotoSolarSystem(selectedCatalog.solarIndex, lon, lat, selectedCatalog.name);
    return;
  }
  const ra = Number(gotoRa.value);
  const dec = Number(gotoDec.value);
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) {
    throw new Error('Bitte Objekt wählen oder RA/Dec eingeben');
  }
  const name = selectedCatalog?.kind === 'dso' ? selectedCatalog.name : 'Manuell';
  setAtlasStatus(`GoTo ${name}… (kalibriert ggf. automatisch)`);
  await dwarf.gotoDSO(ra, dec, name, { lon, lat });
}

loadLocationForm();
initLocMap();
syncTargetFilterUi();
renderCatalogList();
skyFovLabel.textContent = fovLabel();
catalogSearch.oninput = () => renderCatalogList();
document.querySelector('.catalog-tabs')?.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-catalog-tab]');
  if (!btn?.dataset['catalogTab']) return;
  catalogTab = btn.dataset['catalogTab'] as CatalogTab;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-catalog-tab]')) {
    b.classList.toggle('is-active', b.dataset['catalogTab'] === catalogTab);
  }
  renderCatalogList();
});
catalogTypeFilters.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-catalog-type]');
  if (!btn?.dataset['catalogType']) return;
  catalogType = btn.dataset['catalogType'] as TypeFilter;
  for (const b of catalogTypeFilters.querySelectorAll<HTMLButtonElement>('[data-catalog-type]')) {
    b.classList.toggle('is-active', b.dataset['catalogType'] === catalogType);
  }
  renderCatalogList();
});
document.querySelector('.atlas-sky-toolbar')?.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-fov-lens]');
  if (!btn?.dataset['fovLens']) return;
  const lens = btn.dataset['fovLens'] as FovLens;
  setFovLens(lens);
  skyFovLabel.textContent = fovLabel();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-fov-lens]')) {
    b.classList.toggle('is-active', b.dataset['fovLens'] === lens);
  }
});
skyViewfinder.onchange = () => setViewfinderVisible(skyViewfinder.checked);
setSkyCenterListener(onSkyCenterChanged);
filterMinAlt.oninput = () => applyTargetFiltersFromUi();
filterMaxMag.oninput = () => applyTargetFiltersFromUi();
filterOnlyVisible.onchange = () => applyTargetFiltersFromUi();
byId('sky-goto').onclick = () => run(() => runGotoSelected());
const skyOfflinePackBtn = byId<HTMLButtonElement>('sky-offline-pack');
void hasAladinOfflinePack().then((ok) => {
  if (ok) skyOfflinePackBtn.textContent = 'Offline gesichert';
});
skyOfflinePackBtn.onclick = () =>
  run(async () => {
    skyOfflinePackBtn.disabled = true;
    skyOfflineHint.textContent = 'Lade Aladin-Skript …';
    const res = await downloadAladinOfflinePack((msg) => {
      skyOfflineHint.textContent = msg;
    });
    skyOfflineHint.textContent = res.message;
    if (res.ok) skyOfflinePackBtn.textContent = 'Offline gesichert';
    skyOfflinePackBtn.disabled = false;
  });
window.addEventListener('online', () => {
  if (!byId('view-atlas').hasAttribute('hidden')) void syncSkyMapPanel();
});
window.addEventListener('offline', () => {
  if (!byId('view-atlas').hasAttribute('hidden')) void syncSkyMapPanel();
});
locLat.onchange = () => {
  syncMapFromInputs();
  renderCatalogList();
  updateSkyTargetBar(selectedCatalog);
};
locLon.onchange = () => {
  syncMapFromInputs();
  renderCatalogList();
  updateSkyTargetBar(selectedCatalog);
};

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

byId('goto-start').onclick = () => run(() => runGotoSelected());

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
  });

syncLiveToggleButton();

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
