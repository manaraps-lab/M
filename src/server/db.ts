import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ActivityStatus,
  AuditLogEntry,
  BackupRecord,
  Channel,
  Correspondent,
  MATERIAL_TYPES,
  MaterialType,
  MediaActivity,
  UserPermissions,
  UserPublic,
  UserRole,
  defaultPermissionsForRole,
  formatSecondsToDuration,
} from '../shared/types.ts';

const BASE_STORAGE_DIR = process.env.ALMANARA_DATA_DIR
  ? path.resolve(process.env.ALMANARA_DATA_DIR)
  : process.cwd();
const DATA_DIR = path.resolve(BASE_STORAGE_DIR, 'data');
export const BACKUPS_DIR = path.resolve(BASE_STORAGE_DIR, 'backups');
export const RELEASES_DIR = path.resolve(BASE_STORAGE_DIR, 'release');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}
if (!fs.existsSync(RELEASES_DIR)) {
  fs.mkdirSync(RELEASES_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'almanara.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'editor')),
    is_active INTEGER NOT NULL DEFAULT 1,
    permissions_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name_en TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS correspondents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    name_en TEXT NOT NULL DEFAULT '',
    channel_id INTEGER REFERENCES channels(id) ON DELETE SET NULL,
    phone TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_correspondents_unique
    ON correspondents (lower(trim(name)), COALESCE(channel_id, 0));

  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    serial_number TEXT NOT NULL UNIQUE,
    activity_date TEXT NOT NULL,
    channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE RESTRICT,
    correspondent_id INTEGER REFERENCES correspondents(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    material_type TEXT NOT NULL CHECK (material_type IN ('report', 'film', 'rushes', 'program')),
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('new', 'in_progress', 'completed', 'postponed', 'cancelled')),
    video_editor_name TEXT NOT NULL DEFAULT '',
    created_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TEXT NOT NULL,
    updated_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1
  );

  CREATE INDEX IF NOT EXISTS idx_activities_date ON activities (activity_date DESC);
  CREATE INDEX IF NOT EXISTS idx_activities_channel ON activities (channel_id);
  CREATE INDEX IF NOT EXISTS idx_activities_correspondent ON activities (correspondent_id);
  CREATE INDEX IF NOT EXISTS idx_activities_status ON activities (status);
  CREATE INDEX IF NOT EXISTS idx_activities_type ON activities (material_type);

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    actor_username TEXT NOT NULL,
    actor_full_name TEXT NOT NULL,
    action_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    ip_address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action_type);

  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

export function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function parsePermissions(role: UserRole, rawJson: string | null | undefined): UserPermissions {
  const base = defaultPermissionsForRole(role);
  if (!rawJson) return base;
  try {
    const parsed = JSON.parse(rawJson) as Partial<UserPermissions>;
    return {
      ...base,
      ...parsed,
      allowedChannels: Array.isArray(parsed.allowedChannels)
        ? parsed.allowedChannels.map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [],
      allowedMaterialTypes: Array.isArray(parsed.allowedMaterialTypes)
        ? parsed.allowedMaterialTypes.filter((t): t is MaterialType =>
            MATERIAL_TYPES.includes(t as MaterialType)
          )
        : [],
    };
  } catch {
    return base;
  }
}

