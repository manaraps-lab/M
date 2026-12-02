import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';

import {
  db,
  BACKUPS_DIR,
  RELEASES_DIR,
  createBackupSnapshot,
  generateNextSerialNumber,
  getActivityById,
  getLocalExeInfo,
  getSystemSetting,
  getUserById,
  getUserByUsername,
  getUserCount,
  hashPassword,
  listActivities,
  listAuditLogs,
  listBackupRecords,
  listChannels,
  listCorrespondents,
  listUsers,
  nowIso,
  parsePermissions,
  resolveSafeBackupPath,
  resolveSafeReleasePath,
  restoreBackupPayload,
  seedSampleNewsroomData,
  setSystemSetting,
  verifyPassword,
  writeAuditLog,
  type FullBackupPayload,
} from './src/server/db.ts';
import {
  AuthRequest,
  canUserDeleteActivity,
  canUserEditActivity,
  canUserViewActivity,
  createSessionToken,
  isChannelAllowed,
  isMaterialTypeAllowed,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  verifySessionToken,
} from './src/server/auth.ts';
import {
  ACTIVITY_STATUSES,
  ActivePresenceUser,
  ActivityStatus,
  MATERIAL_TYPES,
  MaterialType,
  RealtimeEvent,
  UserPublic,
  UserRole,
  defaultPermissionsForRole,
  parseDurationToSeconds,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '15mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface AuthedSocket extends WebSocket {
  user?: UserPublic;
  connectedAt?: string;
  isAlive?: boolean;
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '';
}

function broadcastRealtime(event: RealtimeEvent): void {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    const authed = client as AuthedSocket;
    if (authed.readyState === WebSocket.OPEN && authed.user) {
      if (event.type === 'activity:created' || event.type === 'activity:updated') {
        if (!canUserViewActivity(authed.user, event.activity)) {
          continue;
        }
      }
      authed.send(payload);
    }
  }
}

function broadcastPresence(): void {
  const map = new Map<number, ActivePresenceUser>();
  for (const client of wss.clients) {
    const authed = client as AuthedSocket;
    if (authed.readyState === WebSocket.OPEN && authed.user) {
      map.set(authed.user.id, {
        userId: authed.user.id,
        username: authed.user.username,
        fullName: authed.user.fullName,
        role: authed.user.role,
        connectedAt: authed.connectedAt || nowIso(),
      });
    }
  }
  broadcastRealtime({
    type: 'presence:list',
    users: Array.from(map.values()),
  });
}

wss.on('connection', (ws: AuthedSocket) => {
  ws.isAlive = true;
  ws.connectedAt = nowIso();

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const user = verifySessionToken(msg.token);
        if (!user) {
          ws.send(JSON.stringify({ type: 'auth:error' }));
          ws.close(4001, 'Unauthorized');
          return;
        }
        ws.user = user;
        ws.send(JSON.stringify({ type: 'auth:ok', userId: user.id }));
        broadcastPresence();
      }
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    if (ws.user) {
      broadcastPresence();
    }
  });
});

const wsHeartbeat = setInterval(() => {
  for (const client of wss.clients) {
    const authed = client as AuthedSocket;
    if (authed.isAlive === false) {
      authed.terminate();
      continue;
    }
    authed.isAlive = false;
    authed.ping();
  }
}, 30000);
wsHeartbeat.unref();

// Periodic automatic backup every 6 hours if data exists
const autoBackupTimer = setInterval(() => {
  try {
    if (getUserCount() > 0) {
      createBackupSnapshot('scheduled_auto_backup', 'system');
    }
  } catch (err) {
    console.error('Automatic backup error:', err);
  }
}, 1000 * 60 * 60 * 6);
autoBackupTimer.unref();

// ==================== AUTH & BOOTSTRAP ROUTES ====================

app.get('/api/auth/bootstrap-status', (_req, res) => {
  res.json({ initialized: getUserCount() > 0 });
});

