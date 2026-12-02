import type { ElectronBridgeAPI } from '../../electron/preload.ts';

declare global {
  interface Window {
    electronAPI?: ElectronBridgeAPI;
  }
}

export {};
