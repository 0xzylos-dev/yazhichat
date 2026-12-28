import { describe, expect, it } from 'vitest';
import { isPersistedSession } from './persistedSession';

const validSession = {
  token: 'session-token',
  isGuest: false,
  user: {
    id: 'user-1',
    username: 'member',
    role: 'REGISTERED',
    status: 'active',
    avatarUrl: '',
    bio: '',
    tagline: '',
    accentColor: '#123456',
    rewardTier: 'bronze',
    gold: 0,
    streakDays: 0,
    likesReceived: 0,
    profileLikesReceived: 0,
    gifsShared: 0,
    validMessages: 0,
    experiencePoints: 0,
    rankingPoints: 0,
    unlockedAchievements: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    lastActiveAt: '2026-01-01T00:00:00.000Z',
  },
  permissions: [],
  tierAllowance: {
    tier: 'bronze',
    minPoints: 0,
    gifsPerDay: 0,
    stickerSlots: 0,
    dailyGoldCap: 0,
    cosmeticPerks: [],
  },
  unreadPmCount: 0,
};

describe('isPersistedSession', () => {
  it('accepts a complete saved session', () => {
    expect(isPersistedSession(validSession)).toBe(true);
  });

  it('rejects an outdated session missing its permission list', () => {
    const { permissions: _permissions, ...outdatedSession } = validSession;

    expect(isPersistedSession(outdatedSession)).toBe(false);
  });
});
