// Ponte segura entre a interface e o processo principal (contextIsolation ativado).
import { contextBridge, ipcRenderer } from 'electron';
import type { HostApi } from '../shared/types';
import { CODE_MARK } from '../shared/errorCode';

type Result<T> = { ok: true; value: T } | { ok: false; error: string; code?: string };

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as Result<T>;
  if (!r.ok) {
    // O contextBridge só preserva a mensagem dos erros; o código vai junto e é separado em renderer/host.ts.
    throw new Error(r.code ? `${CODE_MARK}${r.code}${CODE_MARK}${r.error}` : r.error);
  }
  return r.value;
}

const api: HostApi = {
  platform: process.platform,
  loadConfig: () => call('config:load'),
  saveConfig: (config) => ipcRenderer.send('config:save', config),
  pickFolder: (defaultPath) => call('dialog:pickFolder', defaultPath),
  listFolder: (folder) => call('files:list', folder),
  pickAudioFile: (defaultPath) => call('dialog:pickAudio', defaultPath),
  pickAnyPath: () => call('dialog:pickPath'),
  statPaths: (paths) => call('paths:stat', paths),
  openUrl: (url) => call('shell:openUrl', url),
  openPath: (p) => call('shell:openPath', p),
  sendKeys: (combo) => call('keys:send', combo),
  isAccessibilityTrusted: () => call('a11y:isTrusted'),
  openAccessibilitySettings: () => call('a11y:openSettings'),
  syncShortcuts: (bindings, paused) => call('shortcuts:sync', bindings, paused),
  canRegisterShortcut: (acc) => call('shortcuts:can', acc),
  suspendShortcuts: (on) => call('shortcuts:suspend', on),
  onShortcut: (cb) => {
    const listener = (_e: unknown, bankId: string, index: number) => cb(bankId, index);
    ipcRenderer.on('shortcut:fired', listener);
    return () => ipcRenderer.removeListener('shortcut:fired', listener);
  },
  onTrayStopAll: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('tray:stopAll', listener);
    return () => ipcRenderer.removeListener('tray:stopAll', listener);
  },
  syncRepeats: (specs) => call('repeat:sync', specs),
  setRepeatsPaused: (paused) => call('repeat:setPaused', paused),
  onRepeatFire: (cb) => {
    const listener = (_e: unknown, bankId: string, index: number) => cb(bankId, index);
    ipcRenderer.on('repeat:fire', listener);
    return () => ipcRenderer.removeListener('repeat:fire', listener);
  },
  onRepeatStatus: (cb) => {
    const listener = (_e: unknown, status: Parameters<typeof cb>[0]) => cb(status);
    ipcRenderer.on('repeat:status', listener);
    return () => ipcRenderer.removeListener('repeat:status', listener);
  },
  confirm: (message, detail, okLabel) => call('dialog:confirm', message, detail, okLabel),
  exportConfig: (config) => call('config:export', config),
  importConfig: () => call('config:import'),
  listBackups: () => call('config:listBackups'),
  restoreBackup: (name) => call('config:restoreBackup', name),
  openBackupsFolder: () => call('config:openBackups'),
  epidemicStatus: () => call('epidemic:status'),
  epidemicSaveKey: (key) => call('epidemic:saveKey', key),
  epidemicRemoveKey: () => call('epidemic:removeKey'),
  epidemicTestKey: () => call('epidemic:testKey'),
  epidemicSearch: (text, type) => call('epidemic:search', text, type),
  epidemicPreparePreview: (ref) => call('epidemic:preparePreview', ref),
  epidemicDownload: (ref) => call('epidemic:download', ref),
  onEpidemicProgress: (cb) => {
    const listener = (_e: unknown, id: string, fraction: number | null) => cb(id, fraction);
    ipcRenderer.on('epidemic:progress', listener);
    return () => ipcRenderer.removeListener('epidemic:progress', listener);
  },
};

contextBridge.exposeInMainWorld('deck', api);
