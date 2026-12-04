import { Command, DeviceType, DwarfClient } from '@alikh/dwarflab-sdk';
import { assertReplyOk, formatAstroState, formatDwarfError } from './dwarf-errors';

const CONNECT_TIMEOUT_MS = 8000;
/** Max. Auto-Reconnect-Versuche nach unerwartetem Abbruch; danach manuell verbinden. */
const MAX_AUTO_RECONNECT = 3;

export interface DwarfStatus {
  connected: boolean;
  battery: number | null;
  temperature: number | null;
  stackingProgress: { stacked: number; total: number } | null;
  calibrationLabel: string | null;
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
    gotoLabel: null,
    stackingLabel: null,
    deviceAlert: null,
  };
  private host = '';
  /** Host, den wir halten wollen — Auto-Reconnect nutzt das bis manuelles Trennen. */
  private desiredHost = '';
  /** true = Trennen/Neustart durch uns — kein Auto-Reconnect. */
  private intentionalClose = false;
  private everConnected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private reconnectBusy = false;

  constructor(private readonly onStatus: (status: DwarfStatus) => void) {}

  get currentHost(): string {
    return this.host;
  }

  get connected(): boolean {
    return this.status.connected;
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
          ? { text: `Wiederverbunden mit ${this.host}`, level: 'ok' }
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
          text: this.everConnected
            ? 'Verbindung unterbrochen (Timeout / Netzwerk) — Auto-Reconnect…'
            : 'Verbindung fehlgeschlagen (Timeout / Gerät nicht erreichbar)',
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

    // Kamera-Modus + Tele/Wide öffnen (H.265), Antworten nicht abwarten — wie dwarflab-viewer.
    const ignore = () => {};
    client.sendCommandNoWait(Command.TASK_MANAGER_ENTER_CAMERA, { clientParam: { encodeType: 1 } }).catch(ignore);
    client.sendCommandNoWait(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
    client.sendCommandNoWait(Command.CAMERA_WIDE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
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
      if (d.state === 3) {
        this.update({
          deviceAlert: {
            text: 'Kalibrierung beendet — Ergebnis prüfen (bei Fehler erneut versuchen)',
            level: 'info',
          },
        });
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
        deviceAlert: {
          text: `Kalibrierung OK · ${[azi, alt].filter(Boolean).join(' · ')}`,
          level: 'ok',
        },
        calibrationLabel: 'Kalibrierung: erfolgreich',
      });
    });
  }

  private teardownClient(opts: { keepDesired: boolean }): void {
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
        text: `Auto-Reconnect in ${Math.round(delay / 1000)} s (Versuch ${attempt}/${MAX_AUTO_RECONNECT})…`,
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
      gotoLabel: null,
      stackingLabel: null,
      deviceAlert: {
        text: `Auto-Reconnect aufgegeben nach ${MAX_AUTO_RECONNECT} Versuchen — bitte manuell verbinden`,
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
        text: `Auto-Reconnect Versuch ${attempt}/${MAX_AUTO_RECONNECT} mit ${host}…`,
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
        deviceAlert: { text: `Wiederverbunden mit ${host}`, level: 'ok' },
      });
      await this.ensureLiveCameras().catch(() => {});
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      this.update({
        connected: false,
        deviceAlert: {
          text: `Auto-Reconnect ${attempt}/${MAX_AUTO_RECONNECT} fehlgeschlagen: ${raw}`,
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

  async takePhoto(): Promise<void> {
    const reply = await this.require().cameraTele.takePhoto();
    assertReplyOk(reply, 'Foto');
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

  /** cameraType: 0 = Tele, 1 = Wide (SDK ParamsModule). */
  async setAutoParams(target: 'tele' | 'wide'): Promise<void> {
    const reply = await this.require().params.setAutoParams(target === 'tele' ? 0 : 1);
    assertReplyOk(reply, 'Auto-Parameter');
  }

  /** mode: 0 = Auto, 1 = Manuell (übliche DWARF-Konvention). */
  async setExposureMode(target: 'tele' | 'wide', mode: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    const reply = await cam.setExposureMode(mode);
    assertReplyOk(reply, 'Belichtungsmodus');
  }

  async setExposure(target: 'tele' | 'wide', value: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    const reply = await cam.setExposure(value);
    assertReplyOk(reply, 'Belichtung');
  }

  async setGain(target: 'tele' | 'wide', value: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    const reply = await cam.setGain(value);
    assertReplyOk(reply, 'Gain');
  }

  /**
   * IR-Filter nur Tele. Proto-Feld heißt `value` (SDK-Helper sendet fälschlich `mode`).
   * Werte laut Community/UI: 0 = VIS, 1 = ASTRO, 2 = DUO.
   */
  async setFilter(value: number): Promise<void> {
    const reply = await this.require().sendCommand(Command.CAMERA_TELE_SET_IRCUT, { value });
    assertReplyOk(reply, 'Filter');
  }

  /** Tele/Wide RTSP (H.265) erneut öffnen — vor Live-Start. */
  async ensureLiveCameras(): Promise<void> {
    const client = this.require();
    const ignore = () => {};
    await client
      .sendCommand(Command.TASK_MANAGER_ENTER_CAMERA, { clientParam: { encodeType: 1 } })
      .catch(ignore);
    await client
      .sendCommand(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 })
      .catch(ignore);
    await client
      .sendCommand(Command.CAMERA_WIDE_OPEN_CAMERA, { rtspEncodeType: 1 })
      .catch(ignore);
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
    const reply = await this.require().sendCommand(Command.ASTRO_START_CALIBRATION, { lon, lat });
    assertReplyOk(reply, 'Kalibrierung starten');
    this.update({
      calibrationLabel: 'Kalibrierung: läuft',
      deviceAlert: { text: 'Kalibrierung gestartet — warte auf Gerät…', level: 'info' },
    });
  }

  async stopCalibration(): Promise<void> {
    const reply = await this.require().astro.stopCalibration();
    assertReplyOk(reply, 'Kalibrierung stoppen');
  }

  async gotoDSO(ra: number, dec: number, targetName?: string): Promise<void> {
    const reply = await this.require().sendCommand(Command.ASTRO_START_GOTO_DSO, {
      ra,
      dec,
      targetName,
    });
    assertReplyOk(reply, 'GoTo');
    this.update({
      gotoLabel: `GoTo: läuft${targetName ? ` · ${targetName}` : ''}`,
      deviceAlert: { text: `GoTo gestartet${targetName ? `: ${targetName}` : ''}`, level: 'info' },
    });
  }

  async gotoSolarSystem(index: number, lon: number, lat: number, targetName?: string): Promise<void> {
    const reply = await this.require().sendCommand(Command.ASTRO_START_GOTO_SOLAR_SYSTEM, {
      index,
      lon,
      lat,
      targetName,
    });
    assertReplyOk(reply, 'GoTo Sonnensystem');
    this.update({
      gotoLabel: `GoTo: läuft${targetName ? ` · ${targetName}` : ''}`,
      deviceAlert: { text: `GoTo gestartet${targetName ? `: ${targetName}` : ''}`, level: 'info' },
    });
  }

  async stopGoto(): Promise<void> {
    const reply = await this.require().astro.stopGoto();
    assertReplyOk(reply, 'GoTo stoppen');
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
    this.update({
      deviceAlert: {
        text: `${action}: ${formatDwarfError(code)} (${code})`,
        level: 'error',
      },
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
