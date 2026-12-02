import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  TableProperties,
  Radio,
  Users,
  History,
  DatabaseBackup,
  LogOut,
  Globe,
  Moon,
  Sun,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  KeyRound,
  WifiOff,
  UsersRound,
  Server,
  FolderOpen,
  MonitorDown,
} from 'lucide-react';
import type {
  ActivePresenceUser,
  AuditLogEntry,
  BackupRecord,
  Channel,
  Correspondent,
  MediaActivity,
  RealtimeEvent,
  UserPublic,
} from './shared/types.ts';
import { Lang, translations } from './i18n/translations.ts';
import { ApiError, api, getAuthToken, setAuthToken } from './services/api.ts';
import { BrandMark } from './components/BrandMark.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { ActivityGridView } from './components/ActivityGridView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ChannelsCorrespondentsView } from './components/ChannelsCorrespondentsView.tsx';
import { UsersPermissionsView } from './components/UsersPermissionsView.tsx';
import { AuditLogView } from './components/AuditLogView.tsx';
import { BackupsView } from './components/BackupsView.tsx';
import { ToastContainer, ToastMessage } from './components/ToastContainer.tsx';
import { DesktopExeModal, DesktopExeStatus } from './components/DesktopExeModal.tsx';

type ActiveTab = 'dashboard' | 'activities' | 'channels' | 'users' | 'audit' | 'backups';

interface OfflineMutation {
  id: string;
  kind: 'create' | 'update' | 'delete';
  targetId?: number;
  payload?: Record<string, unknown>;
  createdAt: number;
}

const OFFLINE_QUEUE_KEY = 'almanara_pending_mutations';