app.post('/api/auth/setup', (req, res) => {
  if (getUserCount() > 0) {
    res.status(403).json({ error: 'System is already initialized' });
    return;
  }

  const { username, fullName, password, seedSample, samplePassword } = req.body as {
    username?: string;
    fullName?: string;
    password?: string;
    seedSample?: boolean;
    samplePassword?: string;
  };

  const cleanUsername = String(username || '').trim();
  const cleanFullName = String(fullName || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanUsername || cleanUsername.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, ., _, -)' });
    return;
  }
  if (!cleanFullName || cleanFullName.length < 2) {
    res.status(400).json({ error: 'Full name is required' });
    return;
  }
  if (cleanPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }

  const now = nowIso();
  const perms = defaultPermissionsForRole('super_admin');
  const passwordHash = hashPassword(cleanPassword);

  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, permissions_json, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, 'super_admin', 1, ?, ?, ?, ?)`
    )
    .run(cleanUsername, cleanFullName, passwordHash, JSON.stringify(perms), now, now, now);

  const superAdminId = Number(info.lastInsertRowid);

  if (seedSample) {
    const demoPass =
      typeof samplePassword === 'string' && samplePassword.length >= 6
        ? samplePassword
        : cleanPassword;
    seedSampleNewsroomData(superAdminId, demoPass);
  }

  const created = getUserById(superAdminId)!;
  const { passwordHash: _ignored, ...publicUser } = created;

  writeAuditLog({
    actorUserId: publicUser.id,
    actorUsername: publicUser.username,
    actorFullName: publicUser.fullName,
    actionType: 'SYSTEM_BOOTSTRAP',
    entityType: 'system',
    entityId: publicUser.id,
    afterData: { username: publicUser.username, seedSample: Boolean(seedSample) },
    ipAddress: getClientIp(req),
  });

  createBackupSnapshot('initial_setup_snapshot', publicUser.username);

  const token = createSessionToken(publicUser);
  res.status(201).json({ token, user: publicUser });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  const cleanUsername = String(username || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanUsername || !cleanPassword) {
    res.status(400).json({ error: 'Username and password are required' });
    return;
  }

  const found = getUserByUsername(cleanUsername);
  if (!found || !verifyPassword(cleanPassword, found.passwordHash)) {
    writeAuditLog({
      actorUserId: found ? found.id : null,
      actorUsername: cleanUsername,
      actorFullName: found ? found.fullName : cleanUsername,
      actionType: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: cleanUsername,
      ipAddress: getClientIp(req),
    });
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  if (!found.isActive) {
    writeAuditLog({
      actorUserId: found.id,
      actorUsername: found.username,
      actorFullName: found.fullName,
      actionType: 'LOGIN_BLOCKED_INACTIVE',
      entityType: 'auth',
      entityId: found.id,
      ipAddress: getClientIp(req),
    });
    res.status(403).json({ error: 'Account is disabled. Contact Super Admin.' });
    return;
  }

  const now = nowIso();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, found.id);

  const { passwordHash: _ignored, ...publicUser } = found;
  publicUser.lastLoginAt = now;

  writeAuditLog({
    actorUserId: publicUser.id,
    actorUsername: publicUser.username,
    actorFullName: publicUser.fullName,
    actionType: 'LOGIN',
    entityType: 'auth',
    entityId: publicUser.id,
    ipAddress: getClientIp(req),
  });

  const token = createSessionToken(publicUser);
  res.json({ token, user: publicUser });
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  writeAuditLog({
    actorUserId: user.id,
    actorUsername: user.username,
    actorFullName: user.fullName,
    actionType: 'LOGOUT',
    entityType: 'auth',
    entityId: user.id,
    ipAddress: getClientIp(req),
  });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  if (!currentPassword || !newPassword || newPassword.length < 6) {
    res.status(400).json({ error: 'Valid current password and new password (min 6 chars) required' });
    return;
  }

  const dbUser = getUserById(user.id);
  if (!dbUser || !verifyPassword(currentPassword, dbUser.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect' });
    return;
  }

  const now = nowIso();
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    now,
    user.id
  );

  writeAuditLog({
    actorUserId: user.id,
    actorUsername: user.username,
    actorFullName: user.fullName,
    actionType: 'PASSWORD_CHANGE',
    entityType: 'user',
    entityId: user.id,
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true });
});

// ==================== ACTIVITIES ROUTES ====================

app.get('/api/activities', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  const all = listActivities();
  const visible = all.filter((act) => canUserViewActivity(user, act));
  res.json({ activities: visible });
});

app.post(
  '/api/activities',
  requireAuth,
  requirePermission('canCreateActivity'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const body = req.body as {
      activityDate?: string;
      channelId?: number;
      correspondentId?: number | null;
      title?: string;
      materialType?: MaterialType;
      duration?: string | number;
      durationSeconds?: number;
      status?: ActivityStatus;
      videoEditorName?: string;
      notes?: string;
    };

    const activityDate = String(body.activityDate || '').trim();
    const channelId = Number(body.channelId);
    const correspondentId =
      body.correspondentId !== undefined && body.correspondentId !== null && Number(body.correspondentId) > 0
        ? Number(body.correspondentId)
        : null;
    const title = String(body.title || '').trim();
    const materialType = body.materialType as MaterialType;
    const status = (body.status || 'new') as ActivityStatus;
    const videoEditorName = String(body.videoEditorName || user.fullName).trim();
    const notes = String(body.notes || '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(activityDate)) {
      res.status(400).json({ error: 'Valid activityDate (YYYY-MM-DD) is required' });
      return;
    }
    if (!Number.isInteger(channelId) || channelId <= 0) {
      res.status(400).json({ error: 'Valid channelId is required' });
      return;
    }
    if (!title) {
      res.status(400).json({ error: 'Title is required' });
      return;
    }
    if (!MATERIAL_TYPES.includes(materialType)) {
      res.status(400).json({ error: 'Invalid materialType' });
      return;
    }
    if (!ACTIVITY_STATUSES.includes(status)) {
      res.status(400).json({ error: 'Invalid status' });
      return;
    }
    if (!isChannelAllowed(user, channelId)) {
      res.status(403).json({ error: 'Forbidden: You do not have access to this channel' });
      return;
    }
    if (!isMaterialTypeAllowed(user, materialType)) {
      res.status(403).json({ error: 'Forbidden: You do not have access to this material type' });
      return;
    }

    const durationSec =
      body.durationSeconds !== undefined
        ? parseDurationToSeconds(body.durationSeconds)
        : parseDurationToSeconds(body.duration ?? '00:00:00');
    if (durationSec === null) {
      res.status(400).json({ error: 'Invalid duration format. Expected HH:MM:SS' });
      return;
    }

    const channelRow = db.prepare('SELECT id FROM channels WHERE id = ?').get(channelId);
    if (!channelRow) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    if (correspondentId !== null) {
      const corrRow = db.prepare('SELECT id FROM correspondents WHERE id = ?').get(correspondentId);
      if (!corrRow) {
        res.status(404).json({ error: 'Correspondent not found' });
        return;
      }
    }

    const now = nowIso();
    const serialNumber = generateNextSerialNumber();

    const insertInfo = db
      .prepare(
        `INSERT INTO activities (
          serial_number, activity_date, channel_id, correspondent_id, title,
          material_type, duration_seconds, status, video_editor_name,
          created_by_user_id, created_at, updated_by_user_id, updated_at, notes, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        serialNumber,
        activityDate,
        channelId,
        correspondentId,
        title,
        materialType,
        durationSec,
        status,
        videoEditorName,
        user.id,
        now,
        user.id,
        now,
        notes
      );

    const created = getActivityById(Number(insertInfo.lastInsertRowid))!;

    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'ACTIVITY_CREATE',
      entityType: 'activity',
      entityId: created.serialNumber,
      afterData: created,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'activity:created', activity: created, actorId: user.id });
    res.status(201).json({ activity: created });
  }
);

