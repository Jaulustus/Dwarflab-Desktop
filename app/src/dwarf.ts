import { Command, DeviceType, DwarfClient } from '@alikh/dwarflab-sdk';

const CONNECT_TIMEOUT_MS = 8000;

export interface DwarfStatus {
  connected: boolean;
  battery: number | null;
  temperature: number | null;
  stackingProgress: { stacked: number; total: number } | null;
}

/** Einzige Stelle der App, die die SDK kennt. Nutzt den WebSocket der Webview. */
export class DwarfService {
  private client: DwarfClient | null = null;
  private status: DwarfStatus = {
    connected: false,
    battery: null,
    temperature: null,
    stackingProgress: null,
  };
  private host = '';

  constructor(private readonly onStatus: (status: DwarfStatus) => void) {}

  get currentHost(): string {
    return this.host;
  }

  async connect(host: string): Promise<void> {
    this.disconnect();
    this.host = host.trim();

    const client = new DwarfClient({
      host: this.host,
      deviceType: DeviceType.DWARF3,
      reconnect: true,
    });
    this.client = client;

    client.ws.setConnectHandler(() => this.update({ connected: true }));
    client.ws.setDisconnectHandler(() => this.update({ connected: false }));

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

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.connect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Keine Antwort vom DWARF')), CONNECT_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      this.disconnect();
      throw error;
    } finally {
      clearTimeout(timer);
    }

    // Kamera-Modus + Tele/Wide öffnen (H.265), Antworten nicht abwarten — wie dwarflab-viewer.
    const ignore = () => {};
    client.sendCommandNoWait(Command.TASK_MANAGER_ENTER_CAMERA, { clientParam: { encodeType: 1 } }).catch(ignore);
    client.sendCommandNoWait(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
    client.sendCommandNoWait(Command.CAMERA_WIDE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
  }

  disconnect(): void {
    const client = this.client;
    this.client = null;
    this.host = '';
    client?.disconnect();
    this.update({
      connected: false,
      battery: null,
      temperature: null,
      stackingProgress: null,
    });
  }

  async takePhoto(): Promise<void> {
    await this.require().cameraTele.takePhoto();
  }

  async autoFocus(): Promise<void> {
    await this.require().focus.autoFocus();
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
    await this.require().params.setAutoParams(target === 'tele' ? 0 : 1);
  }

  /** mode: 0 = Auto, 1 = Manuell (übliche DWARF-Konvention). */
  async setExposureMode(target: 'tele' | 'wide', mode: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    await cam.setExposureMode(mode);
  }

  async setExposure(target: 'tele' | 'wide', value: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    await cam.setExposure(value);
  }

  async setGain(target: 'tele' | 'wide', value: number): Promise<void> {
    const cam = target === 'tele' ? this.require().cameraTele : this.require().cameraWide;
    await cam.setGain(value);
  }

  /**
   * IR-Filter nur Tele. Proto-Feld heißt `value` (SDK-Helper sendet fälschlich `mode`).
   * Werte laut Community/UI: 0 = VIS, 1 = ASTRO, 2 = DUO.
   */
  async setFilter(value: number): Promise<void> {
    await this.require().sendCommand(Command.CAMERA_TELE_SET_IRCUT, { value });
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
