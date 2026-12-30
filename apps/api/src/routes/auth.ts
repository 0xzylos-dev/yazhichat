import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { config } from '../config.js';
import {
  getPermissionsForRole,
  hasPermission,
  isUserKicked,
  isUserMuted,
  isUserRestricted,
} from '../domain/permissions.js';
import {
  getProxyLocation,
  normalizeClientIp,
  recordClientIpAccess,
} from '../domain/clientNetwork.js';
import {
  hashPassword,
  hashPasswordAsync,
  SlidingWindowLimiter,
  signSessionToken,
  verifyPasswordAsync,
} from '../domain/security.js';
import { UNDERAGE_BLOCK_REASON } from '../domain/underage.js';
import type { PublicUserSummary, UserRecord } from '../domain/types.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';

const registerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(20)
    .regex(
      /^[a-zA-Z0-9_](?:[a-zA-Z0-9_ ]*[a-zA-Z0-9_])?$/,
      'Username may contain letters, numbers, underscores, and spaces, but cannot start or end with a space',
    ),
  email: z.email('Please enter a valid email address').trim().toLowerCase(),
  password: z.string().min(6).max(128),
  ageRange: z.enum(['18-24', '25-34', '35-44', '45-49', '50+']),
  gender: z.enum([
    'WOMAN',
    'MAN',
    'NON_BINARY',
    'SELF_DESCRIBED',
    'PREFER_NOT_TO_SAY',
  ]),
});

const loginSchema = z
  .object({
    identifier: z.string().trim().min(2).max(100).optional(),
    username: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().min(2).max(100).optional(),
    password: z.string().min(1).max(128),
  })
  .refine((data) => Boolean(data.identifier || data.username || data.email), {
    message: 'Email or username is required',
  });

const staffRoomLoginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[a-zA-Z0-9_]+$/),
  accountPassword: z.string().min(1).max(128),
  secretPassword: z.string().min(1).max(128),
});

const guestSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(
      /^[a-zA-Z0-9_ ]+$/,
      'Nickname may contain letters, numbers, spaces, and underscores',
    ),
  ageRange: z.enum(['18-24', '25-34', '35-44', '45-49', '50+']),
  gender: z.enum([
    'WOMAN',
    'MAN',
    'NON_BINARY',
    'SELF_DESCRIBED',
    'PREFER_NOT_TO_SAY',
  ]),
});

const underageBlockSchema = z.object({
  source: z.enum(['register', 'guest']),
  confirmed: z.literal(true),
});

function getDeviceHash(res: Response): string | null {
  const deviceHash = res.locals.underageDeviceHash;
  return typeof deviceHash === 'string' ? deviceHash : null;
}

function requireDeviceHash(res: Response): string {
  const deviceHash = getDeviceHash(res);
  if (!deviceHash) {
    throw new Error('Could not establish a valid underage-device identity');
  }
  return deviceHash;
}

function sendUnderageBlock(res: Response): void {
  res.status(403).json({
    error: UNDERAGE_BLOCK_REASON,
    status: 'underage_banned',
    permanent: true,
    reason: UNDERAGE_BLOCK_REASON,
  });
}

async function denyBlockedDevice(res: Response): Promise<boolean> {
  const deviceHash = getDeviceHash(res);
  if (!deviceHash || !dataStore.getActiveUnderageDeviceBlock(deviceHash)) {
    return false;
  }
  sendUnderageBlock(res);
  return true;
}

const changeEmailSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  email: z.email().trim().toLowerCase(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(6).max(128),
});

const staffRoomLoginLimiter = new SlidingWindowLimiter();
const dummyAccountPasswordHash = hashPassword('invalid-account-password');

const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => {
    res
      .status(429)
      .json({ error: 'Too many sign-in attempts. Try again later.' });
  },
});

const loginAccountIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const body = req.body as Record<string, unknown> | undefined;
    const identifier = [body?.identifier, body?.email, body?.username].find(
      (value): value is string => typeof value === 'string',
    );
    return `${ipKeyGenerator(req.ip ?? '127.0.0.1')}:${(identifier ?? 'invalid').trim().toLowerCase().slice(0, 100)}`;
  },
  handler: (_req, res) => {
    res
      .status(429)
      .json({ error: 'Too many sign-in attempts. Try again later.' });
  },
});

