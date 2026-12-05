import {
  Command,
  DeviceType,
  DwarfClient,
  ParamCamera,
  ParamSection,
  ShootingTech,
  packParamId,
} from '@alikh/dwarflab-sdk';
import {
  type DiagCmdFlag,
  type DiagLivePrefs,
  diagAllows,
  loadDiagLivePrefs,
} from './diag-live';
import {
  assertReplyOk,
  calibrationFailedMessage,
  formatAstroState,
  formatDwarfError,
  formatThrownDeviceError,
} from './dwarf-errors';
import { te, tef } from './i18n';

export type DeviceCommandLog = (line: string) => void;

const CONNECT_TIMEOUT_MS = 8000;
/** Max. Auto-Reconnect-Versuche nach unerwartetem Abbruch; danach manuell verbinden. */
const MAX_AUTO_RECONNECT = 3;

export interface DwarfStatus {
  connected: boolean;
  battery: number | null;
  temperature: number | null;
  stackingProgress: { stacked: number; total: number } | null;
  calibrationLabel: string | null;
  /** true nach NOTIFY_CALIBRATION_RESULT */
  calibrated: boolean;
  gotoLabel: string | null;
  stackingLabel: string | null;
  /** Letzte Geräte-Rückmeldung (Fehler oder Erfolgshinweis). */
  deviceAlert: { text: string; level: 'error' | 'ok' | 'info' } | null;
}

/** Einzige Stelle der App, die die SDK kennt. Nutzt den WebSocket der Webview. */
export class DwarfService {
  private client: DwarfClient | null = null;
  private status: DwarfStatus = {
    connected: false,
    battery: null,
    temperature: null,
    stackingProgress: null,
    calibrationLabel: null,
    calibrated: false,
    gotoLabel: null,
    stackingLabel: null,
    deviceAlert: null,
  };
  private host = '';
  /** Warte auf NOTIFY_CALIBRATION_RESULT bzw. Fehler (Auto-Kalibrierung vor GoTo). */
  private calibWait: {
    resolve: () => void;
    reject: (error: Error) => void;
  } | null = null;
  /** Parallel-GoTo darf Kalibrierung nicht zweimal starten. */
  private ensureCalibInFlight: Promise<void> | null = null;
  /** Host, den wir halten wollen — Auto-Reconnect nutzt das bis manuelles Trennen. */
  private desiredHost = '';
  /** true = Trennen/Neustart durch uns — kein Auto-Reconnect. */
  private intentionalClose = false;
  private everConnected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private reconnectBusy = false;
  /** Letzte gewünschte Bildanzahl (1…999) für Schätzung / Stack. */
  private shotCount = 30;
  /** Auslöser: Stack/Burst läuft (Stopp per erneutem Klick). */
  private capturing = false;
  /** App-Heartbeat wie offizielle App / dwarflab-viewer — verhindert Idle-Disconnect. */
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private diag: DiagLivePrefs = loadDiagLivePrefs();
  private commandLog: DeviceCommandLog | null = null;

  constructor(private readonly onStatus: (status: DwarfStatus) => void) {}

  get currentHost(): string {
    return this.host;
  }

  get connected(): boolean {
    return this.status.connected;
  }

  get diagPrefs(): DiagLivePrefs {
    return this.diag;
  }

  setDiagPrefs(prefs: DiagLivePrefs): void {
    this.diag = prefs;
  }

  setCommandLog(fn: DeviceCommandLog | null): void {
    this.commandLog = fn;
  }

  /** true = Watch-Only und Flag aus → Befehl unterdrücken. */
  private allows(flag: DiagCmdFlag): boolean {
    return diagAllows(this.diag, flag);
  }

  private logCmd(line: string): void {
    this.commandLog?.(line);
  }

  private cmdLabel(cmd: Command): string {
    return (Command as unknown as Record<number, string>)[cmd] ?? `cmd:${cmd}`;
  }

  private summarizeReply(reply: unknown): string {
    if (reply == null) return 'null';
    if (typeof reply !== 'object') return String(reply);
    const r = reply as Record<string, unknown>;
    if ('code' in r) return `code=${String(r.code)}`;
    try {
      const s = JSON.stringify(reply);
      return s.length > 140 ? `${s.slice(0, 140)}…` : s;
    } catch {
      return '[object]';
    }
  }

  /**
   * sendCommand mit Protokoll.
   * noWait: wirklich fire-and-forget (SDK-noWait wartet sonst bis zu ~5 s auf null).
   */
  private async deviceCommand(
    cmd: Command,
    params?: Record<string, unknown>,
    opts: { noWait?: boolean } = {},
  ): Promise<unknown> {
    const client = this.require();
    const label = this.cmdLabel(cmd);
    const payload = params ? JSON.stringify(params) : '{}';
    const t0 = performance.now();
    this.logCmd(`CMD → ${label} ${payload}`);
    if (opts.noWait) {
      void client
        .sendCommandNoWait(cmd, params)
        .then((reply) => {
          const ms = Math.round(performance.now() - t0);
          this.logCmd(`CMD ← ${label} ${ms}ms ${this.summarizeReply(reply)} (async)`);
        })
        .catch((error: unknown) => {
          const ms = Math.round(performance.now() - t0);
          const msg = error instanceof Error ? error.message : String(error);
          this.logCmd(`CMD ✗ ${label} ${ms}ms ${msg} (async)`);
        });
      return null;
    }
    try {
      const reply = await client.sendCommand(cmd, params);
      const ms = Math.round(performance.now() - t0);
      this.logCmd(`CMD ← ${label} ${ms}ms ${this.summarizeReply(reply)}`);
      return reply;
    } catch (error) {
      const ms = Math.round(performance.now() - t0);
      const msg = error instanceof Error ? error.message : String(error);
      this.logCmd(`CMD ✗ ${label} ${ms}ms ${msg}`);
      throw error;
    }
  }

