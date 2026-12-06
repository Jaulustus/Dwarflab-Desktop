export type Lang = 'de' | 'en';
export type Theme = 'dark' | 'light' | 'system';

const STRINGS = {
  de: {
    'tab.live': 'Live',
    'tab.atlas': 'Atlas',
    'tab.transfer': 'Transfer',
    'tab.hilfe': 'Hilfe',
    'tab.einstellungen': 'Einstellungen',
    'status.disconnected': 'Nicht verbunden',
    'connect': 'Verbinden + Live',
    'disconnect': 'Trennen',
    'live.start': 'Live starten',
    'live.stop': 'Live stoppen',
    'live.none': 'Kein Livebild',
    'photo': 'Foto',
    'photo.shutter': 'Auslösen',
    'photo.hint': 'Foto',
    'photo.stackStart': 'Stack starten',
    'photo.stackStop': 'Stack stoppen',
    'autofocus': 'AF',
    'cam.params': 'Kamera-Parameter',
    'cam.tele': 'T',
    'cam.wide': 'W',
    'auto.params': 'Auto-Parameter',
    'auto.hint': 'Auto setzt Belichtung auf ≤15 s. Für längere Zeiten manuell (EQ empfohlen).',
    'filter': 'Filter',
    'exposure': 'Belichtungszeit',
    'exposure.auto': 'Auto',
    'gain': 'Verstärkung',
    'count': 'Anzahl',
    'est.time': 'Geschätzte Zeit',
    'focus.manual': 'Fokus manuell',
    'focus.hint': 'Klick = Schritt · Halten = kontinuierlich',
    'settings.title': 'Einstellungen',
    'settings.appearance': 'Darstellung',
    'settings.theme': 'Design',
    'settings.theme.dark': 'Dunkel',
    'settings.theme.light': 'Hell',
    'settings.theme.system': 'System',
    'settings.brand.hint': 'Eigenes Farbschema und Logo (nur lokal gespeichert).',
    'settings.brand.accent': 'Akzent',
    'settings.brand.bg': 'Hintergrund',
    'settings.brand.panel': 'Panel',
    'settings.brand.text': 'Text',
    'settings.brand.logo': 'Logo',
    'settings.brand.apply': 'Übernehmen',
    'settings.brand.reset': 'Standard',
    'settings.obs': 'OBS',
    'settings.obs.hint':
      'Browserquelle in OBS auf die URLs unten. Atlas zeigt nur die Himmelskarte — Standort und Koordinaten bleiben schwarz.',
    'settings.obs.enable': 'OBS-Ausgabe aktiv',
    'settings.obs.liveUrl': 'Live',
    'settings.obs.atlasUrl': 'Atlas (nur Himmel)',
    'settings.obs.copyLive': 'Live-URL kopieren',
    'settings.obs.copyAtlas': 'Atlas-URL kopieren',
    'settings.language': 'Sprache',
    'settings.lang.de': 'Deutsch',
    'settings.lang.en': 'English',
    'settings.hint': 'Änderungen werden lokal gespeichert.',
    'settings.updates': 'Updates',
    'settings.updates.hint':
      'Jedes Update wird gebaut und systemweit installiert: Windows MSI, macOS /Applications, Linux .deb/AppImage — plus current/. previous/ nur für Rollback.',
    'settings.updates.unknown': 'Status unbekannt',
    'settings.updates.current': 'Aktuell',
    'settings.updates.available': '{n} Commit(s) verfügbar',
    'settings.updates.check': 'Jetzt prüfen',
    'settings.updates.auto': 'Alle 5 Min. prüfen und automatisch installieren',
    'settings.updates.apply': 'Update ziehen',
    'settings.updates.rollback': 'Vorherige Version',
    'settings.updates.log': 'Ausgabe',
    'settings.updates.checking': 'Prüfe GitHub…',
    'settings.updates.autoCheck': 'Auto-Check…',
    'settings.updates.autoApply': 'Update gefunden — installiere automatisch …',
    'settings.updates.applying': 'Update läuft (Pull + Build)…',
    'settings.updates.working': 'Update läuft… {elapsed}',
    'settings.updates.rollbacking': 'Stelle vorherige Version wieder her…',
    'settings.diag': 'Diagnose Live',
    'settings.diag.hint':
      'Laut DWARFLAB muss LIVE in der Handy-App laufen, damit fremde Player Tele sehen. „Nur zuschauen“ = nur WS+Ping+Proxy.',
    'settings.diag.watchOnly': 'Nur zuschauen',
    'settings.diag.flagsHint': 'Einzelne Befehle erlauben oder jetzt senden (Auslöser finden).',
    'settings.diag.sendNow': 'Jetzt',
    'cli.title': 'Protokoll',
    'cli.clear': 'Leeren',
    'cli.copy': 'Kopieren',
    'cli.copied': 'Protokoll kopiert',
    'cli.copyFail': 'Kopieren fehlgeschlagen',
    'cli.ready': 'Bereit — Verbindungs- und Gerätefehler erscheinen hier.',
    'cli.cleared': 'Protokoll geleert',
    'cli.connecting': 'Verbinde mit {host}…',
    'cli.connected': 'Verbunden mit {host}',
    'cli.disconnected': 'Getrennt',
    'cli.autoLive': 'Starte Live automatisch…',
    'cli.liveHevc': 'Live: {hint}',
    'cli.liveProxy': 'Live: Proxy starten ({host})…',
    'cli.liveWarm': 'Live: Proxy Port {port} · RTSP warmhalten…',
    'cli.liveConnect': 'Live: T/W verbinden…',
    'cli.aiBridge': 'AI-Bridge: http://127.0.0.1:{port}/status',
    'cli.theme': 'Darstellung: {theme}',
    'cli.lang': 'Sprache: {lang}',
    'cli.shutterPhoto': 'Auslöser: Foto ({cam})',
    'cli.shutterStackStart': 'Auslöser: Stack gestartet ({count})',
    'cli.shutterStackStop': 'Auslöser: Stack gestoppt',
    'live.warmup': 'RTSP-Warmup…',
    'live.softDecoder': 'Software-Decoder…',
    'live.connectingStream': 'Verbinde Stream…',
    'live.softReady': 'Software-Decoder bereit…',
    'live.softLive': 'Live (Software)',
    'live.softFrameInfo': 'Frame {w}×{h} · meanY={mean} · {range} · stretch×{stretch}',
    'live.softDarkHint': 'Live sehr dunkel (meanY={mean}) — Belichtung/Gain für Vorschau erhöhen oder Deckel prüfen',
    'live.previewApplied': 'Live preview ({level}): T {tele} / gain {tg} · W {wide} / gain {wg}',
    'live.previewBoost': '{cam}: still dark (meanY={mean}) → boosting preview exposure in-app',
    'live.previewFail': 'Live preview exposure failed: {msg}',
    'live.softError': 'Software-Decoder: {msg}',
    'live.softNoFrame': 'Kein Bild (Software) → Stream neu…',
    'live.softNoFrameWhy': 'No image (software) → reconnect. Reason: {reason}',
    'live.rearmTele': 'Re-opening tele RTSP route (OPEN_CAMERA)…',
    'live.toSoft': '{reason} → Software-Decoder…',
    'live.softStream': 'Software-Stream…',
    'live.softReconnect': 'Software-Decoder: Stream neu verbinden…',
    'live.streamLost': 'Stream getrennt – reconnect…',
    'live.streamWait': 'Warte auf Stream ({n}/{max})…',
    'live.streamFail': 'Stream fehlgeschlagen',
    'live.hevcWasm': 'Software-H.265 (WASM)',
    'live.hevcWasmPrefer': 'Software-H.265 (WASM) — Hardware in WebView oft unbrauchbar (Schwarz/Rauschen)',
    'live.hevcNative': 'H.265/MSE (Hardware) — Fallback auf Software bei schwarzem Bild',
    'live.noImageHw': 'Kein Bild (Hardware)',
    'live.decodeErr': 'Dekodierfehler',
    'dev.reconnected': 'Wiederverbunden mit {host}',
    'dev.lost': 'Verbindung unterbrochen (Timeout / Netzwerk) — Auto-Reconnect…',
    'dev.fail': 'Verbindung fehlgeschlagen (Timeout / Gerät nicht erreichbar)',
    'dev.reconnectIn': 'Auto-Reconnect in {sec} s (Versuch {n}/{max})…',
    'dev.reconnectTry': 'Auto-Reconnect Versuch {n}/{max} mit {host}…',
    'dev.reconnectFail': 'Auto-Reconnect {n}/{max} fehlgeschlagen: {msg}',
    'dev.reconnectGiveUp': 'Auto-Reconnect aufgegeben nach {max} Versuchen — bitte manuell verbinden',
    'dev.captureStop': 'Aufnahme gestoppt',
    'dev.photoOk': 'Foto ausgelöst ({cam})',
    'dev.stackStart': 'Stacking gestartet ({count} Frames, {cam})',
    'hilfe.title': 'Hilfe',
  },
  en: {
    'tab.live': 'Live',
    'tab.atlas': 'Atlas',
    'tab.transfer': 'Transfer',
    'tab.hilfe': 'Help',
    'tab.einstellungen': 'Settings',
    'status.disconnected': 'Not connected',
    'connect': 'Connect + Live',
    'disconnect': 'Disconnect',
    'live.start': 'Start live',
    'live.stop': 'Stop live',
    'live.none': 'No live view',
    'photo': 'Photo',
    'photo.shutter': 'Shutter',
    'photo.hint': 'Photo',
    'photo.stackStart': 'Start stack',
    'photo.stackStop': 'Stop stack',
    'autofocus': 'AF',
    'cam.params': 'Camera parameters',
    'cam.tele': 'T',
    'cam.wide': 'W',
    'auto.params': 'Auto parameters',
    'auto.hint': 'Auto caps exposure at ≤15 s. Use manual for longer (EQ recommended).',
    'filter': 'Filter',
    'exposure': 'Exposure time',
    'exposure.auto': 'Auto',
    'gain': 'Gain',
    'count': 'Count',
    'est.time': 'Estimated time',
    'focus.manual': 'Manual focus',
    'focus.hint': 'Click = step · Hold = continuous',
    'settings.title': 'Settings',
    'settings.appearance': 'Appearance',
    'settings.theme': 'Theme',
    'settings.theme.dark': 'Dark',
    'settings.theme.light': 'Light',
    'settings.theme.system': 'System',
    'settings.brand.hint': 'Custom colors and logo (stored locally only).',
    'settings.brand.accent': 'Accent',
    'settings.brand.bg': 'Background',
    'settings.brand.panel': 'Panel',
    'settings.brand.text': 'Text',
    'settings.brand.logo': 'Logo',
    'settings.brand.apply': 'Apply',
    'settings.brand.reset': 'Reset',
    'settings.obs': 'OBS',
    'settings.obs.hint':
      'Use these URLs as OBS Browser Sources. Atlas shows only the sky map — location and coordinates stay black.',
    'settings.obs.enable': 'OBS output enabled',
    'settings.obs.liveUrl': 'Live',
    'settings.obs.atlasUrl': 'Atlas (sky only)',
    'settings.obs.copyLive': 'Copy live URL',
    'settings.obs.copyAtlas': 'Copy atlas URL',
    'settings.language': 'Language',
    'settings.lang.de': 'Deutsch',
    'settings.lang.en': 'English',
    'settings.hint': 'Changes are saved locally.',
    'settings.updates': 'Updates',
    'settings.updates.hint':
      'Every update is built and installed system-wide: Windows MSI, macOS /Applications, Linux .deb/AppImage — plus current/. previous/ only for rollback.',
    'settings.updates.unknown': 'Status unknown',
    'settings.updates.current': 'Up to date',
    'settings.updates.available': '{n} commit(s) available',
    'settings.updates.check': 'Check now',
    'settings.updates.auto': 'Check every 5 min and install automatically',
    'settings.updates.apply': 'Pull update',
    'settings.updates.rollback': 'Previous version',
    'settings.updates.log': 'Output',
    'settings.updates.checking': 'Checking GitHub…',
    'settings.updates.autoCheck': 'Auto-check…',
    'settings.updates.autoApply': 'Update found — installing automatically…',
    'settings.updates.applying': 'Updating (pull + build)…',
    'settings.updates.working': 'Updating… {elapsed}',
    'settings.updates.rollbacking': 'Restoring previous version…',
    'settings.diag': 'Live diagnostics',
    'settings.diag.hint':
      'DWARFLAB docs: LIVE must be running in the phone app for third-party players to get tele. Watch-only = WS+ping+proxy only.',
    'settings.diag.watchOnly': 'Watch only',
    'settings.diag.flagsHint': 'Re-enable individual commands or send now (find the trigger).',
    'settings.diag.sendNow': 'Send',
    'cli.title': 'Log',
    'cli.clear': 'Clear',
    'cli.copy': 'Copy',
    'cli.copied': 'Log copied',
    'cli.copyFail': 'Copy failed',
    'cli.ready': 'Ready — connection and device errors appear here.',
    'cli.cleared': 'Log cleared',
    'cli.connecting': 'Connecting to {host}…',
    'cli.connected': 'Connected to {host}',
    'cli.disconnected': 'Disconnected',
    'cli.autoLive': 'Starting live automatically…',
    'cli.liveHevc': 'Live: {hint}',
    'cli.liveProxy': 'Live: starting proxy ({host})…',
    'cli.liveWarm': 'Live: proxy port {port} · warming RTSP…',
    'cli.liveConnect': 'Live: connecting T/W…',
    'cli.aiBridge': 'AI bridge: http://127.0.0.1:{port}/status',
    'cli.theme': 'Appearance: {theme}',
    'cli.lang': 'Language: {lang}',
    'cli.shutterPhoto': 'Shutter: photo ({cam})',
    'cli.shutterStackStart': 'Shutter: stack started ({count})',
    'cli.shutterStackStop': 'Shutter: stack stopped',
    'live.warmup': 'RTSP warmup…',
    'live.softDecoder': 'Software decoder…',
    'live.connectingStream': 'Connecting stream…',
    'live.softReady': 'Software decoder ready…',
    'live.softLive': 'Live (software)',
    'live.softFrameInfo': 'Frame {w}×{h} · meanY={mean} · {range} · stretch×{stretch}',
    'live.softDarkHint': 'Live very dark (meanY={mean}) — raise exposure/gain for preview, or check lens cap',
    'live.previewApplied': 'Live preview ({level}): T {tele} / gain {tg} · W {wide} / gain {wg}',
    'live.previewBoost': '{cam}: still dark (meanY={mean}) → boosting preview exposure in-app',
    'live.previewFail': 'Live preview exposure failed: {msg}',
    'live.softError': 'Software decoder: {msg}',
    'live.softNoFrame': 'No image (software) → reconnecting stream…',
    'live.softNoFrameWhy': 'No image (software) → reconnect. Reason: {reason}',
    'live.rearmTele': 'Re-opening tele RTSP route (OPEN_CAMERA)…',
    'live.toSoft': '{reason} → software decoder…',
    'live.softStream': 'Software stream…',
    'live.softReconnect': 'Software decoder: reconnecting stream…',
    'live.streamLost': 'Stream disconnected – reconnecting…',
    'live.streamWait': 'Waiting for stream ({n}/{max})…',
    'live.streamFail': 'Stream failed',
    'live.hevcWasm': 'Software H.265 (WASM)',
    'live.hevcWasmPrefer': 'Software H.265 (WASM) — hardware in WebView often unusable (black/noise)',
    'live.hevcNative': 'H.265/MSE (hardware) — fall back to software if the picture stays black',
    'live.noImageHw': 'No image (hardware)',
    'live.decodeErr': 'Decode error',
    'dev.reconnected': 'Reconnected to {host}',
    'dev.lost': 'Connection lost (timeout / network) — auto-reconnect…',
    'dev.fail': 'Connection failed (timeout / device unreachable)',
    'dev.reconnectIn': 'Auto-reconnect in {sec} s (attempt {n}/{max})…',
    'dev.reconnectTry': 'Auto-reconnect attempt {n}/{max} to {host}…',
    'dev.reconnectFail': 'Auto-reconnect {n}/{max} failed: {msg}',
    'dev.reconnectGiveUp': 'Auto-reconnect gave up after {max} attempts — connect manually',
    'dev.captureStop': 'Capture stopped',
    'dev.photoOk': 'Photo taken ({cam})',
    'dev.stackStart': 'Stacking started ({count} frames, {cam})',
    'hilfe.title': 'Help',
  },
} as const;

