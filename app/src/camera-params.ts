/**
 * DWARF 3 Belichtung-/Gain-/Anzahl-Tabellen.
 * Quelle: dwarf_python_api `data_utils.py` / `data_wide_utils.py` (MIT),
 * abgeglichen mit offiziellen App-Screenshots (Min/Max).
 */

export interface GearStep {
  /** Wert, den die Firmware erwartet (Belichtung = Index, Gain = Anzeigewert). */
  value: number;
  /** Anzeige in der UI. */
  label: string;
  /** Belichtungszeit in Sekunden (für geschätzte Zeit). */
  seconds: number;
}

function parseExposureSeconds(label: string): number {
  if (label.includes('/')) {
    const [a, b] = label.split('/');
    const num = Number(a);
    const den = Number(b);
    return den ? num / den : 0;
  }
  return Number(label) || 0;
}

function exposureTable(rows: { index: number; name: string }[]): GearStep[] {
  return rows.map((r) => ({
    value: r.index,
    label: r.name,
    seconds: parseExposureSeconds(r.name),
  }));
}

function gainTable(rows: { index: number; name: string }[]): GearStep[] {
  return rows.map((r) => ({
    value: Number(r.name),
    label: r.name,
    seconds: 0,
  }));
}

/** Tele: 1/10000 … 120 s */
export const TELE_EXPOSURES: GearStep[] = exposureTable([
  { index: 0, name: '1/10000' },
  { index: 3, name: '1/8000' },
  { index: 6, name: '1/6400' },
  { index: 9, name: '1/5000' },
  { index: 12, name: '1/4000' },
  { index: 15, name: '1/3200' },
  { index: 18, name: '1/2500' },
  { index: 21, name: '1/2000' },
  { index: 24, name: '1/1600' },
  { index: 27, name: '1/1250' },
  { index: 30, name: '1/1000' },
  { index: 33, name: '1/800' },
  { index: 36, name: '1/640' },
  { index: 39, name: '1/500' },
  { index: 42, name: '1/400' },
  { index: 45, name: '1/320' },
  { index: 48, name: '1/250' },
  { index: 51, name: '1/200' },
  { index: 54, name: '1/160' },
  { index: 57, name: '1/125' },
  { index: 60, name: '1/100' },
  { index: 63, name: '1/80' },
  { index: 66, name: '1/60' },
  { index: 69, name: '1/50' },
  { index: 72, name: '1/40' },
  { index: 75, name: '1/30' },
  { index: 78, name: '1/25' },
  { index: 81, name: '1/20' },
  { index: 84, name: '1/15' },
  { index: 87, name: '1/13' },
  { index: 90, name: '1/10' },
  { index: 93, name: '1/8' },
  { index: 96, name: '1/6' },
  { index: 99, name: '1/5' },
  { index: 102, name: '1/4' },
  { index: 105, name: '1/3' },
  { index: 108, name: '0.4' },
  { index: 111, name: '0.5' },
  { index: 114, name: '0.6' },
  { index: 117, name: '0.8' },
  { index: 120, name: '1' },
  { index: 123, name: '1.3' },
  { index: 126, name: '1.6' },
  { index: 129, name: '2' },
  { index: 132, name: '2.5' },
  { index: 135, name: '3.2' },
  { index: 138, name: '4' },
  { index: 141, name: '5' },
  { index: 144, name: '6' },
  { index: 147, name: '8' },
  { index: 150, name: '10' },
  { index: 153, name: '13' },
  { index: 156, name: '15' },
  { index: 159, name: '30' },
  { index: 160, name: '45' },
  { index: 162, name: '60' },
  { index: 163, name: '90' },
  { index: 165, name: '120' },
]);

