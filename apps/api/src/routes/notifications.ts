import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore } from '../store/dataStore.js';

const userNotificationSchema = z
  .object({
    id: z.string().min(1).max(128),
    text: z.string().max(100_000),
    kind: z.enum(['info', 'error', 'mention']),
    profiles: z
      .array(
        z.object({
          userId: z.string().min(1).max(128),
          username: z.string().min(1).max(40),
          role: z.enum([
            'OWNER',
            'ADMIN',
            'MODERATOR',
            'PATROL',
            'RJ',
            'DJ',
            'PREMIUM',
            'YAZHI_SHARKS',
            'YAZHI_QUEENS',
            'VIP',
            'RANKED',
            'REGISTERED',
            'GUEST',
          ]),
          avatarUrl: z.string().max(2048).optional(),
          avatarCrop: z
            .object({
              x: z.number().min(-1).max(1),
              y: z.number().min(-1).max(1),
              zoom: z.number().min(1).max(3),
            })
            .optional(),
          gender: z
            .enum([
              'WOMAN',
              'MAN',
              'NON_BINARY',
              'SELF_DESCRIBED',
              'PREFER_NOT_TO_SAY',
            ])
            .optional(),
          isProfileAvailable: z.boolean(),
        }),
      )
      .max(25)
      .optional(),
    createdAt: z.string().datetime(),
    read: z.boolean(),
    opened: z.boolean(),
    openedAt: z.string().datetime().optional(),
    category: z.enum([
      'general',
      'mention',
      'private_message',
      'gift',
      'friend',
      'friends_wall',
      'news',
      'moderation',
      'account',
      'profile_like',
      'role_change',
      'owner_message',
      'gold_received',
      'mute',
      'warning',
      'confession',
    ]),
    gift: z
      .object({
        id: z.string(),
        senderId: z.string(),
        senderUsername: z.string(),
        recipientId: z.string(),
        giftId: z.string(),
        giftName: z.string(),
        giftEmoji: z.string(),
        price: z.number(),
        createdAt: z.string().datetime(),
      })
      .optional(),
    brandLogo: z.boolean().optional(),
    targetPage: z.string().max(80).optional(),
    targetConfessionId: z.string().min(1).max(128).optional(),
  })
  .strict();

const syncNotificationsSchema = z.object({
  notifications: z.array(userNotificationSchema).max(500),
});

export function createNotificationsRouter() {
  const router = Router();

  router.get(
    '/summary',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const rewards = auth.isGuest
        ? { unseenCount: 0, unclaimedCount: 0 }
        : (dataStore.getRewardNotificationCounts(auth.sub) ?? {
            unseenCount: 0,
            unclaimedCount: 0,
          });
      res.json({
        communityUnread: auth.isGuest
          ? { friends_wall: 0, news: 0 }
          : dataStore.getCommunityFeedUnreadCounts(auth.sub),
        rewardNotifications: rewards,
        queryUnreadCount:
          auth.role === 'OWNER' || auth.role === 'ADMIN'
            ? await dataStore.getOpenSupportQueryCount()
            : auth.isGuest
              ? 0
              : await dataStore.getUnreadSupportQueryCount(auth.sub),
      });
    },
  );

  router.post('/sync', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = syncNotificationsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error:
          parsed.error.issues[0]?.message ?? 'Invalid notification history',
      });
      return;
    }

    if (req.auth!.isGuest) {
      res.json({ notifications: parsed.data.notifications });
      return;
    }

    const notifications = await dataStore.syncUserNotifications(
      req.auth!.sub,
      parsed.data.notifications,
    );
    res.json({ notifications });
  });

  return router;
}
