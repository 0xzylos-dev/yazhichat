import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { config, isR2Configured } from '../config.js';
import {
  CHAT_DISPLAY_COLOR_SCHEMA,
  CHAT_TEXT_APPEARANCE_SCHEMA,
  CHAT_TEXT_FONT_SCHEMA,
} from '../domain/chatDisplay.js';
import { PROFILE_BACKGROUND_THEMES, type Role } from '../domain/types.js';
import { hasPermission, isUserRestricted } from '../domain/permissions.js';
import {
  isManagedStaffRole,
  isRoleEligibleForGender,
} from '../domain/roleEligibility.js';
import {
  isSafeHttpsUrl,
  SlidingWindowLimiter,
  verifyPasswordAsync,
} from '../domain/security.js';
import {
  optionalAuth,
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { broadcastPresenceChange, publicRoom } from '../realtime/publicRoom.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';
import {
  createPresignedR2Upload,
  deleteStoredProfileAvatar,
  deleteStoredProfileBgm,
  deleteStoredProfileBackground,
  detectProfileBgmMimeType,
  detectProfileBackgroundMimeType,
  detectPublicImageMimeType,
  isPublicImageMimeType,
  isProfileBgmMimeType,
  isProfileBackgroundMimeType,
  MAX_PROFILE_BGM_BYTES,
  MAX_PROFILE_AVATAR_BYTES,
  MAX_PROFILE_BACKGROUND_IMAGE_BYTES,
  MAX_PROFILE_BACKGROUND_VIDEO_BYTES,
  normalizeProfileBgmMimeType,
  readLocalProfileBgm,
  verifyUploadCommitToken,
  readLocalProfileAvatar,
  readLocalProfileBackground,
  storeProfileBgm,
  storeProfileAvatar,
  storeProfileBackground,
} from '../storage/mediaStorage.js';

const updateProfileSchema = z.object({
  bio: z.string().trim().max(1000).optional(),
  tagline: z.string().trim().max(60).optional(),
  ageRange: z
    .enum(['18-24', '25-34', '35-44', '45-49', '50+'])
    .nullable()
    .optional(),
  gender: z
    .enum(['WOMAN', 'MAN', 'NON_BINARY', 'SELF_DESCRIBED', 'PREFER_NOT_TO_SAY'])
    .nullable()
    .optional(),
  relationship: z
    .enum([
      'SINGLE',
      'IN_A_RELATIONSHIP',
      'ENGAGED',
      'MARRIED',
      'ITS_COMPLICATED',
      'PREFER_NOT_TO_SAY',
    ])
    .nullable()
    .optional(),
  country: z.string().trim().max(60).nullable().optional(),
  language: z.string().trim().max(60).nullable().optional(),
  profilePrivacy: z
    .object({
      showAge: z.boolean().optional(),
      showGender: z.boolean().optional(),
      showLocation: z.boolean().optional(),
      showFriends: z.boolean().optional(),
      showGifts: z.boolean().optional(),
      showLastSeen: z.boolean().optional(),
    })
    .optional(),
  childSafety: z
    .object({ privateMessagesFromFriendsOnly: z.boolean().optional() })
    .optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  preferences: z
    .object({
      soundEnabled: z.boolean().optional(),
      mentionAlerts: z.boolean().optional(),
      chatSounds: z.boolean().optional(),
      privateSounds: z.boolean().optional(),
      notificationSounds: z.boolean().optional(),
      usernameSounds: z.boolean().optional(),
      callSounds: z.boolean().optional(),
      mainLoungeReplySounds: z.boolean().optional(),
      autoPlayProfileBgm: z.boolean().optional(),
      compactChat: z.boolean().optional(),
      showGiftsOnProfile: z.boolean().optional(),
      privateChatEnabled: z.boolean().optional(),
      memberTextColors: z.boolean().optional(),
      friendRequestsEnabled: z.boolean().optional(),
      loginMethod: z
        .enum(['USERNAME_OR_EMAIL', 'USERNAME', 'EMAIL'])
        .optional(),
      loungeUsernameColor: CHAT_DISPLAY_COLOR_SCHEMA.optional(),
      loungeUsernameFont: CHAT_TEXT_FONT_SCHEMA.optional(),
      loungeUsernameAppearance: CHAT_TEXT_APPEARANCE_SCHEMA.optional(),
      loungeUsernameGradientScale: z.number().int().min(50).max(150).optional(),
      loungeUsernameGradientColorSpacing: z
        .number()
        .int()
        .min(100)
        .max(250)
        .optional(),
      loungeMessageColor: CHAT_DISPLAY_COLOR_SCHEMA.optional(),
      loungeMessageFont: CHAT_TEXT_FONT_SCHEMA.optional(),
      loungeMessageAppearance: CHAT_TEXT_APPEARANCE_SCHEMA.optional(),
      loungeMessageGradientScale: z.number().int().min(50).max(150).optional(),
      loungeMessageGradientColorSpacing: z
        .number()
        .int()
        .min(100)
        .max(250)
        .optional(),
    })
    .optional(),
});

const avatarSchema = z.object({
  avatarUrl: z.string().trim().min(1).max(300_000),
  sizeBytes: z.number().int().min(1),
  avatarCrop: z
    .object({
      x: z.number().min(-1).max(1),
      y: z.number().min(-1).max(1),
      zoom: z.number().min(1).max(3),
    })
    .optional(),
});

const defaultAvatarCrop = { x: 0, y: 0, zoom: 1 };
const avatarCropHeaderSchema = z.object({
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
  zoom: z.number().min(1).max(3),
});

const bgmSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    artist: z.string().trim().min(1).max(80),
    url: z.string().trim().url().max(2048),
    durationSec: z.number().int().min(5).max(600).default(150),
  })
  .superRefine((data, context) => {
    if (!isSafeHttpsUrl(data.url)) {
      context.addIssue({
        code: 'custom',
        path: ['url'],
        message: 'Audio URL must be a public HTTPS URL',
      });
    }
  });

function parseProfileBackgroundBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  express.raw({
    type: 'application/octet-stream',
    limit: MAX_PROFILE_BACKGROUND_VIDEO_BYTES,
  })(req, res, (error: unknown) => {
    if (
      error &&
      typeof error === 'object' &&
      'type' in error &&
      error.type === 'entity.too.large'
    ) {
      res.status(413).json({
        error: 'Profile background file exceeds the 3 MB limit',
      });
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
}

function parseProfileBgmBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  express.raw({
    type: 'application/octet-stream',
    limit: MAX_PROFILE_BGM_BYTES,
  })(req, res, (error: unknown) => {
    if (
      error &&
      typeof error === 'object' &&
      'type' in error &&
      error.type === 'entity.too.large'
    ) {
      res.status(413).json({ error: 'Profile music exceeds the 3 MB limit' });
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
}

function parseProfileAvatarBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  express.raw({
    type: 'application/octet-stream',
    limit: MAX_PROFILE_AVATAR_BYTES,
  })(req, res, (error: unknown) => {
    if (
      error &&
      typeof error === 'object' &&
      'type' in error &&
      error.type === 'entity.too.large'
    ) {
      res.status(413).json({ error: 'Profile avatar exceeds the 2 MB limit' });
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
}

const profileBackgroundUrlSchema = z.object({
  url: z.string().trim().url().max(2048).nullable(),
  type: z.enum(['image', 'video']).optional(),
});
const profileBackgroundSchema = z.union([
  z.object({ theme: z.enum(PROFILE_BACKGROUND_THEMES).nullable() }),
  profileBackgroundUrlSchema,
]);

const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  confirmation: z.literal('DELETE'),
});

const goldTransferLimiter = new SlidingWindowLimiter();
const goldTransferSchema = z.object({
  recipientId: z.string().min(1).max(100),
  amount: z.number().int().min(1000).max(Number.MAX_SAFE_INTEGER),
});

function emitFriendRequestsUpdated(io: Server, ...userIds: string[]) {
  for (const userId of new Set(userIds)) {
    io.to(`user:${userId}`).emit('friends:updated');
  }
}

export function createUsersRouter(io: Server): Router {
  const router = Router();

  router.get('/friends', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.isGuest) {
      res
        .status(403)
        .json({ error: 'Friend lists require a registered account' });
      return;
    }

    const requests = dataStore.listFriendRequests(auth.sub);
    const toSummaries = (ids: string[]) =>
      ids
        .map((id) => dataStore.getUserById(id))
        .filter((user): user is NonNullable<typeof user> =>
          Boolean(user && user.status !== 'banned'),
        )
        .map((user) => toPublicUser(user));

    res.json({
      friends: dataStore
        .listFriends(auth.sub)
        .filter((user) => user.status !== 'banned')
        .map((user) => toPublicUser(user)),
      incomingRequests: toSummaries(
        requests.incoming.map((request) => request.requesterId),
      ),
      outgoingRequests: toSummaries(
        requests.outgoing.map((request) => request.recipientId),
      ),
    });
  });

  router.post(
    '/friends/requests/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.isGuest) {
        res
          .status(403)
          .json({ error: 'Friend requests require a registered account' });
        return;
      }

      const targetId = String(req.params.id);
      const target = dataStore.getUserById(targetId);
      if (!target || target.status === 'banned') {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (targetId === auth.sub) {
        res.status(400).json({ error: 'You cannot add yourself as a friend' });
        return;
      }
      if (dataStore.areUsersIgnoring(auth.sub, targetId)) {
        res.status(403).json({ error: 'Friend requests are unavailable' });
        return;
      }
      if (target.preferences.friendRequestsEnabled === false) {
        res
          .status(403)
          .json({ error: 'This user is not accepting friend requests' });
        return;
      }

      const result = await dataStore.sendFriendRequest(auth.sub, targetId);
      if (result === 'already_friends') {
        res.status(409).json({ error: 'You are already friends' });
        return;
      }
      if (result === 'already_pending') {
        res.status(409).json({ error: 'A friend request is already pending' });
        return;
      }
      emitFriendRequestsUpdated(io, auth.sub, targetId);
      if (result === 'accepted') {
        const accepter = dataStore.getUserById(auth.sub);
        io.to(`user:${targetId}`).emit('friend:accepted', {
          username: accepter?.username ?? auth.username,
          ...(accepter ? { profile: toPublicUser(accepter) } : {}),
        });
      }
      res.status(result === 'accepted' ? 200 : 201).json({ status: result });
    },
  );

  router.get('/me/ignores', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = dataStore.getUserById(req.auth!.sub);
    if (!user || req.auth!.isGuest) {
      res
        .status(403)
        .json({ error: 'Ignore lists require a registered account' });
      return;
    }
    const ignoredUsers = (user.ignoredUserIds ?? [])
      .map((id) => dataStore.getUserById(id))
      .filter((ignored): ignored is NonNullable<typeof ignored> =>
        Boolean(ignored && ignored.status !== 'banned'),
      )
      .map((ignored) => toPublicUser(ignored));
    res.json({ ignoredUsers });
  });

  router.post(
    '/me/ignores/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.auth!.sub;
      const targetId = String(req.params.id);
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Ignore lists require a registered account' });
        return;
      }
      const target = dataStore.getUserById(targetId);
      if (!target || target.status === 'banned') {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (targetId === userId) {
        res.status(400).json({ error: 'You cannot ignore your own account' });
        return;
      }
      if (
        target.role === 'OWNER' ||
        target.role === 'ADMIN' ||
        target.role === 'MODERATOR'
      ) {
        res.status(403).json({ error: 'Staff accounts cannot be ignored' });
        return;
      }
      const added = await dataStore.addIgnoredUser(userId, targetId);
      if (!added) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json({ status: 'ignored' });
    },
  );

  router.delete(
    '/me/ignores/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Ignore lists require a registered account' });
        return;
      }
      const removed = await dataStore.removeIgnoredUser(
        req.auth!.sub,
        String(req.params.id),
      );
      if (!removed) {
        res.status(404).json({ error: 'Ignored user not found' });
        return;
      }
      res.json({ status: 'removed' });
    },
  );

  router.delete(
    '/me/account',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Guest accounts cannot be deleted here' });
        return;
      }
      const parsed = deleteAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Enter your current password and type DELETE to confirm',
        });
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
      if (user.deletionScheduledAt) {
        res
          .status(409)
          .json({ error: 'Account deletion is already scheduled' });
        return;
      }
      const requestedAt = new Date();
      const scheduledAt = new Date(
        requestedAt.getTime() + 7 * 24 * 60 * 60 * 1000,
      );
      const updated = await dataStore.scheduleAccountDeletion(
        user.id,
        requestedAt,
        scheduledAt,
      );
      if (!updated) {
        res
          .status(409)
          .json({ error: 'Account deletion is already scheduled' });
        return;
      }
      res.json({
        status: 'scheduled',
        user: toPublicUser(updated, updated.id),
      });
    },
  );

  router.post(
    '/me/account/cancel-deletion',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res
          .status(403)
          .json({ error: 'Guest accounts cannot be deleted here' });
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user?.deletionScheduledAt) {
        res.status(409).json({ error: 'No account deletion is scheduled' });
        return;
      }
      if (Date.parse(user.deletionScheduledAt) <= Date.now()) {
        res
          .status(409)
          .json({ error: 'The account deletion deadline has passed' });
        return;
      }
      const updated = await dataStore.cancelScheduledAccountDeletion(user.id);
      if (!updated) {
        res.status(409).json({
          error: 'The account deletion deadline passed or the request changed',
        });
        return;
      }
      res.json({
        status: 'cancelled',
        user: toPublicUser(updated, updated.id),
      });
    },
  );

  router.post(
    '/friends/requests/:id/accept',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.isGuest) {
        res
          .status(403)
          .json({ error: 'Friend requests require a registered account' });
        return;
      }
      const accepted = await dataStore.acceptFriendRequest(
        auth.sub,
        String(req.params.id),
      );
      if (!accepted) {
        res.status(404).json({ error: 'Friend request not found' });
        return;
      }
      const requesterId = String(req.params.id);
      const accepter = dataStore.getUserById(auth.sub);
      emitFriendRequestsUpdated(io, auth.sub, requesterId);
      io.to(`user:${requesterId}`).emit('friend:accepted', {
        username: accepter?.username ?? auth.username,
        ...(accepter ? { profile: toPublicUser(accepter) } : {}),
      });
      res.json({ status: 'accepted' });
    },
  );

  router.delete(
    '/friends/requests/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.isGuest) {
        res
          .status(403)
          .json({ error: 'Friend requests require a registered account' });
        return;
      }
      const otherUserId = String(req.params.id);
      const requests = dataStore.listFriendRequests(auth.sub);
      const incomingRequest = requests.incoming.find(
        (request) => request.requesterId === otherUserId,
      );
      const deleted = await dataStore.deleteFriendRequest(
        auth.sub,
        otherUserId,
      );
      if (!deleted) {
        res.status(404).json({ error: 'Friend request not found' });
        return;
      }
      emitFriendRequestsUpdated(io, auth.sub, otherUserId);
      if (incomingRequest) {
        const remover = dataStore.getUserById(auth.sub);
        io.to(`user:${incomingRequest.requesterId}`).emit('friend:rejected', {
          username: remover?.username ?? auth.username,
          ...(remover ? { profile: toPublicUser(remover) } : {}),
        });
      }
      res.json({ status: 'removed' });
    },
  );

  router.delete(
    '/friends/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.isGuest) {
        res
          .status(403)
          .json({ error: 'Friend lists require a registered account' });
        return;
      }
      const removed = await dataStore.removeFriend(
        auth.sub,
        String(req.params.id),
      );
      if (!removed) {
        res.status(404).json({ error: 'Friend not found' });
        return;
      }
      res.json({ status: 'removed' });
    },
  );

  router.get('/', (req, res) => {
    const q =
      typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const limitParam =
      typeof req.query.limit === 'string'
        ? Number.parseInt(req.query.limit, 10)
        : NaN;
    const offsetParam =
      typeof req.query.offset === 'string'
        ? Number.parseInt(req.query.offset, 10)
        : 0;

    const offset =
      Number.isFinite(offsetParam) && offsetParam > 0 ? offsetParam : 0;
    const limit =
      Number.isFinite(limitParam) && limitParam > 0
        ? Math.min(limitParam, 500)
        : 500;
    const { users, total } = dataStore.searchUsers(q, offset, limit);

    res.json({
      users: users.map((u) => toPublicUser(u)),
      total,
    });
  });

  router.post(
    '/me/gold/transfer',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = goldTransferSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Choose a recipient and an amount of at least 1,000 Gold',
        });
        return;
      }
      if (auth.isGuest) {
        res.status(403).json({ error: 'Guest accounts cannot share Gold' });
        return;
      }
      if (!goldTransferLimiter.consume(auth.sub, 8, 60_000)) {
        res
          .status(429)
          .json({ error: 'Gold transfer limit reached; try again soon' });
        return;
      }

      const sender = dataStore.getUserById(auth.sub);
      const recipient = dataStore.getUserById(parsed.data.recipientId);
      if (
        !sender ||
        !recipient ||
        recipient.status === 'banned' ||
        recipient.role === 'GUEST' ||
        dataStore.areUsersIgnoring(auth.sub, recipient.id)
      ) {
        res.status(404).json({ error: 'Recipient is unavailable' });
        return;
      }
      if (sender.id === recipient.id) {
        res.status(400).json({ error: 'You cannot share Gold with yourself' });
        return;
      }
      if (isUserRestricted(sender)) {
        res.status(403).json({
          error:
            sender.restrictionReason || 'Restricted accounts cannot share Gold',
        });
        return;
      }
      if (sender.gold < parsed.data.amount) {
        res.status(402).json({ error: 'Not enough Gold for this transfer' });
        return;
      }

      const result = await dataStore.transferGold(
        sender.id,
        recipient.id,
        parsed.data.amount,
      );
      if (!result) {
        res.status(409).json({
          error:
            'Gold balances changed or the recipient is unavailable; try again',
        });
        return;
      }

      io.to(`user:${recipient.id}`).emit('notification:gold_received', {
        amount: parsed.data.amount,
        sender: toPublicUser(sender),
      });

      res.status(201).json({
        sender: toPublicUser(result.sender),
        recipient: toPublicUser(result.recipient),
      });
    },
  );

  router.get('/background/:mediaId', async (req, res, next) => {
    const mediaId = z.uuid().safeParse(req.params.mediaId);
    if (!mediaId.success) {
      res.status(404).json({ error: 'Profile background not found' });
      return;
    }

    const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId.data);
    if (
      !media ||
      media.mediaType !== 'profile_background' ||
      !media.mimeType ||
      !isProfileBackgroundMimeType(media.mimeType)
    ) {
      res.status(404).json({ error: 'Profile background not found' });
      return;
    }
    if (isR2Configured) {
      res.redirect(302, media.url);
      return;
    }

    try {
      const buffer = await readLocalProfileBackground(media.id, media.mimeType);
      res
        .set('Cache-Control', 'public, max-age=86400')
        .set('X-Content-Type-Options', 'nosniff')
        .type(media.mimeType)
        .send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/avatar/:mediaId', async (req, res, next) => {
    const mediaId = z.uuid().safeParse(req.params.mediaId);
    if (!mediaId.success) {
      res.status(404).json({ error: 'Profile avatar not found' });
      return;
    }

    const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId.data);
    if (
      !media ||
      media.mediaType !== 'avatar' ||
      !media.mimeType ||
      !isPublicImageMimeType(media.mimeType)
    ) {
      res.status(404).json({ error: 'Profile avatar not found' });
      return;
    }
    if (isR2Configured) {
      res.redirect(302, media.url);
      return;
    }

    try {
      const buffer = await readLocalProfileAvatar(media.id, media.mimeType);
      res
        .set('Cache-Control', 'public, max-age=86400')
        .set('X-Content-Type-Options', 'nosniff')
        .type(media.mimeType)
        .send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/bgm/:mediaId', async (req, res, next) => {
    const mediaId = z.uuid().safeParse(req.params.mediaId);
    if (!mediaId.success) {
      res.status(404).json({ error: 'Profile music not found' });
      return;
    }

    const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId.data);
    if (
      !media ||
      media.mediaType !== 'bgm' ||
      !media.mimeType ||
      !isProfileBgmMimeType(media.mimeType)
    ) {
      res.status(404).json({ error: 'Profile music not found' });
      return;
    }
    if (isR2Configured) {
      res.redirect(302, media.url);
      return;
    }

    try {
      const buffer = await readLocalProfileBgm(media.id, media.mimeType);
      res
        .set('Cache-Control', 'public, max-age=86400')
        .set('X-Content-Type-Options', 'nosniff')
        .type(media.mimeType)
        .send(buffer);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id/friends', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.id);
    const target = dataStore.getUserById(userId);
    if (!target || target.status === 'banned') {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    if (
      req.auth!.sub !== userId &&
      !(target.profilePrivacy?.showFriends ?? true)
    ) {
      res.json({ friends: [], hidden: true });
      return;
    }
    res.json({
      hidden: false,
      friends: dataStore
        .listFriends(userId)
        .filter((friend) => friend.status !== 'banned')
        .map((friend) => toPublicUser(friend)),
    });
  });

  router.get('/:id', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const user = dataStore.getUserById(String(req.params.id));
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const overallRank = await dataStore.getOverallRankForUser(user.id);
    const isOnline = publicRoom
      .listOnlineUsers()
      .some((onlineUser) => onlineUser.userId === user.id);
    const summary = toPublicUser(
      user,
      req.auth?.sub === user.id ? user.id : undefined,
      req.auth?.role,
    );
    summary.currentRoom = isOnline ? 'Main room' : undefined;
    res.json({
      user: summary,
      viewerHasLiked: req.auth
        ? dataStore.hasProfileLiked(user.id, req.auth.sub)
        : false,
      overallRank,
      tierAllowance: dataStore.getTierAllowance(user.rewardTier),
      achievements: dataStore.getAchievements(),
    });
  });

  router.post(
    '/:id/like',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const targetId = String(req.params.id);
      if (auth.isGuest) {
        res.status(403).json({ error: 'Sign in to like profiles' });
        return;
      }
      if (targetId === auth.sub) {
        res.status(400).json({ error: 'You cannot like your own profile' });
        return;
      }

      const target = dataStore.getUserById(targetId);
      if (!target || target.status === 'banned' || target.role === 'GUEST') {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const result = await dataStore.addProfileLike(auth.sub, targetId);
      if (!result) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      io.to('public').emit('user:profile_likes_updated', {
        userId: targetId,
        profileLikesReceived: result.profileLikesReceived,
      });
      if (result.added) {
        const liker = dataStore.getUserById(auth.sub);
        io.to(`user:${targetId}`).emit('notification:profile_like_received', {
          actor: liker ? toPublicUser(liker, targetId) : undefined,
        });
      }
      res.json({
        liked: true,
        added: result.added,
        profileLikesReceived: result.profileLikesReceived,
      });
    },
  );

  router.delete(
    '/:id/like',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const targetId = String(req.params.id);
      if (auth.isGuest) {
        res.status(403).json({ error: 'Sign in to manage profile likes' });
        return;
      }
      if (targetId === auth.sub) {
        res.status(400).json({ error: 'You cannot like your own profile' });
        return;
      }

      const target = dataStore.getUserById(targetId);
      if (!target || target.status === 'banned' || target.role === 'GUEST') {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const result = await dataStore.removeProfileLike(auth.sub, targetId);
      if (!result) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      io.to('public').emit('user:profile_likes_updated', {
        userId: targetId,
        profileLikesReceived: result.profileLikesReceived,
      });
      res.json({
        liked: false,
        removed: result.removed,
        profileLikesReceived: result.profileLikesReceived,
      });
    },
  );

  router.patch(
    '/me/profile',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = updateProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid profile data',
        });
        return;
      }
      if (parsed.data.profilePrivacy?.showLastSeen !== undefined) {
        const matrix = dataStore.getPermissionMatrix();
        if (!hasPermission(auth.role, 'privacy:last_seen', matrix)) {
          res.status(403).json({
            error: 'Last seen privacy is only available to the owner and staff',
          });
          return;
        }
      }

      let roleDowngradedFrom: Role | undefined;
      let genderChanged = false;
      const updated = await dataStore.updateUser(auth.sub, (u) => {
        if (parsed.data.bio !== undefined) u.bio = parsed.data.bio;
        if (parsed.data.tagline !== undefined) u.tagline = parsed.data.tagline;
        if (parsed.data.ageRange !== undefined) {
          if (parsed.data.ageRange === null) delete u.ageRange;
          else u.ageRange = parsed.data.ageRange;
        }
        if (parsed.data.gender !== undefined) {
          const previousGender = u.gender;
          if (parsed.data.gender === null) delete u.gender;
          else u.gender = parsed.data.gender;
          if (previousGender !== u.gender) {
            genderChanged = true;
            if (u.gender === 'WOMAN') {
              u.femaleVerificationStatus = 'unverified';
              delete u.femaleVerificationSubmittedAt;
              delete u.femaleVerificationReviewedAt;
              delete u.femaleVerificationReviewNote;
              delete u.femaleVerificationChallenge;
              delete u.femaleVerificationLastChallengeAt;
            } else {
              delete u.femaleVerificationStatus;
              delete u.femaleVerificationSubmittedAt;
              delete u.femaleVerificationReviewedAt;
              delete u.femaleVerificationReviewNote;
              delete u.femaleVerificationChallenge;
              delete u.femaleVerificationLastChallengeAt;
            }
          }
          if (
            previousGender !== u.gender &&
            !isRoleEligibleForGender(u.role, u.gender)
          ) {
            roleDowngradedFrom = u.role;
            u.role = 'REGISTERED';
            delete u.previousNonStaffRole;
          } else if (
            previousGender !== u.gender &&
            isManagedStaffRole(u.role) &&
            u.previousNonStaffRole &&
            !isRoleEligibleForGender(u.previousNonStaffRole, u.gender)
          ) {
            u.previousNonStaffRole = 'REGISTERED';
          }
        }
        if (parsed.data.relationship !== undefined) {
          if (parsed.data.relationship === null) delete u.relationship;
          else u.relationship = parsed.data.relationship;
        }
        if (parsed.data.country !== undefined) {
          if (!parsed.data.country) delete u.country;
          else u.country = parsed.data.country;
        }
        if (parsed.data.language !== undefined) {
          if (!parsed.data.language) delete u.language;
          else u.language = parsed.data.language;
        }
        if (parsed.data.accentColor !== undefined)
          u.accentColor = parsed.data.accentColor;
        if (parsed.data.profilePrivacy) {
          u.profilePrivacy = {
            showAge: true,
            showGender: true,
            showLocation: true,
            showFriends: true,
            showGifts: u.preferences.showGiftsOnProfile,
            showLastSeen: true,
            ...u.profilePrivacy,
            ...parsed.data.profilePrivacy,
          };
          u.preferences.showGiftsOnProfile = u.profilePrivacy.showGifts;
        }
        if (parsed.data.childSafety) {
          u.childSafety = {
            privateMessagesFromFriendsOnly: false,
            ...u.childSafety,
            ...parsed.data.childSafety,
          };
        }
        if (parsed.data.preferences) {
          u.preferences = { ...u.preferences, ...parsed.data.preferences };
          if (parsed.data.preferences.showGiftsOnProfile !== undefined) {
            const profilePrivacy = {
              showAge: true,
              showGender: true,
              showLocation: true,
              showFriends: true,
              showGifts: u.preferences.showGiftsOnProfile,
              showLastSeen: true,
              ...u.profilePrivacy,
            };
            profilePrivacy.showGifts =
              parsed.data.preferences.showGiftsOnProfile;
            u.profilePrivacy = profilePrivacy;
          }
        }
      });

      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      if (genderChanged) {
        await dataStore.clearPendingFemaleVoiceVerification(auth.sub);
      }

      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);
      if (roleDowngradedFrom) {
        io.to(`user:${updated.id}`).emit('account:role', {
          role: updated.role,
        });
        await dataStore.recordAudit({
          actorId: auth.sub,
          actorUsername: auth.username,
          actorRole: roleDowngradedFrom,
          targetId: updated.id,
          targetUsername: updated.username,
          action: 'ROLE_UPDATED',
          details: `Automatically changed ${updated.username} from ${roleDowngradedFrom} to REGISTERED after a gender change`,
          reason: 'Gender-specific role no longer matched the profile gender.',
        });
      }

      res.json({
        user: toPublicUser(updated, updated.id, auth.role),
        preferences: updated.preferences,
      });
    },
  );

  router.patch(
    '/me/background',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = profileBackgroundSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid profile background selection' });
        return;
      }

      if ('url' in parsed.data && parsed.data.url) {
        let url: URL;
        try {
          url = new URL(parsed.data.url);
        } catch {
          res.status(400).json({ error: 'Enter a valid public HTTPS URL' });
          return;
        }
        if (
          url.protocol !== 'https:' ||
          !isSafeHttpsUrl(parsed.data.url) ||
          !parsed.data.type
        ) {
          res.status(400).json({
            error: 'Background URLs must use HTTPS and include a media type',
          });
          return;
        }
      }

      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        req.auth!.sub,
        'profile_background',
      );
      const updated = await dataStore.updateUser(req.auth!.sub, (user) => {
        if ('theme' in parsed.data) {
          if (parsed.data.theme) {
            user.profileBackgroundTheme = parsed.data.theme;
          } else {
            delete user.profileBackgroundTheme;
          }
          delete user.profileBackgroundUrl;
          delete user.profileBackgroundType;
        } else if (parsed.data.url) {
          user.profileBackgroundUrl = parsed.data.url;
          user.profileBackgroundType = parsed.data.type;
          delete user.profileBackgroundTheme;
        } else {
          delete user.profileBackgroundUrl;
          delete user.profileBackgroundType;
          delete user.profileBackgroundTheme;
        }
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      for (const media of previousMedia) {
        await dataStore.removeMediaMetadata(media.id, req.auth!.sub);
        if (media.mimeType && isProfileBackgroundMimeType(media.mimeType)) {
          await deleteStoredProfileBackground(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      res.json({ user: toPublicUser(updated) });
    },
  );

  router.post(
    '/me/background/upload',
    requireAuth,
    requirePermission('profile:edit'),
    parseProfileBackgroundBody,
    async (req: AuthenticatedRequest, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Choose a background image or video' });
        return;
      }

      const declaredType = req.get('x-file-type') ?? '';
      const mimeType = detectProfileBackgroundMimeType(req.body);
      if (!mimeType || declaredType !== mimeType) {
        res.status(415).json({
          error: 'Choose a valid JPEG, PNG, GIF, WebP, AVIF, MP4, or WebM file',
        });
        return;
      }
      const isVideo = mimeType.startsWith('video/');
      const maxBytes = isVideo
        ? MAX_PROFILE_BACKGROUND_VIDEO_BYTES
        : MAX_PROFILE_BACKGROUND_IMAGE_BYTES;
      if (req.body.length > maxBytes) {
        res.status(413).json({
          error: 'Profile background file exceeds the 3 MB limit',
        });
        return;
      }

      const current = dataStore.getUserById(req.auth!.sub);
      if (!current) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        req.auth!.sub,
        'profile_background',
      );
      const stored = await storeProfileBackground(req.body, mimeType);
      const updated = await dataStore.updateUser(req.auth!.sub, (user) => {
        user.profileBackgroundUrl = stored.url;
        user.profileBackgroundType = isVideo ? 'video' : 'image';
        delete user.profileBackgroundTheme;
      });
      if (!updated) {
        await deleteStoredProfileBackground(
          stored.id,
          stored.objectKey,
          mimeType,
        );
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      try {
        await dataStore.registerMediaMetadata({
          id: stored.id,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: stored.objectKey,
          url: stored.url,
          mediaType: 'profile_background',
          sizeBytes: req.body.length,
          mimeType,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      } catch (error) {
        await dataStore.updateUser(req.auth!.sub, (user) => {
          user.profileBackgroundUrl = current.profileBackgroundUrl;
          user.profileBackgroundType = current.profileBackgroundType;
          if (current.profileBackgroundTheme) {
            user.profileBackgroundTheme = current.profileBackgroundTheme;
          } else {
            delete user.profileBackgroundTheme;
          }
        });
        await deleteStoredProfileBackground(
          stored.id,
          stored.objectKey,
          mimeType,
        );
        throw error;
      }

      for (const media of previousMedia) {
        if (media.mimeType && isProfileBackgroundMimeType(media.mimeType)) {
          await deleteStoredProfileBackground(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      res.json({ user: toPublicUser(updated) });
    },
  );

  router.post(
    '/me/avatar',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = avatarSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid avatar payload' });
        return;
      }

      const maxAvatarBytes = MAX_PROFILE_AVATAR_BYTES;
      if (parsed.data.sizeBytes > maxAvatarBytes) {
        res.status(413).json({
          error: `Avatar exceeds maximum limit of ${maxAvatarBytes / 1024 / 1024} MB`,
        });
        return;
      }

      const { avatarUrl } = parsed.data;
      const avatarCrop = parsed.data.avatarCrop ?? defaultAvatarCrop;
      const isDataSvgOrImg = avatarUrl.startsWith('data:image/');
      if (!isDataSvgOrImg && !isSafeHttpsUrl(avatarUrl)) {
        res.status(400).json({
          error: 'Avatar URL must be a valid HTTPS image or safe data URI',
        });
        return;
      }

      const previousAvatars = await dataStore.listOwnerMediaMetadataOnDemand(
        auth.sub,
        'avatar',
      );
      const updated = await dataStore.updateUser(auth.sub, (u) => {
        u.avatarUrl = avatarUrl;
        u.avatarCrop = avatarCrop;
        u.avatarSizeBytes = parsed.data.sizeBytes;
      });

      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      if (isDataSvgOrImg) {
        for (const media of previousAvatars) {
          await dataStore.removeMediaMetadata(media.id, auth.sub);
        }
      } else {
        await dataStore.registerMediaMetadata({
          id: `med_${randomUUID().slice(0, 8)}`,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: `avatars/${auth.sub}/${randomUUID().slice(0, 8)}.webp`,
          url: avatarUrl,
          mediaType: 'avatar',
          sizeBytes: parsed.data.sizeBytes,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      }
      for (const media of previousAvatars) {
        if (media.mimeType && isPublicImageMimeType(media.mimeType)) {
          await deleteStoredProfileAvatar(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }

      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);

      res.json({ user: toPublicUser(updated) });
    },
  );

  router.post(
    '/me/avatar/upload',
    requireAuth,
    requirePermission('profile:edit'),
    parseProfileAvatarBody,
    async (req: AuthenticatedRequest, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Choose an avatar image' });
        return;
      }

      const mimeType = detectPublicImageMimeType(req.body);
      const declaredMimeType = req.get('x-file-type') ?? '';
      if (
        !mimeType ||
        !isPublicImageMimeType(declaredMimeType) ||
        declaredMimeType !== mimeType
      ) {
        res.status(415).json({
          error: 'Choose a valid JPEG, PNG, GIF, WebP, or AVIF image file',
        });
        return;
      }

      const maxAvatarBytes = MAX_PROFILE_AVATAR_BYTES;
      if (req.body.length > maxAvatarBytes) {
        res.status(413).json({
          error: `Avatar exceeds maximum limit of ${maxAvatarBytes / 1024 / 1024} MB`,
        });
        return;
      }
      let avatarCrop = defaultAvatarCrop;
      const avatarCropHeader = req.get('x-avatar-crop');
      if (avatarCropHeader) {
        let cropPayload: unknown;
        try {
          cropPayload = JSON.parse(avatarCropHeader);
        } catch {
          res.status(400).json({ error: 'Invalid avatar crop settings' });
          return;
        }
        const parsedCrop = avatarCropHeaderSchema.safeParse(cropPayload);
        if (!parsedCrop.success) {
          res.status(400).json({ error: 'Invalid avatar crop settings' });
          return;
        }
        avatarCrop = parsedCrop.data;
      }
      const current = dataStore.getUserById(req.auth!.sub);
      if (!current) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const previousAvatars = await dataStore.listOwnerMediaMetadataOnDemand(
        req.auth!.sub,
        'avatar',
      );
      const stored = await storeProfileAvatar(req.body, mimeType);
      const updated = await dataStore.updateUser(req.auth!.sub, (user) => {
        user.avatarUrl = stored.url;
        user.avatarCrop = avatarCrop;
        user.avatarSizeBytes = req.body.length;
      });
      if (!updated) {
        await deleteStoredProfileAvatar(stored.id, stored.objectKey, mimeType);
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      try {
        await dataStore.registerMediaMetadata({
          id: stored.id,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: stored.objectKey,
          url: stored.url,
          mediaType: 'avatar',
          sizeBytes: req.body.length,
          mimeType,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      } catch (error) {
        await dataStore.updateUser(req.auth!.sub, (user) => {
          user.avatarUrl = current.avatarUrl;
          user.avatarCrop = current.avatarCrop;
          user.avatarSizeBytes = current.avatarSizeBytes;
        });
        await deleteStoredProfileAvatar(stored.id, stored.objectKey, mimeType);
        throw error;
      }

      for (const media of previousAvatars) {
        if (media.mimeType && isPublicImageMimeType(media.mimeType)) {
          await deleteStoredProfileAvatar(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);
      res.json({ user: toPublicUser(updated) });
    },
  );

  router.delete(
    '/me/avatar',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const current = dataStore.getUserById(req.auth!.sub);
      if (!current) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const previousAvatars = await dataStore.listOwnerMediaMetadataOnDemand(
        req.auth!.sub,
        'avatar',
      );
      const updated = await dataStore.updateUser(req.auth!.sub, (user) => {
        user.avatarUrl = '';
        delete user.avatarCrop;
        user.avatarSizeBytes = 0;
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      for (const media of previousAvatars) {
        await dataStore.removeMediaMetadata(media.id, req.auth!.sub);
        if (media.mimeType && isPublicImageMimeType(media.mimeType)) {
          await deleteStoredProfileAvatar(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);
      res.json({ user: toPublicUser(updated) });
    },
  );

  router.post(
    '/me/bgm/upload',
    requireAuth,
    requirePermission('bgm:manage'),
    parseProfileBgmBody,
    async (req: AuthenticatedRequest, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Choose an audio file' });
        return;
      }

      const mimeType = detectProfileBgmMimeType(req.body);
      const declaredMimeType = normalizeProfileBgmMimeType(
        req.get('x-file-type') ?? '',
      );
      if (
        !mimeType ||
        !isProfileBgmMimeType(declaredMimeType) ||
        declaredMimeType !== mimeType
      ) {
        res.status(415).json({
          error: 'Choose a valid MP3, M4A, Ogg, WAV, or WebM audio file',
        });
        return;
      }

      let title: string;
      let artist: string;
      try {
        title = decodeURIComponent(req.get('x-bgm-title') ?? '');
        artist = decodeURIComponent(req.get('x-bgm-artist') ?? '');
      } catch {
        res.status(400).json({ error: 'Track title or artist is malformed' });
        return;
      }
      const parsedMetadata = z
        .object({
          title: z.string().trim().min(1).max(80),
          artist: z.string().trim().min(1).max(80),
          durationSec: z.coerce.number().int().min(5).max(600),
        })
        .safeParse({
          title,
          artist,
          durationSec: req.get('x-bgm-duration'),
        });
      if (!parsedMetadata.success) {
        res.status(400).json({ error: 'Provide valid track title and artist' });
        return;
      }
      const metadata = parsedMetadata.data;

      const rewardConfig = dataStore.getRewardConfig();
      const maxBgmBytes = Math.min(
        rewardConfig.maxBgmBytes,
        MAX_PROFILE_BGM_BYTES,
      );
      if (req.body.length > maxBgmBytes) {
        res.status(413).json({
          error: `Profile music exceeds the ${maxBgmBytes / 1024 / 1024} MB account limit`,
        });
        return;
      }
      const currentUser = dataStore.getUserById(req.auth!.sub);
      if (!currentUser) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const currentPoolUsage = await dataStore.getBgmPoolUsageBytesOnDemand();
      const existingOwnerBytes = currentUser.bgm?.sizeBytes ?? 0;
      const projectedPool =
        currentPoolUsage - existingOwnerBytes + req.body.length;
      if (projectedPool > rewardConfig.bgmPoolLimitBytes) {
        res.status(507).json({
          error: 'Application 10 GB BGM storage pool quota has been reached',
        });
        return;
      }

      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        req.auth!.sub,
        'bgm',
      );
      const stored = await storeProfileBgm(req.body, mimeType);
      const updated = await dataStore.updateUser(req.auth!.sub, (user) => {
        user.bgm = {
          ...metadata,
          objectKey: stored.objectKey,
          url: stored.url,
          sizeBytes: req.body.length,
        };
      });
      if (!updated) {
        await deleteStoredProfileBgm(stored.id, stored.objectKey, mimeType);
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      try {
        await dataStore.registerMediaMetadata({
          id: stored.id,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: stored.objectKey,
          url: stored.url,
          mediaType: 'bgm',
          sizeBytes: req.body.length,
          mimeType,
          title: metadata.title,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      } catch (error) {
        await dataStore.updateUser(req.auth!.sub, (user) => {
          user.bgm = currentUser.bgm;
        });
        await deleteStoredProfileBgm(stored.id, stored.objectKey, mimeType);
        throw error;
      }

      for (const media of previousMedia) {
        if (media.mimeType && isProfileBgmMimeType(media.mimeType)) {
          await deleteStoredProfileBgm(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      res.json({
        user: toPublicUser(updated),
        bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
        bgmPoolLimitBytes: rewardConfig.bgmPoolLimitBytes,
      });
    },
  );

  router.post(
    '/me/bgm',
    requireAuth,
    requirePermission('bgm:manage'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = bgmSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid BGM payload',
        });
        return;
      }

      const rewardConfig = dataStore.getRewardConfig();
      const currentUser = dataStore.getUserById(auth.sub);
      if (!currentUser) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const resolvedUrl = parsed.data.url;
      const sizeBytes = 0;
      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        auth.sub,
        'bgm',
      );
      const currentPoolUsage = await dataStore.getBgmPoolUsageBytesOnDemand();
      const existingOwnerBytes = currentUser.bgm?.sizeBytes ?? 0;
      const projectedPool = currentPoolUsage - existingOwnerBytes + sizeBytes;
      if (projectedPool > rewardConfig.bgmPoolLimitBytes) {
        res.status(507).json({
          error: 'Application 10 GB BGM storage pool quota has been reached',
        });
        return;
      }

      const objectKey = `bgm/${auth.sub}/${randomUUID().slice(0, 8)}.mp3`;
      const bgmEntry = {
        title: parsed.data.title,
        artist: parsed.data.artist,
        objectKey,
        url: resolvedUrl,
        sizeBytes,
        durationSec: parsed.data.durationSec,
      };

      const updated = await dataStore.updateUser(auth.sub, (u) => {
        u.bgm = bgmEntry;
      });

      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      await dataStore.registerMediaMetadata({
        id: `med_${randomUUID().slice(0, 8)}`,
        ownerId: updated.id,
        ownerUsername: updated.username,
        objectKey,
        url: resolvedUrl,
        mediaType: 'bgm',
        sizeBytes,
        status: 'active',
        createdAt: new Date().toISOString(),
      });

      for (const media of previousMedia) {
        if (media.mimeType && isProfileBgmMimeType(media.mimeType)) {
          await deleteStoredProfileBgm(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }

      res.json({
        user: toPublicUser(updated),
        bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
        bgmPoolLimitBytes: rewardConfig.bgmPoolLimitBytes,
      });
    },
  );

  router.post(
    '/me/media/presign',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = z
        .object({
          mediaType: z.enum(['avatar', 'profile_background', 'bgm']),
          mimeType: z.string().trim().min(1).max(120),
          sizeBytes: z.number().int().positive(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid media upload request' });
        return;
      }

      const { mediaType, sizeBytes } = parsed.data;
      const requiredPerm = mediaType === 'bgm' ? 'bgm:manage' : 'profile:edit';
      if (
        !hasPermission(auth.role, requiredPerm, dataStore.getPermissionMatrix())
      ) {
        res.status(403).json({ error: 'Permission denied' });
        return;
      }

      const currentUser = dataStore.getUserById(auth.sub);
      if (!currentUser) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      let normalizedMime =
        parsed.data.mimeType.toLowerCase().split(';', 1)[0]?.trim() ?? '';

      if (mediaType === 'avatar') {
        if (!isPublicImageMimeType(normalizedMime)) {
          res.status(415).json({
            error: 'Choose a valid JPEG, PNG, GIF, WebP, or AVIF image file',
          });
          return;
        }
        if (sizeBytes > MAX_PROFILE_AVATAR_BYTES) {
          res.status(413).json({
            error: `Avatar exceeds maximum limit of ${MAX_PROFILE_AVATAR_BYTES / 1024 / 1024} MB`,
          });
          return;
        }
      } else if (mediaType === 'profile_background') {
        if (!isProfileBackgroundMimeType(normalizedMime)) {
          res.status(415).json({
            error:
              'Choose a valid JPEG, PNG, GIF, WebP, AVIF, MP4, or WebM file',
          });
          return;
        }
        const maxBytes = normalizedMime.startsWith('video/')
          ? MAX_PROFILE_BACKGROUND_VIDEO_BYTES
          : MAX_PROFILE_BACKGROUND_IMAGE_BYTES;
        if (sizeBytes > maxBytes) {
          res.status(413).json({
            error: 'Profile background file exceeds the 3 MB limit',
          });
          return;
        }
      } else {
        normalizedMime = normalizeProfileBgmMimeType(parsed.data.mimeType);
        if (!isProfileBgmMimeType(normalizedMime)) {
          res.status(415).json({
            error: 'Choose a valid MP3, M4A, Ogg, WAV, or WebM audio file',
          });
          return;
        }
        const rewardConfig = dataStore.getRewardConfig();
        const maxBgmBytes = Math.min(
          rewardConfig.maxBgmBytes,
          MAX_PROFILE_BGM_BYTES,
        );
        if (sizeBytes > maxBgmBytes) {
          res.status(413).json({
            error: `Profile music exceeds the ${maxBgmBytes / 1024 / 1024} MB account limit`,
          });
          return;
        }
        const currentPoolUsage = await dataStore.getBgmPoolUsageBytesOnDemand();
        const existingOwnerBytes = currentUser.bgm?.sizeBytes ?? 0;
        if (
          currentPoolUsage - existingOwnerBytes + sizeBytes >
          rewardConfig.bgmPoolLimitBytes
        ) {
          res.status(507).json({
            error: 'Application 10 GB BGM storage pool quota has been reached',
          });
          return;
        }
      }

      if (!isR2Configured) {
        if (config.NODE_ENV === 'production') {
          res.status(503).json({ error: 'Media storage is not configured' });
          return;
        }
        res.json({ mode: 'proxy' as const });
        return;
      }

      const presigned = await createPresignedR2Upload({
        ownerId: auth.sub,
        scope: mediaType,
        mimeType: normalizedMime,
        sizeBytes,
      });
      if (!presigned) {
        res.json({ mode: 'proxy' as const });
        return;
      }

      res.json({ mode: 'r2' as const, ...presigned });
    },
  );

  router.post(
    '/me/media/commit',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = z
        .object({
          commitToken: z.string().min(10),
          avatarCrop: avatarCropHeaderSchema.optional(),
          title: z.string().trim().min(1).max(80).optional(),
          artist: z.string().trim().min(1).max(80).optional(),
          durationSec: z.coerce.number().int().min(5).max(600).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid media commit payload' });
        return;
      }

      const payload = verifyUploadCommitToken(parsed.data.commitToken);
      if (
        !payload ||
        payload.ownerId !== auth.sub ||
        (payload.scope !== 'avatar' &&
          payload.scope !== 'profile_background' &&
          payload.scope !== 'bgm')
      ) {
        res
          .status(400)
          .json({ error: 'Upload authorization expired or is invalid' });
        return;
      }

      const requiredPerm =
        payload.scope === 'bgm' ? 'bgm:manage' : 'profile:edit';
      if (
        !hasPermission(auth.role, requiredPerm, dataStore.getPermissionMatrix())
      ) {
        res.status(403).json({ error: 'Permission denied' });
        return;
      }

      const currentUser = dataStore.getUserById(auth.sub);
      if (!currentUser) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      if (payload.scope === 'avatar') {
        const previousAvatars = await dataStore.listOwnerMediaMetadataOnDemand(
          auth.sub,
          'avatar',
        );
        const avatarCrop = parsed.data.avatarCrop ?? defaultAvatarCrop;
        const updated = await dataStore.updateUser(auth.sub, (user) => {
          user.avatarUrl = payload.publicUrl;
          user.avatarCrop = avatarCrop;
          user.avatarSizeBytes = payload.sizeBytes;
        });
        if (!updated) {
          res.status(404).json({ error: 'Account not found' });
          return;
        }
        await dataStore.registerMediaMetadata({
          id: payload.id,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: payload.objectKey,
          url: payload.publicUrl,
          mediaType: 'avatar',
          sizeBytes: payload.sizeBytes,
          mimeType: payload.mimeType,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
        for (const media of previousAvatars) {
          if (media.mimeType && isPublicImageMimeType(media.mimeType)) {
            await deleteStoredProfileAvatar(
              media.id,
              media.objectKey,
              media.mimeType,
            );
          }
        }
        publicRoom.updatePresenceUser(updated);
        broadcastPresenceChange(io, updated.id);
        res.json({ user: toPublicUser(updated) });
        return;
      }

      if (payload.scope === 'profile_background') {
        const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
          auth.sub,
          'profile_background',
        );
        const isVideo = payload.mimeType.startsWith('video/');
        const updated = await dataStore.updateUser(auth.sub, (user) => {
          user.profileBackgroundUrl = payload.publicUrl;
          user.profileBackgroundType = isVideo ? 'video' : 'image';
          delete user.profileBackgroundTheme;
        });
        if (!updated) {
          res.status(404).json({ error: 'Account not found' });
          return;
        }
        await dataStore.registerMediaMetadata({
          id: payload.id,
          ownerId: updated.id,
          ownerUsername: updated.username,
          objectKey: payload.objectKey,
          url: payload.publicUrl,
          mediaType: 'profile_background',
          sizeBytes: payload.sizeBytes,
          mimeType: payload.mimeType,
          status: 'active',
          createdAt: new Date().toISOString(),
        });
        for (const media of previousMedia) {
          if (media.mimeType && isProfileBackgroundMimeType(media.mimeType)) {
            await deleteStoredProfileBackground(
              media.id,
              media.objectKey,
              media.mimeType,
            );
          }
        }
        res.json({ user: toPublicUser(updated) });
        return;
      }

      if (
        !parsed.data.title ||
        !parsed.data.artist ||
        !parsed.data.durationSec
      ) {
        res.status(400).json({ error: 'Provide valid track title and artist' });
        return;
      }
      const rewardConfig = dataStore.getRewardConfig();
      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        auth.sub,
        'bgm',
      );
      const updated = await dataStore.updateUser(auth.sub, (user) => {
        user.bgm = {
          title: parsed.data.title!,
          artist: parsed.data.artist!,
          durationSec: parsed.data.durationSec!,
          objectKey: payload.objectKey,
          url: payload.publicUrl,
          sizeBytes: payload.sizeBytes,
        };
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      await dataStore.registerMediaMetadata({
        id: payload.id,
        ownerId: updated.id,
        ownerUsername: updated.username,
        objectKey: payload.objectKey,
        url: payload.publicUrl,
        mediaType: 'bgm',
        sizeBytes: payload.sizeBytes,
        mimeType: payload.mimeType,
        title: parsed.data.title,
        status: 'active',
        createdAt: new Date().toISOString(),
      });
      for (const media of previousMedia) {
        if (media.mimeType && isProfileBgmMimeType(media.mimeType)) {
          await deleteStoredProfileBgm(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      res.json({
        user: toPublicUser(updated),
        bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
        bgmPoolLimitBytes: rewardConfig.bgmPoolLimitBytes,
      });
    },
  );

  router.delete(
    '/me/bgm',
    requireAuth,
    requirePermission('bgm:manage'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const previousMedia = await dataStore.listOwnerMediaMetadataOnDemand(
        auth.sub,
        'bgm',
      );
      const updated = await dataStore.updateUser(auth.sub, (u) => {
        delete u.bgm;
      });
      if (!updated) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      await dataStore.removeOwnerBgm(auth.sub);
      for (const media of previousMedia) {
        if (media.mimeType && isProfileBgmMimeType(media.mimeType)) {
          await deleteStoredProfileBgm(
            media.id,
            media.objectKey,
            media.mimeType,
          );
        }
      }
      res.json({
        user: toPublicUser(updated),
        bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
      });
    },
  );

  router.post(
    '/me/media/resolve-url',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        url: z.string().trim().min(1).max(2048),
        expectedKind: z.enum(['image', 'video', 'audio']).default('image'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a valid URL.' });
        return;
      }

      const rawUrl = parsed.data.url;
      let target: URL;
      try {
        target = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'Enter a valid https:// URL.' });
        return;
      }
      if (!isSafeHttpsUrl(target.toString())) {
        res.status(400).json({ error: 'Only public https:// URLs are allowed.' });
        return;
      }

      // Check redirect/search query params that directly carry the media URL
      for (const param of ['imgurl', 'mediaurl', 'image_url']) {
        const directParam = target.searchParams.get(param);
        if (directParam && isSafeHttpsUrl(directParam)) {
          res.json({ url: directParam, kind: 'image', transformed: true });
          return;
        }
      }

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        const response = await fetch(target.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept:
              'text/html,application/xhtml+xml,image/*,video/*,audio/*;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        clearTimeout(timeout);

        const contentType = (
          response.headers.get('content-type') ?? ''
        ).toLowerCase();

        if (contentType.startsWith('image/')) {
          res.json({
            url: response.url || target.toString(),
            kind: 'image',
            transformed: false,
          });
          return;
        }
        if (contentType.startsWith('video/')) {
          res.json({
            url: response.url || target.toString(),
            kind: 'video',
            transformed: false,
          });
          return;
        }
        if (contentType.startsWith('audio/')) {
          res.json({
            url: response.url || target.toString(),
            kind: 'audio',
            transformed: false,
          });
          return;
        }

        if (!response.ok) {
          res.status(400).json({
            error: `Could not load that page (HTTP ${response.status}). Copy the direct image URL instead.`,
          });
          return;
        }

        if (!contentType.includes('text/html')) {
          res.status(400).json({
            error:
              'That URL does not point to a supported media file or webpage.',
          });
          return;
        }

        const html = (await response.text()).slice(0, 1_000_000);
        const matchMeta = (re: RegExp) => {
          const m = html.match(re);
          return m?.[1]
            ?.replace(/&amp;/g, '&')
            .replace(/&#x2F;/gi, '/')
            .replace(/\\u002F/gi, '/')
            .replace(/\\u0026/gi, '&')
            .trim();
        };

        const extracted =
          matchMeta(
            /<meta[^>]+(?:property|name|itemprop)=["'](?:og:image|og:image:secure_url|og:image:url|twitter:image|twitter:image:src|image)["'][^>]+content=["']([^"']+)["']/i,
          ) ??
          matchMeta(
            /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:image|og:image:secure_url|og:image:url|twitter:image|twitter:image:src|image)["']/i,
          ) ??
          matchMeta(
            /<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i,
          ) ??
          matchMeta(
            /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']image_src["']/i,
          ) ??
          matchMeta(/"image"\s*:\s*"(https?:\/\/[^"]+)"/i) ??
          matchMeta(
            /<img[^>]+(?:src|data-src)=["'](https:\/\/encrypted-tbn0\.gstatic\.com\/images\?[^"']+)["']/i,
          ) ??
          matchMeta(
            /<img[^>]+(?:src|data-src)=["'](https:\/\/[^"']+\.(?:jpe?g|png|webp|gif|avif)(?:\?[^"']*)?)["']/i,
          );

        if (!extracted) {
          res.status(400).json({
            error:
              'That webpage does not expose a preview image (e.g. blocked or JavaScript-only page). Open the image directly and copy its image URL.',
          });
          return;
        }

        const resolvedUrl = new URL(extracted, response.url || target.toString());
        if (resolvedUrl.protocol === 'http:') {
          resolvedUrl.protocol = 'https:';
        }
        if (!isSafeHttpsUrl(resolvedUrl.toString())) {
          res.status(400).json({
            error: 'The extracted image URL is not a safe public HTTPS link.',
          });
          return;
        }

        res.json({
          url: resolvedUrl.toString(),
          kind: 'image',
          transformed: true,
        });
      } catch (err) {
        const message =
          err instanceof Error && err.name === 'AbortError'
            ? 'Timed out while loading that URL. Copy the direct image link instead.'
            : 'Could not fetch that URL. Copy the direct image link instead.';
        res.status(400).json({ error: message });
      }
    },
  );

  return router;
}
