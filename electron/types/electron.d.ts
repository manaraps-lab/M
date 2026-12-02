declare module 'electron' {
  export interface BrowserWindowConstructorOptions {
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    title?: string;
    show?: boolean;
    autoHideMenuBar?: boolean;
    backgroundColor?: string;
    icon?: string;
    webPreferences?: {
      preload?: string;
      contextIsolation?: boolean;
      nodeIntegration?: boolean;
      sandbox?: boolean;
      webSecurity?: boolean;
      allowRunningInsecureContent?: boolean;
    };
  }

  export class BrowserWindow {
    constructor(options?: BrowserWindowConstructorOptions);
    static getAllWindows(): BrowserWindow[];
    loadURL(url: string): Promise<void>;
    show(): void;
    focus(): void;
    isMinimized(): boolean;
    restore(): void;
    on(event: string, listener: (...args: unknown[]) => void): this;
    once(event: string, listener: (...args: unknown[]) => void): this;
    webContents: {
      setWindowOpenHandler(
        handler: (details: { url: string }) => { action: 'allow' | 'deny' }
      ): void;
      on(event: string, listener: (event: { preventDefault: () => void }, url: string) => void): void;
    };
  }

  export const app: {
    requestSingleInstanceLock(): boolean;
    quit(): void;
    getVersion(): string;
    getPath(name: 'userData' | 'documents' | 'appData'): string;
    isPackaged: boolean;
    whenReady(): Promise<void>;
    on(event: string, listener: (...args: unknown[]) => void): void;
  };

  export const ipcMain: {
    handle(
      channel: string,
      listener: (event: unknown, ...args: unknown[]) => unknown | Promise<unknown>
    ): void;
  };

  export const ipcRenderer: {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  };

  export const contextBridge: {
    exposeInMainWorld(apiKey: string, api: unknown): void;
  };

  export const shell: {
    openPath(fullPath: string): Promise<string>;
  };

  export const Menu: {
    setApplicationMenu(menu: null): void;
  };
}

declare namespace NodeJS {
  interface Process {
    resourcesPath?: string;
  }
}

