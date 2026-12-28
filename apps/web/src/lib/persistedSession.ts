import type { SessionState } from '../types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasFiniteNumbers(
  value: Record<string, unknown>,
  keys: string[],
): boolean {
  return keys.every(
    (key) => typeof value[key] === 'number' && Number.isFinite(value[key]),
  );
}

function hasStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function isPersistedSession(value: unknown): value is SessionState {
  if (!isRecord(value) || !isRecord(value.user)) return false;

  const { user, tierAllowance } = value;
  if (!isRecord(tierAllowance)) return false;

  const requiredUserStrings = [
    'id',
    'username',
    'role',
    'status',
    'avatarUrl',
    'bio',
    'tagline',
    'accentColor',
    'rewardTier',
    'createdAt',
    'lastActiveAt',
  ];

  return (
    typeof value.token === 'string' &&
    value.token.length > 0 &&
    typeof value.isGuest === 'boolean' &&
    requiredUserStrings.every((key) => typeof user[key] === 'string') &&
    hasStringArray(value.permissions) &&
    hasStringArray(user.unlockedAchievements) &&
    typeof value.unreadPmCount === 'number' &&
    Number.isFinite(value.unreadPmCount) &&
    typeof tierAllowance.tier === 'string' &&
    hasFiniteNumbers(tierAllowance, [
      'minPoints',
      'gifsPerDay',
      'stickerSlots',
      'dailyGoldCap',
    ]) &&
    hasStringArray(tierAllowance.cosmeticPerks) &&
    hasFiniteNumbers(user, [
      'gold',
      'streakDays',
      'likesReceived',
      'profileLikesReceived',
      'gifsShared',
      'validMessages',
      'experiencePoints',
      'rankingPoints',
    ])
  );
}
