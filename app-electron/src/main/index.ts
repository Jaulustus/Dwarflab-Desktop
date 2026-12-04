import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { DwarfService } from './dwarf';

let window: BrowserWindow | null = null;

const dwarf = new DwarfService((status) => {
  if (window && !window.isDestroyed()) window.webContents.send('dwarf:status', status);
});

function createWindow(): void {
  window = new BrowserWindow({
    width: 520,
    height: 640,
    title: 'DWARF Control',
    webPreferences: { preload: join(__dirname, '../preload/index.js') },
  });

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) void window.loadURL(devUrl);
  else void window.loadFile(join(__dirname, '../renderer/index.html'));

  window.on('closed', () => {
    window = null;
    void dwarf.stopMove().finally(() => dwarf.disconnect());
  });
}

ipcMain.handle('dwarf:connect', (_event, host: string) => dwarf.connect(host));
ipcMain.handle('dwarf:disconnect', () => dwarf.disconnect());
ipcMain.handle('dwarf:photo', () => dwarf.takePhoto());
ipcMain.handle('dwarf:autofocus', () => dwarf.autoFocus());
ipcMain.handle('dwarf:move', (_event, angle: number, strength: number) => dwarf.move(angle, strength));
ipcMain.handle('dwarf:stop', () => dwarf.stopMove());

void app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