interface RawUserRow {
  id: number;
  username: string;
  full_name: string;
  password_hash: string;
  role: UserRole;
  is_active: number;
  permissions_json: string;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export function toUserPublic(row: RawUserRow): UserPublic {
  return {
    id: Number(row.id),
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isActive: Number(row.is_active) === 1,
    permissions: parsePermissions(row.role, row.permissions_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

export function getUserCount(): number {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  return Number(row.cnt);
}

export function getUserById(id: number): (UserPublic & { passwordHash: string }) | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as RawUserRow | undefined;
  if (!row) return null;
  return { ...toUserPublic(row), passwordHash: row.password_hash };
}

export function getUserByUsername(username: string): (UserPublic & { passwordHash: string }) | null {
  const row = db
    .prepare('SELECT * FROM users WHERE lower(trim(username)) = lower(trim(?))')
    .get(username) as RawUserRow | undefined;
  if (!row) return null;
  return { ...toUserPublic(row), passwordHash: row.password_hash };
}

export function listUsers(): UserPublic[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY id ASC').all() as unknown as RawUserRow[];
  return rows.map(toUserPublic);
}

export function listChannels(): Channel[] {
  const rows = db.prepare('SELECT * FROM channels ORDER BY name ASC').all() as Array<{
    id: number;
    name: string;
    name_en: string;
    code: string;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    nameEn: r.name_en,
    code: r.code,
    isActive: Number(r.is_active) === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function listCorrespondents(): Correspondent[] {
  const rows = db
    .prepare(
      `SELECT c.*, ch.name as channel_name
       FROM correspondents c
       LEFT JOIN channels ch ON c.channel_id = ch.id
       ORDER BY c.name ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    name_en: string;
    channel_id: number | null;
    channel_name: string | null;
    phone: string;
    region: string;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    nameEn: r.name_en,
    channelId: r.channel_id ? Number(r.channel_id) : null,
    channelName: r.channel_name ?? null,
    phone: r.phone,
    region: r.region,
    isActive: Number(r.is_active) === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

interface RawActivityRow {
  id: number;
  serial_number: string;
  activity_date: string;
  channel_id: number;
  channel_name: string;
  correspondent_id: number | null;
  correspondent_name: string | null;
  title: string;
  material_type: MaterialType;
  duration_seconds: number;
  status: ActivityStatus;
  video_editor_name: string;
  created_by_user_id: number;
  created_by_name: string;
  created_at: string;
  updated_by_user_id: number;
  updated_by_name: string;
  updated_at: string;
  notes: string;
  version: number;
}

const ACTIVITY_SELECT = `
  SELECT
    a.id,
    a.serial_number,
    a.activity_date,
    a.channel_id,
    ch.name AS channel_name,
    a.correspondent_id,
    COALESCE(co.name, '') AS correspondent_name,
    a.title,
    a.material_type,
    a.duration_seconds,
    a.status,
    a.video_editor_name,
    a.created_by_user_id,
    cu.full_name AS created_by_name,
    a.created_at,
    a.updated_by_user_id,
    uu.full_name AS updated_by_name,
    a.updated_at,
    a.notes,
    a.version
  FROM activities a
  JOIN channels ch ON a.channel_id = ch.id
  LEFT JOIN correspondents co ON a.correspondent_id = co.id
  JOIN users cu ON a.created_by_user_id = cu.id
  JOIN users uu ON a.updated_by_user_id = uu.id
`;

function mapActivity(row: RawActivityRow): MediaActivity {
  return {
    id: Number(row.id),
    serialNumber: row.serial_number,
    activityDate: row.activity_date,
    channelId: Number(row.channel_id),
    channelName: row.channel_name,
    correspondentId: row.correspondent_id ? Number(row.correspondent_id) : null,
    correspondentName: row.correspondent_name || '',
    title: row.title,
    materialType: row.material_type,
    durationSeconds: Number(row.duration_seconds),
    durationFormatted: formatSecondsToDuration(row.duration_seconds),
    status: row.status,
    videoEditorName: row.video_editor_name || '',
    createdByUserId: Number(row.created_by_user_id),
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedByUserId: Number(row.updated_by_user_id),
    updatedByName: row.updated_by_name,
    updatedAt: row.updated_at,
    notes: row.notes || '',
    version: Number(row.version),
  };
}

export function getActivityById(id: number): MediaActivity | null {
  const row = db
    .prepare(`${ACTIVITY_SELECT} WHERE a.id = ?`)
    .get(id) as RawActivityRow | undefined;
  return row ? mapActivity(row) : null;
}

export function listActivities(): MediaActivity[] {
  const rows = db
    .prepare(`${ACTIVITY_SELECT} ORDER BY a.activity_date DESC, a.id DESC`)
    .all() as unknown as RawActivityRow[];
  return rows.map(mapActivity);
}

export function generateNextSerialNumber(): string {
  const row = db
    .prepare('SELECT MAX(id) as max_id FROM activities')
    .get() as { max_id: number | null };
  const next = (Number(row?.max_id) || 0) + 1;
  return `MN-${String(next).padStart(4, '0')}`;
}

export function writeAuditLog(params: {
  actorUserId: number | null;
  actorUsername: string;
  actorFullName: string;
  actionType: string;
  entityType: string;
  entityId: string | number;
  beforeData?: unknown;
  afterData?: unknown;
  ipAddress?: string;
}): void {
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO audit_logs (
      actor_user_id, actor_username, actor_full_name, action_type, entity_type, entity_id,
      before_json, after_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorUserId,
    params.actorUsername,
    params.actorFullName,
    params.actionType,
    params.entityType,
    String(params.entityId),
    params.beforeData !== undefined && params.beforeData !== null
      ? JSON.stringify(params.beforeData)
      : null,
    params.afterData !== undefined && params.afterData !== null
      ? JSON.stringify(params.afterData)
      : null,
    params.ipAddress || '',
    createdAt
  );
}

export function listAuditLogs(limit = 500): AuditLogEntry[] {
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{
    id: number;
    actor_user_id: number | null;
    actor_username: string;
    actor_full_name: string;
    action_type: string;
    entity_type: string;
    entity_id: string;
    before_json: string | null;
    after_json: string | null;
    ip_address: string;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: Number(r.id),
    actorUserId: r.actor_user_id ? Number(r.actor_user_id) : null,
    actorUsername: r.actor_username,
    actorFullName: r.actor_full_name,
    actionType: r.action_type,
    entityType: r.entity_type,
    entityId: r.entity_id,
    beforeData: r.before_json ? safeJsonParse(r.before_json) : null,
    afterData: r.after_json ? safeJsonParse(r.after_json) : null,
    ipAddress: r.ip_address,
    createdAt: r.created_at,
  }));
}

function safeJsonParse(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function seedSampleNewsroomData(
  superAdminId: number,
  sampleAccountPassword: string
): void {
  const now = nowIso();
  const passwordHash = hashPassword(sampleAccountPassword);

  // Create sample Limited Admin (restricted to reports & rushes, cannot delete all or manage backups)
  const limitedAdminPerms: UserPermissions = {
    ...defaultPermissionsForRole('admin'),
    canDeleteAllActivities: false,
    canManageBackups: false,
    allowedMaterialTypes: ['report', 'rushes', 'program'],
  };

  const editorPerms = defaultPermissionsForRole('editor');

  db.exec('BEGIN');
  try {
    const insertUser = db.prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, permissions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
    );

    const adminRes = insertUser.run(
      'admin_news',
      'سارة المنصور (مشرف غرفة الأخبار)',
      passwordHash,
      'admin',
      JSON.stringify(limitedAdminPerms),
      now,
      now
    );
    const adminId = Number(adminRes.lastInsertRowid);

    const editor1Res = insertUser.run(
      'editor_tariq',
      'طارق العلي (محرر)',
      passwordHash,
      'editor',
      JSON.stringify(editorPerms),
      now,
      now
    );
    const editor1Id = Number(editor1Res.lastInsertRowid);

    const editor2Res = insertUser.run(
      'editor_nour',
      'نور الهدى (محررة)',
      passwordHash,
      'editor',
      JSON.stringify(editorPerms),
      now,
      now
    );
    const editor2Id = Number(editor2Res.lastInsertRowid);

    const insertChannel = db.prepare(
      `INSERT INTO channels (name, name_en, code, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`
    );

    const ch1 = Number(insertChannel.run('قناة المنارة الإخبارية', 'Al-Manara News', 'MNR-N', now, now).lastInsertRowid);
    const ch2 = Number(insertChannel.run('المنارة الوثائقية', 'Al-Manara Docs', 'MNR-D', now, now).lastInsertRowid);
    const ch3 = Number(insertChannel.run('المنارة الاقتصادية', 'Al-Manara Economy', 'MNR-E', now, now).lastInsertRowid);
    const ch4 = Number(insertChannel.run('المنارة الرياضية', 'Al-Manara Sports', 'MNR-S', now, now).lastInsertRowid);
    const ch5 = Number(insertChannel.run('المنارة الدولية', 'Al-Manara International', 'MNR-I', now, now).lastInsertRowid);

    const insertCorr = db.prepare(
      `INSERT INTO correspondents (name, name_en, channel_id, phone, region, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
    );

    const co1 = Number(insertCorr.run('أحمد الخطيب', 'Ahmad Al-Khatib', ch1, '+962790001101', 'عمّان', now, now).lastInsertRowid);
    const co2 = Number(insertCorr.run('ليلى حسن', 'Layla Hassan', ch2, '+962790001102', 'بيروت', now, now).lastInsertRowid);
    const co3 = Number(insertCorr.run('خالد السالم', 'Khaled Al-Salem', ch3, '+962790001103', 'دبي', now, now).lastInsertRowid);
    const co4 = Number(insertCorr.run('مريم يوسف', 'Mariam Youssef', ch1, '+962790001104', 'القاهرة', now, now).lastInsertRowid);
    const co5 = Number(insertCorr.run('عمر الفاروق', 'Omar Al-Farooq', ch4, '+962790001105', 'الدوحة', now, now).lastInsertRowid);
    const co6 = Number(insertCorr.run('رنا حداد', 'Rana Haddad', ch5, '+962790001106', 'لندن', now, now).lastInsertRowid);

    const today = new Date();
    const dayStr = (offsetDays: number) => {
      const d = new Date(today);
      d.setDate(d.getDate() - offsetDays);
      return d.toISOString().slice(0, 10);
    };

    const sampleActivities: Array<{
      date: string;
      channelId: number;
      corrId: number;
      title: string;
      type: MaterialType;
      duration: number;
      status: ActivityStatus;
      videoEditor: string;
      userId: number;
      notes: string;
    }> = [
      {
        date: dayStr(0),
        channelId: ch1,
        corrId: co1,
        title: 'التغطية الميدانية لقمة الأمن الإقليمي',
        type: 'report',
        duration: 245,
        status: 'completed',
        videoEditor: 'فادي مراد',
        userId: editor1Id,
        notes: 'تم التسليم لنشرة الثامنة بجودة 4K',
      },
      {
        date: dayStr(0),
        channelId: ch3,
        corrId: co3,
        title: 'تحليل مؤشرات الطاقة المتجددة في الخليج',
        type: 'program',
        duration: 1680,
        status: 'in_progress',
        videoEditor: 'زياد العتيبي',
        userId: adminId,
        notes: 'بانتظار مراجعة الغرافيك النهائي',
      },
      {
        date: dayStr(0),
        channelId: ch5,
        corrId: co6,
        title: 'لقطات خام من مؤتمر الصحافة الأوروبي',
        type: 'rushes',
        duration: 740,
        status: 'new',
        videoEditor: 'رامي نصار',
        userId: editor2Id,
        notes: 'مادة أولية غير ممنتجة بعد',
      },
      {
        date: dayStr(1),
        channelId: ch2,
        corrId: co2,
        title: 'رحلة الحرف اليدوية التراثية في المشرق',
        type: 'film',
        duration: 2820,
        status: 'completed',
        videoEditor: 'فادي مراد',
        userId: superAdminId,
        notes: 'فيلم وثائقي جاهز للعرض يوم الجمعة',
      },
      {
        date: dayStr(1),
        channelId: ch1,
        corrId: co4,
        title: 'تقرير حول التحول الرقمي في الجامعات',
        type: 'report',
        duration: 195,
        status: 'completed',
        videoEditor: 'حسام الديري',
        userId: editor1Id,
        notes: 'أُضيف للبرنامج الصباحي',
      },
      {
        date: dayStr(2),
        channelId: ch4,
        corrId: co5,
        title: 'ملخص تحضيرات البطولة القارية للأندية',
        type: 'report',
        duration: 210,
        status: 'in_progress',
        videoEditor: 'زياد العتيبي',
        userId: editor2Id,
        notes: 'تحديث مقابلة المدرب قبل البث',
      },
      {
        date: dayStr(3),
        channelId: ch3,
        corrId: co3,
        title: 'حلقة خاصة: مستقبل التجارة الإلكترونية',
        type: 'program',
        duration: 2100,
        status: 'completed',
        videoEditor: 'رامي نصار',
        userId: adminId,
        notes: 'نُشرت النسخة الكاملة على الأرشيف',
      },
      {
        date: dayStr(4),
        channelId: ch2,
        corrId: co2,
        title: 'مواد خام: محمية الأرز في فصل الشتاء',
        type: 'rushes',
        duration: 960,
        status: 'postponed',
        videoEditor: 'حسام الديري',
        userId: editor1Id,
        notes: 'تأجل المونتاج للأسبوع المقبل',
      },
      {
        date: dayStr(6),
        channelId: ch5,
        corrId: co6,
        title: 'وثائقي قصير: الجالية العربية في لندن',
        type: 'film',
        duration: 1560,
        status: 'completed',
        videoEditor: 'فادي مراد',
        userId: superAdminId,
        notes: 'مكتمل مع الترجمة الإنجليزية',
      },
      {
        date: dayStr(9),
        channelId: ch1,
        corrId: co1,
        title: 'تغطية مؤتمر الاستثمار العربي المشترك',
        type: 'report',
        duration: 285,
        status: 'completed',
        videoEditor: 'رامي نصار',
        userId: editor2Id,
        notes: 'تقرير رئيسي لنشرة الأخبار',
      },
      {
        date: dayStr(12),
        channelId: ch4,
        corrId: co5,
        title: 'برنامج الاستوديو التحليلي الأسبوعي',
        type: 'program',
        duration: 3240,
        status: 'completed',
        videoEditor: 'زياد العتيبي',
        userId: adminId,
        notes: 'تم بثه مباشرة وحفظ النسخة',
      },
      {
        date: dayStr(15),
        channelId: ch3,
        corrId: co4,
        title: 'مشاهد خام: المنطقة الصناعية الجديدة',
        type: 'rushes',
        duration: 540,
        status: 'cancelled',
        videoEditor: 'حسام الديري',
        userId: editor1Id,
        notes: 'تم استبدالها بتغطية محدثة',
      },
    ];

    const insertAct = db.prepare(
      `INSERT INTO activities (
        serial_number, activity_date, channel_id, correspondent_id, title,
        material_type, duration_seconds, status, video_editor_name,
        created_by_user_id, created_at, updated_by_user_id, updated_at, notes, version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );

    sampleActivities.forEach((item, idx) => {
      const serial = `MN-${String(idx + 1).padStart(4, '0')}`;
      insertAct.run(
        serial,
        item.date,
        item.channelId,
        item.corrId,
        item.title,
        item.type,
        item.duration,
        item.status,
        item.videoEditor,
        item.userId,
        now,
        item.userId,
        now,
        item.notes
      );
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export interface FullBackupPayload {
  schemaVersion: number;
  createdAt: string;
  reason: string;
  createdBy: string;
  users: Array<Record<string, unknown>>;
  channels: Array<Record<string, unknown>>;
  correspondents: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
}

export function createBackupSnapshot(reason: string, createdBy: string): BackupRecord {
  const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const channels = db.prepare('SELECT * FROM channels ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const correspondents = db.prepare('SELECT * FROM correspondents ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const activities = db.prepare('SELECT * FROM activities ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY id ASC').all() as Array<Record<string, unknown>>;

  const createdAt = nowIso();
  const payload: FullBackupPayload = {
    schemaVersion: 1,
    createdAt,
    reason,
    createdBy,
    users,
    channels,
    correspondents,
    activities,
    auditLogs,
  };

  const safeStamp = createdAt.replace(/[: ]/g, '-');
  const filename = `almanara-backup-${safeStamp}-${crypto.randomBytes(2).toString('hex')}.json`;
  const targetPath = path.join(BACKUPS_DIR, filename);
  const jsonStr = JSON.stringify(payload, null, 2);
  fs.writeFileSync(targetPath, jsonStr, 'utf8');

  // Keep max 30 automatic backups to prevent unbounded disk growth
  pruneOldBackups(30);

  return {
    filename,
    createdAt,
    sizeBytes: Buffer.byteLength(jsonStr, 'utf8'),
    reason,
    createdBy,
    counts: {
      users: users.length,
      channels: channels.length,
      correspondents: correspondents.length,
      activities: activities.length,
      auditLogs: auditLogs.length,
    },
  };
}

function pruneOldBackups(keepCount: number): void {
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({
      name: f,
      mtime: fs.statSync(path.join(BACKUPS_DIR, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);

  if (files.length > keepCount) {
    for (const f of files.slice(keepCount)) {
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, f.name));
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export function listBackupRecords(): BackupRecord[] {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  const records: BackupRecord[] = [];
  for (const filename of files) {
    const filePath = path.join(BACKUPS_DIR, filename);
    try {
      const stat = fs.statSync(filePath);
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as FullBackupPayload;
      records.push({
        filename,
        createdAt: raw.createdAt || stat.mtime.toISOString(),
        sizeBytes: stat.size,
        reason: raw.reason || 'manual',
        createdBy: raw.createdBy || 'system',
        counts: {
          users: Array.isArray(raw.users) ? raw.users.length : 0,
          channels: Array.isArray(raw.channels) ? raw.channels.length : 0,
          correspondents: Array.isArray(raw.correspondents) ? raw.correspondents.length : 0,
          activities: Array.isArray(raw.activities) ? raw.activities.length : 0,
          auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs.length : 0,
        },
      });
    } catch {
      // skip corrupted file
    }
  }
  return records;
}

export function resolveSafeBackupPath(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(filename)) return null;
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
  return resolved;
}

export function restoreBackupPayload(payload: FullBackupPayload): void {
  if (
    !payload ||
    !Array.isArray(payload.users) ||
    !Array.isArray(payload.channels) ||
    !Array.isArray(payload.correspondents) ||
    !Array.isArray(payload.activities)
  ) {
    throw new Error('Invalid backup payload structure');
  }

  db.exec('PRAGMA foreign_keys = OFF; BEGIN;');
  try {
    db.exec('DELETE FROM activities; DELETE FROM correspondents; DELETE FROM channels; DELETE FROM users; DELETE FROM audit_logs;');

    const insUser = db.prepare(
      `INSERT INTO users (id, username, full_name, password_hash, role, is_active, permissions_json, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const u of payload.users) {
      insUser.run(
        Number(u.id),
        String(u.username),
        String(u.full_name),
        String(u.password_hash),
        String(u.role),
        Number(u.is_active ?? 1),
        String(u.permissions_json ?? '{}'),
        String(u.created_at ?? nowIso()),
        String(u.updated_at ?? nowIso()),
        u.last_login_at ? String(u.last_login_at) : null
      );
    }

    const insChannel = db.prepare(
      `INSERT INTO channels (id, name, name_en, code, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const ch of payload.channels) {
      insChannel.run(
        Number(ch.id),
        String(ch.name),
        String(ch.name_en ?? ''),
        String(ch.code ?? ''),
        Number(ch.is_active ?? 1),
        String(ch.created_at ?? nowIso()),
        String(ch.updated_at ?? nowIso())
      );
    }

    const insCorr = db.prepare(
      `INSERT INTO correspondents (id, name, name_en, channel_id, phone, region, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const co of payload.correspondents) {
      insCorr.run(
        Number(co.id),
        String(co.name),
        String(co.name_en ?? ''),
        co.channel_id !== null && co.channel_id !== undefined ? Number(co.channel_id) : null,
        String(co.phone ?? ''),
        String(co.region ?? ''),
        Number(co.is_active ?? 1),
        String(co.created_at ?? nowIso()),
        String(co.updated_at ?? nowIso())
      );
    }

    const insAct = db.prepare(
      `INSERT INTO activities (
        id, serial_number, activity_date, channel_id, correspondent_id, title,
        material_type, duration_seconds, status, video_editor_name,
        created_by_user_id, created_at, updated_by_user_id, updated_at, notes, version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const a of payload.activities) {
      insAct.run(
        Number(a.id),
        String(a.serial_number),
        String(a.activity_date),
        Number(a.channel_id),
        a.correspondent_id !== null && a.correspondent_id !== undefined ? Number(a.correspondent_id) : null,
        String(a.title),
        String(a.material_type),
        Number(a.duration_seconds ?? 0),
        String(a.status),
        String(a.video_editor_name ?? ''),
        Number(a.created_by_user_id),
        String(a.created_at ?? nowIso()),
        Number(a.updated_by_user_id),
        String(a.updated_at ?? nowIso()),
        String(a.notes ?? ''),
        Number(a.version ?? 1)
      );
    }

    if (Array.isArray(payload.auditLogs)) {
      const insAudit = db.prepare(
        `INSERT INTO audit_logs (
          id, actor_user_id, actor_username, actor_full_name, action_type,
          entity_type, entity_id, before_json, after_json, ip_address, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const l of payload.auditLogs) {
        insAudit.run(
          Number(l.id),
          l.actor_user_id !== null && l.actor_user_id !== undefined ? Number(l.actor_user_id) : null,
          String(l.actor_username),
          String(l.actor_full_name),
          String(l.action_type),
          String(l.entity_type),
          String(l.entity_id),
          l.before_json ? String(l.before_json) : null,
          l.after_json ? String(l.after_json) : null,
          String(l.ip_address ?? ''),
          String(l.created_at ?? nowIso())
        );
      }
    }

    db.exec('COMMIT; PRAGMA foreign_keys = ON;');
  } catch (err) {
    db.exec('ROLLBACK; PRAGMA foreign_keys = ON;');
    throw err;
  }
}

export function getSystemSetting(key: string): string | null {
  const row = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSystemSetting(key: string, value: string): void {
  const now = nowIso();
  db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, now);
}

export function resolveSafeReleasePath(filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  if (!/^[a-zA-Z0-9._-]+\.exe$/i.test(filename)) return null;
  const resolved = path.resolve(RELEASES_DIR, filename);
  if (!resolved.startsWith(RELEASES_DIR + path.sep)) return null;
  return resolved;
}

export function getLocalExeInfo(): {
  filename: string;
  fullPath: string;
  sizeBytes: number;
  updatedAt: string;
} | null {
  if (!fs.existsSync(RELEASES_DIR)) return null;
  const exes = fs
    .readdirSync(RELEASES_DIR)
    .filter((f) => f.toLowerCase().endsWith('.exe'))
    .map((f) => {
      const fullPath = path.join(RELEASES_DIR, f);
      const stat = fs.statSync(fullPath);
      return {
        filename: f,
        fullPath,
        sizeBytes: stat.size,
        mtime: stat.mtimeMs,
        updatedAt: stat.mtime.toISOString().replace('T', ' ').slice(0, 19),
      };
    })
    .sort((a, b) => b.mtime - a.mtime);

  if (exes.length === 0) return null;
  const top = exes[0];
  return {
    filename: top.filename,
    fullPath: top.fullPath,
    sizeBytes: top.sizeBytes,
    updatedAt: top.updatedAt,
  };
}

