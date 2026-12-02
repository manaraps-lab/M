export type UserRole = 'super_admin' | 'admin' | 'editor';

export type MaterialType = 'report' | 'film' | 'rushes' | 'program';

export type ActivityStatus = 'new' | 'in_progress' | 'completed' | 'postponed' | 'cancelled';

export interface UserPermissions {
  canViewAllActivities: boolean;
  canCreateActivity: boolean;
  canEditOwnActivity: boolean;
  canEditAllActivities: boolean;
  canDeleteOwnActivity: boolean;
  canDeleteAllActivities: boolean;
  canManageChannels: boolean;
  canManageCorrespondents: boolean;
  canViewReports: boolean;
  canExportData: boolean;
  canImportData: boolean;
  canViewAuditLog: boolean;
  canManageBackups: boolean;
  allowedChannels: number[]; // Empty array means all channels allowed
  allowedMaterialTypes: MaterialType[]; // Empty array means all material types allowed
}

export interface UserPublic {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  permissions: UserPermissions;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface Channel {
  id: number;
  name: string;
  nameEn: string;
  code: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Correspondent {
  id: number;
  name: string;
  nameEn: string;
  channelId: number | null;
  channelName?: string | null;
  phone: string;
  region: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaActivity {
  id: number;
  serialNumber: string;
  activityDate: string; // YYYY-MM-DD
  channelId: number;
  channelName: string;
  correspondentId: number | null;
  correspondentName: string;
  title: string;
  materialType: MaterialType;
  durationSeconds: number;
  durationFormatted: string; // HH:MM:SS
  status: ActivityStatus;
  videoEditorName: string; // المونتير الذي أضاف الحركة للبرنامج
  createdByUserId: number;
  createdByName: string;
  createdAt: string;
  updatedByUserId: number;
  updatedByName: string;
  updatedAt: string;
  notes: string;
  version: number;
}

export interface AuditLogEntry {
  id: number;
  actorUserId: number | null;
  actorUsername: string;
  actorFullName: string;
  actionType: string;
  entityType: string;
  entityId: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  ipAddress: string;
  createdAt: string;
}

export interface BackupRecord {
  filename: string;
  createdAt: string;
  sizeBytes: number;
  reason: string;
  createdBy: string;
  counts: {
    users: number;
    channels: number;
    correspondents: number;
    activities: number;
    auditLogs: number;
  };
}

export interface ActivePresenceUser {
  userId: number;
  username: string;
  fullName: string;
  role: UserRole;
  connectedAt: string;
}

export type RealtimeEvent =
  | { type: 'presence:list'; users: ActivePresenceUser[] }
  | { type: 'activity:created'; activity: MediaActivity; actorId: number }
  | { type: 'activity:updated'; activity: MediaActivity; actorId: number }
  | { type: 'activity:deleted'; id: number; actorId: number }
  | { type: 'activities:imported'; count: number; actorId: number }
  | { type: 'channel:changed'; actorId: number }
  | { type: 'correspondent:changed'; actorId: number }
  | { type: 'user:changed'; userId: number; actorId: number }
  | { type: 'audit:changed'; actorId: number }
  | { type: 'backup:restored'; actorId: number };

export const MATERIAL_TYPES: MaterialType[] = ['report', 'film', 'rushes', 'program'];
export const ACTIVITY_STATUSES: ActivityStatus[] = [
  'new',
  'in_progress',
  'completed',
  'postponed',
  'cancelled',
];

export function defaultPermissionsForRole(role: UserRole): UserPermissions {
  if (role === 'super_admin') {
    return {
      canViewAllActivities: true,
      canCreateActivity: true,
      canEditOwnActivity: true,
      canEditAllActivities: true,
      canDeleteOwnActivity: true,
      canDeleteAllActivities: true,
      canManageChannels: true,
      canManageCorrespondents: true,
      canViewReports: true,
      canExportData: true,
      canImportData: true,
      canViewAuditLog: true,
      canManageBackups: true,
      allowedChannels: [],
      allowedMaterialTypes: [],
    };
  }
  if (role === 'admin') {
    return {
      canViewAllActivities: true,
      canCreateActivity: true,
      canEditOwnActivity: true,
      canEditAllActivities: true,
      canDeleteOwnActivity: true,
      canDeleteAllActivities: true,
      canManageChannels: true,
      canManageCorrespondents: true,
      canViewReports: true,
      canExportData: true,
      canImportData: true,
      canViewAuditLog: true,
      canManageBackups: false,
      allowedChannels: [],
      allowedMaterialTypes: [],
    };
  }
  return {
    canViewAllActivities: true,
    canCreateActivity: true,
    canEditOwnActivity: true,
    canEditAllActivities: false,
    canDeleteOwnActivity: false,
    canDeleteAllActivities: false,
    canManageChannels: false,
    canManageCorrespondents: false,
    canViewReports: true,
    canExportData: true,
    canImportData: false,
    canViewAuditLog: false,
    canManageBackups: false,
    allowedChannels: [],
    allowedMaterialTypes: [],
  };
}

export function parseDurationToSeconds(input: string | number | null | undefined): number | null {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    return Math.round(input);
  }
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return 0;

  // Accept HH:MM:SS or MM:SS or pure seconds
  const parts = trimmed.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (
      !Number.isInteger(h) ||
      !Number.isInteger(m) ||
      !Number.isInteger(s) ||
      h < 0 ||
      m < 0 ||
      m >= 60 ||
      s < 0 ||
      s >= 60
    ) {
      return null;
    }
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || s < 0 || s >= 60) {
      return null;
    }
    return m * 60 + s;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return null;
}

export function formatSecondsToDuration(totalSeconds: number | null | undefined): string {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':');
}
