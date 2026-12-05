/** Einfache Äquator → Horizontal-Rechnung (ohne externe Astro-Libs). */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

/** Julianisches Datum (UTC). */
export function julianDate(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

/** Greenwich Mean Sidereal Time in Grad. */
export function gmstDeg(date: Date): number {
  const jd = julianDate(date);
  const T = (jd - 2451545.0) / 36525;
  let gst =
    280.46061837 +
    360.98564736629 * (jd - 2451545.0) +
    0.000387933 * T * T -
    (T * T * T) / 38710000;
  gst = ((gst % 360) + 360) % 360;
  return gst;
}

/** Local sidereal time in Grad. */
export function lstDeg(date: Date, lonDeg: number): number {
  return (((gmstDeg(date) + lonDeg) % 360) + 360) % 360;
}

export type Horizontal = { alt: number; az: number };

/** RA/Dec (Grad) → Höhe/Azimut (Grad) für Beobachter lat/lon. */
export function equatorialToHorizontal(
  raDeg: number,
  decDeg: number,
  latDeg: number,
  lonDeg: number,
  date = new Date(),
): Horizontal {
  const lst = lstDeg(date, lonDeg);
  let ha = lst - raDeg;
  ha = ((ha + 180) % 360) - 180;
  const haR = ha * DEG;
  const decR = decDeg * DEG;
  const latR = latDeg * DEG;
  const sinAlt =
    Math.sin(decR) * Math.sin(latR) + Math.cos(decR) * Math.cos(latR) * Math.cos(haR);
  const alt = Math.asin(Math.min(1, Math.max(-1, sinAlt))) * RAD;
  const cosAz =
    (Math.sin(decR) - Math.sin(latR) * Math.sin(alt * DEG)) /
    (Math.cos(latR) * Math.cos(alt * DEG) + 1e-12);
  let az = Math.acos(Math.min(1, Math.max(-1, cosAz))) * RAD;
  if (Math.sin(haR) > 0) az = 360 - az;
  return { alt, az };
}

export function formatClock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Grobes Sichtfenster: stündlich sampeln, erste/letzte Stunde mit alt ≥ minAlt.
 * null = heute nicht über minAlt.
 */
export function visibilityWindow(
  raDeg: number,
  decDeg: number,
  latDeg: number,
  lonDeg: number,
  minAlt = 10,
  from = new Date(),
): { start: Date; end: Date } | null {
  const dayStart = new Date(from);
  dayStart.setHours(0, 0, 0, 0);
  let first: Date | null = null;
  let last: Date | null = null;
  for (let h = 0; h < 24; h++) {
    const t = new Date(dayStart.getTime() + h * 3600_000);
    const { alt } = equatorialToHorizontal(raDeg, decDeg, latDeg, lonDeg, t);
    if (alt >= minAlt) {
      if (!first) first = t;
      last = t;
    }
  }
  if (!first || !last) return null;
  return { start: first, end: new Date(last.getTime() + 3600_000) };
}

/** Winkelabstand zweier Äquatorpositionen in Grad. */
export function angularSepDeg(
  ra1: number,
  dec1: number,
  ra2: number,
  dec2: number,
): number {
  const a1 = ra1 * DEG;
  const b1 = dec1 * DEG;
  const a2 = ra2 * DEG;
  const b2 = dec2 * DEG;
  const cos =
    Math.sin(b1) * Math.sin(b2) + Math.cos(b1) * Math.cos(b2) * Math.cos(a1 - a2);
  return Math.acos(Math.min(1, Math.max(-1, cos))) * RAD;
}

export function formatVisibilityLabel(
  raDeg: number,
  decDeg: number,
  latDeg: number,
  lonDeg: number,
  now = new Date(),
): { text: string; alt: number; visible: boolean } {
  const { alt } = equatorialToHorizontal(raDeg, decDeg, latDeg, lonDeg, now);
  if (alt < 0) {
    return { text: 'Derzeit nicht sichtbar', alt, visible: false };
  }
  const win = visibilityWindow(raDeg, decDeg, latDeg, lonDeg, 5, now);
  if (win) {
    return {
      text: `${formatClock(win.start)}–${formatClock(win.end)} · ∠ ${Math.round(alt)}°`,
      alt,
      visible: true,
    };
  }
  return { text: `∠ ${Math.round(alt)}°`, alt, visible: alt >= 0 };
}