async function buildSessionPayload(
  user: PublicUserSummary,
  isGuest: boolean,
  token: string,
  staffRoomAccess = false,
) {
  const matrix = dataStore.getPermissionMatrix();
  const rewardConfig = dataStore.getRewardConfig();
  const tierAllowance =
    rewardConfig.tiers.find((t) => t.tier === user.rewardTier) ??
    rewardConfig.tiers[0]!;

  return {
    token,
    isGuest,
    staffRoomAccess,
    user,
    preferences: dataStore.getUserById(user.id)?.preferences,
    permissions: getPermissionsForRole(user.role, matrix),
    tierAllowance,
    unreadPmCount: await dataStore.getTotalUnreadPmCountOnDemand(user.id),
  };
}

export function createAuthRouter(io: Server): Router {
  const router = Router();

  router.get('/access-check', async (req, res) => {
    if (await denyBlockedDevice(res)) return;
    res.json({ access: 'allowed' });
  });

  router.post('/underage-block', async (req, res) => {
    const parsed = underageBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Under-18 confirmation is required' });
      return;
    }

    const deviceHash = getDeviceHash(res);
    if (!deviceHash) {
      res.status(400).json({ error: 'A signed device cookie is required' });
      return;
    }

    await dataStore.createUnderageDeviceBlock(deviceHash, parsed.data.source);
    io.in(`device:${deviceHash}`).disconnectSockets(true);
    sendUnderageBlock(res);
  });

  router.post('/register', async (req, res) => {
    if (await denyBlockedDevice(res)) return;
    if (dataStore.getSiteSettings().maintenanceMode) {
      res.status(503).json({
        error: 'Registration is paused while the site is under maintenance',
      });
      return;
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
      return;
    }

    const uname = parsed.data.username.toLowerCase();
    const email = parsed.data.email.toLowerCase();
    if (dataStore.getUserByUsername(uname)) {
      res.status(409).json({ error: 'Username is already taken' });
      return;
    }
    if (dataStore.getUserByEmail(email)) {
      res
        .status(409)
        .json({ error: 'An account with this email already exists' });
      return;
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const initials = uname
      .split(/[\s_]+/)
      .map((w) => w[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase();
    const avatarSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="36" fill="#7654e8"/><text x="64" y="76" text-anchor="middle" fill="#fff" font-family="Inter,sans-serif" font-size="44" font-weight="700">${initials || 'YZ'}</text></svg>`;

    const user: UserRecord = {
      id: `usr_${randomUUID().slice(0, 10)}`,
      username: uname,
      email,
      passwordHash: await hashPasswordAsync(parsed.data.password),
      role: 'REGISTERED',
      status: 'active',
      avatarUrl: `data:image/svg+xml;utf8,${encodeURIComponent(avatarSvg)}`,
      avatarSizeBytes: 0,
      bio: 'New YazhiChat community member.',
      tagline: 'Just arrived',
      ageRange: parsed.data.ageRange,
      gender: parsed.data.gender,
      ...(parsed.data.gender === 'WOMAN'
        ? { femaleVerificationStatus: 'unverified' as const }
        : {}),
      accentColor: '#a991ff',
      rewardTier: 'BRONZE',
      gold: 50,
      goldEarnedToday: 0,
      goldLastEarnedDate: today,
      gifsSharedToday: 0,
      gifsLastDate: today,
      streakDays: 0,
      likesReceived: 0,
      profileLikesReceived: 0,
      gifsShared: 0,
      validMessages: 0,
      experiencePoints: 0,
      rankingPoints: 50,
      unlockedAchievements:
        Date.now() >= Date.UTC(2027, 0, 1, 0, 0, 0) &&
        Date.now() <= Date.UTC(2027, 0, 10, 23, 59, 59, 999)
          ? ['event_founders']
          : [],
      preferences: {
        soundEnabled: true,
        mentionAlerts: true,
        chatSounds: true,
        privateSounds: true,
        notificationSounds: true,
        usernameSounds: true,
        callSounds: true,
        autoPlayProfileBgm: false,
        compactChat: false,
        showGiftsOnProfile: true,
        privateChatEnabled: true,
        memberTextColors: true,
        friendRequestsEnabled: true,
        loginMethod: 'USERNAME_OR_EMAIL',
      },
      profilePrivacy: {
        showAge: true,
        showGender: true,
        showLocation: true,
        showFriends: true,
        showGifts: true,
        showLastSeen: true,
      },
      childSafety: { privateMessagesFromFriendsOnly: false },
      ignoredUserIds: [],
      authVersion: 0,
      createdAt: now,
      lastActiveAt: now,
      registrationIp: normalizeClientIp(req.ip),
      registrationLocation: getProxyLocation(
        req.headers,
        config.TRUST_PROXY_HOPS > 0,
      ),
      lastAccessIp: normalizeClientIp(req.ip),
      lastAccessLocation: getProxyLocation(
        req.headers,
        config.TRUST_PROXY_HOPS > 0,
      ),
      lastAccessAt: now,
    };

    recordClientIpAccess(
      user,
      user.registrationIp,
      user.registrationLocation,
      now,
    );
    await dataStore.createUser(user);
    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
      deviceHash: requireDeviceHash(res),
    });

    res
      .status(201)
      .json(
        await buildSessionPayload(
          toPublicUser(user, user.id, user.role),
          false,
          token,
        ),
      );
  });

  router.all('/login', loginIpLimiter, loginAccountIpLimiter);

  router.post('/login', async (req, res) => {
    if (await denyBlockedDevice(res)) return;
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Email/username and password are required' });
      return;
    }

    const identifier =
      parsed.data.identifier ?? parsed.data.email ?? parsed.data.username ?? '';
    let user = dataStore.getUserByIdentifier(identifier);
    const loginMethod = user?.preferences.loginMethod ?? 'USERNAME_OR_EMAIL';
    const loginMethodAllowed =
      !user ||
      loginMethod === 'USERNAME_OR_EMAIL' ||
      (loginMethod === 'USERNAME' &&
        user.username.toLowerCase() === identifier.toLowerCase()) ||
      (loginMethod === 'EMAIL' &&
        user.email.toLowerCase() === identifier.toLowerCase());
    const passwordValid = await verifyPasswordAsync(
      parsed.data.password,
      user?.passwordHash ?? dummyAccountPasswordHash,
    );
    if (!user || !loginMethodAllowed || !passwordValid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    if (user.status === 'banned') {
      res.status(403).json({
        error: user.restrictionReason || 'This account is currently suspended',
      });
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

    if (
      user.status === 'restricted' ||
      (user.status === 'muted' && !isUserMuted(user))
    ) {
      user =
        (await dataStore.updateUser(user.id, (u) => {
          u.status = 'active';
          delete u.restrictedUntil;
          delete u.mutedUntil;
          delete u.restrictionReason;
        })) ?? user;
    }

    await dataStore.updateUser(user.id, (u) => {
      u.lastActiveAt = new Date().toISOString();
      u.lastAccessIp = normalizeClientIp(req.ip);
      const location = getProxyLocation(
        req.headers,
        config.TRUST_PROXY_HOPS > 0,
      );
      if (location) u.lastAccessLocation = location;
      u.lastAccessAt = u.lastActiveAt;
      recordClientIpAccess(u, u.lastAccessIp, location, u.lastAccessAt);
    });

    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
      deviceHash: requireDeviceHash(res),
    });

    res.json(
      await buildSessionPayload(toPublicUser(user, user.id, user.role), false, token),
    );
  });

  router.post('/staff-room-login', async (req, res) => {
    if (await denyBlockedDevice(res)) return;
    const parsed = staffRoomLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Username, account password, and staff secret are required',
      });
      return;
    }

    const limiterKey = `${req.ip}:${parsed.data.username.toLowerCase()}`;
    if (!staffRoomLoginLimiter.consume(limiterKey, 8, 60_000)) {
      res.status(429).json({
        error: 'Too many staff sign-in attempts. Try again in a minute.',
      });
      return;
    }

    const staffRoomSecret = dataStore.getStaffRoomSecretConfig();
    if (!staffRoomSecret) {
      res.status(503).json({
        error: 'Staff-room access has not been configured by the owner.',
      });
      return;
    }

    const user = dataStore.getUserByUsername(parsed.data.username);
    const [accountValid, secretValid] = await Promise.all([
      verifyPasswordAsync(
        parsed.data.accountPassword,
        user?.passwordHash ?? dummyAccountPasswordHash,
      ),
      verifyPasswordAsync(
        parsed.data.secretPassword,
        staffRoomSecret.passwordHash,
      ),
    ]);
    if (
      !user ||
      !accountValid ||
      !secretValid ||
      !hasPermission(
        user.role,
        'moderation:reports',
        dataStore.getPermissionMatrix(),
      )
    ) {
      res.status(401).json({ error: 'Invalid staff credentials' });
      return;
    }

    if (user.status === 'banned') {
      res.status(403).json({
        error: user.restrictionReason || 'This account is currently suspended',
      });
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

    if (
      user.status === 'restricted' ||
      (user.status === 'muted' && !isUserMuted(user))
    ) {
      await dataStore.updateUser(user.id, (account) => {
        account.status = 'active';
        delete account.restrictedUntil;
        delete account.mutedUntil;
        delete account.restrictionReason;
      });
    }

    await dataStore.updateUser(user.id, (account) => {
      account.lastActiveAt = new Date().toISOString();
    });

    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
      staffRoomAccessVersion: staffRoomSecret.version,
      deviceHash: requireDeviceHash(res),
    });
    res.json(
      await buildSessionPayload(
        toPublicUser(user, user.id, user.role),
        false,
        token,
        true,
      ),
    );
  });

  router.patch(
    '/email',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res.status(403).json({ error: 'Guest accounts cannot change email' });
        return;
      }

      const parsed = changeEmailSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: 'Enter a valid email and current password' });
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (
        !user ||
        !(await verifyPasswordAsync(
          parsed.data.currentPassword,
          user.passwordHash,
        ))
      ) {
        res.status(401).json({ error: 'Current password is incorrect' });
        return;
      }
      if (parsed.data.email === user.email.toLowerCase()) {
        res
          .status(400)
          .json({ error: 'The new email matches your current email' });
        return;
      }
      if (dataStore.getUserByEmail(parsed.data.email)) {
        res
          .status(409)
          .json({ error: 'An account with this email already exists' });
        return;
      }

      const updated = await dataStore.updateUser(user.id, (account) => {
        account.email = parsed.data.email;
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json({ user: toPublicUser(updated, updated.id) });
    },
  );

  router.patch(
    '/password',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Guest accounts cannot change password' });
        return;
      }

      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: 'Enter a valid current and new password' });
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (
        !user ||
        !(await verifyPasswordAsync(
          parsed.data.currentPassword,
          user.passwordHash,
        ))
      ) {
        res.status(401).json({ error: 'Current password is incorrect' });
        return;
      }
      if (parsed.data.currentPassword === parsed.data.newPassword) {
        res
          .status(400)
          .json({ error: 'Choose a password different from your current one' });
        return;
      }

      const newPasswordHash = await hashPasswordAsync(parsed.data.newPassword);
      const updated = await dataStore.updateUser(user.id, (account) => {
        account.passwordHash = newPasswordHash;
        account.authVersion = (account.authVersion ?? 0) + 1;
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      io.in(`auth-user:${user.id}`).disconnectSockets(true);
      io.in(`user:${user.id}`).disconnectSockets(true);
      res.json({ status: 'password_changed' });
    },
  );

  router.post(
    '/logout-all',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Guest accounts cannot revoke sessions' });
        return;
      }
      const updated = await dataStore.updateUser(req.auth!.sub, (account) => {
        account.authVersion = (account.authVersion ?? 0) + 1;
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      io.in(`auth-user:${req.auth!.sub}`).disconnectSockets(true);
      io.in(`user:${req.auth!.sub}`).disconnectSockets(true);
      res.json({ status: 'sessions_revoked' });
    },
  );

  router.post('/guest', async (req, res) => {
    if (await denyBlockedDevice(res)) return;

    const siteSettings = dataStore.getSiteSettings();
    if (siteSettings.maintenanceMode) {
      res.status(503).json({
        error: 'Guest access is paused while the site is under maintenance',
      });
      return;
    }
    if (!siteSettings.guestChatEnabled) {
      res
        .status(403)
        .json({ error: 'Guest access is currently disabled by site policy' });
      return;
    }

    const parsed = guestSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? 'Invalid nickname' });
      return;
    }

    const guestId = `guest_${randomUUID().slice(0, 8)}`;
    const guestUsername = parsed.data.nickname;
    const now = new Date().toISOString();

    const guestSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="36" fill="#323548"/><text x="64" y="76" text-anchor="middle" fill="#c3c0d8" font-family="Inter,sans-serif" font-size="40" font-weight="700">G</text></svg>`;

    const guestSummary: PublicUserSummary = {
      id: guestId,
      username: guestUsername,
      role: 'GUEST',
      status: 'active',
      avatarUrl: `data:image/svg+xml;utf8,${encodeURIComponent(guestSvg)}`,
      bio: 'Temporary guest session — sign up for a durable profile and rewards.',
      tagline: 'Guest Session',
      ageRange: parsed.data.ageRange,
      gender: parsed.data.gender,
      accentColor: '#928ea3',
      rewardTier: 'BRONZE',
      gold: 0,
      streakDays: 0,
      likesReceived: 0,
      profileLikesReceived: 0,
      gifsShared: 0,
      validMessages: 0,
      experiencePoints: 0,
      rankingPoints: 0,
      unlockedAchievements: [],
      createdAt: now,
      lastActiveAt: now,
    };
    dataStore.registerGuestSession(guestSummary);

    const token = signSessionToken(
      {
        sub: guestId,
        username: guestUsername,
        role: 'GUEST',
        isGuest: true,
        ageRange: parsed.data.ageRange,
        gender: parsed.data.gender,
        deviceHash: requireDeviceHash(res),
      },
      60 * 60 * 12,
    );

    res.json(await buildSessionPayload(guestSummary, true, token));
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.isGuest) {
      const now = new Date().toISOString();
      const guestSummary: PublicUserSummary = {
        id: auth.sub,
        username: auth.username,
        role: 'GUEST',
        status: 'active',
        avatarUrl: '',
        bio: 'Temporary guest session.',
        tagline: 'Guest Session',
        ageRange: auth.ageRange,
        gender: auth.gender,
        accentColor: '#928ea3',
        rewardTier: 'BRONZE',
        gold: 0,
        streakDays: 0,
        likesReceived: 0,
        profileLikesReceived: 0,
        gifsShared: 0,
        validMessages: 0,
        experiencePoints: 0,
        rankingPoints: 0,
        unlockedAchievements: [],
        createdAt: now,
        lastActiveAt: now,
      };
      dataStore.registerGuestSession(guestSummary);
      const renewedToken = signSessionToken(
        {
          sub: auth.sub,
          username: auth.username,
          role: 'GUEST',
          isGuest: true,
          ageRange: auth.ageRange,
          gender: auth.gender,
          deviceHash: auth.deviceHash,
        },
        60 * 60 * 12,
      );
      res.json(await buildSessionPayload(guestSummary, true, renewedToken));
      return;
    }

    const user = dataStore.getUserById(auth.sub);
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    const renewedToken = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
      ...(auth.staffRoomAccessVersion !== undefined
        ? { staffRoomAccessVersion: auth.staffRoomAccessVersion }
        : {}),
      ...(auth.deviceHash ? { deviceHash: auth.deviceHash } : {}),
    });
    res.json({
      ...(await buildSessionPayload(
        {
          ...toPublicUser(user, user.id, user.role),
          email: user.email,
        },
        false,
        renewedToken,
        auth.staffRoomAccessVersion ===
          dataStore.getStaffRoomSecretConfig()?.version,
      )),
      preferences: user.preferences,
      goldEarnedToday: user.goldEarnedToday,
      gifsSharedToday: user.gifsSharedToday,
      dailyCheckinDate: user.dailyCheckinDate,
    });
  });

  return router;
}
