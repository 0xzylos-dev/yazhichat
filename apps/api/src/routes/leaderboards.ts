import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';
import { BGM_PRESETS } from '../store/seedData.js';

const querySchema = z.object({
  category: z
    .enum([
      'overall',
      'likes',
      'gifts',
      'gold',
      'chatters',
      'xp',
      'level',
      'ranked',
      'streak',
    ])
    .default('overall'),
  period: z.enum(['weekly', 'monthly', 'all_time']).default('weekly'),
});

export function createLeaderboardsRouter(): Router {
  const router = Router();

  router.get('/leaderboards', async (req, res) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid leaderboard query parameters' });
      return;
    }

    const { category, period } = parsed.data;
    const allTimeOnly =
      category === 'gifts' || category === 'likes' || category === 'level';
    if (allTimeOnly && req.query.period && req.query.period !== 'all_time') {
      res.status(400).json({
        error:
          'Gift, Like, and Level leaderboards only support the all-time period',
      });
      return;
    }

    const effectivePeriod = allTimeOnly ? 'all_time' : period;
    const entries = await dataStore.getLeaderboard(category, effectivePeriod);
    res.json({
      category,
      period: effectivePeriod,
      entries,
      note: 'Leaderboard standing grants recognition & bounded cosmetic perks only — never administrative authority.',
    });
  });

  router.get(
    '/rewards/overview',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const rewardConfig = dataStore.getRewardConfig();
      const achievements = dataStore.getAchievements();
      const bgmPoolUsedBytes = dataStore.getBgmPoolUsageBytes();

      if (auth.isGuest) {
        res.json({
          isGuest: true,
          rewardConfig,
          achievements,
          claimedAchievementIds: [],
          bgmPoolUsedBytes,
          bgmPresets: BGM_PRESETS,
        });
        return;
      }

      const user = dataStore.getUserById(auth.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const goldEarnedToday =
        user.goldLastEarnedDate === today ? user.goldEarnedToday : 0;
      const gifsSharedToday =
        user.gifsLastDate === today ? user.gifsSharedToday : 0;
      const checkedInToday = user.dailyCheckinDate === today;

      res.json({
        isGuest: false,
        user: toPublicUser(user),
        tierAllowance: dataStore.getTierAllowance(user.rewardTier),
        goldEarnedToday,
        gifsSharedToday,
        checkedInToday,
        rewardConfig,
        achievements,
        claimedAchievementIds: user.claimedAchievementIds ?? [],
        bgmPoolUsedBytes,
        bgmPresets: BGM_PRESETS,
      });
    },
  );

  router.get(
    '/rewards/notifications',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res.json({ unseenCount: 0, unclaimedCount: 0 });
        return;
      }

      const counts = dataStore.getRewardNotificationCounts(req.auth!.sub);
      if (!counts) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json(counts);
    },
  );

  router.post(
    '/rewards/notifications/viewed',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (req.auth!.isGuest) {
        res.json({ unseenCount: 0, unclaimedCount: 0 });
        return;
      }

      const marked = await dataStore.markAchievementsSeen(req.auth!.sub);
      if (!marked) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.json(dataStore.getRewardNotificationCounts(req.auth!.sub));
    },
  );

  router.post(
    '/rewards/achievements/:achievementId/claim',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const achievementId = z
        .string()
        .max(64)
        .regex(/^[a-z0-9_]+$/)
        .safeParse(req.params.achievementId);
      if (!achievementId.success) {
        res.status(400).json({ error: 'Invalid achievement ID' });
        return;
      }

      const auth = req.auth!;
      if (auth.isGuest) {
        res.status(403).json({ error: 'Create an account to claim rewards' });
        return;
      }
      if (!dataStore.getUserById(auth.sub)) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const result = await dataStore.claimAchievement(
        auth.sub,
        achievementId.data,
      );
      if (result.status !== 'claimed') {
        switch (result.status) {
          case 'not_found':
            res.status(404).json({ error: 'Achievement not found' });
            break;
          case 'not_unlocked':
            res.status(409).json({ error: 'Achievement is not unlocked yet' });
            break;
          case 'already_claimed':
            res.status(409).json({
              error: 'Achievement reward already claimed',
            });
            break;
        }
        return;
      }

      res.json({
        awardedGold: result.awardedGold,
        user: toPublicUser(result.user),
        tierAllowance: dataStore.getTierAllowance(result.user.rewardTier),
        claimedAchievementIds: result.user.claimedAchievementIds ?? [],
      });
    },
  );

  router.post(
    '/rewards/daily-checkin',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.isGuest) {
        res.status(403).json({
          error: 'Create a registered account to earn daily Gold and streaks',
        });
        return;
      }

      const user = dataStore.getUserById(auth.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(
        Date.parse(`${today}T00:00:00.000Z`) - 24 * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10);
      if (user.dailyCheckinDate === today) {
        res.status(409).json({ error: 'Daily check-in already claimed today' });
        return;
      }

      const rewardConfig = dataStore.getRewardConfig();
      await dataStore.updateUser(user.id, (u) => {
        u.streakDays = u.dailyCheckinDate === yesterday ? u.streakDays + 1 : 1;
        u.dailyCheckinDate = today;
        u.dailyCheckinDates = [
          ...new Set([...(u.dailyCheckinDates ?? []), today]),
        ].sort();
        u.lastActiveAt = new Date().toISOString();
      });

      const { awarded, capped } = await dataStore.awardBoundedGold(
        user.id,
        rewardConfig.goldPerCheckin,
      );

      const refreshed = dataStore.getUserById(user.id)!;
      res.json({
        awardedGold: awarded,
        capped,
        streakDays: refreshed.streakDays,
        user: toPublicUser(refreshed),
        tierAllowance: dataStore.getTierAllowance(refreshed.rewardTier),
      });
    },
  );

  return router;
}
