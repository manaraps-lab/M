import { contextBridge, ipcRenderer } from 'electron';

export interface ElectronBridgeAPI {
  isElectron: true;
  getAppVersion: () => Promise<string>;
  getServerUrl: () => Promise<string>;
  setServerUrl: (url: string) => Promise<{ ok: boolean; serverUrl: string }>;
  openDataFolder: () => Promise<string>;
}

const api: ElectronBridgeAPI = {
  isElectron: true,
  getAppVersion: () => ipcRenderer.invoke('almanara:get-version') as Promise<string>,
  getServerUrl: () => ipcRenderer.invoke('almanara:get-server-url') as Promise<string>,
  setServerUrl: (url: string) =>
    ipcRenderer.invoke('almanara:set-server-url', url) as Promise<{
      ok: boolean;
      serverUrl: string;
    }>,
  openDataFolder: () => ipcRenderer.invoke('almanara:open-data-folder') as Promise<string>,
};

contextBridge.exposeInMainWorld('electronAPI', api);
