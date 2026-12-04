/**
 * Diagnose Live / Tele-RTSP.
 * „Nur zuschauen“: keine Kamera-/Modus-/Belichtungsbefehle — nur WS+Ping+Proxy.
 * Einzelne Flags zum gezielten Wiedereinschalten (Auslöser finden).
 */

export const DIAG_CMD_FLAGS = [
  'enterCamera',
  'switchShootingMode',
  'switchShootingTech',
  'openCameraTele',
  'openCameraWide',
  'exposureGain',
  'streamTune',
] as const;

export type DiagCmdFlag = (typeof DIAG_CMD_FLAGS)[number];

export type DiagCmdFlags = Record<DiagCmdFlag, boolean>;

export interface DiagLivePrefs {
  /** true = keine Geräte-Kamera-Befehle außer manuell freigeschalteten Flags. */
  watchOnly: boolean;
  flags: DiagCmdFlags;
}

const STORAGE_KEY = 'dwarflab.diagLive';

export const DIAG_FLAG_LABELS: Record<DiagCmdFlag, string> = {
  enterCamera: 'ENTER_CAMERA',
  switchShootingMode: 'switchShootingMode',
  switchShootingTech: 'switchShootingTech',
  openCameraTele: 'OPEN_CAMERA T',
  openCameraWide: 'OPEN_CAMERA W',
  exposureGain: 'Belichtung/Gain',
  streamTune: 'Bitrate/Preview-Qualität',
};

function allFlags(value: boolean): DiagCmdFlags {
  return {
    enterCamera: value,
    switchShootingMode: value,
    switchShootingTech: value,
    openCameraTele: value,
    openCameraWide: value,
    exposureGain: value,
    streamTune: value,
  };
}

export function defaultDiagLivePrefs(): DiagLivePrefs {
  return { watchOnly: false, flags: allFlags(true) };
}

export function loadDiagLivePrefs(): DiagLivePrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDiagLivePrefs();
    const parsed = JSON.parse(raw) as Partial<DiagLivePrefs>;
    const base = defaultDiagLivePrefs();
    const watchOnly = !!parsed.watchOnly;
    const flags = { ...allFlags(!watchOnly), ...(parsed.flags ?? {}) };
    for (const key of DIAG_CMD_FLAGS) {
      flags[key] = !!flags[key];
    }
    // Watch-only: Defaults der Flags bleiben wie gespeichert (oft alle aus).
    return { watchOnly, flags };
  } catch {
    return defaultDiagLivePrefs();
  }
}

export function saveDiagLivePrefs(prefs: DiagLivePrefs): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
}

/** Darf dieser Befehl jetzt an das Gerät? */
export function diagAllows(prefs: DiagLivePrefs, flag: DiagCmdFlag): boolean {
  if (!prefs.watchOnly) return true;
  return !!prefs.flags[flag];
}
