import { invoke } from '@tauri-apps/api/core';

export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number | null;
}

export async function listTransferDir(host: string, path: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>('transfer_list', { host, path });
}

export async function downloadTransferFile(host: string, path: string): Promise<string> {
  return invoke<string>('transfer_download', { host, path });
}

export async function downloadTransferTo(
  host: string,
  path: string,
  localDir: string,
): Promise<string> {
  return invoke<string>('transfer_download_to', { host, path, localDir });
}

export async function listLocalDir(path: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>('local_list', { path });
}

export async function localHomeDir(): Promise<string> {
  return invoke<string>('local_home');
}

export async function pickLocalDir(): Promise<string> {
  return invoke<string>('local_pick_dir');
}

export function formatSize(size: number | null | undefined, isDir: boolean): string {
  if (isDir) return '';
  if (size == null) return '—';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function fileTypeLabel(name: string, isDir: boolean): string {
  if (isDir) return 'Verzeichnis';
  const i = name.lastIndexOf('.');
  if (i <= 0) return 'Datei';
  return name.slice(i + 1).toUpperCase() + '-Datei';
}
