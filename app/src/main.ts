import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { DwarfService } from './dwarf';

const REPEAT_MS = 200;
const STRENGTH = 0.3;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = byId('message');

const dwarf = new DwarfService(({ connected, battery, temperature }) => {
  byId('status').textContent = connected
    ? `Verbunden · Akku ${battery ?? '–'} % · ${temperature ?? '–'} °C`
    : 'Nicht verbunden';
});

async function run(action: () => Promise<void>): Promise<void> {
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : String(error);
  }
}

// Zuletzt benutzte Adresse merken.
const hostInput = byId<HTMLInputElement>('host');
hostInput.value = localStorage.getItem('host') ?? hostInput.value;

byId('connect').onclick = () =>
  run(async () => {
    const host = hostInput.value.trim();
    await dwarf.connect(host);
    localStorage.setItem('host', host);
  });
byId('disconnect').onclick = () => run(() => Promise.resolve(dwarf.disconnect()));
byId('photo').onclick = () => run(() => dwarf.takePhoto());
byId('focus').onclick = () => run(() => dwarf.autoFocus());

// Bewegen, solange die Taste gedrückt ist.
let repeat: number | undefined;

function stop(): void {
  if (repeat === undefined) return;
  window.clearInterval(repeat);
  repeat = undefined;
  void run(() => dwarf.stopMove());
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-angle]')) {
  const angle = Number(button.dataset['angle']);
  button.addEventListener('pointerdown', (event) => {
    stop();
    button.setPointerCapture(event.pointerId);
    const send = () => void run(() => dwarf.move(angle, STRENGTH));
    send();
    repeat = window.setInterval(send, REPEAT_MS);
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('lostpointercapture', stop);
}
window.addEventListener('blur', stop);

// Beim Schließen des Fensters eine laufende Bewegung anhalten.
if (isTauri()) {
  void getCurrentWindow().onCloseRequested(async () => {
    dwarf.stopMove().catch(() => {}); // Befehl geht sofort raus, Antwort nicht abwarten
    dwarf.disconnect();
  });
}
