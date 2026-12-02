# Al-Manara Media Activity Management System
**نظام إدارة حركات العمل الإعلامي – وكالة المنارة**

A centralized, real-time, bilingual (Arabic RTL / English LTR) newsroom and media activity management system built with React, TypeScript, Tailwind CSS, Express, WebSockets (`ws`), and persistent SQLite (`node:sqlite`).

---

## Core Capabilities

- **Role-Based Access Control (RBAC)**:
  - **Super Admin**: Full system authority, user & permission management, audit log retention, and backup/restore.
  - **Admin (Full or Restricted)**: Configurable permissions matrix (`canViewAllActivities`, `canCreateActivity`, `canEditAllActivities`, `canDeleteAllActivities`, `canManageChannels`, `canManageCorrespondents`, `canViewReports`, `canExportData`, `canImportData`, `canViewAuditLog`, `canManageBackups`), plus optional restriction to specific **Channels** and **Material Types**.
  - **Editor**: Create and track activities, edit permitted entries, zero access to user management or system settings.
- **Excel-Style Interactive Data Grid**:
  - Inline double-click editing for Date, Channel, Correspondent, Media Title, Material Type (`report`, `film`, `rushes`, `program`), `HH:MM:SS` Duration, Status (`new`, `in_progress`, `completed`, `postponed`, `cancelled`), **Video Editor (المونتير)**, and Notes.
  - Keyboard navigation (`Enter`, `Tab`, `Shift+Tab`, `Escape`), resizable column headers, multi-column sorting, and optimistic concurrency conflict resolution.
  - Direct Excel copy/paste (TSV), `.xlsx` and UTF-8 BOM `.csv` import/export, and bilingual Arabic-RTL-safe `.pdf` report export.
- **Real-Time Multi-User Sync & Offline Protection**:
  - WebSocket (`/ws`) live broadcast of activity creations, edits, deletions, imports, and active connected user presence.
  - Local offline mutation queue that automatically syncs pending changes once connectivity returns.
- **Audit Log & Automated Backups**:
  - Automatic server-side logging of every login, logout, creation, edit (before/after JSON diff), deletion, import, and backup operation.
  - Automatic snapshots every 6 hours saved to `./backups/`, plus manual snapshot creation, download, and transactional restore with pre-restore safety backup.

---

## Local Installation & Running

### Prerequisites
- **Node.js v22.14+** (required for built-in `node:sqlite` and native TypeScript execution).

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables (Optional)
Create a `.env` file if you want to customize runtime variables:
```env
PORT=3000
SESSION_SECRET=replace-with-a-strong-random-32-byte-secret
```
*(If `SESSION_SECRET` is not provided, the server generates an ephemeral 256-bit secret in memory on startup.)*

### 3. Run in Development
```bash
npm run dev
```
Open `http://localhost:3000` in your browser.

On first launch, you will be presented with the **Initial Setup** screen to create the primary **Super Admin** account and optionally load realistic sample channels, correspondents, media activities, and sample Admin/Editor accounts.

---

## Production Build & Deployment

### 1. Build Frontend Assets
```bash
npm run build
```

### 2. Start Production Server
```bash
NODE_ENV=production npm start
```
The Express server serves the built `dist/` bundle alongside `/api/*` and `/ws` on port `3000` (or `process.env.PORT`).

### Persistence Notes for Cloud Hosting (Cloud Run / Docker / VPS)
- Runtime database is stored at `./data/almanara.db` (SQLite WAL mode).
- Backups are stored at `./backups/*.json`.
- When deploying to containerized platforms (Cloud Run, Fly.io, Railway, Render, or a VPS), mount persistent volumes at `/app/data` and `/app/backups` (or configure periodic backup downloads via the **Backups & Restore** page).

---

## Windows Desktop Application (Electron + NSIS `.exe` Installer)

This project includes a hardened Electron desktop wrapper (`electron/main.ts` & `electron/preload.ts`) and `electron-builder.yml` configured for Windows NSIS `.exe` packaging.

### Security Architecture
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Preload bridge (`window.electronAPI`) exposes only strictly scoped IPC methods.
- Navigation and external window popups are blocked outside the configured agency server origin.

### Building the `.exe` Installer on Windows
1. Install desktop packaging dependencies on a Windows 10/11 machine (with Node.js 22+):
   ```bash
   npm install
   npm install -D electron electron-builder
   ```
2. Build the frontend, compile Electron scripts, and generate the NSIS installer:
   ```bash
   npm run electron:build:win
   ```
3. The installer `Al-Manara-Setup-1.0.0-x64.exe` will be generated inside `./release/`.

### Automated Windows Build via GitHub Actions
A workflow is included at `.github/workflows/build-windows-exe.yml` that builds `Al-Manara-Setup-*.exe` automatically on `windows-latest` runners and uploads it as a downloadable artifact.

### Multi-PC Agency Deployment
- **Central Server**: Run `NODE_ENV=production npm start` on the agency's central Windows/Linux server (or cloud instance).
- **Client Workstations**: Install `Al-Manara-Setup-1.0.0-x64.exe` on each newsroom PC, click **Server / اتصال الخادم** in the top bar, and enter the central server URL (e.g. `http://192.168.1.50:3000`).

