import type { DwarfApi } from '../shared/api';

declare global {
  interface Window {
    dwarf: DwarfApi;
  }
}

const REPEAT_MS = 200;
const STRENGTH = 0.3;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = byId('message');

async function run(action: () => Promise<void>): Promise<void> {
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : String(error);
  }
}

byId('connect').onclick = () => run(() => window.dwarf.connect(byId<HTMLInputElement>('host').value.trim()));
byId('disconnect').onclick = () => run(() => window.dwarf.disconnect());
byId('photo').onclick = () => run(() => window.dwarf.takePhoto());
byId('focus').onclick = () => run(() => window.dwarf.autoFocus());

// Bewegen, solange die Taste gedrückt ist.
let repeat: number | undefined;

function stop(): void {
  if (repeat === undefined) return;
  window.clearInterval(repeat);
  repeat = undefined;
  void run(() => window.dwarf.stopMove());
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-angle]')) {
  const angle = Number(button.dataset['angle']);
  button.addEventListener('pointerdown', (event) => {
    stop();
    button.setPointerCapture(event.pointerId);
    const send = () => void run(() => window.dwarf.move(angle, STRENGTH));
    send();
    repeat = window.setInterval(send, REPEAT_MS);
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
  button.addEventListener('lostpointercapture', stop);
}
window.addEventListener('blur', stop);

window.dwarf.onStatus(({ connected, battery, temperature }) => {
  byId('status').textContent = connected
    ? `Verbunden · Akku ${battery ?? '–'} % · ${temperature ?? '–'} °C`
    : 'Nicht verbunden';
});
