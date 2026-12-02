import type {
  AuditLogEntry,
  BackupRecord,
  Channel,
  Correspondent,
  MediaActivity,
  UserPublic,
} from '../shared/types.ts';

// Keep Bearer token strictly in JS memory (never localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      String(json.error || `Request failed (${res.status})`),
      res.status,
      json
    );
  }
  return json as T;
}

export const api = {
  getBootstrapStatus: () => request<{ initialized: boolean }>('/api/auth/bootstrap-status'),

  setup: (body: {
    username: string;
    fullName: string;
    password: string;
    seedSample: boolean;
    samplePassword?: string;
  }) =>
    request<{ token: string; user: UserPublic }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (username: string, password: string) =>
    request<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ user: UserPublic }>('/api/auth/me'),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getActivities: () => request<{ activities: MediaActivity[] }>('/api/activities'),

  createActivity: (payload: Record<string, unknown>) =>
    request<{ activity: MediaActivity }>('/api/activities', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateActivity: (id: number, payload: Record<string, unknown>) =>
    request<{ activity: MediaActivity }>(`/api/activities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteActivity: (id: number) =>
    request<{ ok: boolean; id: number }>(`/api/activities/${id}`, {
      method: 'DELETE',
    }),

  importActivities: (rows: Array<Record<string, unknown>>, autoCreateRefs: boolean) =>
    request<{ importedCount: number }>('/api/activities/import', {
      method: 'POST',
      body: JSON.stringify({ rows, autoCreateRefs }),
    }),

  getChannels: () => request<{ channels: Channel[] }>('/api/channels'),

  createChannel: (payload: { name: string; nameEn: string; code: string }) =>
    request<{ channel: Channel }>('/api/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateChannel: (id: number, payload: Partial<Channel>) =>
    request<{ channel: Channel }>(`/api/channels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteChannel: (id: number) =>
    request<{ ok: boolean }>(`/api/channels/${id}`, { method: 'DELETE' }),

  getCorrespondents: () => request<{ correspondents: Correspondent[] }>('/api/correspondents'),

  createCorrespondent: (payload: {
    name: string;
    nameEn: string;
    channelId: number | null;
    phone: string;
    region: string;
  }) =>
    request<{ correspondent: Correspondent }>('/api/correspondents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCorrespondent: (id: number, payload: Partial<Correspondent>) =>
    request<{ correspondent: Correspondent }>(`/api/correspondents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCorrespondent: (id: number) =>
    request<{ ok: boolean }>(`/api/correspondents/${id}`, { method: 'DELETE' }),

  getRoster: () =>
    request<{
      roster: Array<{ id: number; username: string; fullName: string; role: string; isActive: boolean }>;
    }>('/api/users/roster'),

  getUsers: () => request<{ users: UserPublic[] }>('/api/users'),

  createUser: (payload: Record<string, unknown>) =>
    request<{ user: UserPublic }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (id: number, payload: Record<string, unknown>) =>
    request<{ user: UserPublic }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number) =>
    request<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),

  getAuditLogs: (limit = 500) =>
    request<{ logs: AuditLogEntry[] }>(`/api/audit-logs?limit=${limit}`),

  purgeAuditLogs: (beforeDate?: string) =>
    request<{ deletedCount: number }>(
      `/api/audit-logs/purge${beforeDate ? `?beforeDate=${encodeURIComponent(beforeDate)}` : ''}`,
      { method: 'DELETE' }
    ),

  getBackups: () => request<{ backups: BackupRecord[] }>('/api/backups'),

  createBackup: (reason: string) =>
    request<{ backup: BackupRecord }>('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  downloadBackupBlob: async (filename: string) => {
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(`/api/backups/${encodeURIComponent(filename)}/download`, { headers });
    if (!res.ok) throw new Error('Download failed');
    return res.blob();
  },

  restoreBackup: (params: { filename?: string; payload?: unknown }) =>
    request<{ ok: boolean; safetySnapshot: string }>('/api/backups/restore', {
      method: 'POST',
      body: JSON.stringify(params),
    }),

  getDesktopStatus: () =>
    request<{
      available: boolean;
      source: 'local_file' | 'external_url' | 'none';
      filename?: string;
      sizeBytes?: number;
      updatedAt?: string;
      externalUrl?: string;
    }>('/api/desktop/status'),

  setDesktopExeUrl: (externalUrl: string) =>
    request<{ ok: boolean; externalUrl: string }>('/api/desktop/config', {
      method: 'PUT',
      body: JSON.stringify({ externalUrl }),
    }),

  uploadDesktopExe: async (file: File) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'x-file-name': file.name,
    };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch('/api/desktop/upload', {
      method: 'POST',
      headers,
      body: file,
    });
    const data = (await res.json()) as { error?: string; ok?: boolean; filename?: string; sizeBytes?: number };
    if (!res.ok) {
      throw new ApiError(data.error || 'Upload failed', res.status);
    }
    return data;
  },
};