app.patch('/api/activities/:id', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid activity ID' });
    return;
  }

  const existing = getActivityById(id);
  if (!existing) {
    res.status(404).json({ error: 'Activity not found' });
    return;
  }

  if (!canUserEditActivity(user, existing)) {
    res.status(403).json({ error: 'Forbidden: You cannot edit this activity' });
    return;
  }

  const body = req.body as {
    activityDate?: string;
    channelId?: number;
    correspondentId?: number | null;
    title?: string;
    materialType?: MaterialType;
    duration?: string | number;
    durationSeconds?: number;
    status?: ActivityStatus;
    videoEditorName?: string;
    notes?: string;
    expectedVersion?: number;
    forceOverwrite?: boolean;
  };

  if (
    !body.forceOverwrite &&
    body.expectedVersion !== undefined &&
    Number(body.expectedVersion) !== existing.version
  ) {
    res.status(409).json({
      error: 'Conflict: Record was modified by another user',
      latest: existing,
    });
    return;
  }

  const nextDate = body.activityDate !== undefined ? String(body.activityDate).trim() : existing.activityDate;
  const nextChannelId = body.channelId !== undefined ? Number(body.channelId) : existing.channelId;
  const nextCorrespondentId =
    body.correspondentId !== undefined
      ? body.correspondentId && Number(body.correspondentId) > 0
        ? Number(body.correspondentId)
        : null
      : existing.correspondentId;
  const nextTitle = body.title !== undefined ? String(body.title).trim() : existing.title;
  const nextMaterialType = (body.materialType ?? existing.materialType) as MaterialType;
  const nextStatus = (body.status ?? existing.status) as ActivityStatus;
  const nextVideoEditorName =
    body.videoEditorName !== undefined ? String(body.videoEditorName).trim() : existing.videoEditorName;
  const nextNotes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;

  let nextDurationSeconds = existing.durationSeconds;
  if (body.durationSeconds !== undefined) {
    const parsed = parseDurationToSeconds(body.durationSeconds);
    if (parsed === null) {
      res.status(400).json({ error: 'Invalid durationSeconds' });
      return;
    }
    nextDurationSeconds = parsed;
  } else if (body.duration !== undefined) {
    const parsed = parseDurationToSeconds(body.duration);
    if (parsed === null) {
      res.status(400).json({ error: 'Invalid duration format. Expected HH:MM:SS' });
      return;
    }
    nextDurationSeconds = parsed;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
    res.status(400).json({ error: 'Invalid activityDate (YYYY-MM-DD)' });
    return;
  }
  if (!nextTitle) {
    res.status(400).json({ error: 'Title cannot be empty' });
    return;
  }
  if (!MATERIAL_TYPES.includes(nextMaterialType)) {
    res.status(400).json({ error: 'Invalid materialType' });
    return;
  }
  if (!ACTIVITY_STATUSES.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  if (!isChannelAllowed(user, nextChannelId)) {
    res.status(403).json({ error: 'Forbidden: Target channel not permitted' });
    return;
  }
  if (!isMaterialTypeAllowed(user, nextMaterialType)) {
    res.status(403).json({ error: 'Forbidden: Target material type not permitted' });
    return;
  }

  const now = nowIso();
  db.prepare(
    `UPDATE activities
     SET activity_date = ?, channel_id = ?, correspondent_id = ?, title = ?,
         material_type = ?, duration_seconds = ?, status = ?, video_editor_name = ?,
         updated_by_user_id = ?, updated_at = ?, notes = ?, version = version + 1
     WHERE id = ?`
  ).run(
    nextDate,
    nextChannelId,
    nextCorrespondentId,
    nextTitle,
    nextMaterialType,
    nextDurationSeconds,
    nextStatus,
    nextVideoEditorName,
    user.id,
    now,
    nextNotes,
    id
  );

  const updated = getActivityById(id)!;

  writeAuditLog({
    actorUserId: user.id,
    actorUsername: user.username,
    actorFullName: user.fullName,
    actionType: 'ACTIVITY_UPDATE',
    entityType: 'activity',
    entityId: updated.serialNumber,
    beforeData: existing,
    afterData: updated,
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'activity:updated', activity: updated, actorId: user.id });
  res.json({ activity: updated });
});

app.delete('/api/activities/:id', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid activity ID' });
    return;
  }

  const existing = getActivityById(id);
  if (!existing) {
    res.status(404).json({ error: 'Activity not found' });
    return;
  }

  if (!canUserDeleteActivity(user, existing)) {
    res.status(403).json({ error: 'Forbidden: You cannot delete this activity' });
    return;
  }

  db.prepare('DELETE FROM activities WHERE id = ?').run(id);

  writeAuditLog({
    actorUserId: user.id,
    actorUsername: user.username,
    actorFullName: user.fullName,
    actionType: 'ACTIVITY_DELETE',
    entityType: 'activity',
    entityId: existing.serialNumber,
    beforeData: existing,
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'activity:deleted', id, actorId: user.id });
  res.json({ ok: true, id });
});

