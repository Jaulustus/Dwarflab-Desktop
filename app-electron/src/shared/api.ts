/** Schnittstelle zwischen Oberfläche (renderer) und Gerätesteuerung (main). */
export interface DwarfStatus {
  connected: boolean;
  battery: number | null;
  temperature: number | null;
}

export interface DwarfApi {
  connect(host: string): Promise<void>;
  disconnect(): Promise<void>;
  takePhoto(): Promise<void>;
  autoFocus(): Promise<void>;
  /** Winkel in Grad: 0 = rechts, 90 = oben. Stärke 0..1. */
  move(angle: number, strength: number): Promise<void>;
  stopMove(): Promise<void>;
  onStatus(listener: (status: DwarfStatus) => void): void;
}
