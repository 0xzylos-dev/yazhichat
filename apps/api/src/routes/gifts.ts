import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { isUserRestricted } from '../domain/permissions.js';
import { hasPermission } from '../domain/permissions.js';
import type { GiftCatalogItem } from '../domain/types.js';
import {
  optionalAuth,
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { SlidingWindowLimiter } from '../domain/security.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';

const giftSendLimiter = new SlidingWindowLimiter();

const giftInputSchema = z.object({
  recipientId: z.string().min(1).max(100),
  giftId: z.string().min(1).max(100),
});

const customGiftSchema = z.object({
  name: z.string().trim().min(2).max(40),
  emoji: z.string().trim().min(1).max(8),
  description: z.string().trim().min(2).max(120),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  price: z.number().int().min(1).max(100_000),
});

const updateCustomGiftSchema = customGiftSchema.partial().extend({
  active: z.boolean().optional(),
});

export function createGiftsRouter(io: Server): Router {
  const router = Router();

  router.get('/catalog', optionalAuth, (req: AuthenticatedRequest, res) => {
    const user = req.auth ? dataStore.getUserById(req.auth.sub) : undefined;
    res.json({
      catalog: dataStore.listGiftCatalog(),
      canManage: Boolean(
        req.auth &&
        hasPermission(
          req.auth.role,
          'rewards:configure',
          dataStore.getPermissionMatrix(),
        ),
      ),
      gold: user?.gold,
    });
  });

  router.get(
    '/catalog/manage',
    requireAuth,
    requirePermission('rewards:configure'),
    (_req, res) => {
      res.json({ catalog: dataStore.listGiftCatalog(true) });
    },
  );

  router.post(
    '/catalog',
    requireAuth,
    requirePermission('rewards:configure'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = customGiftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid custom gift details' });
        return;
      }

      const idBase = parsed.data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40);
      const id = `custom-${idBase || randomUUID().slice(0, 8)}`;
      if (dataStore.listGiftCatalog(true).some((item) => item.id === id)) {
        res.status(409).json({ error: 'A gift with that name already exists' });
        return;
      }

      const item: GiftCatalogItem = {
        id,
        ...parsed.data,
        isCustom: true,
        active: true,
      };
      await dataStore.updateGiftCatalog([
        ...dataStore.listGiftCatalog(true),
        item,
      ]);
      res.status(201).json({ item });
    },
  );

  router.patch(
    '/catalog/:giftId',
    requireAuth,
    requirePermission('rewards:configure'),
    async (req, res) => {
      const parsed = updateCustomGiftSchema.safeParse(req.body);
      if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: 'Invalid custom gift update' });
        return;
      }

      const catalog = dataStore.listGiftCatalog(true);
      const item = catalog.find((gift) => gift.id === req.params.giftId);
      if (!item || !item.isCustom) {
        res.status(404).json({ error: 'Custom gift not found' });
        return;
      }
      Object.assign(item, parsed.data);
      await dataStore.updateGiftCatalog(catalog);
      res.json({ item });
    },
  );

  router.delete(
    '/catalog/:giftId',
    requireAuth,
    requirePermission('rewards:configure'),
    async (req, res) => {
      const catalog = dataStore.listGiftCatalog(true);
      const item = catalog.find((gift) => gift.id === req.params.giftId);
      if (!item || !item.isCustom) {
        res.status(404).json({ error: 'Custom gift not found' });
        return;
      }
      item.active = false;
      await dataStore.updateGiftCatalog(catalog);
      res.json({ status: 'removed' });
    },
  );

  router.get('/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId);
    const recipient = dataStore.getUserById(userId);
    if (!recipient || recipient.status === 'banned') {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    const hidden =
      !(
        recipient.profilePrivacy?.showGifts ??
        recipient.preferences.showGiftsOnProfile
      ) && req.auth!.sub !== userId;
    res.json({
      hidden,
      gifts: hidden ? [] : dataStore.listReceivedGifts(userId),
    });
  });

  router.post(
    '/send',
    requireAuth,
    requirePermission('profile:edit'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = giftInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Choose a valid gift and recipient' });
        return;
      }
      if (req.auth!.isGuest) {
        res.status(403).json({ error: 'Guest accounts cannot send gifts' });
        return;
      }
      if (!giftSendLimiter.consume(req.auth!.sub, 8, 60_000)) {
        res
          .status(429)
          .json({ error: 'Gift sending limit reached; try again soon' });
        return;
      }

      const sender = dataStore.getUserById(req.auth!.sub);
      const recipient = dataStore.getUserById(parsed.data.recipientId);
      const item = dataStore
        .listGiftCatalog()
        .find((gift) => gift.id === parsed.data.giftId);
      if (!sender || !recipient || recipient.status === 'banned' || !item) {
        res.status(404).json({ error: 'Recipient or gift is unavailable' });
        return;
      }
      if (dataStore.areUsersIgnoring(sender.id, recipient.id)) {
        res.status(404).json({ error: 'Recipient or gift is unavailable' });
        return;
      }
      if (sender.id === recipient.id) {
        res.status(400).json({ error: 'You cannot send a gift to yourself' });
        return;
      }
      if (isUserRestricted(sender)) {
        res.status(403).json({
          error:
            sender.restrictionReason || 'Restricted accounts cannot send gifts',
        });
        return;
      }
      if (sender.gold < item.price) {
        res.status(402).json({ error: 'Not enough gold for this gift' });
        return;
      }

      const result = await dataStore.sendGift(sender.id, recipient.id, item);
      if (!result) {
        res.status(409).json({ error: 'Your gold balance changed; try again' });
        return;
      }

      io.to(`user:${recipient.id}`).emit('gift:received', {
        gift: result.gift,
        sender: toPublicUser(result.sender),
      });
      res.status(201).json({
        gift: result.gift,
        sender: toPublicUser(result.sender),
      });
    },
  );

  return router;
}