  async connect(host: string): Promise<void> {
    this.clearAutoReconnect();
    this.intentionalClose = true; // Teardown darf keinen Auto-Reconnect auslösen
    this.teardownClient({ keepDesired: false });
    this.intentionalClose = false;
    this.everConnected = false;
    this.desiredHost = host.trim();
    this.host = this.desiredHost;
    await this.openClient(this.host, { initial: true });
  }

  /** Manuelles Trennen — stoppt Auto-Reconnect dauerhaft bis zum nächsten Verbinden. */
  disconnect(): void {
    this.intentionalClose = true;
    this.desiredHost = '';
    this.clearAutoReconnect();
    this.teardownClient({ keepDesired: false });
    this.update({
      connected: false,
      battery: null,
      temperature: null,
      stackingProgress: null,
      calibrationLabel: null,
      calibrated: false,
      gotoLabel: null,
      stackingLabel: null,
      deviceAlert: null,
    });
  }

  private async openClient(
    host: string,
    opts: { initial: boolean },
  ): Promise<void> {
    // reconnect:false — wir steuern max. 3 Versuche selbst (SDK würde sonst endlos retryen).
    const client = new DwarfClient({
      host,
      deviceType: DeviceType.DWARF3,
      reconnect: false,
    });
    this.client = client;
    this.host = host;

    client.ws.setConnectHandler(() => {
      const reconnected = this.everConnected;
      this.everConnected = true;
      this.reconnectAttempt = 0;
      this.clearAutoReconnectTimerOnly();
      this.update({
        connected: true,
        deviceAlert: reconnected
          ? { text: tef('dev.reconnected', { host: this.host }), level: 'ok' }
          : null,
      });
      if (reconnected) {
        void this.ensureLiveCameras().catch(() => {});
      }
    });
    client.ws.setDisconnectHandler(() => {
      if (this.intentionalClose) {
        this.update({ connected: false });
        return;
      }
      this.update({
        connected: false,
        deviceAlert: {
          text: this.everConnected ? te('dev.lost') : te('dev.fail'),
          level: 'error',
        },
      });
      if (this.everConnected) this.scheduleAutoReconnect();
    });

    this.bindNotifyHandlers(client);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.connect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `Timeout: Keine Antwort von ${host} nach ${CONNECT_TIMEOUT_MS / 1000} s (IP/WLAN prüfen)`,
                ),
              ),
            CONNECT_TIMEOUT_MS,
          );
        }),
      ]);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const text = /timeout|zeit|timed out/i.test(raw)
        ? raw
        : `Verbindung fehlgeschlagen: ${raw}`;
      if (opts.initial) {
        this.disconnect();
        throw new Error(text);
      }
      throw new Error(text);
    } finally {
      clearTimeout(timer);
    }

    this.startPing(client);
    // Keine Kamera-Befehle beim Connect — Auto-Live / startLive macht ensureLiveCameras
    // einmal sauber. Doppel-OPEN_CAMERA + 5s-Timeouts haben Tele-RTSP (454) nicht geholfen.
    this.logCmd('connect: WS+ping only (camera cmds deferred to live start)');
  }

  private bindNotifyHandlers(client: DwarfClient): void {
    // Proto BatteryInfo nutzt `percentage` (nicht `level`) — siehe notify.proto / dwarflab-viewer.
    client.on(Command.NOTIFY_ELE, (_packet, decoded) => {
      const d = decoded as { percentage?: number; level?: number };
      const value = d.percentage ?? d.level;
      if (value != null) this.update({ battery: value });
    });
    client.on(Command.NOTIFY_TEMPERATURE, (_packet, decoded) => {
      const { temperature } = decoded as { temperature?: number };
      if (temperature != null) this.update({ temperature });
    });
    client.on(Command.NOTIFY_PROGRASS_CAPTURE_RAW_LIVE_STACKING, (_packet, decoded) => {
      const d = decoded as { currentCount?: number; totalCount?: number; stackedCount?: number };
      const stacked = d.stackedCount ?? d.currentCount;
      const total = d.totalCount;
      if (stacked != null && total != null) this.update({ stackingProgress: { stacked, total } });
    });
    client.on(Command.NOTIFY_PROGRASS_WIDE_CAPTURE_RAW_LIVE_STACKING, (_packet, decoded) => {
      const d = decoded as { currentCount?: number; totalCount?: number; stackedCount?: number };
      const stacked = d.stackedCount ?? d.currentCount;
      const total = d.totalCount;
      if (stacked != null && total != null) this.update({ stackingProgress: { stacked, total } });
    });
    client.on(Command.NOTIFY_STATE_CAPTURE_RAW_LIVE_STACKING, (_packet, decoded) => {
      this.handleOpNotify('Stack', decoded, 'stackingLabel');
    });
    client.on(Command.NOTIFY_STATE_WIDE_CAPTURE_RAW_LIVE_STACKING, (_packet, decoded) => {
      this.handleOpNotify('Stack WW', decoded, 'stackingLabel');
    });
    client.on(Command.NOTIFY_STATE_ASTRO_CALIBRATION, (_packet, decoded) => {
      const d = decoded as { state?: number; plateSolvingTimes?: number; code?: number };
      const plate =
        d.plateSolvingTimes != null && d.plateSolvingTimes > 0
          ? ` · Plate ${d.plateSolvingTimes}`
          : '';
      this.update({
        calibrationLabel: `Kalibrierung: ${formatAstroState(d.state)}${plate}`,
      });
      this.alertFromNotifyCode(d.code, 'Kalibrierung');
      if (d.code != null && d.code < 0) {
        this.rejectCalibrationWait(
          calibrationFailedMessage(`${formatDwarfError(d.code)} (${d.code})`),
        );
      }
      if (d.state === 3 && !this.status.calibrated) {
        // Beendet ohne RESULT → oft Fehlschlag (drinnen / zu wenig Sterne)
        window.setTimeout(() => {
          if (!this.status.calibrated) {
            this.rejectCalibrationWait(calibrationFailedMessage('kein gültiges Ergebnis vom Gerät'));
          }
        }, 1500);
      }
    });
    client.on(Command.NOTIFY_STATE_ASTRO_GOTO, (_packet, decoded) => {
      const d = decoded as { state?: number; targetName?: string; code?: number };
      const target = d.targetName ? ` · ${d.targetName}` : '';
      this.update({
        gotoLabel: `GoTo: ${formatAstroState(d.state)}${target}`,
      });
      this.alertFromNotifyCode(d.code, 'GoTo');
      if (d.state === 3) {
        this.update({
          deviceAlert: { text: `GoTo beendet${target}`, level: 'info' },
        });
      }
    });
    client.on(Command.NOTIFY_CALIBRATION_RESULT, (_packet, decoded) => {
      const d = decoded as { azi?: number; alt?: number };
      if (d.azi == null && d.alt == null) return;
      const azi = d.azi != null ? `Az ${d.azi.toFixed(2)}°` : '';
      const alt = d.alt != null ? `Alt ${d.alt.toFixed(2)}°` : '';
      this.update({
        calibrated: true,
        deviceAlert: {
          text: `Kalibrierung OK · ${[azi, alt].filter(Boolean).join(' · ')}`,
          level: 'ok',
        },
        calibrationLabel: 'Kalibrierung: erfolgreich',
      });
      this.resolveCalibrationWait();
    });
  }

  private resolveCalibrationWait(): void {
    const w = this.calibWait;
    this.calibWait = null;
    w?.resolve();
  }

  private rejectCalibrationWait(message: string): void {
    const text = /konnte nicht kalibriert/i.test(message)
      ? message
      : calibrationFailedMessage(message);
    const w = this.calibWait;
    this.calibWait = null;
    const alreadyFailed = this.status.calibrationLabel === 'Kalibrierung: fehlgeschlagen';
    // Nur einmal melden — sonst spammt jeder späte Notify / zweiter Reject die Leiste.
    if (!alreadyFailed) {
      this.reportError(text);
      this.update({ calibrationLabel: 'Kalibrierung: fehlgeschlagen' });
    }
    w?.reject(new Error(text));
  }

  private teardownClient(opts: { keepDesired: boolean }): void {
    this.stopPing();
    const client = this.client;
    this.client = null;
    if (!opts.keepDesired) {
      this.host = '';
      this.everConnected = false;
    }
    if (client?.connected) {
      client.focus.stopManualContinuous().catch(() => {});
    }
    client?.disconnect();
  }

  private startPing(client: DwarfClient): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      try {
        if (!this.client || this.client !== client) return;
        client.ws.sendRawText('ping');
      } catch {
        // ignore
      }
    }, 5000);
  }

  private stopPing(): void {
    if (this.pingTimer != null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearAutoReconnectTimerOnly(): void {
    if (this.reconnectTimer != null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearAutoReconnect(): void {
    this.clearAutoReconnectTimerOnly();
    this.reconnectAttempt = 0;
    this.reconnectBusy = false;
  }

  /** Nur nach unerwartetem Abbruch; max. MAX_AUTO_RECONNECT Versuche, nie nach manuellem Trennen. */
  private scheduleAutoReconnect(): void {
    if (this.intentionalClose || !this.desiredHost) return;
    if (this.reconnectTimer != null || this.reconnectBusy) return;
    if (this.status.connected) return;

    if (this.reconnectAttempt >= MAX_AUTO_RECONNECT) {
      this.giveUpAutoReconnect();
      return;
    }

    const attempt = this.reconnectAttempt + 1;
    const delay = Math.min(2000 * 2 ** Math.min(attempt - 1, 2), 10000);
    this.reconnectAttempt = attempt;
    this.update({
      connected: false,
      deviceAlert: {
        text: tef('dev.reconnectIn', {
          sec: Math.round(delay / 1000),
          n: attempt,
          max: MAX_AUTO_RECONNECT,
        }),
        level: 'info',
      },
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.runAutoReconnect();
    }, delay);
  }

  private giveUpAutoReconnect(): void {
    this.clearAutoReconnectTimerOnly();
    this.reconnectBusy = false;
    this.desiredHost = '';
    this.intentionalClose = true;
    this.teardownClient({ keepDesired: false });
    this.update({
      connected: false,
      battery: null,
      temperature: null,
      stackingProgress: null,
      calibrationLabel: null,
      calibrated: false,
      gotoLabel: null,
      stackingLabel: null,
      deviceAlert: {
        text: tef('dev.reconnectGiveUp', { max: MAX_AUTO_RECONNECT }),
        level: 'error',
      },
    });
  }

  private async runAutoReconnect(): Promise<void> {
    if (this.intentionalClose || !this.desiredHost) return;
    if (this.status.connected) {
      this.reconnectAttempt = 0;
      return;
    }

    const host = this.desiredHost;
    const attempt = this.reconnectAttempt;
    this.reconnectBusy = true;
    this.update({
      deviceAlert: {
        text: tef('dev.reconnectTry', { n: attempt, max: MAX_AUTO_RECONNECT, host }),
        level: 'info',
      },
    });

    try {
      this.intentionalClose = true; // Teardown nicht als Drop werten
      this.teardownClient({ keepDesired: true });
      this.intentionalClose = false;
      await this.openClient(host, { initial: false });

      this.reconnectAttempt = 0;
      this.update({
        connected: true,
        deviceAlert: { text: tef('dev.reconnected', { host }), level: 'ok' },
      });
      await this.ensureLiveCameras().catch(() => {});
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      this.update({
        connected: false,
        deviceAlert: {
          text: tef('dev.reconnectFail', { n: attempt, max: MAX_AUTO_RECONNECT, msg: raw }),
          level: 'error',
        },
      });
      this.reconnectBusy = false;
      if (this.reconnectAttempt >= MAX_AUTO_RECONNECT) {
        this.giveUpAutoReconnect();
      } else {
        this.scheduleAutoReconnect();
      }
      return;
    } finally {
      this.reconnectBusy = false;
    }
  }

  async takePhoto(target: 'tele' | 'wide' = 'tele'): Promise<void> {
    const client = this.require();
    await client.taskCenter.switchShootingTech(ShootingTech.SINGLE_SHOT);
    const cam = target === 'tele' ? client.cameraTele : client.cameraWide;
    const reply = await cam.takePhoto();
    assertReplyOk(reply, 'Foto');
  }

  get isCapturing(): boolean {
    return this.capturing;
  }

  /**
   * Auslöser wie in der offiziellen App:
   * Anzahl 1 → Einzelbild; Anzahl > 1 → Live-Stacking Start/Stopp.
   */
  async shutter(
    target: 'tele' | 'wide',
    irIndex: number,
  ): Promise<'photo' | 'stack-start' | 'stack-stop'> {
    const client = this.require();
    const count = this.shotCount;

    if (this.capturing) {
      if (target === 'wide') {
        const reply = await client.astro.stopWideLiveStacking();
        assertReplyOk(reply, 'Stack stoppen');
      } else {
        await this.stopLiveStacking();
      }
      this.capturing = false;
      this.update({
        stackingLabel: 'Stack: stopped',
        deviceAlert: { text: te('dev.captureStop'), level: 'info' },
      });
      return 'stack-stop';
    }

    if (count <= 1) {
      await this.takePhoto(target);
      this.update({
        deviceAlert: {
          text: tef('dev.photoOk', { cam: target === 'tele' ? 'T' : 'W' }),
          level: 'ok',
        },
      });
      return 'photo';
    }

    await this.setBurstCount(target, count);
    await client.taskCenter.switchShootingTech(ShootingTech.STACKING);
    if (target === 'wide') {
      const reply = await client.astro.startWideLiveStacking(false);
      assertReplyOk(reply, 'Live-Stacking starten');
    } else {
      await this.startLiveStacking(irIndex);
    }
    this.capturing = true;
    const cam = target === 'tele' ? 'T' : 'W';
    this.update({
      stackingLabel: `Stack: running · ${count}`,
      deviceAlert: {
        text: tef('dev.stackStart', { count, cam }),
        level: 'info',
      },
    });
    return 'stack-start';
  }

  async autoFocus(): Promise<void> {
    const reply = await this.require().focus.autoFocus();
    assertReplyOk(reply, 'Autofokus');
  }

  /** direction: 0 oder 1 (Geräte-Konvention näher/weiter). */
  async focusStep(direction: 0 | 1): Promise<void> {
    const reply = await this.require().focus.manualSingleStep(direction);
    assertReplyOk(reply, 'Fokus');
  }

  async focusHoldStart(direction: 0 | 1): Promise<void> {
    const reply = await this.require().focus.startManualContinuous(direction);
    assertReplyOk(reply, 'Fokus');
  }

  async focusHoldStop(): Promise<void> {
    if (this.client?.connected) {
      const reply = await this.client.focus.stopManualContinuous();
      assertReplyOk(reply, 'Fokus-Stopp');
    }
  }

  /** Winkel in Grad: 0 = rechts, 90 = oben. Stärke 0..1. */
  async move(angle: number, strength: number): Promise<void> {
    await this.require().motor.joystick(angle, strength);
  }

  async stopMove(): Promise<void> {
    if (this.client?.connected) await this.client.motor.joystickStop();
  }

  /** cameraType: 0 = Tele, 1 = Wide (SDK ParamsModule / V3). */
  async setAutoParams(target: 'tele' | 'wide'): Promise<void> {
    const reply = await this.require().params.setAutoParams(target === 'tele' ? 0 : 1);
    assertReplyOk(reply, 'Auto-Parameter');
  }

  /**
   * Belichtungsmodus. V3 steuert Manual über PARAM_SET_EXPOSURE.mode;
   * V2-Befehl bleibt best-effort für ältere Firmwares.
   */
  async setExposureMode(target: 'tele' | 'wide', mode: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    await cam.setExposureMode(mode).catch(() => null);
  }

  /**
   * Belichtung (V3 CAMERA_PARAMS): Firmware-Index, z. B. 111 = 0.5 s.
   * Offizielle App nutzt PARAM_SET_EXPOSURE (16700), nicht die V2 TELE_SET_EXP.
   */
  async setExposure(
    target: 'tele' | 'wide',
    value: number,
    opts: { scene?: 'photo' | 'astro'; mode?: number } = {},
  ): Promise<void> {
    if (!this.allows('exposureGain')) {
      this.logCmd(`diag: skip PARAM_SET_EXPOSURE (${target})`);
      return;
    }
    const scene = opts.scene ?? 'photo';
    const mode = opts.mode ?? 1; // 1 = manuell (App-Capture)
    const paramId = packParamId({
      modeId: scene === 'astro' ? 2 : 1,
      sectionId: ParamSection.GENERAL,
      cameraId: target === 'tele' ? ParamCamera.TELE : ParamCamera.WIDE,
      paramId: 1,
    });
    const reply = await this.deviceCommand(Command.PARAM_SET_EXPOSURE, {
      paramId,
      mode,
      value,
    });
    assertReplyOk(reply, 'Belichtung');
  }

  /** Gain (V3): Anzeigewert 0…240. */
  async setGain(
    target: 'tele' | 'wide',
    value: number,
    opts: { scene?: 'photo' | 'astro'; mode?: number } = {},
  ): Promise<void> {
    if (!this.allows('exposureGain')) {
      this.logCmd(`diag: skip PARAM_SET_GAIN (${target})`);
      return;
    }
    const scene = opts.scene ?? 'photo';
    const mode = opts.mode ?? 1;
    const paramId = packParamId({
      modeId: scene === 'astro' ? 2 : 1,
      sectionId: ParamSection.GENERAL,
      cameraId: target === 'tele' ? ParamCamera.TELE : ParamCamera.WIDE,
      paramId: 2,
    });
    const reply = await this.deviceCommand(Command.PARAM_SET_GAIN, {
      paramId,
      mode,
      value,
    });
    assertReplyOk(reply, 'Gain');
  }

  /**
   * Live-Preview sichtbar machen: Photo-Mode + manuelle Belichtung/Gain für T und W.
   * Ohne V3-PARAM bleibt der RTSP-Stream oft meanY≈1 (Schwarz/Rauschen).
   */
  async applyLivePreviewExposure(settings: {
    teleExpIndex: number;
    wideExpIndex: number;
    teleGain: number;
    wideGain: number;
    /** false = nur Werte setzen; ein Moduswechsel im laufenden Stream wird vermieden. */
    switchMode?: boolean;
  }): Promise<void> {
    const ignore = () => {};
    if (settings.switchMode !== false) {
      if (this.allows('switchShootingMode')) {
        await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_MODE, { mode: 1 }).catch(ignore);
      } else {
        this.logCmd('diag: skip switchShootingMode');
      }
      if (this.allows('switchShootingTech')) {
        await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_TECH, {
          tech: ShootingTech.SINGLE_SHOT,
        }).catch(ignore);
      } else {
        this.logCmd('diag: skip switchShootingTech');
      }
    }
    if (!this.allows('exposureGain')) {
      this.logCmd('diag: skip exposure/gain preview');
      return;
    }
    await this.setExposure('tele', settings.teleExpIndex, { scene: 'photo', mode: 1 });
    await this.setGain('tele', settings.teleGain, { scene: 'photo', mode: 1 });
    await this.setExposure('wide', settings.wideExpIndex, { scene: 'photo', mode: 1 });
    await this.setGain('wide', settings.wideGain, { scene: 'photo', mode: 1 });
  }

  /**
   * Bildanzahl (Burst/Stack-N). SDK mappt auf nächstes Burst-Gear (3…900);
   * UI erlaubt 1…999 wie die offizielle App.
   */
  async setBurstCount(target: 'tele' | 'wide', shots: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    await cam.setBurstCount(shots);
  }

  /**
   * IR-Filter nur Tele. Proto-Feld heißt `value` (SDK-Helper sendet fälschlich `mode`).
   * Werte laut Community/UI: 0 = VIS, 1 = Astro, 2 = Duo-Band (HO).
   */
  async setFilter(value: number): Promise<void> {
    const reply = await this.require().sendCommand(Command.CAMERA_TELE_SET_IRCUT, { value });
    assertReplyOk(reply, 'Filter');
  }

  /** Aktuelle Bildanzahl für Stack-Start (lokal gehalten, bis Gerät sie per Notify meldet). */
  getShotCount(): number {
    return this.shotCount;
  }

  setShotCountLocal(count: number): void {
    this.shotCount = count;
  }

  /** Tele/Wide RTSP (H.265) erneut öffnen — vor Live-Start. */
  async ensureLiveCameras(): Promise<void> {
    const ignore = () => {};
    if (this.allows('enterCamera')) {
      await this.deviceCommand(Command.TASK_MANAGER_ENTER_CAMERA, {
        clientParam: { encodeType: 1 },
      }).catch(ignore);
    } else this.logCmd('diag: skip ENTER_CAMERA');
    if (this.allows('switchShootingMode')) {
      await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_MODE, { mode: 1 }).catch(ignore);
    } else this.logCmd('diag: skip switchShootingMode');
    if (this.allows('switchShootingTech')) {
      await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_TECH, {
        tech: ShootingTech.SINGLE_SHOT,
      }).catch(ignore);
    } else this.logCmd('diag: skip switchShootingTech');
    if (this.allows('openCameraTele')) {
      await this.deviceCommand(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
      // Kick bewusst später (nach Proxy/T-Connect) — vor dem Proxy half derselbe Wert nicht.
    } else this.logCmd('diag: skip OPEN_CAMERA T');
    if (this.allows('openCameraWide')) {
      await this.deviceCommand(Command.CAMERA_WIDE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
    } else this.logCmd('diag: skip OPEN_CAMERA W');
    await this.tuneLiveStreams().catch(ignore);
  }

  /**
   * Tele-RTSP anschubsen. Log 18:39: 108→111 sofort zurück = weiter 454;
   * manueller Sprung auf 69 (und dort lassen) während T connected = Live.
   * Deshalb: großer Delta, Pause, dann Ziel — oder nur Ziel wenn schon geprimed.
   */
  async kickTeleRtsp(
    expIndex = 111,
    gain = 120,
    opts?: { alreadyPrimed?: boolean },
  ): Promise<void> {
    if (!this.allows('exposureGain')) {
      this.logCmd('diag: skip tele RTSP kick (exposure/gain)');
      return;
    }
    // ~14 Tele-Schritte: 111 (0.5s) → 69 (1/50) — wie der erfolgreiche Slider.
    const wake = expIndex >= 42 ? expIndex - 42 : Math.min(150, expIndex + 42);
    if (opts?.alreadyPrimed) {
      this.logCmd(`tele RTSP settle: → ${expIndex} (gain ${gain})`);
      await this.setExposure('tele', expIndex, { scene: 'photo', mode: 1 });
      await this.setGain('tele', gain, { scene: 'photo', mode: 1 });
      return;
    }
    this.logCmd(`tele RTSP nudge: ${wake} → dwell → ${expIndex} (gain ${gain})`);
    await this.setExposure('tele', wake, { scene: 'photo', mode: 1 });
    await new Promise((r) => setTimeout(r, 750));
    await this.setExposure('tele', expIndex, { scene: 'photo', mode: 1 });
    await this.setGain('tele', gain, { scene: 'photo', mode: 1 });
  }

  /**
   * RTSP-Routen neu publizieren (Firmware droppt oft /ch0 nach Ops).
   * Wie dwarflab-viewer rearmCameraRoutes.
   */
  async rearmStreams(which: 'tele' | 'wide' | 'both' = 'both'): Promise<string> {
    const ignore = () => {};
    const open = async (label: string, flag: DiagCmdFlag, cmd: Command): Promise<string> => {
      if (!this.allows(flag)) {
        this.logCmd(`diag: skip OPEN_CAMERA ${label}`);
        return `OPEN_CAMERA ${label}: skipped (diag)`;
      }
      try {
        const reply = (await this.deviceCommand(cmd, { rtspEncodeType: 1 })) as {
          code?: number;
        } | null;
        return `OPEN_CAMERA ${label}: code ${reply?.code ?? 0}`;
      } catch (error) {
        return `OPEN_CAMERA ${label}: ${error instanceof Error ? error.message : String(error)}`;
      }
    };
    const jobs: Promise<string>[] = [];
    if (which === 'tele' || which === 'both') {
      jobs.push(open('T', 'openCameraTele', Command.CAMERA_TELE_OPEN_CAMERA));
    }
    if (which === 'wide' || which === 'both') {
      jobs.push(open('W', 'openCameraWide', Command.CAMERA_WIDE_OPEN_CAMERA));
    }
    const report = await Promise.all(jobs);
    if (which === 'tele' || which === 'both') {
      await this.kickTeleRtsp().catch(ignore);
    }
    await this.tuneLiveStreams().catch(ignore);
    return report.join(' · ');
  }

  /**
   * Preview-Qualität best-effort (fire-and-forget).
   * SET_RTSP_BITRATE weggelassen: am Gerät oft 5s-Timeout ohne Nutzen, blockierte früher den Start.
   */
  private async tuneLiveStreams(): Promise<void> {
    if (!this.allows('streamTune')) {
      this.logCmd('diag: skip bitrate/preview quality');
      return;
    }
    await this.deviceCommand(
      Command.CAMERA_TELE_SET_PREVIEW_QUALITY,
      { level: 0, quality: 100 },
      { noWait: true },
    );
    await this.deviceCommand(
      Command.CAMERA_WIDE_SET_PREVIEW_QUALITY,
      { level: 0, quality: 100 },
      { noWait: true },
    );
  }

  /**
   * Einzelnen Diagnose-Befehl jetzt senden (Watch-Only-Probe).
   * Umgeht die Flag-Sperre bewusst — der User hat den Schalter betätigt.
   */
  async runDiagProbe(flag: DiagCmdFlag): Promise<string> {
    const ignoreMsg = (error: unknown) =>
      error instanceof Error ? error.message : String(error);
    try {
      switch (flag) {
        case 'enterCamera':
          await this.deviceCommand(Command.TASK_MANAGER_ENTER_CAMERA, {
            clientParam: { encodeType: 1 },
          });
          return 'ENTER_CAMERA sent';
        case 'switchShootingMode':
          await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_MODE, { mode: 1 });
          return 'switchShootingMode(1) sent';
        case 'switchShootingTech':
          await this.deviceCommand(Command.TASK_MANAGER_SWITCH_SHOOTING_TECH, {
            tech: ShootingTech.SINGLE_SHOT,
          });
          return 'switchShootingTech(SINGLE_SHOT) sent';
        case 'openCameraTele':
          await this.deviceCommand(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 });
          return 'OPEN_CAMERA T sent';
        case 'openCameraWide':
          await this.deviceCommand(Command.CAMERA_WIDE_OPEN_CAMERA, { rtspEncodeType: 1 });
          return 'OPEN_CAMERA W sent';
        case 'exposureGain': {
          const paramExp = packParamId({
            modeId: 1,
            sectionId: ParamSection.GENERAL,
            cameraId: ParamCamera.TELE,
            paramId: 1,
          });
          const paramGain = packParamId({
            modeId: 1,
            sectionId: ParamSection.GENERAL,
            cameraId: ParamCamera.TELE,
            paramId: 2,
          });
          await this.deviceCommand(Command.PARAM_SET_EXPOSURE, {
            paramId: paramExp,
            mode: 1,
            value: 111,
          });
          await this.deviceCommand(Command.PARAM_SET_GAIN, {
            paramId: paramGain,
            mode: 1,
            value: 120,
          });
          return 'exposure/gain T (0.5s / 120) sent';
        }
        case 'streamTune':
          await this.deviceCommand(
            Command.CAMERA_TELE_SET_PREVIEW_QUALITY,
            { level: 0, quality: 100 },
            { noWait: true },
          );
          return 'preview quality (tele) sent';
        default:
          return `unknown flag ${flag as string}`;
      }
    } catch (error) {
      return `${flag}: ${ignoreMsg(error)}`;
    }
  }

  async setLocation(lon: number, lat: number, altitude?: number): Promise<void> {
    const reply = await this.require().system.setLocation(lon, lat, altitude);
    assertReplyOk(reply, 'Standort');
    this.update({
      deviceAlert: {
        text: `Standort übernommen: ${lat.toFixed(4)}, ${lon.toFixed(4)}`,
        level: 'ok',
      },
    });
  }

  async startCalibration(lon: number, lat: number): Promise<void> {
    // SDK: sendCommandNoWait — Kalibrierung ist langlaufend; sync Wait → 10s-Timeout.
    await this.deviceCommand(Command.ASTRO_START_CALIBRATION, { lon, lat }, { noWait: true });
    this.update({
      calibrationLabel: 'Kalibrierung: läuft',
      deviceAlert: {
        text: 'Kalibrierung läuft (rotes Licht am Gerät ist in Astro normal) — warte auf Ergebnis…',
        level: 'info',
      },
    });
  }

  async stopCalibration(): Promise<void> {
    this.rejectCalibrationWait('Kalibrierung abgebrochen');
    await this.deviceCommand(Command.ASTRO_STOP_CALIBRATION, {}, { noWait: true }).catch(() => {});
  }

  /**
   * Wie die offizielle App: fehlt die Kalibrierung, vor GoTo automatisch starten
   * und auf NOTIFY_CALIBRATION_RESULT warten (nicht auf CMD-Antwort).
   */
  async ensureCalibrated(lon: number, lat: number, timeoutMs = 180_000): Promise<void> {
    if (this.status.calibrated) return;
    if (this.ensureCalibInFlight) {
      await this.ensureCalibInFlight;
      if (!this.status.calibrated) {
        this.failGoto(new Error(calibrationFailedMessage('GoTo abgebrochen')));
      }
      return;
    }
    this.ensureCalibInFlight = this.runEnsureCalibrated(lon, lat, timeoutMs).finally(() => {
      this.ensureCalibInFlight = null;
    });
    await this.ensureCalibInFlight;
  }

  private async runEnsureCalibrated(lon: number, lat: number, timeoutMs: number): Promise<void> {
    if (this.status.calibrated) return;
    this.update({
      deviceAlert: {
        text: 'Auto-Kalibrierung… braucht Sternenhimmel (drinnen scheitert sie — Gerät blinkt dann oft rot).',
        level: 'info',
      },
      calibrationLabel: 'Kalibrierung: läuft (auto vor GoTo)',
    });
    try {
      await this.startCalibration(lon, lat);
    } catch (error) {
      this.failGoto(error);
    }
    try {
      await new Promise<void>((resolve, reject) => {
        if (this.status.calibrated) {
          resolve();
          return;
        }
        const timer = window.setTimeout(() => {
          void this.deviceCommand(Command.ASTRO_STOP_CALIBRATION, {}, { noWait: true }).catch(
            () => {},
          );
          this.rejectCalibrationWait(
            calibrationFailedMessage('Zeitüberschreitung — Fokus/Himmel prüfen'),
          );
        }, timeoutMs);
        this.calibWait = {
          resolve: () => {
            window.clearTimeout(timer);
            resolve();
          },
          reject: (error) => {
            window.clearTimeout(timer);
            reject(error);
          },
        };
      });
    } catch (error) {
      this.failGoto(error);
    }
  }

  /** Fehler dauerhaft in Atlas-Status legen (sonst überschreibt alter deviceAlert die Leiste). */
  reportError(text: string): void {
    this.update({ deviceAlert: { text, level: 'error' } });
  }

  private failGoto(error: unknown): never {
    const text = formatThrownDeviceError(error);
    this.reportError(text);
    throw new Error(text);
  }

  async gotoDSO(
    ra: number,
    dec: number,
    targetName?: string,
    opts?: { lon: number; lat: number },
  ): Promise<void> {
    if (opts) await this.ensureCalibrated(opts.lon, opts.lat);
    else if (!this.status.calibrated) {
      this.failGoto(
        new Error('GoTo: Standort/Koordinaten fehlen für Auto-Kalibrierung'),
      );
    }
    try {
      // SDK: GoTo ebenfalls noWait — Ergebnis kommt per NOTIFY_STATE_ASTRO_GOTO.
      await this.deviceCommand(
        Command.ASTRO_START_GOTO_DSO,
        { ra, dec, targetName },
        { noWait: true },
      );
    } catch (error) {
      this.failGoto(error);
    }
    this.update({
      gotoLabel: `GoTo: läuft${targetName ? ` · ${targetName}` : ''}`,
      deviceAlert: { text: `GoTo gestartet${targetName ? `: ${targetName}` : ''}`, level: 'info' },
    });
  }

  async gotoSolarSystem(index: number, lon: number, lat: number, targetName?: string): Promise<void> {
    await this.ensureCalibrated(lon, lat);
    try {
      await this.deviceCommand(
        Command.ASTRO_START_GOTO_SOLAR_SYSTEM,
        { index, lon, lat, targetName },
        { noWait: true },
      );
    } catch (error) {
      this.failGoto(error);
    }
    this.update({
      gotoLabel: `GoTo: läuft${targetName ? ` · ${targetName}` : ''}`,
      deviceAlert: { text: `GoTo gestartet${targetName ? `: ${targetName}` : ''}`, level: 'info' },
    });
  }

  async stopGoto(): Promise<void> {
    const reply = await this.require().astro.stopGoto();
    assertReplyOk(reply, 'GoTo stoppen');
  }

  /**
   * Nach Kalibrierung/GoTo: Firmware gibt die Kamera wieder für Live frei.
   * Ohne GO_LIVE bleibt die RTSP-Vorschau oft schwarz („Kameras aus“).
   */
  async goLive(): Promise<void> {
    const ignore = () => {};
    await this.deviceCommand(Command.ASTRO_GO_LIVE).catch(ignore);
    await this.deviceCommand(Command.ASTRO_WIDE_GO_LIVE).catch(ignore);
  }

  /** Tele Live-Stacking. irIndex = aktueller Filter 0/1/2; forceStart bewusst aus. */
  async startLiveStacking(irIndex: number): Promise<void> {
    const reply = await this.require().sendCommand(Command.ASTRO_START_CAPTURE_RAW_LIVE_STACKING, {
      irIndex,
      forceStart: false,
    });
    assertReplyOk(reply, 'Live-Stacking starten');
    this.update({
      stackingLabel: 'Stack: läuft',
      deviceAlert: { text: 'Live-Stacking gestartet', level: 'info' },
    });
  }

  async stopLiveStacking(): Promise<void> {
    const reply = await this.require().sendCommand(Command.ASTRO_STOP_CAPTURE_RAW_LIVE_STACKING);
    assertReplyOk(reply, 'Live-Stacking stoppen');
    this.capturing = false;
  }

  private handleOpNotify(
    prefix: string,
    decoded: unknown,
    field: 'stackingLabel',
  ): void {
    const d = decoded as { state?: number; code?: number };
    this.update({ [field]: `${prefix}: ${formatAstroState(d.state)}` });
    this.alertFromNotifyCode(d.code, prefix);
  }

  private alertFromNotifyCode(code: number | undefined, action: string): void {
    if (code == null || code >= 0) return;
    const mapped = formatDwarfError(code);
    const text =
      action === 'Kalibrierung'
        ? calibrationFailedMessage(`${mapped} (${code})`)
        : `${action}: ${mapped} (${code})`;
    this.update({
      deviceAlert: { text, level: 'error' },
    });
  }

  private require(): DwarfClient {
    if (!this.client?.connected) throw new Error('Nicht verbunden');
    return this.client;
  }

  private update(change: Partial<DwarfStatus>): void {
    this.status = { ...this.status, ...change };
    this.onStatus(this.status);
  }
}
