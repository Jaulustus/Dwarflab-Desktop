import { getErrorMessage } from '@alikh/dwarflab-sdk';

/** Häufige DWARF-Fehlercodes → kurze deutsche Meldung. */
const DE_ERRORS: Record<number, string> = {
  0: 'OK',
  [-1]: 'Protokollfehler (ungültige Anfrage)',
  [-2]: 'Keine SD-Karte',
  [-3]: 'Ungültiger Parameter',
  [-4]: 'SD-Karte: Schreibfehler',
  [-5]: 'Gerät nicht aktiviert',
  [-6]: 'SD-Karte voll',
  [-10500]: 'Tele-Kamera schon offen',
  [-10501]: 'Tele-Kamera schon zu',
  [-10503]: 'Tele-Kamera konnte nicht geöffnet werden',
  [-10507]: 'Tele-Kamera beschäftigt',
  [-10514]: 'Live-Stacking läuft bereits (Tele)',
  [-10515]: 'Belichtung zu lang (Tele)',
  [-11500]: 'Plate Solving fehlgeschlagen (zu wenig Sterne?)',
  [-11501]: 'Astro-Funktion beschäftigt — ggf. Stacking/GoTo stoppen',
  [-11503]: 'Kein Dark-Frame gefunden',
  [-11504]: 'Kamera konnte nicht kalibriert werden',
  [-11505]: 'GoTo fehlgeschlagen (Standort/Kalibrierung prüfen)',
  [-11506]: 'Dark-Aufnahme läuft',
  [-11507]: 'Kalibrierung läuft bereits',
  [-11508]: 'GoTo läuft bereits',
  [-11509]: 'Live-Stacking läuft bereits',
  [-11511]: 'Zuerst kalibrieren',
  [-11512]: 'GoTo: Motor/Plate Solving fehlgeschlagen',
  [-11513]: 'Zuerst GoTo ausführen',
  [-11515]: 'Kamera konnte nicht kalibriert werden (zu viele Plate-Solving-Fehler)',
  [-11516]: 'EQ-Solving fehlgeschlagen',
  [-11517]: 'Himmelsuche fehlgeschlagen',
  [-11526]: 'Überbelichtungswarnung',
  [-11527]: 'Belichtung zu lang (Astro)',
  [-11529]: 'Zu wenige Sterne — Kalibrierung braucht Sternenhimmel (nicht drinnen)',
  [-11531]: 'Sonne/Mond nicht gefunden',
  [-12503]: 'Weitwinkel konnte nicht geöffnet werden',
  [-14500]: 'Motor läuft bereits',
  [-14520]: 'Motor braucht Reset',
  [-16600]: 'Task-Manager beschäftigt',
};

/** AstroState / OperationState → deutsch. */
const DE_ASTRO_STATE: Record<number, string> = {
  0: 'bereit',
  1: 'läuft',
  2: 'stoppt',
  3: 'beendet',
  4: 'Plate Solving',
};

export function formatDwarfError(code: number): string {
  return DE_ERRORS[code] ?? `Gerät: ${getErrorMessage(code)}`;
}

/** Einheitliche Kalibrier-Fehlermeldung für Atlas-Leiste / Protokoll. */
export function calibrationFailedMessage(detail?: string): string {
  const base = 'Kamera konnte nicht kalibriert werden';
  const hint = 'Sternenhimmel nötig — drinnen scheitert die Kalibrierung';
  if (detail?.trim()) return `${base}: ${detail.trim()} (${hint})`;
  return `${base} (${hint})`;
}

/** SDK wirft oft `DwarfError` mit englischer Message — Code → DE. */
export function formatThrownDeviceError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'number') {
      const mapped = formatDwarfError(code);
      if (code === -11505 || code === -11511) {
        return `${mapped} — zuerst Standort senden und kalibrieren`;
      }
      return mapped;
    }
  }
  if (error instanceof Error) {
    const msg = error.message;
    if (/request timeout|timeout for command/i.test(msg)) {
      return `Gerät antwortet nicht rechtzeitig — Befehl ggf. noch aktiv; Kalibrierung/GoTo brauchen Sternenhimmel und können Minuten dauern. (${msg})`;
    }
    return msg;
  }
  return String(error);
}

export function formatAstroState(state: number | null | undefined): string {
  if (state == null) return 'unbekannt';
  return DE_ASTRO_STATE[state] ?? `Status ${state}`;
}

/** Prüft Geräte-Antwort (`code < 0`). Keine Antwort = kein Fehler (best-effort). */
export function assertReplyOk(reply: unknown, action: string): void {
  if (reply == null || typeof reply !== 'object') return;
  const code = (reply as { code?: unknown }).code;
  if (typeof code === 'number' && code < 0) {
    throw new Error(`${action}: ${formatDwarfError(code)} (${code})`);
  }
}

export function replyCode(reply: unknown): number | null {
  if (reply == null || typeof reply !== 'object') return null;
  const code = (reply as { code?: unknown }).code;
  return typeof code === 'number' ? code : null;
}
