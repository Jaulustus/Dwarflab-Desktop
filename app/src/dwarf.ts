import { Command, DeviceType, DwarfClient } from '@alikh/dwarflab-sdk';

const CONNECT_TIMEOUT_MS = 8000;

export interface DwarfStatus {
  connected: boolean;
  battery: number | null;
  temperature: number | null;
}

/** Einzige Stelle der App, die die SDK kennt. Nutzt den WebSocket der Webview. */
export class DwarfService {
  private client: DwarfClient | null = null;
  private status: DwarfStatus = { connected: false, battery: null, temperature: null };

  constructor(private readonly onStatus: (status: DwarfStatus) => void) {}

  async connect(host: string): Promise<void> {
    this.disconnect();

    const client = new DwarfClient({ host, deviceType: DeviceType.DWARF3, reconnect: true });
    this.client = client;

    client.ws.setConnectHandler(() => this.update({ connected: true }));
    client.ws.setDisconnectHandler(() => this.update({ connected: false }));
    client.on(Command.NOTIFY_ELE, (_packet, decoded) => {
      const { level } = decoded as { level?: number };
      if (level != null) this.update({ battery: level });
    });
    client.on(Command.NOTIFY_TEMPERATURE, (_packet, decoded) => {
      const { temperature } = decoded as { temperature?: number };
      if (temperature != null) this.update({ temperature });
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

    // Kamera-Modus betreten und Telekamera öffnen (wie im dwarflab-viewer).
    // Die Antworten werden nicht abgewartet.
    const ignore = () => {};
    client.sendCommandNoWait(Command.TASK_MANAGER_ENTER_CAMERA, { clientParam: { encodeType: 1 } }).catch(ignore);
    client.sendCommandNoWait(Command.CAMERA_TELE_OPEN_CAMERA, { rtspEncodeType: 1 }).catch(ignore);
  }

  disconnect(): void {
    const client = this.client;
    this.client = null;
    client?.disconnect();
    this.update({ connected: false, battery: null, temperature: null });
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

  private require(): DwarfClient {
    if (!this.client?.connected) throw new Error('Nicht verbunden');
    return this.client;
  }

  private update(change: Partial<DwarfStatus>): void {
    this.status = { ...this.status, ...change };
    this.onStatus(this.status);
  }
}