/** Weit: 1/10000 … 90 s (kein 120 s laut Tabelle). */
export const WIDE_EXPOSURES: GearStep[] = exposureTable([
  { index: 0, name: '1/10000' },
  { index: 3, name: '1/8000' },
  { index: 6, name: '1/6400' },
  { index: 9, name: '1/5000' },
  { index: 12, name: '1/4000' },
  { index: 15, name: '1/3200' },
  { index: 18, name: '1/2500' },
  { index: 21, name: '1/2000' },
  { index: 24, name: '1/1600' },
  { index: 27, name: '1/1250' },
  { index: 30, name: '1/1000' },
  { index: 33, name: '1/800' },
  { index: 36, name: '1/640' },
  { index: 39, name: '1/500' },
  { index: 42, name: '1/400' },
  { index: 45, name: '1/320' },
  { index: 48, name: '1/250' },
  { index: 51, name: '1/200' },
  { index: 54, name: '1/160' },
  { index: 57, name: '1/125' },
  { index: 60, name: '1/100' },
  { index: 63, name: '1/80' },
  { index: 66, name: '1/60' },
  { index: 69, name: '1/50' },
  { index: 72, name: '1/40' },
  { index: 75, name: '1/30' },
  { index: 78, name: '1/25' },
  { index: 81, name: '1/20' },
  { index: 84, name: '1/15' },
  { index: 87, name: '1/13' },
  { index: 90, name: '1/10' },
  { index: 93, name: '1/8' },
  { index: 96, name: '1/6' },
  { index: 99, name: '1/5' },
  { index: 102, name: '1/4' },
  { index: 105, name: '1/3' },
  { index: 108, name: '0.4' },
  { index: 111, name: '0.5' },
  { index: 114, name: '0.6' },
  { index: 117, name: '0.8' },
  { index: 120, name: '1' },
  { index: 123, name: '1.3' },
  { index: 126, name: '1.6' },
  { index: 129, name: '2' },
  { index: 132, name: '2.5' },
  { index: 135, name: '3.2' },
  { index: 138, name: '4' },
  { index: 141, name: '5' },
  { index: 144, name: '6' },
  { index: 147, name: '8' },
  { index: 150, name: '10' },
  { index: 153, name: '13' },
  { index: 156, name: '15' },
  { index: 159, name: '30' },
  { index: 160, name: '45' },
  { index: 162, name: '60' },
  { index: 163, name: '90' },
]);

/** Tele/Weit Gain-Anzeige 0 … 240 (Firmware bekommt den Anzeigewert). */
export const GAINS: GearStep[] = gainTable([
  { index: 0, name: '0' },
  { index: 1, name: '2' },
  { index: 2, name: '5' },
  { index: 3, name: '10' },
  { index: 6, name: '20' },
  { index: 9, name: '30' },
  { index: 12, name: '40' },
  { index: 15, name: '50' },
  { index: 18, name: '60' },
  { index: 21, name: '70' },
  { index: 24, name: '80' },
  { index: 27, name: '90' },
  { index: 30, name: '100' },
  { index: 33, name: '110' },
  { index: 36, name: '120' },
  { index: 39, name: '130' },
  { index: 42, name: '140' },
  { index: 45, name: '150' },
  { index: 48, name: '160' },
  { index: 51, name: '170' },
  { index: 54, name: '180' },
  { index: 57, name: '190' },
  { index: 60, name: '200' },
  { index: 63, name: '210' },
  { index: 66, name: '220' },
  { index: 69, name: '230' },
  { index: 72, name: '240' },
]);

/** Anzahl laut App: 1 … 999 (kontinuierlich). */
export const COUNT_MIN = 1;
export const COUNT_MAX = 999;
export const COUNT_DEFAULT = 30;

/** Default-Schritte: Tele 0.5 s / Gain 120; Weit 1/30 / Gain 0. */
export const TELE_DEFAULT_EXP_STEP = TELE_EXPOSURES.findIndex((e) => e.label === '0.5');
export const WIDE_DEFAULT_EXP_STEP = WIDE_EXPOSURES.findIndex((e) => e.label === '1/30');
export const DEFAULT_GAIN_STEP = GAINS.findIndex((g) => g.label === '120');
export const WIDE_DEFAULT_GAIN_STEP = GAINS.findIndex((g) => g.label === '0');

export function exposuresFor(target: 'tele' | 'wide'): GearStep[] {
  return target === 'tele' ? TELE_EXPOSURES : WIDE_EXPOSURES;
}

/** Auto-Modus der App begrenzt Belichtung auf ≤15 s — für Zeitschätzung. */
export const AUTO_EXPOSURE_CAP_SECONDS = 15;

export function formatEstimatedTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '< 1 s';
  if (seconds < 1) return '< 1 s';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const totalMin = Math.round(seconds / 60);
  if (totalMin < 60) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds % 60);
    return s > 0 ? `${m} min ${s} s` : `${m} min`;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

export function estimateCaptureSeconds(
  exposureSeconds: number,
  count: number,
  auto: boolean,
): number {
  // Offizielle App: bei Auto-Parameter Schätzung mit 15 s pro Frame.
  const frame = auto ? AUTO_EXPOSURE_CAP_SECONDS : exposureSeconds;
  return frame * count;
}
