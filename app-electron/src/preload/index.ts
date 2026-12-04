import { contextBridge, ipcRenderer } from 'electron';
import type { DwarfApi } from '../shared/api';

const api: DwarfApi = {
  connect: (host) => ipcRenderer.invoke('dwarf:connect', host),
  disconnect: () => ipcRenderer.invoke('dwarf:disconnect'),
  takePhoto: () => ipcRenderer.invoke('dwarf:photo'),
  autoFocus: () => ipcRenderer.invoke('dwarf:autofocus'),
  move: (angle, strength) => ipcRenderer.invoke('dwarf:move', angle, strength),
  stopMove: () => ipcRenderer.invoke('dwarf:stop'),
  onStatus: (listener) => {
    ipcRenderer.on('dwarf:status', (_event, status) => listener(status));
  },
};

contextBridge.exposeInMainWorld('dwarf', api);
