import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, type ChildProcess } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface DesktopConfig {
  serverUrl: string;
}

const CONFIG_FILE = 'almanara-desktop-config.json';
let mainWindow: BrowserWindow | null = null;
let embeddedServer: ChildProcess | null = null;

function getConfigPath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILE);
}

function readConfig(): DesktopConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    if (typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim()) {
      return { serverUrl: parsed.serverUrl.trim() };
    }
  } catch {
    // use default embedded local server
  }
  return { serverUrl: 'http://127.0.0.1:3000' };
}

function writeConfig(cfg: DesktopConfig): void {
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url.replace(/\/$/, '')}/api/auth/bootstrap-status`);
      if (res.ok) return;
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 350));
  }
}

function startEmbeddedBackend(): void {
  const appRoot = app.isPackaged
    ? process.resourcesPath || path.resolve(__dirname, '..')
    : path.resolve(__dirname, '..');
  const dataDir = path.join(app.getPath('userData'), 'almanara-data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const serverEntry = path.join(appRoot, 'server.ts');
  if (!fs.existsSync(serverEntry)) {
    return;
  }

  embeddedServer = spawn(process.execPath, ['--experimental-strip-types', serverEntry], {
    cwd: appRoot,
    env: {
      ...process.env,
      NODE_ENV: app.isPackaged ? 'production' : 'development',
      PORT: '3000',
      ALMANARA_DATA_DIR: dataDir,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'ignore',
  });
}

function createMainWindow(targetUrl: string): void {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'Al-Manara Media Activity Management System',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#07111E',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // Block untrusted external window popups and external navigation
  const allowedOrigin = new URL(targetUrl).origin;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    try {
      if (new URL(navUrl).origin !== allowedOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(targetUrl);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const config = readConfig();
    const targetUrl = isValidHttpUrl(config.serverUrl)
      ? config.serverUrl
      : 'http://127.0.0.1:3000';

    if (
      targetUrl.startsWith('http://127.0.0.1:3000') ||
      targetUrl.startsWith('http://localhost:3000')
    ) {
      startEmbeddedBackend();
      await waitForServer(targetUrl);
    }

    ipcMain.handle('almanara:get-version', () => app.getVersion());
    ipcMain.handle('almanara:get-server-url', () => readConfig().serverUrl);
    ipcMain.handle('almanara:set-server-url', async (_evt, nextUrl: unknown) => {
      const cleaned = String(nextUrl || '').trim();
      if (!isValidHttpUrl(cleaned)) {
        throw new Error('Invalid server URL. Must start with http:// or https://');
      }
      writeConfig({ serverUrl: cleaned });
      if (mainWindow) {
        await mainWindow.loadURL(cleaned);
      }
      return { ok: true, serverUrl: cleaned };
    });
    ipcMain.handle('almanara:open-data-folder', async () => {
      const folder = path.join(app.getPath('userData'), 'almanara-data');
      if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
      return shell.openPath(folder);
    });

    createMainWindow(targetUrl);
  });

  app.on('window-all-closed', () => {
    if (embeddedServer) {
      embeddedServer.kill();
      embeddedServer = null;
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