export default function App() {
  const [lang, setLang] = useState<Lang>('ar');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

  const [bootLoading, setBootLoading] = useState<boolean>(true);
  const [initialized, setInitialized] = useState<boolean>(true);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('activities');

  // Core Data States
  const [activities, setActivities] = useState<MediaActivity[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [correspondents, setCorrespondents] = useState<Correspondent[]>([]);
  const [usersList, setUsersList] = useState<UserPublic[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [dataLoading, setDataLoading] = useState<boolean>(false);

  // Realtime & Connectivity
  const [presenceUsers, setPresenceUsers] = useState<ActivePresenceUser[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [flashedIds, setFlashedIds] = useState<Record<number, boolean>>({});
  const [pendingQueue, setPendingQueue] = useState<OfflineMutation[]>(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as OfflineMutation[]) : [];
    } catch {
      return [];
    }
  });

  // Change Password Modal
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  // Electron Desktop Server Settings Modal
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [desktopServerUrl, setDesktopServerUrl] = useState('http://127.0.0.1:3000');
  const [desktopAppVersion, setDesktopAppVersion] = useState('');
  const isElectronDesktop = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
  const [exeModalOpen, setExeModalOpen] = useState(false);
  const [exeStatus, setExeStatus] = useState<DesktopExeStatus>({ available: false, source: 'none' });

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const t = translations[lang];

  const notify = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  // Sync HTML dir, lang, and .dark class
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Persist offline queue
  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(pendingQueue));
    } catch {
      // ignore storage quota errors
    }
  }, [pendingQueue]);

  // Check bootstrap status & desktop EXE availability on initial load
  useEffect(() => {
    api
      .getBootstrapStatus()
      .then((res) => setInitialized(res.initialized))
      .catch(() => setInitialized(true))
      .finally(() => setBootLoading(false));

    api
      .getDesktopStatus()
      .then((res) => setExeStatus(res))
      .catch(() => {});
  }, []);

  const flashRow = useCallback((id: number) => {
    setFlashedIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setFlashedIds((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    }, 1700);
  }, []);

  const loadWorkspaceData = useCallback(async (user: UserPublic) => {
    setDataLoading(true);
    try {
      const [actRes, chRes, coRes] = await Promise.all([
        api.getActivities(),
        api.getChannels(),
        api.getCorrespondents(),
      ]);
      setActivities(actRes.activities);
      setChannels(chRes.channels);
      setCorrespondents(coRes.correspondents);

      if (user.role === 'super_admin') {
        const uRes = await api.getUsers();
        setUsersList(uRes.users);
      }
      if (user.role === 'super_admin' || user.permissions.canViewAuditLog) {
        const aRes = await api.getAuditLogs(500);
        setAuditLogs(aRes.logs);
      }
      if (user.role === 'super_admin' || user.permissions.canManageBackups) {
        const bRes = await api.getBackups();
        setBackups(bRes.backups);
      }

      // Cache non-credential workspace snapshot for offline viewing
      try {
        localStorage.setItem(
          `almanara_offline_snapshot_${user.id}`,
          JSON.stringify({
            activities: actRes.activities,
            channels: chRes.channels,
            correspondents: coRes.correspondents,
          })
        );
      } catch {
        // ignore storage limits
      }
    } catch (err) {
      // Fallback to cached non-credential snapshot when offline
      try {
        const cachedRaw = localStorage.getItem(`almanara_offline_snapshot_${user.id}`);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as {
            activities: MediaActivity[];
            channels: Channel[];
            correspondents: Correspondent[];
          };
          setActivities(cached.activities || []);
          setChannels(cached.channels || []);
          setCorrespondents(cached.correspondents || []);
        }
      } catch {
        // ignore cache parse errors
      }
      notify('error', (err as Error).message || 'Failed to load workspace');
    } finally {
      setDataLoading(false);
    }
  }, [notify]);

  const flushOfflineQueue = useCallback(async () => {
    if (!currentUser || pendingQueue.length === 0 || !navigator.onLine) return;
    const remaining: OfflineMutation[] = [];
    let syncedAny = false;

    for (const op of pendingQueue) {
      try {
        if (op.kind === 'create' && op.payload) {
          await api.createActivity(op.payload);
          syncedAny = true;
        } else if (op.kind === 'update' && op.targetId && op.payload) {
          await api.updateActivity(op.targetId, { ...op.payload, forceOverwrite: true });
          syncedAny = true;
        } else if (op.kind === 'delete' && op.targetId) {
          await api.deleteActivity(op.targetId);
          syncedAny = true;
        }
      } catch {
        remaining.push(op);
      }
    }

    setPendingQueue(remaining);
    if (syncedAny) {
      await loadWorkspaceData(currentUser);
      notify('success', t.savedSuccess);
    }
  }, [currentUser, pendingQueue, loadWorkspaceData, notify, t.savedSuccess]);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void flushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  // WebSocket Real-time Connection
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    let attempt = 0;

    const connectWs = () => {
      if (cancelled) return;
      const token = getAuthToken();
      if (!token) return;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        ws.send(JSON.stringify({ type: 'auth', token }));
        void flushOfflineQueue();
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as RealtimeEvent & { type: string };
          if (msg.type === 'presence:list') {
            setPresenceUsers(msg.users);
          } else if (msg.type === 'activity:created') {
            setActivities((prev) => {
              if (prev.some((a) => a.id === msg.activity.id)) return prev;
              return [msg.activity, ...prev];
            });
            if (msg.actorId !== currentUser.id) flashRow(msg.activity.id);
          } else if (msg.type === 'activity:updated') {
            setActivities((prev) =>
              prev.map((a) => (a.id === msg.activity.id ? msg.activity : a))
            );
            if (msg.actorId !== currentUser.id) flashRow(msg.activity.id);
          } else if (msg.type === 'activity:deleted') {
            setActivities((prev) => prev.filter((a) => a.id !== msg.id));
          } else if (
            msg.type === 'activities:imported' ||
            msg.type === 'backup:restored'
          ) {
            void loadWorkspaceData(currentUser);
          } else if (msg.type === 'channel:changed') {
            api.getChannels().then((r) => setChannels(r.channels)).catch(() => {});
          } else if (msg.type === 'correspondent:changed') {
            api.getCorrespondents().then((r) => setCorrespondents(r.correspondents)).catch(() => {});
          } else if (msg.type === 'user:changed') {
            if (msg.userId === currentUser.id) {
              api.me().then((r) => setCurrentUser(r.user)).catch(() => {});
            }
            if (currentUser.role === 'super_admin') {
              api.getUsers().then((r) => setUsersList(r.users)).catch(() => {});
            }
          } else if (msg.type === 'audit:changed') {
            if (currentUser.role === 'super_admin' || currentUser.permissions.canViewAuditLog) {
              api.getAuditLogs(500).then((r) => setAuditLogs(r.logs)).catch(() => {});
            }
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        attempt += 1;
        const delay = Math.min(15000, 1000 * Math.pow(1.6, attempt));
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };
    };

    connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [currentUser, flashRow, flushOfflineQueue, loadWorkspaceData]);

  const handleAuthenticated = async (token: string, user: UserPublic) => {
    setAuthToken(token);
    setInitialized(true);
    setCurrentUser(user);
    setActiveTab(
      user.role === 'super_admin' || user.permissions.canViewReports ? 'dashboard' : 'activities'
    );
    await loadWorkspaceData(user);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // proceed even if offline
    }
    setAuthToken(null);
    setCurrentUser(null);
    setActivities([]);
    setUsersList([]);
    setAuditLogs([]);
    setBackups([]);
    setPresenceUsers([]);
  };

  // Activity Mutation Handlers with Offline Resilience
  const handleCreateActivity = async (payload: Record<string, unknown>) => {
    if (!navigator.onLine) {
      setPendingQueue((prev) => [
        ...prev,
        { id: `${Date.now()}`, kind: 'create', payload, createdAt: Date.now() },
      ]);
      notify('info', t.offlineBanner);
      return;
    }
    try {
      const res = await api.createActivity(payload);
      setActivities((prev) => {
        if (prev.some((a) => a.id === res.activity.id)) return prev;
        return [res.activity, ...prev];
      });
      notify('success', t.savedSuccess);
    } catch (err) {
      notify('error', (err as Error).message);
      throw err;
    }
  };

  const handleUpdateActivity = async (
    id: number,
    payload: Record<string, unknown>
  ): Promise<{ conflict?: MediaActivity }> => {
    if (!navigator.onLine) {
      setPendingQueue((prev) => [
        ...prev,
        { id: `${Date.now()}`, kind: 'update', targetId: id, payload, createdAt: Date.now() },
      ]);
      notify('info', t.offlineBanner);
      return {};
    }
    try {
      const res = await api.updateActivity(id, payload);
      setActivities((prev) => prev.map((a) => (a.id === id ? res.activity : a)));
      notify('success', t.savedSuccess);
      return {};
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data.latest) {
        return { conflict: err.data.latest as MediaActivity };
      }
      notify('error', (err as Error).message);
      throw err;
    }
  };

  const handleDeleteActivity = async (id: number) => {
    if (!navigator.onLine) {
      setPendingQueue((prev) => [
        ...prev,
        { id: `${Date.now()}`, kind: 'delete', targetId: id, createdAt: Date.now() },
      ]);
      setActivities((prev) => prev.filter((a) => a.id !== id));
      notify('info', t.offlineBanner);
      return;
    }
    try {
      await api.deleteActivity(id);
      setActivities((prev) => prev.filter((a) => a.id !== id));
      notify('success', t.deletedSuccess);
    } catch (err) {
      notify('error', (err as Error).message);
      throw err;
    }
  };

  const handleImportActivities = async (
    rows: Array<Record<string, unknown>>,
    autoCreateRefs: boolean
  ) => {
    try {
      await api.importActivities(rows, autoCreateRefs);
      if (currentUser) await loadWorkspaceData(currentUser);
      notify('success', t.importedSuccess);
    } catch (err) {
      notify('error', (err as Error).message);
      throw err;
    }
  };

  const navItems = useMemo(() => {
    if (!currentUser) return [];
    const items: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [];
    if (currentUser.role === 'super_admin' || currentUser.permissions.canViewReports) {
      items.push({ id: 'dashboard', label: t.navDashboard, icon: LayoutDashboard });
    }
    items.push({ id: 'activities', label: t.navActivities, icon: TableProperties });
    items.push({ id: 'channels', label: t.navChannels, icon: Radio });
    if (currentUser.role === 'super_admin') {
      items.push({ id: 'users', label: t.navUsers, icon: Users });
    }
    if (currentUser.role === 'super_admin' || currentUser.permissions.canViewAuditLog) {
      items.push({ id: 'audit', label: t.navAudit, icon: History });
    }
    if (currentUser.role === 'super_admin' || currentUser.permissions.canManageBackups) {
      items.push({ id: 'backups', label: t.navBackups, icon: DatabaseBackup });
    }
    return items;
  }, [currentUser, t]);

  if (bootLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#07111E] text-slate-600 dark:text-slate-300 text-sm">
        {t.loadingData}
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen
          initialized={initialized}
          lang={lang}
          darkMode={darkMode}
          onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onAuthenticated={handleAuthenticated}
          onOpenExeModal={!isElectronDesktop ? () => setExeModalOpen(true) : undefined}
          exeAvailable={exeStatus.available}
        />
        <DesktopExeModal
          open={exeModalOpen}
          lang={lang}
          currentUser={null}
          onClose={() => setExeModalOpen(false)}
          onNotify={notify}
          onStatusChanged={setExeStatus}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#0B192C] text-slate-100 border-e border-slate-800 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark className="w-8 h-8 shrink-0" />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{t.brandName}</p>
                <p className="text-[11px] text-[#E5C56D] truncate">{t.systemSubtitle}</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#C59B38] text-[#07111E] font-semibold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-3 border-t border-white/10 space-y-2">
          {!sidebarCollapsed && (
            <div className="px-2 py-1.5">
              <p className="text-xs font-semibold text-white truncate">{currentUser.fullName}</p>
              <p className="text-[11px] text-[#E5C56D] truncate">
                {t[`role_${currentUser.role}`]} · {currentUser.username}
              </p>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPasswordModalOpen(true)}
              title={t.changeMyPassword}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-white/10"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">{t.changeMyPassword}</span>}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title={t.logout}
              className="inline-flex items-center justify-center p-2 rounded-lg text-rose-300 hover:text-white hover:bg-rose-600/30"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#0B192C] text-white flex flex-col h-full">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <BrandMark className="w-8 h-8" />
                <span className="text-sm font-bold">{t.brandName}</span>
              </div>
              <button type="button" onClick={() => setMobileNavOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-[#C59B38] text-[#07111E] font-semibold' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10 flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{currentUser.fullName}</p>
                <p className="text-[11px] text-[#E5C56D]">{t[`role_${currentUser.role}`]}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 text-rose-300 hover:text-white"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 px-4 lg:px-6 bg-white dark:bg-[#0B192C] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base font-bold text-slate-900 dark:text-white truncate">
              {navItems.find((n) => n.id === activeTab)?.label || t.brandName}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {presenceUsers.length > 0 && (
              <div
                className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400"
                title={presenceUsers.map((u) => u.fullName).join(', ')}
              >
                <UsersRound className="w-3.5 h-3.5 text-[#C59B38]" />
                <span className="font-mono-tabular">
                  {t.connectedUsers}: {presenceUsers.length}
                </span>
              </div>
            )}

            {!isElectronDesktop && (
              <button
                type="button"
                onClick={() => setExeModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <MonitorDown className="w-3.5 h-3.5 text-[#C59B38]" />
                <span>{lang === 'ar' ? 'تطبيق Windows (.exe)' : 'Windows (.exe)'}</span>
              </button>
            )}

            {isElectronDesktop && (
              <button
                type="button"
                onClick={async () => {
                  if (window.electronAPI) {
                    const [url, ver] = await Promise.all([
                      window.electronAPI.getServerUrl(),
                      window.electronAPI.getAppVersion(),
                    ]);
                    setDesktopServerUrl(url);
                    setDesktopAppVersion(ver);
                  }
                  setDesktopModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Server className="w-3.5 h-3.5 text-[#C59B38]" />
                <span>{lang === 'ar' ? 'اتصال الخادم' : 'Server'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{t.switchLang}</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label={darkMode ? t.lightMode : t.darkMode}
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#E5C56D]" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Offline / Pending Sync Banner */}
        {(!isOnline || pendingQueue.length > 0) && (
          <div className="px-4 lg:px-6 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                {!isOnline
                  ? t.offlineBanner
                  : `${t.syncingPending} (${pendingQueue.length} ${t.pendingOpsCount})`}
              </span>
            </div>
            {isOnline && pendingQueue.length > 0 && (
              <button
                type="button"
                onClick={() => void flushOfflineQueue()}
                className="px-2.5 py-1 rounded bg-amber-700 text-white text-xs font-medium"
              >
                {t.save}
              </button>
            )}
          </div>
        )}

        {/* Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {dataLoading && activities.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">{t.loadingData}</div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView lang={lang} activities={activities} />
              )}

              {activeTab === 'activities' && (
                <ActivityGridView
                  user={currentUser}
                  lang={lang}
                  activities={activities}
                  channels={channels}
                  correspondents={correspondents}
                  flashedIds={flashedIds}
                  onCreateActivity={handleCreateActivity}
                  onUpdateActivity={handleUpdateActivity}
                  onDeleteActivity={handleDeleteActivity}
                  onImportActivities={handleImportActivities}
                  onNotify={notify}
                />
              )}

              {activeTab === 'channels' && (
                <ChannelsCorrespondentsView
                  user={currentUser}
                  lang={lang}
                  channels={channels}
                  correspondents={correspondents}
                  onCreateChannel={async (data) => {
                    try {
                      const res = await api.createChannel(data);
                      setChannels((prev) => [...prev, res.channel]);
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                  onUpdateChannel={async (id, data) => {
                    try {
                      const res = await api.updateChannel(id, data);
                      setChannels((prev) => prev.map((c) => (c.id === id ? res.channel : c)));
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                  onDeleteChannel={async (id) => {
                    try {
                      await api.deleteChannel(id);
                      setChannels((prev) => prev.filter((c) => c.id !== id));
                      notify('success', t.deletedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                  onCreateCorrespondent={async (data) => {
                    try {
                      const res = await api.createCorrespondent(data);
                      setCorrespondents((prev) => [...prev, res.correspondent]);
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                  onUpdateCorrespondent={async (id, data) => {
                    try {
                      const res = await api.updateCorrespondent(id, data);
                      setCorrespondents((prev) =>
                        prev.map((c) => (c.id === id ? res.correspondent : c))
                      );
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                  onDeleteCorrespondent={async (id) => {
                    try {
                      await api.deleteCorrespondent(id);
                      setCorrespondents((prev) => prev.filter((c) => c.id !== id));
                      notify('success', t.deletedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                />
              )}

              {activeTab === 'users' && currentUser.role === 'super_admin' && (
                <UsersPermissionsView
                  currentUser={currentUser}
                  lang={lang}
                  users={usersList}
                  channels={channels}
                  onCreateUser={async (payload) => {
                    try {
                      const res = await api.createUser(payload);
                      setUsersList((prev) => [...prev, res.user]);
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                      throw err;
                    }
                  }}
                  onUpdateUser={async (id, payload) => {
                    try {
                      const res = await api.updateUser(id, payload);
                      setUsersList((prev) => prev.map((u) => (u.id === id ? res.user : u)));
                      notify('success', t.savedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                      throw err;
                    }
                  }}
                  onDeleteUser={async (id) => {
                    try {
                      await api.deleteUser(id);
                      setUsersList((prev) => prev.filter((u) => u.id !== id));
                      notify('success', t.deletedSuccess);
                    } catch (err) {
                      notify('error', (err as Error).message);
                    }
                  }}
                />
              )}

              {activeTab === 'audit' &&
                (currentUser.role === 'super_admin' || currentUser.permissions.canViewAuditLog) && (
                  <AuditLogView
                    currentUser={currentUser}
                    lang={lang}
                    logs={auditLogs}
                    onPurgeLogs={async (beforeDate) => {
                      try {
                        await api.purgeAuditLogs(beforeDate);
                        const aRes = await api.getAuditLogs(500);
                        setAuditLogs(aRes.logs);
                        notify('success', t.deletedSuccess);
                      } catch (err) {
                        notify('error', (err as Error).message);
                      }
                    }}
                  />
                )}

              {activeTab === 'backups' &&
                (currentUser.role === 'super_admin' || currentUser.permissions.canManageBackups) && (
                  <BackupsView
                    currentUser={currentUser}
                    lang={lang}
                    backups={backups}
                    onCreateBackup={async () => {
                      try {
                        const res = await api.createBackup('manual_backup');
                        setBackups((prev) => [res.backup, ...prev]);
                        notify('success', t.backupCreatedSuccess);
                      } catch (err) {
                        notify('error', (err as Error).message);
                      }
                    }}
                    onDownloadBackup={async (filename) => {
                      try {
                        const blob = await api.downloadBackupBlob(filename);
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = filename;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      } catch (err) {
                        notify('error', (err as Error).message);
                      }
                    }}
                    onRestoreBackup={async (params) => {
                      try {
                        await api.restoreBackup(params);
                        await loadWorkspaceData(currentUser);
                        notify('success', t.restoreSuccess);
                      } catch (err) {
                        notify('error', (err as Error).message);
                      }
                    }}
                  />
                )}
            </>
          )}
        </main>
      </div>

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.changeMyPassword}
              </h3>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPwSaving(true);
                try {
                  await api.changePassword(currentPw, newPw);
                  setPasswordModalOpen(false);
                  setCurrentPw('');
                  setNewPw('');
                  notify('success', t.savedSuccess);
                } catch (err) {
                  notify('error', (err as Error).message);
                } finally {
                  setPwSaving(false);
                }
              }}
              className="p-5 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.currentPassword}
                </label>
                <input
                  type="password"
                  required
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.newPassword}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E]"
                >
                  {pwSaving ? t.saving : t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Electron Desktop Connection Modal */}
      {desktopModalOpen && isElectronDesktop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#0E1E33] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#C59B38]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'إعدادات الخادم المركزي لسطح المكتب' : 'Desktop Central Server Settings'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDesktopModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!window.electronAPI) return;
                try {
                  await window.electronAPI.setServerUrl(desktopServerUrl);
                  setDesktopModalOpen(false);
                } catch (err) {
                  notify('error', (err as Error).message);
                }
              }}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {lang === 'ar' ? 'رابط الخادم المركزي للوكالة' : 'Agency Central Server URL'}
                </label>
                <input
                  type="url"
                  required
                  value={desktopServerUrl}
                  onChange={(e) => setDesktopServerUrl(e.target.value)}
                  placeholder="http://192.168.1.50:3000"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#081322] font-mono-tabular"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {lang === 'ar'
                    ? 'استخدم http://127.0.0.1:3000 للعمل على الخادم المحلي المدمج، أو أدخل عنوان خادم الوكالة لربط عدة أجهزة.'
                    : 'Use http://127.0.0.1:3000 for embedded local server, or enter your agency LAN/Cloud server URL.'}
                </p>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => window.electronAPI?.openDataFolder()}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:underline"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'مجلد البيانات والنسخ' : 'Data Folder'}</span>
                </button>
                <div className="flex items-center gap-2">
                  {desktopAppVersion && (
                    <span className="text-[11px] font-mono-tabular text-slate-400">
                      v{desktopAppVersion}
                    </span>
                  )}
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0B192C] dark:bg-[#C59B38] text-white dark:text-[#07111E]"
                  >
                    {t.save}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <DesktopExeModal
        open={exeModalOpen}
        lang={lang}
        currentUser={currentUser}
        onClose={() => setExeModalOpen(false)}
        onNotify={notify}
        onStatusChanged={setExeStatus}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
      />
    </div>
  );
}