app.post(
  '/api/activities/import',
  requireAuth,
  requirePermission('canImportData'),
  requirePermission('canCreateActivity'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const { rows, autoCreateRefs } = req.body as {
      rows?: Array<{
        activityDate?: string;
        channelName?: string;
        correspondentName?: string;
        title?: string;
        materialType?: string;
        duration?: string;
        status?: string;
        videoEditorName?: string;
        notes?: string;
      }>;
      autoCreateRefs?: boolean;
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No rows provided for import' });
      return;
    }

    const canCreateRef =
      Boolean(autoCreateRefs) &&
      (user.role === 'super_admin' ||
        (user.permissions.canManageChannels && user.permissions.canManageCorrespondents));

    const now = nowIso();
    const insertedIds: number[] = [];

    db.exec('BEGIN');
    try {
      const existingChannels = listChannels();
      const channelByName = new Map<string, number>();
      for (const ch of existingChannels) {
        channelByName.set(ch.name.trim().toLowerCase(), ch.id);
        if (ch.nameEn) channelByName.set(ch.nameEn.trim().toLowerCase(), ch.id);
      }

      const existingCorrs = listCorrespondents();
      const corrByName = new Map<string, number>();
      for (const co of existingCorrs) {
        corrByName.set(co.name.trim().toLowerCase(), co.id);
        if (co.nameEn) corrByName.set(co.nameEn.trim().toLowerCase(), co.id);
      }

      let seqOffset = 0;
      const baseMax = db
        .prepare('SELECT MAX(id) as max_id FROM activities')
        .get() as { max_id: number | null };
      const startId = Number(baseMax?.max_id || 0);

      for (const item of rows) {
        const title = String(item.title || '').trim();
        if (!title) continue;

        const rawDate = String(item.activityDate || '').trim();
        const activityDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : now.slice(0, 10);

        const rawChannel = String(item.channelName || '').trim();
        if (!rawChannel) {
          throw new Error(`Missing channel name for row "${title}"`);
        }

        let channelId = channelByName.get(rawChannel.toLowerCase());
        if (!channelId) {
          if (!canCreateRef) {
            throw new Error(`Unknown channel "${rawChannel}"`);
          }
          const chRes = db
            .prepare(
              `INSERT INTO channels (name, name_en, code, is_active, created_at, updated_at)
               VALUES (?, '', ?, 1, ?, ?)`
            )
            .run(rawChannel, `CH-${Math.floor(100 + Math.random() * 900)}`, now, now);
          channelId = Number(chRes.lastInsertRowid);
          channelByName.set(rawChannel.toLowerCase(), channelId);
        }

        if (!isChannelAllowed(user, channelId)) {
          throw new Error(`Forbidden channel "${rawChannel}" for your permissions`);
        }

        let correspondentId: number | null = null;
        const rawCorr = String(item.correspondentName || '').trim();
        if (rawCorr) {
          correspondentId = corrByName.get(rawCorr.toLowerCase()) ?? null;
          if (!correspondentId && canCreateRef) {
            const coRes = db
              .prepare(
                `INSERT INTO correspondents (name, name_en, channel_id, phone, region, is_active, created_at, updated_at)
                 VALUES (?, '', ?, '', '', 1, ?, ?)`
              )
              .run(rawCorr, channelId, now, now);
            correspondentId = Number(coRes.lastInsertRowid);
            corrByName.set(rawCorr.toLowerCase(), correspondentId);
          }
        }

        const materialType = normalizeMaterialType(item.materialType);
        if (!isMaterialTypeAllowed(user, materialType)) {
          throw new Error(`Forbidden material type "${materialType}" for your permissions`);
        }

        const status = normalizeActivityStatus(item.status);
        const durationSeconds = parseDurationToSeconds(item.duration ?? '00:00:00') ?? 0;
        const videoEditorName = String(item.videoEditorName || user.fullName).trim();
        const notes = String(item.notes || '').trim();

        seqOffset += 1;
        const serialNumber = `MN-${String(startId + seqOffset).padStart(4, '0')}`;

        const actRes = db
          .prepare(
            `INSERT INTO activities (
              serial_number, activity_date, channel_id, correspondent_id, title,
              material_type, duration_seconds, status, video_editor_name,
              created_by_user_id, created_at, updated_by_user_id, updated_at, notes, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .run(
            serialNumber,
            activityDate,
            channelId,
            correspondentId,
            title,
            materialType,
            durationSeconds,
            status,
            videoEditorName,
            user.id,
            now,
            user.id,
            now,
            notes
          );
        insertedIds.push(Number(actRes.lastInsertRowid));
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: (err as Error).message || 'Import failed' });
      return;
    }

    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'ACTIVITY_IMPORT',
      entityType: 'activity',
      entityId: `batch:${insertedIds.length}`,
      afterData: { importedCount: insertedIds.length, ids: insertedIds },
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({
      type: 'activities:imported',
      count: insertedIds.length,
      actorId: user.id,
    });
    if (canCreateRef) {
      broadcastRealtime({ type: 'channel:changed', actorId: user.id });
      broadcastRealtime({ type: 'correspondent:changed', actorId: user.id });
    }

    res.status(201).json({ importedCount: insertedIds.length });
  }
);

function normalizeMaterialType(raw: string | undefined): MaterialType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'report' || s === 'تقرير') return 'report';
  if (s === 'film' || s === 'فيلم') return 'film';
  if (s === 'rushes' || s === 'رشز') return 'rushes';
  if (s === 'program' || s === 'برنامج') return 'program';
  return 'report';
}

function normalizeActivityStatus(raw: string | undefined): ActivityStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'new' || s === 'جديد') return 'new';
  if (s === 'in_progress' || s === 'in progress' || s === 'قيد الإنجاز') return 'in_progress';
  if (s === 'completed' || s === 'مكتمل') return 'completed';
  if (s === 'postponed' || s === 'مؤجل') return 'postponed';
  if (s === 'cancelled' || s === 'canceled' || s === 'ملغي') return 'cancelled';
  return 'new';
}

// ==================== CHANNELS ROUTES ====================

app.get('/api/channels', requireAuth, (req: AuthRequest, res) => {
  const user = req.authUser!;
  const all = listChannels();
  const filtered = all.filter((ch) => isChannelAllowed(user, ch.id));
  res.json({ channels: filtered });
});

app.post(
  '/api/channels',
  requireAuth,
  requirePermission('canManageChannels'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const { name, nameEn, code } = req.body as {
      name?: string;
      nameEn?: string;
      code?: string;
    };
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Channel name is required' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM channels WHERE lower(trim(name)) = lower(trim(?))')
      .get(cleanName);
    if (dup) {
      res.status(409).json({ error: 'A channel with this name already exists' });
      return;
    }

    const now = nowIso();
    const info = db
      .prepare(
        `INSERT INTO channels (name, name_en, code, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`
      )
      .run(cleanName, String(nameEn || '').trim(), String(code || '').trim().toUpperCase(), now, now);

    const created = listChannels().find((c) => c.id === Number(info.lastInsertRowid))!;
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CHANNEL_CREATE',
      entityType: 'channel',
      entityId: created.id,
      afterData: created,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'channel:changed', actorId: user.id });
    res.status(201).json({ channel: created });
  }
);

app.patch(
  '/api/channels/:id',
  requireAuth,
  requirePermission('canManageChannels'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const id = Number(req.params.id);
    const existing = listChannels().find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const { name, nameEn, code, isActive } = req.body as {
      name?: string;
      nameEn?: string;
      code?: string;
      isActive?: boolean;
    };

    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      res.status(400).json({ error: 'Channel name cannot be empty' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM channels WHERE lower(trim(name)) = lower(trim(?)) AND id != ?')
      .get(nextName, id);
    if (dup) {
      res.status(409).json({ error: 'Another channel already uses this name' });
      return;
    }

    const now = nowIso();
    db.prepare(
      `UPDATE channels SET name = ?, name_en = ?, code = ?, is_active = ?, updated_at = ? WHERE id = ?`
    ).run(
      nextName,
      nameEn !== undefined ? String(nameEn).trim() : existing.nameEn,
      code !== undefined ? String(code).trim().toUpperCase() : existing.code,
      isActive !== undefined ? (isActive ? 1 : 0) : existing.isActive ? 1 : 0,
      now,
      id
    );

    const updated = listChannels().find((c) => c.id === id)!;
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CHANNEL_UPDATE',
      entityType: 'channel',
      entityId: id,
      beforeData: existing,
      afterData: updated,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'channel:changed', actorId: user.id });
    res.json({ channel: updated });
  }
);

app.delete(
  '/api/channels/:id',
  requireAuth,
  requirePermission('canManageChannels'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const id = Number(req.params.id);
    const existing = listChannels().find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }

    const ref = db
      .prepare('SELECT COUNT(*) as cnt FROM activities WHERE channel_id = ?')
      .get(id) as { cnt: number };
    if (Number(ref.cnt) > 0) {
      res.status(409).json({
        error: 'Channel is referenced by existing activities. Disable it instead.',
      });
      return;
    }

    db.prepare('DELETE FROM channels WHERE id = ?').run(id);
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CHANNEL_DELETE',
      entityType: 'channel',
      entityId: id,
      beforeData: existing,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'channel:changed', actorId: user.id });
    res.json({ ok: true });
  }
);

// ==================== CORRESPONDENTS ROUTES ====================

app.get('/api/correspondents', requireAuth, (_req, res) => {
  res.json({ correspondents: listCorrespondents() });
});

app.post(
  '/api/correspondents',
  requireAuth,
  requirePermission('canManageCorrespondents'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const { name, nameEn, channelId, phone, region } = req.body as {
      name?: string;
      nameEn?: string;
      channelId?: number | null;
      phone?: string;
      region?: string;
    };

    const cleanName = String(name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Correspondent name is required' });
      return;
    }

    const cleanChannelId =
      channelId !== undefined && channelId !== null && Number(channelId) > 0
        ? Number(channelId)
        : null;

    const dup = db
      .prepare(
        'SELECT id FROM correspondents WHERE lower(trim(name)) = lower(trim(?)) AND COALESCE(channel_id, 0) = COALESCE(?, 0)'
      )
      .get(cleanName, cleanChannelId);
    if (dup) {
      res.status(409).json({ error: 'Duplicate correspondent for this channel already exists' });
      return;
    }

    const now = nowIso();
    const info = db
      .prepare(
        `INSERT INTO correspondents (name, name_en, channel_id, phone, region, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        cleanName,
        String(nameEn || '').trim(),
        cleanChannelId,
        String(phone || '').trim(),
        String(region || '').trim(),
        now,
        now
      );

    const created = listCorrespondents().find((c) => c.id === Number(info.lastInsertRowid))!;
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CORRESPONDENT_CREATE',
      entityType: 'correspondent',
      entityId: created.id,
      afterData: created,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'correspondent:changed', actorId: user.id });
    res.status(201).json({ correspondent: created });
  }
);

app.patch(
  '/api/correspondents/:id',
  requireAuth,
  requirePermission('canManageCorrespondents'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const id = Number(req.params.id);
    const existing = listCorrespondents().find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Correspondent not found' });
      return;
    }

    const { name, nameEn, channelId, phone, region, isActive } = req.body as {
      name?: string;
      nameEn?: string;
      channelId?: number | null;
      phone?: string;
      region?: string;
      isActive?: boolean;
    };

    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      res.status(400).json({ error: 'Correspondent name cannot be empty' });
      return;
    }

    const nextChannelId =
      channelId !== undefined
        ? channelId && Number(channelId) > 0
          ? Number(channelId)
          : null
        : existing.channelId;

    const dup = db
      .prepare(
        'SELECT id FROM correspondents WHERE lower(trim(name)) = lower(trim(?)) AND COALESCE(channel_id, 0) = COALESCE(?, 0) AND id != ?'
      )
      .get(nextName, nextChannelId, id);
    if (dup) {
      res.status(409).json({ error: 'Duplicate correspondent for this channel already exists' });
      return;
    }

    const now = nowIso();
    db.prepare(
      `UPDATE correspondents
       SET name = ?, name_en = ?, channel_id = ?, phone = ?, region = ?, is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextName,
      nameEn !== undefined ? String(nameEn).trim() : existing.nameEn,
      nextChannelId,
      phone !== undefined ? String(phone).trim() : existing.phone,
      region !== undefined ? String(region).trim() : existing.region,
      isActive !== undefined ? (isActive ? 1 : 0) : existing.isActive ? 1 : 0,
      now,
      id
    );

    const updated = listCorrespondents().find((c) => c.id === id)!;
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CORRESPONDENT_UPDATE',
      entityType: 'correspondent',
      entityId: id,
      beforeData: existing,
      afterData: updated,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'correspondent:changed', actorId: user.id });
    res.json({ correspondent: updated });
  }
);

app.delete(
  '/api/correspondents/:id',
  requireAuth,
  requirePermission('canManageCorrespondents'),
  (req: AuthRequest, res) => {
    const user = req.authUser!;
    const id = Number(req.params.id);
    const existing = listCorrespondents().find((c) => c.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Correspondent not found' });
      return;
    }

    const ref = db
      .prepare('SELECT COUNT(*) as cnt FROM activities WHERE correspondent_id = ?')
      .get(id) as { cnt: number };
    if (Number(ref.cnt) > 0) {
      res.status(409).json({
        error: 'Correspondent is referenced by existing activities. Disable them instead.',
      });
      return;
    }

    db.prepare('DELETE FROM correspondents WHERE id = ?').run(id);
    writeAuditLog({
      actorUserId: user.id,
      actorUsername: user.username,
      actorFullName: user.fullName,
      actionType: 'CORRESPONDENT_DELETE',
      entityType: 'correspondent',
      entityId: id,
      beforeData: existing,
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'correspondent:changed', actorId: user.id });
    res.json({ ok: true });
  }
);

// ==================== USERS & RBAC ROUTES ====================

app.get('/api/users/roster', requireAuth, (_req, res) => {
  const roster = listUsers().map((u) => ({
    id: u.id,
    username: u.username,
    fullName: u.fullName,
    role: u.role,
    isActive: u.isActive,
  }));
  res.json({ roster });
});

app.get('/api/users', requireAuth, requireSuperAdmin, (_req, res) => {
  res.json({ users: listUsers() });
});

app.post('/api/users', requireAuth, requireSuperAdmin, (req: AuthRequest, res) => {
  const actor = req.authUser!;
  const { username, fullName, password, role, permissions } = req.body as {
    username?: string;
    fullName?: string;
    password?: string;
    role?: UserRole;
    permissions?: Record<string, unknown>;
  };

  const cleanUsername = String(username || '').trim();
  const cleanFullName = String(fullName || '').trim();
  const cleanPassword = String(password || '');
  const cleanRole: UserRole =
    role === 'super_admin' || role === 'admin' || role === 'editor' ? role : 'editor';

  if (!cleanUsername || cleanUsername.length < 3 || !/^[a-zA-Z0-9._-]+$/.test(cleanUsername)) {
    res.status(400).json({ error: 'Valid username (min 3 alphanumeric/._- chars) is required' });
    return;
  }
  if (!cleanFullName) {
    res.status(400).json({ error: 'Full name is required' });
    return;
  }
  if (cleanPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (getUserByUsername(cleanUsername)) {
    res.status(409).json({ error: 'Username already exists' });
    return;
  }

  const parsedPerms = parsePermissions(
    cleanRole,
    permissions ? JSON.stringify(permissions) : undefined
  );
  const now = nowIso();

  const info = db
    .prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, permissions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
    )
    .run(
      cleanUsername,
      cleanFullName,
      hashPassword(cleanPassword),
      cleanRole,
      JSON.stringify(parsedPerms),
      now,
      now
    );

  const created = getUserById(Number(info.lastInsertRowid))!;
  const { passwordHash: _ignored, ...publicUser } = created;

  writeAuditLog({
    actorUserId: actor.id,
    actorUsername: actor.username,
    actorFullName: actor.fullName,
    actionType: 'USER_CREATE',
    entityType: 'user',
    entityId: publicUser.id,
    afterData: publicUser,
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'user:changed', userId: publicUser.id, actorId: actor.id });
  res.status(201).json({ user: publicUser });
});

app.patch('/api/users/:id', requireAuth, requireSuperAdmin, (req: AuthRequest, res) => {
  const actor = req.authUser!;
  const id = Number(req.params.id);
  const target = getUserById(id);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const { passwordHash: _oldHash, ...beforePublic } = target;
  const { fullName, role, isActive, permissions, newPassword } = req.body as {
    fullName?: string;
    role?: UserRole;
    isActive?: boolean;
    permissions?: Record<string, unknown>;
    newPassword?: string;
  };

  const nextRole: UserRole =
    role === 'super_admin' || role === 'admin' || role === 'editor' ? role : target.role;
  const nextIsActive = isActive !== undefined ? Boolean(isActive) : target.isActive;

  // Prevent locking out the last active super_admin
  if (target.role === 'super_admin' && (!nextIsActive || nextRole !== 'super_admin')) {
    const activeSuperAdmins = listUsers().filter(
      (u) => u.role === 'super_admin' && u.isActive && u.id !== id
    );
    if (activeSuperAdmins.length === 0) {
      res.status(400).json({ error: 'Cannot disable or demote the last active Super Admin' });
      return;
    }
  }

  const nextFullName = fullName !== undefined ? String(fullName).trim() : target.fullName;
  if (!nextFullName) {
    res.status(400).json({ error: 'Full name cannot be empty' });
    return;
  }

  const nextPerms =
    permissions !== undefined
      ? parsePermissions(nextRole, JSON.stringify(permissions))
      : nextRole !== target.role
        ? defaultPermissionsForRole(nextRole)
        : target.permissions;

  const now = nowIso();
  if (newPassword && newPassword.trim().length > 0) {
    if (newPassword.trim().length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters' });
      return;
    }
    db.prepare(
      `UPDATE users SET full_name = ?, role = ?, is_active = ?, permissions_json = ?, password_hash = ?, updated_at = ? WHERE id = ?`
    ).run(
      nextFullName,
      nextRole,
      nextIsActive ? 1 : 0,
      JSON.stringify(nextPerms),
      hashPassword(newPassword.trim()),
      now,
      id
    );
  } else {
    db.prepare(
      `UPDATE users SET full_name = ?, role = ?, is_active = ?, permissions_json = ?, updated_at = ? WHERE id = ?`
    ).run(nextFullName, nextRole, nextIsActive ? 1 : 0, JSON.stringify(nextPerms), now, id);
  }

  const updatedRaw = getUserById(id)!;
  const { passwordHash: _newHash, ...afterPublic } = updatedRaw;

  writeAuditLog({
    actorUserId: actor.id,
    actorUsername: actor.username,
    actorFullName: actor.fullName,
    actionType: 'USER_UPDATE',
    entityType: 'user',
    entityId: id,
    beforeData: beforePublic,
    afterData: afterPublic,
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'user:changed', userId: id, actorId: actor.id });
  res.json({ user: afterPublic });
});

app.delete('/api/users/:id', requireAuth, requireSuperAdmin, (req: AuthRequest, res) => {
  const actor = req.authUser!;
  const id = Number(req.params.id);
  if (id === actor.id) {
    res.status(400).json({ error: 'Cannot delete your own active account' });
    return;
  }

  const target = getUserById(id);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  if (target.role === 'super_admin') {
    const otherSupers = listUsers().filter((u) => u.role === 'super_admin' && u.id !== id);
    if (otherSupers.length === 0) {
      res.status(400).json({ error: 'Cannot delete the only Super Admin' });
      return;
    }
  }

  const refs = db
    .prepare(
      'SELECT COUNT(*) as cnt FROM activities WHERE created_by_user_id = ? OR updated_by_user_id = ?'
    )
    .get(id, id) as { cnt: number };
  if (Number(refs.cnt) > 0) {
    res.status(409).json({
      error: 'User has authored/edited media activities. Disable their account instead to preserve audit history.',
    });
    return;
  }

  const { passwordHash: _ignored, ...beforePublic } = target;
  db.prepare('DELETE FROM users WHERE id = ?').run(id);

  writeAuditLog({
    actorUserId: actor.id,
    actorUsername: actor.username,
    actorFullName: actor.fullName,
    actionType: 'USER_DELETE',
    entityType: 'user',
    entityId: id,
    beforeData: beforePublic,
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'user:changed', userId: id, actorId: actor.id });
  res.json({ ok: true });
});

// ==================== AUDIT LOG ROUTES ====================

app.get(
  '/api/audit-logs',
  requireAuth,
  requirePermission('canViewAuditLog'),
  (req: AuthRequest, res) => {
    const limit = Math.min(2000, Math.max(50, Number(req.query.limit) || 500));
    res.json({ logs: listAuditLogs(limit) });
  }
);

app.delete('/api/audit-logs/purge', requireAuth, requireSuperAdmin, (req: AuthRequest, res) => {
  const actor = req.authUser!;
  const beforeDate = typeof req.query.beforeDate === 'string' ? req.query.beforeDate.trim() : '';

  let deletedCount = 0;
  if (beforeDate && /^\d{4}-\d{2}-\d{2}$/.test(beforeDate)) {
    const info = db
      .prepare('DELETE FROM audit_logs WHERE substr(created_at, 1, 10) < ?')
      .run(beforeDate);
    deletedCount = Number(info.changes);
  } else {
    const info = db.prepare('DELETE FROM audit_logs').run();
    deletedCount = Number(info.changes);
  }

  writeAuditLog({
    actorUserId: actor.id,
    actorUsername: actor.username,
    actorFullName: actor.fullName,
    actionType: 'AUDIT_PURGE',
    entityType: 'audit_log',
    entityId: beforeDate || 'all',
    afterData: { deletedCount, beforeDate: beforeDate || null },
    ipAddress: getClientIp(req),
  });

  broadcastRealtime({ type: 'audit:changed', actorId: actor.id });
  res.json({ deletedCount });
});

// ==================== BACKUP & RESTORE ROUTES ====================

app.get(
  '/api/backups',
  requireAuth,
  requirePermission('canManageBackups'),
  (_req, res) => {
    res.json({ backups: listBackupRecords() });
  }
);

app.post(
  '/api/backups',
  requireAuth,
  requirePermission('canManageBackups'),
  (req: AuthRequest, res) => {
    const actor = req.authUser!;
    const reason = String((req.body as { reason?: string })?.reason || 'manual_backup').trim();
    const record = createBackupSnapshot(reason, actor.username);

    writeAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorFullName: actor.fullName,
      actionType: 'BACKUP_CREATE',
      entityType: 'backup',
      entityId: record.filename,
      afterData: record,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ backup: record });
  }
);

app.get(
  '/api/backups/:filename/download',
  requireAuth,
  requirePermission('canManageBackups'),
  (req, res) => {
    const resolved = resolveSafeBackupPath(String(req.params.filename || ''));
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Backup file not found' });
      return;
    }
    res.download(resolved, path.basename(resolved));
  }
);

app.post(
  '/api/backups/restore',
  requireAuth,
  requireSuperAdmin,
  (req: AuthRequest, res) => {
    const actor = req.authUser!;
    const { filename, payload } = req.body as {
      filename?: string;
      payload?: FullBackupPayload;
    };

    let targetPayload: FullBackupPayload | null = null;
    if (filename) {
      const resolved = resolveSafeBackupPath(filename);
      if (!resolved || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Backup file not found' });
        return;
      }
      targetPayload = JSON.parse(fs.readFileSync(resolved, 'utf8')) as FullBackupPayload;
    } else if (payload) {
      targetPayload = payload;
    }

    if (!targetPayload) {
      res.status(400).json({ error: 'Provide either filename or backup payload' });
      return;
    }

    // Always create a safety backup before restoring
    const safety = createBackupSnapshot('pre_restore_safety_snapshot', actor.username);

    try {
      restoreBackupPayload(targetPayload);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message || 'Restore failed' });
      return;
    }

    writeAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorFullName: actor.fullName,
      actionType: 'BACKUP_RESTORE',
      entityType: 'backup',
      entityId: filename || 'uploaded_json',
      afterData: { safetySnapshot: safety.filename },
      ipAddress: getClientIp(req),
    });

    broadcastRealtime({ type: 'backup:restored', actorId: actor.id });
    res.json({ ok: true, safetySnapshot: safety.filename });
  }
);

// ==================== WINDOWS EXE DISTRIBUTION ROUTES ====================

app.get('/api/desktop/status', (_req, res) => {
  const localExe = getLocalExeInfo();
  if (localExe) {
    res.json({
      available: true,
      source: 'local_file',
      filename: localExe.filename,
      sizeBytes: localExe.sizeBytes,
      updatedAt: localExe.updatedAt,
    });
    return;
  }

  const configuredUrl = getSystemSetting('desktop_exe_url') || process.env.DESKTOP_EXE_URL || '';
  if (configuredUrl) {
    res.json({
      available: true,
      source: 'external_url',
      externalUrl: configuredUrl,
    });
    return;
  }

  res.json({
    available: false,
    source: 'none',
  });
});

app.get('/api/desktop/download', (_req, res) => {
  const localExe = getLocalExeInfo();
  if (localExe && fs.existsSync(localExe.fullPath)) {
    res.download(localExe.fullPath, localExe.filename);
    return;
  }

  const configuredUrl = getSystemSetting('desktop_exe_url') || process.env.DESKTOP_EXE_URL || '';
  if (configuredUrl) {
    res.redirect(302, configuredUrl);
    return;
  }

  res.status(404).json({
    error: 'Windows EXE installer has not been built or uploaded to this server yet.',
  });
});

app.put('/api/desktop/config', requireAuth, requireSuperAdmin, (req: AuthRequest, res) => {
  const actor = req.authUser!;
  const { externalUrl } = req.body as { externalUrl?: string };
  const trimmed = String(externalUrl || '').trim();

  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'URL must use http:// or https://' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid URL format' });
      return;
    }
  }

  setSystemSetting('desktop_exe_url', trimmed);
  writeAuditLog({
    actorUserId: actor.id,
    actorUsername: actor.username,
    actorFullName: actor.fullName,
    actionType: 'DESKTOP_EXE_CONFIG',
    entityType: 'system',
    entityId: 'desktop_exe_url',
    afterData: { externalUrl: trimmed },
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true, externalUrl: trimmed });
});

app.post(
  '/api/desktop/upload',
  requireAuth,
  requireSuperAdmin,
  express.raw({ type: 'application/octet-stream', limit: '250mb' }),
  (req: AuthRequest, res) => {
    const actor = req.authUser!;
    const rawName = String(req.headers['x-file-name'] || 'Al-Manara-Setup-1.0.0-x64.exe').trim();
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const finalName = safeName.toLowerCase().endsWith('.exe') ? safeName : `${safeName}.exe`;
    const resolved = resolveSafeReleasePath(finalName);

    if (!resolved) {
      res.status(400).json({ error: 'Invalid .exe filename' });
      return;
    }

    const bodyBuf = req.body as Buffer;
    if (!Buffer.isBuffer(bodyBuf) || bodyBuf.length < 64) {
      res.status(400).json({ error: 'Uploaded file is empty or invalid' });
      return;
    }

    // Verify Windows PE/MZ header (0x4D 0x5A)
    if (bodyBuf[0] !== 0x4d || bodyBuf[1] !== 0x5a) {
      res.status(400).json({ error: 'Invalid Windows executable (missing MZ header)' });
      return;
    }

    if (!fs.existsSync(RELEASES_DIR)) {
      fs.mkdirSync(RELEASES_DIR, { recursive: true });
    }
    fs.writeFileSync(resolved, bodyBuf);

    writeAuditLog({
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorFullName: actor.fullName,
      actionType: 'DESKTOP_EXE_UPLOAD',
      entityType: 'system',
      entityId: finalName,
      afterData: { filename: finalName, sizeBytes: bodyBuf.length },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      ok: true,
      filename: finalName,
      sizeBytes: bodyBuf.length,
    });
  }
);

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Al-Manara Media Activity Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