export type I18nKey = keyof (typeof STRINGS)['de'];

let currentLang: Lang = 'en';

export function getLang(): Lang {
  return currentLang;
}

export function t(key: I18nKey): string {
  return STRINGS[currentLang][key] ?? STRINGS.de[key] ?? key;
}

/** Einfache Platzhalter `{name}` in übersetzten Strings. */
export function tf(key: I18nKey, vars: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] != null ? String(vars[name]) : `{${name}}`,
  );
}

/** Immer Englisch — für Protokoll / AI-Bridge. */
export function te(key: I18nKey): string {
  return STRINGS.en[key] ?? STRINGS.de[key] ?? key;
}

export function tef(key: I18nKey, vars: Record<string, string | number>): string {
  return te(key).replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] != null ? String(vars[name]) : `{${name}}`,
  );
}

export function setLang(lang: Lang): void {
  currentLang = lang;
  document.documentElement.lang = lang;
  localStorage.setItem('ui-lang', lang);
  applyI18nDom();
}

export function loadLang(): Lang {
  const raw = localStorage.getItem('ui-lang');
  return raw === 'en' || raw === 'de' ? raw : 'en';
}

export function applyI18nDom(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset['i18n'] as I18nKey | undefined;
    if (!key) continue;
    el.textContent = t(key);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = el.dataset['i18nAria'] as I18nKey | undefined;
    if (!key) continue;
    el.setAttribute('aria-label', t(key));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset['i18nTitle'] as I18nKey | undefined;
    if (!key) continue;
    el.title = t(key);
  }
}

export function resolveTheme(theme: Theme): 'dark' | 'light' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return theme;
}

export function applyTheme(theme: Theme): void {
  localStorage.setItem('ui-theme', theme);
  document.documentElement.dataset['theme'] = resolveTheme(theme);
  document.documentElement.style.colorScheme = resolveTheme(theme);
}

export function loadTheme(): Theme {
  const raw = localStorage.getItem('ui-theme');
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'dark';
}

export function initUiPrefs(): { lang: Lang; theme: Theme } {
  const lang = loadLang();
  const theme = loadTheme();
  currentLang = lang;
  document.documentElement.lang = lang;
  applyTheme(theme);
  applyI18nDom();
  return { lang, theme };
}
