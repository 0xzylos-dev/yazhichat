import type { NextFunction, Request, Response } from 'express';
import {
  hasPermission,
  isUserKicked,
  isUserRestricted,
} from '../domain/permissions.js';
import {
  verifySessionToken,
  type SessionTokenPayload,
} from '../domain/security.js';
import { UNDERAGE_BLOCK_REASON } from '../domain/underage.js';
import type { PermissionKey } from '../domain/types.js';
import { dataStore } from '../store/dataStore.js';

export interface AuthenticatedRequest extends Request {
  auth?: SessionTokenPayload;
}

function denyUnderageDevice(res: Response): boolean {
  const deviceHash = res.locals.underageDeviceHash;
  if (
    typeof deviceHash !== 'string' ||
    !dataStore.getActiveUnderageDeviceBlock(deviceHash)
  ) {
    return false;
  }
  res.status(403).json({
    error: UNDERAGE_BLOCK_REASON,
    status: 'underage_banned',
    permanent: true,
    reason: UNDERAGE_BLOCK_REASON,
  });
  return true;
}

export function extractTokenFromHeader(header?: string): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (denyUnderageDevice(res)) return;
  const token = extractTokenFromHeader(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const payload =
    res.locals.verifiedBearerToken === token
      ? (res.locals.verifiedTokenPayload as SessionTokenPayload | null)
      : verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }

  if (payload.isGuest) {
    const guest = dataStore.getGuestSummaryById(payload.sub);
    if (!guest) {
      res.status(401).json({ error: 'Guest session has expired' });
      return;
    }
    if (guest.status === 'banned') {
      res.status(403).json({ error: 'This guest session has been suspended' });
      return;
    }
    if (isUserKicked(guest)) {
      res.status(403).json({
        error: `This guest session is temporarily kicked until ${new Date(guest.kickedUntil!).toLocaleString()}`,
        status: 'kicked',
        kickedUntil: guest.kickedUntil,
        reason: guest.restrictionReason || 'Temporary kick',
      });
      return;
    }
    if (isUserRestricted(guest)) {
      res.status(403).json({
        error: guest.restrictionReason || 'This guest session is restricted',
        status: 'restricted',
        restrictedUntil: guest.restrictedUntil,
        reason: guest.restrictionReason || 'Temporary account restriction',
      });
      return;
    }
    payload.username = guest.username;
    payload.role = 'GUEST';
  } else {
    const user = dataStore.getUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Account no longer exists' });
      return;
    }
    if (user.status === 'banned') {
      res.status(403).json({ error: 'This account has been suspended' });
      return;
    }
    if (isUserKicked(user)) {
      res.status(403).json({
        error: `This account is temporarily kicked until ${new Date(user.kickedUntil!).toLocaleString()}`,
        status: 'kicked',
        kickedUntil: user.kickedUntil,
        reason: user.restrictionReason || 'Temporary kick',
      });
      return;
    }
    if (isUserRestricted(user)) {
      res.status(403).json({
        error:
          user.restrictionReason || 'Your account is temporarily restricted',
        status: 'restricted',
        restrictedUntil: user.restrictedUntil,
        reason: user.restrictionReason || 'Temporary account restriction',
      });
      return;
    }
    if ((payload.authVersion ?? 0) !== (user.authVersion ?? 0)) {
      res.status(401).json({ error: 'Session expired; sign in again' });
      return;
    }
    // Always use authoritative current role from store
    payload.role = user.role;
    payload.username = user.username;
  }

  if (dataStore.getSiteSettings().maintenanceMode) {
    const secret = dataStore.getStaffRoomSecretConfig();
    if (
      !hasPermission(
        payload.role,
        'moderation:reports',
        dataStore.getPermissionMatrix(),
      ) ||
      payload.staffRoomAccessVersion !== secret?.version
    ) {
      res.status(503).json({
        error: 'The site is under maintenance. Staff-room access is required.',
        status: 'maintenance',
      });
      return;
    }
  }

  req.auth = payload;
  next();
}

export function optionalAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (denyUnderageDevice(res)) return;
  const token = extractTokenFromHeader(req.headers.authorization);
  if (token) {
    const payload =
      res.locals.verifiedBearerToken === token
        ? (res.locals.verifiedTokenPayload as SessionTokenPayload | null)
        : verifySessionToken(token);
    if (payload) {
      if (!payload.isGuest) {
        const user = dataStore.getUserById(payload.sub);
        if (
          user &&
          user.status !== 'banned' &&
          !isUserKicked(user) &&
          !isUserRestricted(user) &&
          (payload.authVersion ?? 0) === (user.authVersion ?? 0)
        ) {
          payload.role = user.role;
          payload.username = user.username;
          req.auth = payload;
        }
      } else {
        req.auth = payload;
      }
    }
  }
  next();
}

export function requirePermission(permission: PermissionKey) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const matrix = dataStore.getPermissionMatrix();
    if (!hasPermission(req.auth.role, permission, matrix)) {
      res.status(403).json({
        error: `Forbidden: missing permission "${permission}"`,
      });
      return;
    }
    next();
  };
}
