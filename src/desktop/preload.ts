/**
 * Preload do Lumina Lyrics (11.5: preload controlado). Roda isolado (contextIsolation + sandbox) e
 * expõe às páginas só window.luminaApp, com poucas funções. Toda chamada é conferida no processo
 * principal (quem chamou e com que valor).
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { LuminaApi } from '../shared/desktop-api.ts';

const api: LuminaApi = {
  isApp: true,
  version: '',
  listDisplays: () => ipcRenderer.invoke('lumina:list-displays'),
  setProjectionDisplay: (id: number) => ipcRenderer.invoke('lumina:set-display', id),
  showProjection: () => ipcRenderer.invoke('lumina:show-projection'),
  onDisplaysChanged: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on('lumina:displays-changed', handler);
    return () => ipcRenderer.removeListener('lumina:displays-changed', handler);
  },
  requestAudioGesture: () => ipcRenderer.send('lumina:audio-gesture'),
  getPrefs: () => ipcRenderer.invoke('lumina:get-prefs'),
  setStartMinimized: (value: boolean) => ipcRenderer.invoke('lumina:set-start-minimized', value),
};

contextBridge.exposeInMainWorld('luminaApp', api);
