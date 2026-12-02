import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getUserById } from './db.ts';
import type { MaterialType, MediaActivity, UserPermissions, UserPublic } from '../shared/types.ts';

// Keep signing secret in process.env or generate ephemeral 256-bit key in memory
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface SessionPayload {
  uid: number;
  username: string;
  iat: number;
  exp: number;
}

export interface AuthRequest extends Request {
  authUser?: UserPublic;
}

export function createSessionToken(user: UserPublic): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid: user.id,
    username: user.username,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): UserPublic | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.uid || Date.now() > payload.exp) {
      return null;
    }
    const user = getUserById(Number(payload.uid));
    if (!user || !user.isActive) {
      return null;
    }
    const { passwordHash: _ignored, ...publicUser } = user;
    return publicUser;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
    return;
  }
  req.authUser = user;
  next();
}

export function requireSuperAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.authUser.role !== 'super_admin') {
    res.status(403).json({ error: 'Forbidden: Super Admin privileges required' });
    return;
  }
  next();
}

export function requirePermission(permKey: keyof UserPermissions) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (user.role === 'super_admin') {
      next();
      return;
    }
    const val = user.permissions[permKey];
    if (val !== true) {
      res.status(403).json({ error: `Forbidden: Missing permission (${permKey})` });
      return;
    }
    next();
  };
}

export function isChannelAllowed(user: UserPublic, channelId: number): boolean {
  if (user.role === 'super_admin') return true;
  if (!user.permissions.allowedChannels || user.permissions.allowedChannels.length === 0) {
    return true;
  }
  return user.permissions.allowedChannels.includes(channelId);
}

export function isMaterialTypeAllowed(user: UserPublic, materialType: MaterialType): boolean {
  if (user.role === 'super_admin') return true;
  if (!user.permissions.allowedMaterialTypes || user.permissions.allowedMaterialTypes.length === 0) {
    return true;
  }
  return user.permissions.allowedMaterialTypes.includes(materialType);
}

export function canUserViewActivity(user: UserPublic, activity: MediaActivity): boolean {
  if (user.role === 'super_admin') return true;
  if (!isChannelAllowed(user, activity.channelId)) return false;
  if (!isMaterialTypeAllowed(user, activity.materialType)) return false;
  if (user.permissions.canViewAllActivities) return true;
  return activity.createdByUserId === user.id;
}

export function canUserEditActivity(user: UserPublic, activity: MediaActivity): boolean {
  if (user.role === 'super_admin') return true;
  if (!isChannelAllowed(user, activity.channelId)) return false;
  if (!isMaterialTypeAllowed(user, activity.materialType)) return false;
  if (user.permissions.canEditAllActivities) return true;
  if (user.permissions.canEditOwnActivity && activity.createdByUserId === user.id) return true;
  return false;
}

export function canUserDeleteActivity(user: UserPublic, activity: MediaActivity): boolean {
  if (user.role === 'super_admin') return true;
  if (!isChannelAllowed(user, activity.channelId)) return false;
  if (!isMaterialTypeAllowed(user, activity.materialType)) return false;
  if (user.permissions.canDeleteAllActivities) return true;
  if (user.permissions.canDeleteOwnActivity && activity.createdByUserId === user.id) return true;
  return false;
}
