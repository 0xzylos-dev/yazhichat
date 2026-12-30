import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';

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

const DEFAULT_CHECKIN_TIME_ZONE = 'Asia/Kolkata';

function getDateKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDateKey(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function readCheckinTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) {
    return DEFAULT_CHECKIN_TIME_ZONE;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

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
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const rewardConfig = dataStore.getRewardConfig();
      const achievements = dataStore.getAchievements();
      const bgmPoolUsedBytes = await dataStore.getBgmPoolUsageBytesOnDemand();

      if (auth.isGuest) {
        res.json({
          isGuest: true,
          rewardConfig,
          achievements,
          claimedAchievementIds: [],
          bgmPoolUsedBytes,
        });
        return;
      }

      const user = dataStore.getUserById(auth.sub);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }

      const timeZone = readCheckinTimeZone(req.query.timeZone);
      if (!timeZone) {
        res.status(400).json({ error: 'Invalid time zone' });
        return;
      }
      const today = getDateKeyInTimeZone(new Date(), timeZone);
      const yesterday = shiftDateKey(today, -1);
      const restoreDate = shiftDateKey(today, -2);
      const goldEarnedToday =
        user.goldLastEarnedDate === today ? user.goldEarnedToday : 0;
      const gifsSharedToday =
        user.gifsLastDate === today ? user.gifsSharedToday : 0;
      const checkedInToday = user.dailyCheckinDate === today;
      const currentStreakDays = user.dailyCheckinDate ? user.streakDays : 0;

      res.json({
        isGuest: false,
        user: { ...toPublicUser(user), streakDays: currentStreakDays },
        tierAllowance: dataStore.getTierAllowance(user.rewardTier),
        goldEarnedToday,
        gifsSharedToday,
        checkedInToday,
        isStreakInterrupted:
          Boolean(user.dailyCheckinDate) &&
          user.dailyCheckinDate !== today &&
          user.dailyCheckinDate !== yesterday &&
          currentStreakDays > 0,
        lastCheckinDate: user.dailyCheckinDate ?? null,
        canRestoreStreak:
          user.dailyCheckinDate === restoreDate && currentStreakDays > 0,
        missedCheckinDate:
          user.dailyCheckinDate === restoreDate ? yesterday : null,
        rewardConfig,
        achievements,
        claimedAchievementIds: user.claimedAchievementIds ?? [],
        bgmPoolUsedBytes,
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

      if (achievementId.data === 'event_founders') {
        const now = Date.now();
        const start = Date.UTC(2027, 0, 1, 0, 0, 0);
        const end = Date.UTC(2027, 0, 10, 23, 59, 59, 999);
        if (now < start || now > end) {
          res.status(403).json({
            error:
              'Founding Nocturne can only be claimed between Jan 1 and Jan 10, 2027.',
          });
          return;
        }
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

      const parsedBody = z
        .object({
          action: z.enum(['claim', 'restore', 'reset']).default('claim'),
          timeZone: z.string().max(64).optional(),
        })
        .safeParse(req.body ?? {});
      if (!parsedBody.success) {
        res.status(400).json({ error: 'Invalid daily check-in request' });
        return;
      }
      const timeZone = readCheckinTimeZone(parsedBody.data.timeZone);
      if (!timeZone) {
        res.status(400).json({ error: 'Invalid time zone' });
        return;
      }
      const today = getDateKeyInTimeZone(new Date(), timeZone);
      const yesterday = shiftDateKey(today, -1);
      const restoreDate = shiftDateKey(today, -2);
      const action = parsedBody.data.action;
      if (user.dailyCheckinDate === today) {
        res.status(409).json({ error: 'Daily check-in already claimed today' });
        return;
      }

      const restoring = action === 'restore';
      const resetting = action === 'reset';
      if (restoring) {
        if (user.dailyCheckinDate !== restoreDate || user.gold < 2500) {
          res.status(409).json({ error: 'This streak cannot be restored' });
          return;
        }
      } else if (
        resetting &&
        (!user.dailyCheckinDate ||
          user.dailyCheckinDate === today ||
          user.dailyCheckinDate === yesterday)
      ) {
        res.status(409).json({ error: 'There is no broken streak to reset' });
        return;
      }

      const rewardConfig = dataStore.getRewardConfig();
      await dataStore.updateUser(user.id, (u) => {
        if (restoring) {
          u.gold -= 2500;
          u.streakDays += 2;
        } else {
          u.streakDays =
            u.dailyCheckinDate === yesterday ? u.streakDays + 1 : 1;
        }
        u.dailyCheckinDate = today;
        u.dailyCheckinDates = [
          ...new Set([
            ...(u.dailyCheckinDates ?? []),
            ...(restoring ? [yesterday] : []),
            today,
          ]),
        ].sort();
        u.lastActiveAt = new Date().toISOString();
      });

      const { awarded, capped } = await dataStore.awardBoundedGold(
        user.id,
        rewardConfig.goldPerCheckin,
        { dateKey: today },
      );

      const refreshed = dataStore.getUserById(user.id)!;
      res.json({
        awardedGold: awarded,
        capped,
        restored: restoring,
        restoreCost: restoring ? 2500 : 0,
        streakDays: refreshed.streakDays,
        user: toPublicUser(refreshed),
        tierAllowance: dataStore.getTierAllowance(refreshed.rewardTier),
      });
    },
  );

  return router;
}
