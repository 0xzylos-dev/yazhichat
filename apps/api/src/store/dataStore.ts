import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../config.js';
import {
  isStaffApplicationWithinRetention,
  STAFF_APPLICATION_RETENTION_MS,
} from '../domain/staffApplicationRetention.js';
import { PUBLIC_VIDEO_RETENTION_MS } from '../domain/publicVideoRetention.js';
import { getLevelProgress } from '../domain/levels.js';
import {
  DEFAULT_PERMISSION_MATRIX,
  isUserKicked,
  isUserMuted,
  isUserRestricted,
  mergePermissionMatrixWithDefaults,
} from '../domain/permissions.js';
import { getPublicChatDisplayPreferences } from '../domain/types.js';
import type {
  AchievementDef,
  AuditEventItem,
  CommunityFeedComment,
  CommunityFeedImage,
  CommunityFeedKind,
  CommunityFeedPost,
  CommunityFeedReaction,
  FriendRequestRecord,
  FriendshipRecord,
  FemaleVoiceVerificationSubmission,
  FmRadioStation,
  GiftCatalogItem,
  GiftRecord,
  LeaderboardCategory,
  LeaderboardPeriod,
  MediaMetadataItem,
  CommunityReactionType,
  PermissionMatrixEntry,
  ProfilePrivacySettings,
  PublicMessage,
  PrivateConversationRecord,
  PrivateMessageItem,
  ReplyRef,
  PublicUserSummary,
  RankedDailyActivityRecord,
  RankedPeriodSettlementRecord,
  ReportActionItem,
  ReportItem,
  RewardConfigData,
  RewardTier,
  Role,
  SiteSettingsData,
  StaffApplicationSubmission,
  SupportQueryItem,
  SupportQueryReply,
  TierAllowance,
  UnderageDeviceBlock,
  UserNotificationItem,
  UserRecord,
  YouTubePlaylistEntry,
  YouTubeSearchResult,
  YouTubeVideoRecord,
} from '../domain/types.js';
import {
  AuditEventModel,
  CommunityFeedPostModel,
  ConfigSingletonModel,
  FriendRequestModel,
  FemaleVoiceVerificationSubmissionModel,
  GiftModel,
  FriendshipModel,
  MediaMetadataModel,
  PrivateConversationModel,
  PrivateMessageModel,
  PublicMessageModel,
  RankedDailyActivityModel,
  RankedPeriodSettlementModel,
  ReportModel,
  StaffApplicationSubmissionModel,
  SupportQueryModel,
  UserNotificationModel,
  YouTubeSearchCacheModel,
  YouTubeVideoModel,
  UserModel,
} from '../models/mongoose.js';

import {
  createSeedAuditEvents,
  createSeedMediaMetadata,
  createSeedPrivateData,
  createSeedReports,
  createSeedUsers,
  SEED_ACHIEVEMENTS,
  SEED_REWARD_CONFIG,
  SEED_SITE_SETTINGS,
} from './seedData.js';
import { BUILT_IN_GIFT_CATALOG } from './giftCatalog.js';
import { getPublicLoungeDateKey } from '../realtime/loungeDay.js';

const VALID_AGE_RANGES = new Set(['18-24', '25-34', '35-44', '45-49', '50+']);
const PRODUCTION_DATA_RESET_MARKER = 'productionDataReset:v1';
const UNIGNORABLE_ROLES: ReadonlySet<UserRecord['role']> = new Set([
  'OWNER',
  'ADMIN',
  'MODERATOR',
  'PATROL',
]);

export const MAX_PM_MESSAGES_PER_CONVERSATION = 100;
const GUEST_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHED_GUEST_SESSIONS = 10_000;
const UTC_DAY_MS = 24 * 60 * 60 * 1000;
const DATASTORE_SCHEMA_VERSION = 2;
const LEADERBOARD_CACHE_TTL_MS = 5_000;
const WRITE_BEHIND_FLUSH_MS = 1_000;
const WRITE_BEHIND_MAX_BATCH = 50;
const PM_PERSISTENCE_MAX_QUEUE = 2_000;
const PM_PERSISTENCE_BATCH_SIZE = 25;
const PM_PERSISTENCE_FLUSH_MS = 150;
const RANKED_MEDAL_CATEGORIES: LeaderboardCategory[] = [
  'gold',
  'chatters',
  'xp',
  'level',
  'streak',
  'likes',
  'gifts',
];

const RETIRED_DEFAULT_ACHIEVEMENT_IDS = new Set([
  'likes_50',
  'likes_150',
  'likes_200',
  'likes_250',
  'likes_300',
  'likes_350',
  'likes_400',
  'likes_450',
]);
const DEFAULT_FM_RADIO_STATION: FmRadioStation = {
  streamUrl: '',
  title: '',
  artist: '',
  updatedAt: null,
};

export function mergeAchievementsWithDefaults(
  savedAchievements: AchievementDef[],
): AchievementDef[] {
  const savedById = new Map(
    savedAchievements.map((achievement) => [achievement.id, achievement]),
  );
  const defaultIds = new Set(
    SEED_ACHIEVEMENTS.map((achievement) => achievement.id),
  );
  return [
    ...SEED_ACHIEVEMENTS.map((achievement) => {
      const saved = savedById.get(achievement.id);
      return {
        ...achievement,
        ...saved,
        category: achievement.category,
        description: achievement.description,
        target: achievement.target,
        metric: achievement.metric,
        goldBonus: achievement.goldBonus,
      };
    }),
    ...savedAchievements.filter(
      (achievement) =>
        !defaultIds.has(achievement.id) &&
        !RETIRED_DEFAULT_ACHIEVEMENT_IDS.has(achievement.id),
    ),
  ];
}

function getUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addUtcDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00.000Z`) + days * UTC_DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function getUtcWeekStart(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return getUtcDateKey(date);
}

function getUtcMonthStart(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

function getUtcMonthEnd(dateKey: string): string {
  const [year, month] = dateKey.split('-').map(Number);
  return getUtcDateKey(new Date(Date.UTC(year!, month!, 0)));
}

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

function roundRankedScore(score: number): number {
  return Math.round((score + Number.EPSILON) * 100) / 100;
}

function getStreakAtDate(user: UserRecord, dateKey: string): number {
  const checkins = new Set(
    (user.dailyCheckinDates ?? []).filter(
      (date) => isUtcDateKey(date) && date <= dateKey,
    ),
  );
  if (
    !checkins.has(dateKey) &&
    user.dailyCheckinDate &&
    (user.dailyCheckinDate === dateKey ||
      addUtcDays(user.dailyCheckinDate, 1) === dateKey) &&
    user.streakDays > 0
  ) {
    return user.streakDays;
  }
  let endDate = dateKey;
  if (!checkins.has(endDate)) {
    const previousDate = addUtcDays(endDate, -1);
    if (!checkins.has(previousDate)) return 0;
    endDate = previousDate;
  }

  let streak = 0;
  while (checkins.has(endDate)) {
    streak += 1;
    endDate = addUtcDays(endDate, -1);
  }
  return streak;
}

function getPeriodLongestStreak(
  user: UserRecord,
  startDate: string,
  endDate: string,
): number {
  return getLongestConsecutiveDays(
    (user.dailyCheckinDates ?? []).filter(
      (date) => date >= startDate && date <= endDate,
    ),
  );
}

const DEFAULT_PROFILE_PRIVACY: ProfilePrivacySettings = {
  showAge: true,
  showGender: true,
  showLocation: true,
  showFriends: true,
  showGifts: true,
  showLastSeen: true,
};

const STAFF_ROLES: ReadonlySet<Role> = new Set([
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);

function isStaffRole(role: Role | undefined): boolean {
  return role !== undefined && STAFF_ROLES.has(role);
}

function canViewerSeeLastSeen(
  target: UserRecord,
  privacy: ProfilePrivacySettings,
  viewerRole?: Role,
): boolean {
  if (!viewerRole || viewerRole === 'GUEST') return false;
  if (target.role === 'GUEST') return false;
  if (target.role === 'OWNER') {
    return privacy.showLastSeen;
  }
  if (isStaffRole(target.role)) {
    return privacy.showLastSeen || viewerRole === 'OWNER';
  }
  return true;
}

function getProfilePrivacy(user: UserRecord): ProfilePrivacySettings {
  return {
    ...DEFAULT_PROFILE_PRIVACY,
    ...user.profilePrivacy,
    showGifts:
      user.profilePrivacy?.showGifts ??
      user.preferences.showGiftsOnProfile ??
      DEFAULT_PROFILE_PRIVACY.showGifts,
  };
}

function isUtcDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

function getLongestConsecutiveDays(dateKeys: string[]): number {
  const sortedDates = [...new Set(dateKeys)].filter(isUtcDateKey).sort();
  let longest = 0;
  let current = 0;
  let previousTimestamp: number | undefined;

  for (const dateKey of sortedDates) {
    const timestamp = Date.parse(`${dateKey}T00:00:00.000Z`);
    current =
      previousTimestamp !== undefined &&
      timestamp - previousTimestamp === UTC_DAY_MS
        ? current + 1
        : 1;
    longest = Math.max(longest, current);
    previousTimestamp = timestamp;
  }

  return longest;
}

function getStreakLeaderboardMetrics(
  user: UserRecord,
  period: LeaderboardPeriod,
  referenceDate: Date,
): { longestStreak: number; currentStreak: number } {
  const today = getDateKeyInTimeZone(referenceDate, 'Asia/Kolkata');
  const yesterday = addUtcDays(today, -1);
  const checkinDates = new Set(
    (user.dailyCheckinDates ?? []).filter((date) => isUtcDateKey(date)),
  );
  if (user.dailyCheckinDate && isUtcDateKey(user.dailyCheckinDate)) {
    checkinDates.add(user.dailyCheckinDate);
  }
  let periodStart: string | undefined;

  if (period === 'weekly') {
    periodStart = getUtcWeekStart(today);
  } else if (period === 'monthly') {
    periodStart = getUtcMonthStart(today);
  }

  const periodDates =
    periodStart === undefined
      ? [...checkinDates].filter((date) => date <= today)
      : [...checkinDates].filter(
          (date) => date >= periodStart && date <= today,
        );

  let longestStreak = getLongestConsecutiveDays(periodDates);
  if (
    longestStreak === 0 &&
    user.dailyCheckinDate &&
    user.streakDays > 0 &&
    (!periodStart || user.dailyCheckinDate >= periodStart) &&
    user.dailyCheckinDate <= today
  ) {
    longestStreak = Math.max(0, user.streakDays);
  }

  return {
    longestStreak,
    currentStreak:
      user.dailyCheckinDate === today || user.dailyCheckinDate === yesterday
        ? Math.max(0, user.streakDays)
        : 0,
  };
}

function normalizeUser(user: UserRecord): UserRecord {
  const legacySoundEnabled = user.preferences.soundEnabled ?? true;
  const preferences: UserRecord['preferences'] = {
    ...{
      soundEnabled: true,
      mentionAlerts: true,
      autoPlayProfileBgm: false,
      compactChat: false,
      showGiftsOnProfile: true,
      privateChatEnabled: true,
      memberTextColors: true,
      friendRequestsEnabled: true,
      loginMethod: 'USERNAME_OR_EMAIL',
      loungeUsernameColor: '#182b43',
      loungeUsernameFont: 'default',
      loungeUsernameAppearance: 'normal',
      loungeUsernameGradientScale: 100,
      loungeUsernameGradientColorSpacing: 100,
      loungeMessageColor: '#182b43',
      loungeMessageFont: 'default',
      loungeMessageAppearance: 'normal',
      loungeMessageGradientScale: 100,
      loungeMessageGradientColorSpacing: 100,
    },
    ...user.preferences,
    loungeUsernameGradientScale: Math.max(
      50,
      Math.min(150, user.preferences.loungeUsernameGradientScale ?? 100),
    ),
    loungeUsernameGradientColorSpacing: Math.max(
      100,
      Math.min(250, user.preferences.loungeUsernameGradientColorSpacing ?? 100),
    ),
    loungeMessageGradientScale: Math.max(
      50,
      Math.min(150, user.preferences.loungeMessageGradientScale ?? 100),
    ),
    loungeMessageGradientColorSpacing: Math.max(
      100,
      Math.min(250, user.preferences.loungeMessageGradientColorSpacing ?? 100),
    ),
    chatSounds: user.preferences.chatSounds ?? legacySoundEnabled,
    privateSounds: user.preferences.privateSounds ?? legacySoundEnabled,
    notificationSounds:
      user.preferences.notificationSounds ?? legacySoundEnabled,
    usernameSounds:
      user.preferences.usernameSounds ??
      ((user.preferences.mentionAlerts ?? true) && legacySoundEnabled),
    callSounds: user.preferences.callSounds ?? legacySoundEnabled,
    mainLoungeReplySounds:
      user.preferences.mainLoungeReplySounds ?? legacySoundEnabled,
  };
  const normalized: UserRecord = {
    ...user,
    preferences,
    profilePrivacy: {
      ...DEFAULT_PROFILE_PRIVACY,
      ...user.profilePrivacy,
      showGifts:
        user.profilePrivacy?.showGifts ?? preferences.showGiftsOnProfile,
    },
    childSafety: {
      privateMessagesFromFriendsOnly: false,
      ...user.childSafety,
    },
    ignoredUserIds: user.ignoredUserIds ?? [],
    youtubePlaylist: user.youtubePlaylist ?? [],
    dailyCheckinDates: user.dailyCheckinDates ?? [],
    profileLikedByIds: user.profileLikedByIds ?? [],
    claimedAchievementIds: user.claimedAchievementIds ?? [],
    seenAchievementIds: user.seenAchievementIds ?? [],
    goldEarnedTotal: user.goldEarnedTotal ?? user.gold,
    goldMessageEarnedToday: user.goldMessageEarnedToday ?? 0,
    authVersion: user.authVersion ?? 0,
  };
  if (normalized.gender === 'WOMAN') {
    normalized.femaleVerificationStatus ??= 'unverified';
  } else {
    delete normalized.femaleVerificationStatus;
    delete normalized.femaleVerificationSubmittedAt;
    delete normalized.femaleVerificationReviewedAt;
    delete normalized.femaleVerificationReviewNote;
    delete normalized.femaleVerificationChallenge;
    delete normalized.femaleVerificationLastChallengeAt;
  }
  return normalized;
}

function normalizeYouTubeSearchQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

export function toPublicUser(
  user: UserRecord,
  viewerId?: string,
  viewerRole?: Role,
): PublicUserSummary {
  const isOwner = viewerId === user.id;
  const isMuted = isUserMuted(user);
  const isRestricted = isUserRestricted(user);
  const privacy = getProfilePrivacy(user);
  const ageRange = VALID_AGE_RANGES.has(user.ageRange ?? '')
    ? user.ageRange
    : undefined;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    status:
      user.status === 'banned'
        ? 'banned'
        : isRestricted
          ? 'restricted'
          : isMuted
            ? 'muted'
            : 'active',
    mutedUntil: isMuted ? user.mutedUntil : undefined,
    restrictedUntil: isRestricted ? user.restrictedUntil : undefined,
    kickedUntil: isUserKicked(user) ? user.kickedUntil : undefined,
    restrictionReason:
      isOwner && (isMuted || isRestricted || user.status === 'banned')
        ? user.restrictionReason
        : undefined,
    deletionRequestedAt: isOwner ? user.deletionRequestedAt : undefined,
    deletionScheduledAt: isOwner ? user.deletionScheduledAt : undefined,
    avatarUrl: user.avatarUrl,
    avatarCrop: user.avatarCrop,
    bio: user.bio,
    tagline: user.tagline,
    ageRange: isOwner || privacy.showAge ? ageRange : undefined,
    gender: isOwner || privacy.showGender ? user.gender : undefined,
    femaleVerificationStatus:
      user.gender === 'WOMAN' && (isOwner || privacy.showGender)
        ? (user.femaleVerificationStatus ?? 'unverified')
        : undefined,
    relationship: user.relationship,
    country: isOwner || privacy.showLocation ? user.country : undefined,
    language: isOwner || privacy.showLocation ? user.language : undefined,
    profilePrivacy: privacy,
    childSafety: isOwner ? user.childSafety : undefined,
    chatDisplay: getPublicChatDisplayPreferences(user.preferences),
    email: isOwner ? user.email : undefined,
    accentColor: user.accentColor,
    rewardTier: user.rewardTier,
    gold: user.gold,
    streakDays: user.streakDays,
    likesReceived: user.likesReceived,
    profileLikesReceived:
      user.profileLikesReceived ?? user.profileLikedByIds?.length ?? 0,
    gifsShared: user.gifsShared,
    validMessages: user.validMessages,
    experiencePoints: user.experiencePoints ?? user.validMessages,
    rankingPoints: user.rankingPoints,
    profileBackgroundUrl: user.profileBackgroundUrl,
    profileBackgroundType: user.profileBackgroundType,
    profileBackgroundTheme: user.profileBackgroundTheme,
    bgm: user.bgm,
    unlockedAchievements: user.unlockedAchievements,
    createdAt: user.createdAt,
    lastActiveAt: canViewerSeeLastSeen(user, privacy, viewerRole)
      ? user.lastActiveAt
      : '',
  };
}

export function makeConversationId(userA: string, userB: string): string {
  const [first, second] = [userA, userB].sort();
  return `pm_${first}_${second}`;
}

export function computeTierForPoints(
  points: number,
  tiers: TierAllowance[],
): RewardTier {
  const sorted = [...tiers].sort((a, b) => b.minPoints - a.minPoints);
  for (const t of sorted) {
    if (points >= t.minPoints) return t.tier;
  }
  return 'BRONZE';
}

export function createUserPersistenceUpdate(user: UserRecord): {
  filter: { _id: string };
  update: {
    $set: Omit<UserRecord, 'id'>;
    $unset?: Record<string, 1>;
  };
} {
  const { id, ...set } = user;
  const unset: Record<string, 1> = {};
  const unsetWhenMissingFields = [
    'mutedUntil',
    'restrictedUntil',
    'kickedUntil',
    'restrictionReason',
    'bgm',
    'avatarCrop',
  ] as const;

  delete set.deletionRequestedAt;
  delete set.deletionScheduledAt;

  for (const field of unsetWhenMissingFields) {
    if (user[field] === undefined) {
      delete set[field];
      unset[field] = 1;
    }
  }

  return {
    filter: { _id: id },
    update:
      Object.keys(unset).length > 0
        ? { $set: set, $unset: unset }
        : { $set: set },
  };
}

export interface LeaderboardRow {
  rank: number;
  user: PublicUserSummary;
  score: number;
  currentGold?: number;
  goldEarnedTotal?: number;
  currentStreak?: number;
}

export class DataStore {
  private mode: 'memory' | 'mongodb' = 'memory';
  private users = new Map<string, UserRecord>();
  private youtubeVideos = new Map<string, YouTubeVideoRecord>();
  private youtubeSearchCache = new Map<string, YouTubeSearchResult[]>();
  private mainLoungeYouTubePlaylist: YouTubePlaylistEntry[] = [];
  private usersByUsernameLower = new Map<string, UserRecord>();
  private userIdsByInitial = new Map<string, Set<string>>();
  private usersByEmailLower = new Map<string, UserRecord>();
  private femaleVoiceVerificationSubmissions = new Map<
    string,
    FemaleVoiceVerificationSubmission
  >();
  private staffApplicationSubmissions = new Map<
    string,
    StaffApplicationSubmission
  >();
  private cachedMentionUsers: Array<{ id: string; username: string }> = [];
  private mentionUsersDirty = true;
  private leaderboardCache = new Map<
    string,
    { expiresAt: number; rows: LeaderboardRow[] }
  >();
  private overallRankByUser = new Map<string, number>();
  private pendingPublicMessages: PublicMessage[] = [];
  private pendingPrivateMessages: Array<{
    message: PrivateMessageItem;
    conversation: PrivateConversationRecord;
    attempt: number;
  }> = [];
  private privateMessageFlushTimer: NodeJS.Timeout | null = null;
  private privateMessageFlushPromise: Promise<void> | null = null;
  private privateMessageDeliveryAcks = new Set<string>();
  private pendingUserIds = new Set<string>();
  private pendingRankedUpdates = new Map<
    string,
    {
      userId: string;
      date: string;
      validPublicMessagesInc: number;
      xpMessagesInc: number;
      giftValueReceivedInc: number;
      snapshot: Pick<
        RankedDailyActivityRecord,
        | 'likesReceivedTotal'
        | 'goldBalance'
        | 'validMessagesTotal'
        | 'experiencePointsTotal'
        | 'giftsReceivedTotal'
      >;
    }
  >();
  private writeFlushTimer: NodeJS.Timeout | null = null;
  private writeFlushPromise: Promise<void> | null = null;
  private guestSessions = new Map<
    string,
    { summary: PublicUserSummary; expiresAt: number }
  >();
  private conversations = new Map<string, PrivateConversationRecord>();
  private conversationIdsByUser = new Map<string, Set<string>>();
  private pmMessages = new Map<string, PrivateMessageItem[]>();
  private pmMessagesById = new Map<string, PrivateMessageItem>();
  private pmClientMessageIds = new Map<string, PrivateMessageItem>();
  private reports: ReportItem[] = [];
  private auditEvents: AuditEventItem[] = [];
  private underageDeviceBlocks: UnderageDeviceBlock[] = [];
  private mediaItems: MediaMetadataItem[] = [];
  private communityFeedPosts: CommunityFeedPost[] = [];
  private supportQueries = new Map<string, SupportQueryItem>();
  private userNotifications = new Map<
    string,
    Map<string, UserNotificationItem>
  >();
  private gifts: GiftRecord[] = [];
  private goldSpentByUser = new Map<string, number>();
  private giftsReceivedByUser = new Map<string, number>();
  private rankedDailyActivity = new Map<string, RankedDailyActivityRecord>();
  private rankedActivityByUser = new Map<string, RankedDailyActivityRecord[]>();
  private rankedPeriodSettlements = new Map<
    string,
    RankedPeriodSettlementRecord
  >();
  private rankedTrackingStartDate = '';
  private giftCatalog: GiftCatalogItem[] = structuredClone(
    BUILT_IN_GIFT_CATALOG,
  );
  private friendRequests = new Map<string, FriendRequestRecord>();
  private friendships = new Map<string, FriendshipRecord>();
  private rewardConfig: RewardConfigData = structuredClone(SEED_REWARD_CONFIG);
  private siteSettings: SiteSettingsData = structuredClone(SEED_SITE_SETTINGS);
  private fmRadioStation: FmRadioStation = { ...DEFAULT_FM_RADIO_STATION };
  private staffRoomSecret: { passwordHash: string; version: number } | null =
    null;
  private achievements: AchievementDef[] = structuredClone(SEED_ACHIEVEMENTS);
  private permissionMatrix: PermissionMatrixEntry[] = structuredClone(
    DEFAULT_PERMISSION_MATRIX,
  );

  async init(useMongo: boolean): Promise<void> {
    this.youtubeVideos.clear();
    this.youtubeSearchCache.clear();
    this.mainLoungeYouTubePlaylist = [];
    this.femaleVoiceVerificationSubmissions.clear();
    this.guestSessions.clear();
    this.mode =
      useMongo && mongoose.connection.readyState === 1 ? 'mongodb' : 'memory';

    if (this.mode === 'mongodb') {
      await this.seedMongoIfEmpty();
      await this.loadFromMongo();
    } else {
      this.seedMemory();
    }
    if (this.mode === 'mongodb') {
      await UserNotificationModel.deleteMany({ userId: /^guest_/ });
    }
    await this.cleanupExpiredGuestSessions();
    await this.removeLegacyPresetBgms();
    await this.refreshAchievementProgress();
    await this.initializeRankedActivity();
  }

  async resetProductionDataOnce(): Promise<boolean> {
    if (
      config.NODE_ENV !== 'production' ||
      config.STORAGE_MODE !== 'mongodb' ||
      mongoose.connection.readyState !== 1
    ) {
      throw new Error(
        'The production data reset requires a connected production MongoDB store',
      );
    }

    if (
      await ConfigSingletonModel.exists({ _id: PRODUCTION_DATA_RESET_MARKER })
    ) {
      return false;
    }

    const owners = await UserModel.find({
      username: 'zylos',
      role: 'OWNER',
    }).lean();
    if (owners.length !== 1) {
      throw new Error(
        'The production data reset requires exactly one existing zylos OWNER account',
      );
    }
    const owner = owners[0];
    if (!owner) {
      throw new Error('The production OWNER account could not be loaded');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const today = nowIso.slice(0, 10);
    const session = await mongoose.startSession();
    let resetApplied = false;
    try {
      await session.withTransaction(async () => {
        if (
          await ConfigSingletonModel.findById(PRODUCTION_DATA_RESET_MARKER)
            .session(session)
            .lean()
        ) {
          return;
        }

        const currentOwner = await UserModel.findOne({
          _id: owner._id,
          username: 'zylos',
          role: 'OWNER',
        })
          .session(session)
          .lean();
        if (!currentOwner) {
          throw new Error(
            'The production OWNER account changed before the reset could run',
          );
        }

        await UserModel.deleteMany({ _id: { $ne: owner._id } }, { session });
        await UserModel.updateOne(
          { _id: owner._id },
          {
            $set: {
              username: 'zylos',
              role: 'OWNER',
              status: 'active',
              avatarUrl: '',
              avatarSizeBytes: 0,
              bio: '',
              tagline: '',
              accentColor: '#a991ff',
              rewardTier: 'BRONZE',
              gold: 1_000_000,
              goldEarnedTotal: 0,
              goldEarnedToday: 0,
              goldMessageEarnedToday: 0,
              goldLastEarnedDate: today,
              dailyCheckinDates: [],
              gifsSharedToday: 0,
              gifsLastDate: today,
              streakDays: 0,
              likesReceived: 0,
              profileLikesReceived: 0,
              profileLikedByIds: [],
              gifsShared: 0,
              validMessages: 0,
              experiencePoints: 0,
              rankingPoints: 0,
              unlockedAchievements: [],
              claimedAchievementIds: [],
              seenAchievementIds: [],
              preferences: {},
              profilePrivacy: {},
              childSafety: { privateMessagesFromFriendsOnly: false },
              ignoredUserIds: [],
              lastActiveAt: nowIso,
              authVersion: (currentOwner.authVersion ?? 0) + 1,
            },
            $unset: {
              displayName: '',
              previousNonStaffRole: '',
              mutedUntil: '',
              restrictedUntil: '',
              kickedUntil: '',
              restrictionReason: '',
              deletionRequestedAt: '',
              deletionScheduledAt: '',
              relationship: '',
              country: '',
              language: '',
              ageRange: '',
              gender: '',
              dailyCheckinDate: '',
              profileBackgroundUrl: '',
              profileBackgroundType: '',
              profileBackgroundTheme: '',
              bgm: '',
            },
          },
          { session },
        );

        await PrivateConversationModel.deleteMany({}, { session });
        await PrivateMessageModel.deleteMany({}, { session });
        await PublicMessageModel.deleteMany({}, { session });
        await FriendRequestModel.deleteMany({}, { session });
        await FriendshipModel.deleteMany({}, { session });
        await CommunityFeedPostModel.deleteMany({}, { session });
        await SupportQueryModel.deleteMany({}, { session });
        await UserNotificationModel.deleteMany({}, { session });
        await MediaMetadataModel.deleteMany({}, { session });
        await ReportModel.deleteMany({}, { session });
        await AuditEventModel.deleteMany({}, { session });
        await GiftModel.deleteMany({}, { session });
        await RankedDailyActivityModel.deleteMany({}, { session });
        await RankedPeriodSettlementModel.deleteMany({}, { session });

        await ConfigSingletonModel.create(
          [
            {
              _id: PRODUCTION_DATA_RESET_MARKER,
              payload: { completedAt: nowIso },
            },
          ],
          { session },
        );
        resetApplied = true;
      });
    } finally {
      await session.endSession();
    }
    return resetApplied;
  }

  private async removeLegacyPresetBgms(): Promise<void> {
    const presetUsers = [...this.users.values()].filter((user) =>
      user.bgm?.url.startsWith('preset://'),
    );
    for (const user of presetUsers) {
      await this.updateUser(user.id, (current) => {
        delete current.bgm;
      });
    }

    const presetMedia =
      this.mode === 'mongodb'
        ? (
            await MediaMetadataModel.find({
              mediaType: 'bgm',
              status: 'active',
              url: /^preset:\/\//,
            })
              .select('_id ownerId')
              .lean()
          ).map((item) => ({
            id: String(item._id),
            ownerId: item.ownerId,
          }))
        : this.mediaItems.filter(
            (item) =>
              item.mediaType === 'bgm' &&
              item.status === 'active' &&
              item.url.startsWith('preset://'),
          );
    for (const item of presetMedia) {
      await this.removeMediaMetadata(item.id, item.ownerId);
    }
  }

  getStorageMode(): 'memory' | 'mongodb' {
    return this.mode;
  }

  getGameGoldContext(userId: string): {
    balance: number;
    earnedTotal: number;
  } | null {
    const user = this.users.get(userId);
    if (!user) return null;
    return {
      balance: user.gold,
      earnedTotal: this.getGoldEarnedTotal(user),
    };
  }

  async applyGameGoldBalance(
    userId: string,
    balance: number,
    earnedTotal: number,
  ): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    user.gold = balance;
    user.goldEarnedTotal = earnedTotal;
    await this.recordRankedActivity(user, {});
  }

  async listPublicMessagesForLoungeDate(
    loungeDate: string,
  ): Promise<PublicMessage[]> {
    if (this.mode !== 'mongodb') return [];
    const docs = await PublicMessageModel.find({
      loungeDate,
      $or: [
        { expiresAt: { $gt: new Date().toISOString() } },
        { expiresAt: { $exists: false } },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    return docs.reverse().map(
      (doc) =>
        ({
          ...doc,
          id: String(doc._id),
        }) as unknown as PublicMessage,
    );
  }

  async archivePublicMessage(message: PublicMessage): Promise<void> {
    if (this.mode !== 'mongodb') return;
    await PublicMessageModel.create({
      ...message,
      _id: message.id,
      loungeDate: getPublicLoungeDateKey(new Date(message.createdAt)),
    });
  }

  async expirePublicVideoAttachments(now = new Date()): Promise<void> {
    if (this.mode !== 'mongodb') return;
    const timestamp = now.toISOString();
    const legacyCutoff = new Date(
      now.getTime() - PUBLIC_VIDEO_RETENTION_MS,
    ).toISOString();
    await Promise.all([
      PublicMessageModel.collection.updateMany(
        { 'attachments.expiresAt': { $lte: timestamp } },
        {
          $pull: {
            attachments: { kind: 'video', expiresAt: { $lte: timestamp } },
          },
        } as never,
      ),
      PublicMessageModel.collection.updateMany(
        { 'replyTo.attachments.expiresAt': { $lte: timestamp } },
        {
          $pull: {
            'replyTo.attachments': {
              kind: 'video',
              expiresAt: { $lte: timestamp },
            },
          },
        } as never,
      ),
      PublicMessageModel.collection.updateMany(
        {
          createdAt: { $lte: legacyCutoff },
          attachments: {
            $elemMatch: { kind: 'video', expiresAt: { $exists: false } },
          },
        },
        {
          $pull: {
            attachments: { kind: 'video', expiresAt: { $exists: false } },
          },
        } as never,
      ),
      PublicMessageModel.collection.updateMany(
        {
          createdAt: { $lte: legacyCutoff },
          'replyTo.attachments': {
            $elemMatch: { kind: 'video', expiresAt: { $exists: false } },
          },
        },
        {
          $pull: {
            'replyTo.attachments': {
              kind: 'video',
              expiresAt: { $exists: false },
            },
          },
        } as never,
      ),
    ]);
  }

  async cleanupExpiredConversationMessages(
    now = new Date(),
  ): Promise<{ privateDeleted: number; publicDeleted: number }> {
    if (this.mode !== 'mongodb') return { privateDeleted: 0, publicDeleted: 0 };
    const timestamp = now.toISOString();
    const [read, maximum, lounge] = await Promise.all([
      PrivateMessageModel.deleteMany({
        readAt: { $exists: true, $ne: null },
        $or: [
          { expiresAt: { $lte: timestamp } },
          {
            expiresAt: { $exists: false },
            createdAt: {
              $lte: new Date(
                now.getTime() - config.CHAT_HISTORY_RETENTION_DAYS * UTC_DAY_MS,
              ).toISOString(),
            },
          },
        ],
      }),
      PrivateMessageModel.deleteMany({
        $or: [{ readAt: { $exists: false } }, { readAt: null }],
        $and: [
          {
            $or: [
              { maximumExpiresAt: { $lte: timestamp } },
              {
                maximumExpiresAt: { $exists: false },
                createdAt: {
                  $lte: new Date(
                    now.getTime() -
                      config.CHAT_UNREAD_MAX_RETENTION_DAYS * UTC_DAY_MS,
                  ).toISOString(),
                },
              },
            ],
          },
        ],
      }),
      PublicMessageModel.deleteMany({
        $or: [
          { expiresAt: { $lte: timestamp } },
          {
            expiresAt: { $exists: false },
            createdAt: {
              $lte: new Date(
                now.getTime() - config.CHAT_HISTORY_RETENTION_DAYS * UTC_DAY_MS,
              ).toISOString(),
            },
          },
        ],
      }),
    ]);
    return {
      privateDeleted: read.deletedCount + maximum.deletedCount,
      publicDeleted: lounge.deletedCount,
    };
  }

  async ensurePublicMessageSeeds(messages: PublicMessage[]): Promise<void> {
    if (this.mode !== 'mongodb' || messages.length === 0) return;
    await PublicMessageModel.bulkWrite(
      messages.map((message) => ({
        updateOne: {
          filter: { _id: message.id },
          update: {
            $setOnInsert: {
              ...message,
              _id: message.id,
              loungeDate: getPublicLoungeDateKey(new Date(message.createdAt)),
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  async deleteArchivedPublicMessage(messageId: string): Promise<void> {
    if (this.mode !== 'mongodb') return;
    await PublicMessageModel.deleteOne({ _id: messageId });
  }

  private seedMemory(): void {
    const seedUsers = createSeedUsers();
    this.femaleVoiceVerificationSubmissions.clear();
    this.users = new Map(
      seedUsers.map((user) => [user.id, normalizeUser(user)]),
    );
    this.rebuildUserIndexes();
    this.invalidateLeaderboardCache();
    this.guestSessions.clear();
    this.friendRequests = new Map();
    this.friendships = new Map();
    const { conversations, messages } = createSeedPrivateData();
    this.conversations = new Map(conversations.map((c) => [c.id, c]));
    this.rebuildConversationIndex();
    this.pmMessages = new Map();
    this.pmClientMessageIds = new Map();
    for (const msg of messages) {
      const list = this.pmMessages.get(msg.conversationId) ?? [];
      list.push(msg);
      this.pmMessages.set(msg.conversationId, list);
    }
    this.reports = createSeedReports();
    this.auditEvents = createSeedAuditEvents();
    this.underageDeviceBlocks = [];
    this.mediaItems = createSeedMediaMetadata(seedUsers);
    this.communityFeedPosts = [];
    this.supportQueries.clear();
    this.userNotifications.clear();
    this.staffApplicationSubmissions.clear();
    this.gifts = [];
    this.goldSpentByUser = new Map();
    this.giftsReceivedByUser = new Map();
    this.rankedDailyActivity = new Map();
    this.rankedActivityByUser = new Map();
    this.rankedPeriodSettlements = new Map();
    this.rankedTrackingStartDate = getUtcDateKey(new Date());
    this.giftCatalog = structuredClone(BUILT_IN_GIFT_CATALOG);
    this.rewardConfig = structuredClone(SEED_REWARD_CONFIG);
    this.siteSettings = structuredClone(SEED_SITE_SETTINGS);
    this.fmRadioStation = { ...DEFAULT_FM_RADIO_STATION };
    this.staffRoomSecret = null;
    this.achievements = structuredClone(SEED_ACHIEVEMENTS);
    this.permissionMatrix = structuredClone(DEFAULT_PERMISSION_MATRIX);
  }

  private async seedMongoIfEmpty(): Promise<void> {
    const schemaDoc =
      await ConfigSingletonModel.findById('schemaVersion').lean();
    const currentSchemaVersion =
      typeof schemaDoc?.payload === 'number' ? schemaDoc.payload : 0;

    if (currentSchemaVersion < DATASTORE_SCHEMA_VERSION) {
      await Promise.all([
        UserModel.collection.updateMany(
          { displayName: { $exists: true } },
          { $unset: { displayName: '' } },
        ),
        PublicMessageModel.collection.updateMany(
          {
            $or: [
              { senderDisplayName: { $exists: true } },
              { 'mentions.displayName': { $exists: true } },
              { 'replyTo.senderDisplayName': { $exists: true } },
            ],
          },
          {
            $unset: {
              senderDisplayName: '',
              'mentions.displayName': '',
              'replyTo.senderDisplayName': '',
            },
          },
        ),
        GiftModel.collection.updateMany(
          { senderDisplayName: { $exists: true } },
          { $unset: { senderDisplayName: '' } },
        ),
        CommunityFeedPostModel.collection.updateMany(
          {
            $or: [
              { authorDisplayName: { $exists: true } },
              { 'reactions.displayName': { $exists: true } },
              { 'comments.displayName': { $exists: true } },
            ],
          },
          {
            $unset: {
              authorDisplayName: '',
              'reactions.displayName': '',
              'comments.displayName': '',
            },
          },
        ),
        ReportModel.collection.updateMany(
          {
            $or: [
              { 'reporterProfile.displayName': { $exists: true } },
              { 'targetProfile.displayName': { $exists: true } },
            ],
          },
          {
            $unset: {
              'reporterProfile.displayName': '',
              'targetProfile.displayName': '',
            },
          },
        ),
        UserModel.collection.updateMany(
          { role: { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { role: 'YAZHI_SHARKS' } },
        ),
        PublicMessageModel.collection.updateMany(
          { senderRole: { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { senderRole: 'YAZHI_SHARKS' } },
        ),
        CommunityFeedPostModel.collection.updateMany(
          { authorRole: { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { authorRole: 'YAZHI_SHARKS' } },
        ),
        ReportModel.collection.updateMany(
          { 'reporterProfile.role': { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { 'reporterProfile.role': 'YAZHI_SHARKS' } },
        ),
        ReportModel.collection.updateMany(
          { 'targetProfile.role': { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { 'targetProfile.role': 'YAZHI_SHARKS' } },
        ),
        ReportModel.collection.updateMany(
          { targetRole: { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { targetRole: 'YAZHI_SHARKS' } },
        ),
        AuditEventModel.collection.updateMany(
          { actorRole: { $in: ['YAZHI_KINGS', 'YAZHI_WOLFS'] } },
          { $set: { actorRole: 'YAZHI_SHARKS' } },
        ),
      ]);
      await this.persistSingleton('schemaVersion', DATASTORE_SCHEMA_VERSION);
    }

    const userCount = await UserModel.countDocuments();
    if (userCount === 0) {
      if (config.NODE_ENV === 'production') {
        throw new Error(
          'Refusing to seed demo accounts in production; restore or create the OWNER account first',
        );
      }
      const seedUsers = createSeedUsers();
      await UserModel.insertMany(seedUsers.map((u) => ({ ...u, _id: u.id })));
      const { conversations, messages } = createSeedPrivateData();
      await PrivateConversationModel.insertMany(
        conversations.map((c) => ({ ...c, _id: c.id })),
      );
      await PrivateMessageModel.insertMany(
        messages.map((m) => ({ ...m, _id: m.id })),
      );
      await ReportModel.insertMany(
        createSeedReports().map((r) => ({ ...r, _id: r.id })),
      );
      await AuditEventModel.insertMany(
        createSeedAuditEvents().map((a) => ({ ...a, _id: a.id })),
      );
      await MediaMetadataModel.insertMany(
        createSeedMediaMetadata(seedUsers).map((m) => ({ ...m, _id: m.id })),
      );
    } else if (config.NODE_ENV !== 'production') {
      // Ensure default owner account (zylos@gmail.com) and seed emails exist when upgrading an existing DB
      const seedUsers = createSeedUsers();
      const zylosSeed = seedUsers.find((u) => u.id === 'usr_owner')!;
      const existingOwner = await UserModel.findById('usr_owner').lean();
      if (
        !existingOwner ||
        existingOwner.username === 'yazhi' ||
        !existingOwner.email
      ) {
        const { id, ...rest } = zylosSeed;
        await UserModel.updateOne(
          { _id: id },
          { $set: rest },
          { upsert: true },
        );
      }
      for (const seed of seedUsers) {
        if (seed.id === 'usr_owner') continue;
        if (
          seed.id.startsWith('usr_avatar_test_') ||
          seed.id === 'usr_seed_patrol' ||
          seed.id === 'usr_rj_test' ||
          seed.id === 'usr_dj_test' ||
          seed.id === 'guest_seed_lounge'
        ) {
          if (!(await UserModel.exists({ _id: seed.id }))) {
            await UserModel.updateOne(
              { _id: seed.id },
              { $setOnInsert: { ...seed, _id: seed.id } },
              { upsert: true },
            );
          } else {
            await UserModel.updateOne(
              { _id: seed.id, role: 'REGISTERED' },
              { $set: { role: seed.role } },
            );
            await UserModel.updateOne(
              { _id: seed.id, email: { $exists: false } },
              { $set: { email: seed.email } },
            );
          }
          continue;
        }
        await UserModel.updateOne(
          { _id: seed.id, email: { $exists: false } },
          { $set: { email: seed.email } },
        );
      }
    }

    const singletonDefaults: Array<[string, unknown]> = [
      ['rewardConfig', SEED_REWARD_CONFIG],
      ['siteSettings', SEED_SITE_SETTINGS],
      ['fmRadioStation', DEFAULT_FM_RADIO_STATION],
      ['achievements', SEED_ACHIEVEMENTS],
      ['permissionMatrix', DEFAULT_PERMISSION_MATRIX],
      ['giftCatalog', BUILT_IN_GIFT_CATALOG],
      ['rankedTrackingStartDate', getUtcDateKey(new Date())],
    ];
    const existingSingletons = await ConfigSingletonModel.find({
      _id: { $in: singletonDefaults.map(([id]) => id) },
    })
      .select('_id')
      .lean();
    const existingSingletonIds = new Set(
      existingSingletons.map((doc) => String(doc._id)),
    );
    const missingSingletons = singletonDefaults.filter(
      ([id]) => !existingSingletonIds.has(id),
    );
    if (missingSingletons.length > 0) {
      await ConfigSingletonModel.insertMany(
        missingSingletons.map(([id, payload]) => ({ _id: id, payload })),
        { ordered: false },
      );
    }
  }

  private async loadFromMongo(): Promise<void> {
    const [
      goldSpendDocs,
      giftRecipientDocs,
      docs,
      requestDocs,
      friendshipDocs,
      feedPostDocs,
      auditDocs,
      giftDocs,
      rankedDailyDocs,
      settlementDocs,
      singletonDocs,
    ] = await Promise.all([
      GiftModel.aggregate<{ _id: string; totalSpent: number }>([
        { $group: { _id: '$senderId', totalSpent: { $sum: '$price' } } },
      ]),
      GiftModel.aggregate<{ _id: string; totalReceived: number }>([
        { $group: { _id: '$recipientId', totalReceived: { $sum: 1 } } },
      ]),
      UserModel.find().lean(),
      FriendRequestModel.find().lean(),
      FriendshipModel.find().lean(),
      CommunityFeedPostModel.find().sort({ createdAt: -1 }).limit(500).lean(),
      AuditEventModel.find().sort({ createdAt: -1 }).limit(250).lean(),
      GiftModel.find().sort({ createdAt: -1 }).limit(5000).lean(),
      RankedDailyActivityModel.find().lean(),
      RankedPeriodSettlementModel.find().lean(),
      ConfigSingletonModel.find().lean(),
    ]);
    const femaleVerificationDocs =
      await FemaleVoiceVerificationSubmissionModel.find().lean();
    this.femaleVoiceVerificationSubmissions = new Map(
      femaleVerificationDocs.map((doc) => {
        const submission = {
          ...doc,
          id: String(doc._id),
        } as unknown as FemaleVoiceVerificationSubmission;
        return [submission.id, submission];
      }),
    );
    const staffApplicationDocs =
      await StaffApplicationSubmissionModel.find().lean();
    this.staffApplicationSubmissions = new Map(
      staffApplicationDocs.map((doc) => {
        const submission = {
          ...doc,
          id: String(doc._id),
        } as unknown as StaffApplicationSubmission;
        return [submission.id, submission];
      }),
    );

    this.goldSpentByUser = new Map(
      goldSpendDocs.map((doc) => [String(doc._id), doc.totalSpent]),
    );
    this.giftsReceivedByUser = new Map(
      giftRecipientDocs.map((doc) => [String(doc._id), doc.totalReceived]),
    );

    this.users = new Map(
      docs.map((doc) => {
        const record = normalizeUser({
          ...doc,
          id: String(doc._id),
          experiencePoints: doc.experiencePoints ?? doc.validMessages ?? 0,
          goldEarnedTotal:
            doc.goldEarnedTotal ??
            (doc.gold ?? 0) + (this.goldSpentByUser.get(String(doc._id)) ?? 0),
        } as unknown as UserRecord);
        return [record.id, record];
      }),
    );
    this.rebuildUserIndexes();
    this.invalidateLeaderboardCache();

    const missingGoldTotalOps = docs
      .filter((doc) => doc.goldEarnedTotal == null)
      .map((doc) => {
        const user = this.users.get(String(doc._id));
        if (!user) return null;
        return {
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: { goldEarnedTotal: this.getGoldEarnedTotal(user) },
            },
          },
        };
      })
      .filter((op): op is NonNullable<typeof op> => Boolean(op));
    if (missingGoldTotalOps.length > 0) {
      await UserModel.bulkWrite(missingGoldTotalOps, { ordered: false });
    }

    this.friendRequests = new Map(
      requestDocs.map((doc) => {
        const request = {
          ...doc,
          id: String(doc._id),
        } as unknown as FriendRequestRecord;
        return [request.id, request];
      }),
    );
    this.friendships = new Map(
      friendshipDocs.map((doc) => {
        const friendship = {
          ...doc,
          id: String(doc._id),
        } as unknown as FriendshipRecord;
        return [friendship.id, friendship];
      }),
    );

    this.conversations.clear();
    this.conversationIdsByUser.clear();

    // Mongo-backed PM history is queried per conversation. Loading every PM
    // into this process makes startup time and memory grow with account age.
    this.pmMessages = new Map();
    this.pmClientMessageIds = new Map();

    this.communityFeedPosts = feedPostDocs.map(
      (doc) =>
        ({
          ...doc,
          id: String(doc._id),
          images: doc.images ?? [],
          allowComments: doc.allowComments ?? true,
          showReactionDetails: doc.showReactionDetails ?? true,
          isOfficial: doc.isOfficial ?? false,
          reactions: doc.reactions ?? [],
          comments: doc.comments ?? [],
        }) as unknown as CommunityFeedPost,
    );

    // Support queries are fetched in bounded pages by the inbox and sender
    // views. Keeping the full ticket history here makes startup memory grow
    // with the lifetime of the service.
    this.supportQueries.clear();

    // Reports are fetched from MongoDB in bounded pages by moderation views.
    this.reports = [];

    this.auditEvents = auditDocs.map(
      (d) => ({ ...d, id: String(d._id) }) as unknown as AuditEventItem,
    );

    // Media metadata is queried by id, owner, or paginated pool view.
    this.mediaItems = [];

    this.gifts = giftDocs.map(
      (doc) => ({ ...doc, id: String(doc._id) }) as unknown as GiftRecord,
    );
    this.rankedDailyActivity = new Map(
      rankedDailyDocs.map((doc) => {
        const record = {
          ...doc,
          id: String(doc._id),
          userId: String(doc.userId),
        } as unknown as RankedDailyActivityRecord;
        return [record.id, record];
      }),
    );
    this.rankedActivityByUser = new Map();
    for (const activity of this.rankedDailyActivity.values()) {
      const activities = this.rankedActivityByUser.get(activity.userId) ?? [];
      activities.push(activity);
      this.rankedActivityByUser.set(activity.userId, activities);
    }
    for (const activities of this.rankedActivityByUser.values()) {
      activities.sort((a, b) => a.date.localeCompare(b.date));
    }
    this.rankedPeriodSettlements = new Map(
      settlementDocs.map((doc) => {
        const record = {
          ...doc,
          id: String(doc._id),
        } as unknown as RankedPeriodSettlementRecord;
        return [record.id, record];
      }),
    );

    const singletonsById = new Map(
      singletonDocs.map((doc) => [String(doc._id), doc.payload]),
    );
    const singletonWrites: Array<Promise<void>> = [];

    const mainLoungeYouTubePlaylist = singletonsById.get(
      'mainLoungeYouTubePlaylist',
    );
    this.mainLoungeYouTubePlaylist = Array.isArray(mainLoungeYouTubePlaylist)
      ? (mainLoungeYouTubePlaylist as YouTubePlaylistEntry[])
      : [];

    const rcPayload = singletonsById.get('rewardConfig');
    if (rcPayload) this.rewardConfig = rcPayload as RewardConfigData;
    const ssPayload = singletonsById.get('siteSettings') as
      Partial<SiteSettingsData> | undefined;
    if (ssPayload) {
      this.siteSettings = {
        ...SEED_SITE_SETTINGS,
        ...ssPayload,
        staffApplicationVacancies: {
          ...SEED_SITE_SETTINGS.staffApplicationVacancies,
          ...ssPayload.staffApplicationVacancies,
        },
      };
    }
    const fmPayload = singletonsById.get('fmRadioStation');
    if (fmPayload) this.fmRadioStation = fmPayload as FmRadioStation;

    const staffRoomSecretPayload = singletonsById.get('staffRoomSecret');
    if (
      staffRoomSecretPayload &&
      typeof staffRoomSecretPayload === 'object' &&
      'passwordHash' in staffRoomSecretPayload &&
      typeof staffRoomSecretPayload.passwordHash === 'string' &&
      'version' in staffRoomSecretPayload &&
      typeof staffRoomSecretPayload.version === 'number'
    ) {
      this.staffRoomSecret = {
        passwordHash: staffRoomSecretPayload.passwordHash,
        version: staffRoomSecretPayload.version,
      };
    } else {
      this.staffRoomSecret = null;
    }
    const underageBlocksPayload = singletonsById.get('underageDeviceBlocks');
    if (Array.isArray(underageBlocksPayload)) {
      this.underageDeviceBlocks =
        underageBlocksPayload as UnderageDeviceBlock[];
    }
    const achPayload = singletonsById.get('achievements');
    if (achPayload) {
      const savedAchievements = achPayload as AchievementDef[];
      const savedIds = new Set(
        savedAchievements.map((achievement) => achievement.id),
      );
      this.achievements = mergeAchievementsWithDefaults(savedAchievements);
      if (
        SEED_ACHIEVEMENTS.some((achievement) => {
          const saved = savedAchievements.find(
            (item) => item.id === achievement.id,
          );
          return (
            !savedIds.has(achievement.id) ||
            saved?.category !== achievement.category ||
            saved.description !== achievement.description ||
            saved.target !== achievement.target ||
            saved.metric !== achievement.metric ||
            saved.goldBonus !== achievement.goldBonus
          );
        }) ||
        savedAchievements.some((achievement) =>
          RETIRED_DEFAULT_ACHIEVEMENT_IDS.has(achievement.id),
        )
      ) {
        singletonWrites.push(
          this.persistSingleton('achievements', this.achievements),
        );
      }
    }
    const pmPayload = singletonsById.get('permissionMatrix');
    if (pmPayload) {
      const savedPermissionMatrix = pmPayload as PermissionMatrixEntry[];
      this.permissionMatrix = mergePermissionMatrixWithDefaults(
        savedPermissionMatrix,
      );
      if (
        JSON.stringify(savedPermissionMatrix) !==
        JSON.stringify(this.permissionMatrix)
      ) {
        singletonWrites.push(
          this.persistSingleton('permissionMatrix', this.permissionMatrix),
        );
      }
    }
    const giftCatalogPayload = singletonsById.get('giftCatalog');
    if (giftCatalogPayload) {
      const savedCatalog = giftCatalogPayload as GiftCatalogItem[];
      const savedById = new Map(savedCatalog.map((item) => [item.id, item]));
      const builtInIds = new Set(BUILT_IN_GIFT_CATALOG.map((item) => item.id));
      const mergedCatalog = [
        ...BUILT_IN_GIFT_CATALOG,
        ...savedCatalog.filter((item) => !builtInIds.has(item.id)),
      ];
      const builtInsChanged = BUILT_IN_GIFT_CATALOG.some((item) => {
        const saved = savedById.get(item.id);
        return (
          !saved ||
          saved.name !== item.name ||
          saved.emoji !== item.emoji ||
          saved.description !== item.description ||
          saved.tier !== item.tier ||
          saved.price !== item.price ||
          saved.isCustom !== item.isCustom ||
          saved.active !== item.active
        );
      });
      this.giftCatalog = mergedCatalog;
      if (builtInsChanged || mergedCatalog.length !== savedCatalog.length) {
        singletonWrites.push(
          this.persistSingleton('giftCatalog', mergedCatalog),
        );
      }
    }
    const trackingStartPayload = singletonsById.get('rankedTrackingStartDate');
    this.rankedTrackingStartDate =
      typeof trackingStartPayload === 'string' &&
      isUtcDateKey(trackingStartPayload)
        ? trackingStartPayload
        : getUtcDateKey(new Date());

    if (singletonWrites.length > 0) {
      await Promise.all(singletonWrites);
    }
  }

  private async refreshAchievementProgress(): Promise<void> {
    const updatedUsers: UserRecord[] = [];
    for (const user of this.users.values()) {
      const originalUnlocked = user.unlockedAchievements;
      let updated = false;
      user.unlockedAchievements = originalUnlocked.filter(
        (id) => !RETIRED_DEFAULT_ACHIEVEMENT_IDS.has(id),
      );
      if (user.unlockedAchievements.length !== originalUnlocked.length) {
        updated = true;
      }
      if (user.profileLikesReceived == null) {
        const profileLikeCount = user.profileLikedByIds?.length ?? 0;
        user.profileLikesReceived = profileLikeCount;
        user.likesReceived = Math.max(0, user.likesReceived - profileLikeCount);
        updated = true;
      }
      const unlockedCount = user.unlockedAchievements.length;
      this.evaluateAchievements(user);
      if (updated || user.unlockedAchievements.length !== unlockedCount) {
        updatedUsers.push(user);
      }
    }
    if (updatedUsers.length > 0 && this.mode === 'mongodb') {
      await UserModel.bulkWrite(
        updatedUsers.map((user) => {
          const { filter, update } = createUserPersistenceUpdate(user);
          return { updateOne: { filter, update, upsert: true } };
        }),
        { ordered: false },
      );
    }
  }

  private async initializeRankedActivity(): Promise<void> {
    const today = getUtcDateKey(new Date());
    if (!this.rankedTrackingStartDate) {
      this.rankedTrackingStartDate = today;
      await this.persistSingleton('rankedTrackingStartDate', today);
    }

    const bulkOps: Array<{
      updateOne: {
        filter: { _id: string };
        update: Record<string, unknown>;
        upsert: true;
      };
    }> = [];

    for (const user of this.users.values()) {
      const id = this.rankedDailyActivityId(user.id, today);
      let activity = this.rankedDailyActivity.get(id);
      const isNew = !activity;
      if (!activity) {
        activity = {
          id,
          userId: user.id,
          date: today,
          validPublicMessages: 0,
          xpMessages: 0,
          giftValueReceived: 0,
          giftsReceivedTotal: this.giftsReceivedByUser.get(user.id) ?? 0,
          likesReceivedTotal: user.likesReceived,
          goldBalance: user.gold,
          validMessagesTotal: user.validMessages,
          experiencePointsTotal: user.experiencePoints ?? user.validMessages,
        };
        this.rankedDailyActivity.set(id, activity);
        const activities = this.rankedActivityByUser.get(user.id) ?? [];
        let insertionIndex = activities.length;
        for (let index = 0; index < activities.length; index += 1) {
          if (activities[index]!.date > activity.date) {
            insertionIndex = index;
            break;
          }
        }
        activities.splice(insertionIndex, 0, activity);
        this.rankedActivityByUser.set(user.id, activities);
      } else {
        activity.giftsReceivedTotal =
          this.giftsReceivedByUser.get(user.id) ?? activity.giftsReceivedTotal;
        activity.likesReceivedTotal = user.likesReceived;
        activity.goldBalance = user.gold;
        activity.validMessagesTotal = user.validMessages;
        activity.experiencePointsTotal =
          user.experiencePoints ?? user.validMessages;
      }

      if (this.mode === 'mongodb' && isNew) {
        bulkOps.push({
          updateOne: {
            filter: { _id: id },
            update: {
              $setOnInsert: {
                userId: user.id,
                date: today,
                validPublicMessages: 0,
                xpMessages: 0,
                giftValueReceived: 0,
                giftsReceivedTotal: activity.giftsReceivedTotal,
                likesReceivedTotal: activity.likesReceivedTotal,
                goldBalance: activity.goldBalance,
                validMessagesTotal: activity.validMessagesTotal,
                experiencePointsTotal: activity.experiencePointsTotal,
              },
            },
            upsert: true,
          },
        });
      }
    }

    if (this.mode === 'mongodb' && bulkOps.length > 0) {
      await RankedDailyActivityModel.bulkWrite(bulkOps, { ordered: false });
    }
  }

  private rankedDailyActivityId(userId: string, date: string): string {
    return `${userId}:${date}`;
  }

  private async recordRankedActivity(
    user: UserRecord,
    additions: {
      validPublicMessages?: number;
      xpMessages?: number;
      giftValueReceived?: number;
      giftsReceivedTotal?: number;
    },
    date = getUtcDateKey(new Date()),
  ): Promise<void> {
    const id = this.rankedDailyActivityId(user.id, date);
    let activity = this.rankedDailyActivity.get(id);
    if (!activity) {
      activity = {
        id,
        userId: user.id,
        date,
        validPublicMessages: 0,
        xpMessages: 0,
        giftValueReceived: 0,
        giftsReceivedTotal:
          this.giftsReceivedByUser.get(user.id) ??
          additions.giftsReceivedTotal ??
          0,
        likesReceivedTotal: user.likesReceived,
        goldBalance: user.gold,
        validMessagesTotal: user.validMessages,
        experiencePointsTotal: user.experiencePoints ?? user.validMessages,
      };
      this.rankedDailyActivity.set(id, activity);
      const activities = this.rankedActivityByUser.get(user.id) ?? [];
      let insertionIndex = activities.length;
      for (let index = 0; index < activities.length; index += 1) {
        if (activities[index]!.date > activity.date) {
          insertionIndex = index;
          break;
        }
      }
      if (insertionIndex < 0) activities.push(activity);
      else activities.splice(insertionIndex, 0, activity);
      this.rankedActivityByUser.set(user.id, activities);
    }

    const validPublicMessages = Math.max(0, additions.validPublicMessages ?? 0);
    const xpMessages = Math.max(0, additions.xpMessages ?? 0);
    const giftValueReceived = Math.max(0, additions.giftValueReceived ?? 0);
    activity.validPublicMessages += validPublicMessages;
    activity.xpMessages += xpMessages;
    activity.giftValueReceived += giftValueReceived;
    if (additions.giftsReceivedTotal !== undefined) {
      activity.giftsReceivedTotal = additions.giftsReceivedTotal;
    } else {
      activity.giftsReceivedTotal =
        this.giftsReceivedByUser.get(user.id) ?? activity.giftsReceivedTotal;
    }
    activity.likesReceivedTotal = user.likesReceived;
    activity.goldBalance = user.gold;
    activity.validMessagesTotal = user.validMessages;
    activity.experiencePointsTotal =
      user.experiencePoints ?? user.validMessages;

    if (this.mode === 'mongodb') {
      await RankedDailyActivityModel.updateOne(
        { _id: id },
        {
          $inc: {
            validPublicMessages,
            xpMessages,
            giftValueReceived,
          },
          $set: {
            likesReceivedTotal: activity.likesReceivedTotal,
            goldBalance: activity.goldBalance,
            validMessagesTotal: activity.validMessagesTotal,
            experiencePointsTotal: activity.experiencePointsTotal,
            giftsReceivedTotal: activity.giftsReceivedTotal,
          },
          $setOnInsert: {
            userId: user.id,
            date,
          },
        },
        { upsert: true },
      );
    }
    this.invalidateLeaderboardCache();
  }

  private rebuildUserIndexes(): void {
    this.usersByUsernameLower.clear();
    this.usersByEmailLower.clear();
    this.userIdsByInitial.clear();
    const mentions: Array<{ id: string; username: string }> = [];
    for (const user of this.users.values()) {
      this.usersByUsernameLower.set(user.username.toLowerCase(), user);
      const initial = user.username.toLowerCase()[0] ?? '';
      const ids = this.userIdsByInitial.get(initial) ?? new Set<string>();
      ids.add(user.id);
      this.userIdsByInitial.set(initial, ids);
      if (user.email) {
        this.usersByEmailLower.set(user.email.toLowerCase(), user);
      }
      mentions.push({ id: user.id, username: user.username });
    }
    this.cachedMentionUsers = mentions;
    this.mentionUsersDirty = false;
  }

  private rebuildConversationIndex(): void {
    this.conversationIdsByUser = new Map();
    for (const conversation of this.conversations.values()) {
      for (const userId of conversation.participants) {
        const ids = this.conversationIdsByUser.get(userId) ?? new Set<string>();
        ids.add(conversation.id);
        this.conversationIdsByUser.set(userId, ids);
      }
    }
  }

  private rememberConversation(conversation: PrivateConversationRecord): void {
    this.conversations.delete(conversation.id);
    this.conversations.set(conversation.id, conversation);
    this.indexConversation(conversation);
    while (this.conversations.size > 500) {
      const oldestId = this.conversations.keys().next().value;
      if (!oldestId) break;
      const oldest = this.conversations.get(oldestId);
      this.conversations.delete(oldestId);
      if (oldest) this.unindexConversation(oldest);
    }
  }

  async getConversationOnDemand(
    conversationId: string,
  ): Promise<PrivateConversationRecord | undefined> {
    const cached = this.conversations.get(conversationId);
    if (cached) {
      this.conversations.delete(conversationId);
      this.conversations.set(conversationId, cached);
      return cached;
    }
    if (this.mode !== 'mongodb') return undefined;
    const doc = await PrivateConversationModel.findById(conversationId).lean();
    if (!doc) return undefined;
    const conversation = {
      ...doc,
      id: String(doc._id),
      unreadCounts: doc.unreadCounts ?? {},
      clearedBefore: doc.clearedBefore ?? {},
    } as unknown as PrivateConversationRecord;
    this.rememberConversation(conversation);
    return conversation;
  }

  getConversationForParticipants(
    userA: string,
    userB: string,
  ): Promise<PrivateConversationRecord | undefined> {
    return this.getConversationOnDemand(makeConversationId(userA, userB));
  }

  private indexConversation(conversation: PrivateConversationRecord): void {
    for (const userId of conversation.participants) {
      const ids = this.conversationIdsByUser.get(userId) ?? new Set<string>();
      ids.add(conversation.id);
      this.conversationIdsByUser.set(userId, ids);
    }
  }

  private unindexConversation(conversation: PrivateConversationRecord): void {
    for (const userId of conversation.participants) {
      const ids = this.conversationIdsByUser.get(userId);
      ids?.delete(conversation.id);
      if (ids?.size === 0) this.conversationIdsByUser.delete(userId);
    }
  }

  private indexUser(user: UserRecord): void {
    this.usersByUsernameLower.set(user.username.toLowerCase(), user);
    const initial = user.username.toLowerCase()[0] ?? '';
    const ids = this.userIdsByInitial.get(initial) ?? new Set<string>();
    ids.add(user.id);
    this.userIdsByInitial.set(initial, ids);
    if (user.email) {
      this.usersByEmailLower.set(user.email.toLowerCase(), user);
    }
    this.mentionUsersDirty = true;
  }

  private invalidateLeaderboardCache(): void {
    this.leaderboardCache.clear();
    this.overallRankByUser.clear();
  }

  private scheduleWriteFlush(): void {
    if (this.mode !== 'mongodb') return;
    if (
      this.pendingPublicMessages.length >= WRITE_BEHIND_MAX_BATCH ||
      this.pendingUserIds.size >= WRITE_BEHIND_MAX_BATCH
    ) {
      if (this.writeFlushTimer) {
        clearTimeout(this.writeFlushTimer);
        this.writeFlushTimer = null;
      }
      void this.flushPendingWrites();
      return;
    }
    if (this.writeFlushTimer) return;
    this.writeFlushTimer = setTimeout(() => {
      this.writeFlushTimer = null;
      void this.flushPendingWrites();
    }, WRITE_BEHIND_FLUSH_MS);
    this.writeFlushTimer.unref?.();
  }

  async flushPendingWrites(): Promise<void> {
    while (this.mode === 'mongodb' && this.pendingPrivateMessages.length > 0) {
      if (this.privateMessageFlushTimer) {
        clearTimeout(this.privateMessageFlushTimer);
        this.privateMessageFlushTimer = null;
      }
      await this.flushPrivateMessagePersistence();
    }
    if (this.writeFlushTimer) {
      clearTimeout(this.writeFlushTimer);
      this.writeFlushTimer = null;
    }
    if (this.writeFlushPromise) {
      await this.writeFlushPromise;
    }
    if (
      this.mode !== 'mongodb' ||
      (this.pendingPublicMessages.length === 0 &&
        this.pendingUserIds.size === 0 &&
        this.pendingRankedUpdates.size === 0)
    ) {
      return;
    }

    const runFlush = async () => {
      const messagesBatch = this.pendingPublicMessages.splice(0);
      const userIdsBatch = Array.from(this.pendingUserIds);
      this.pendingUserIds.clear();
      const rankedBatch = Array.from(this.pendingRankedUpdates.entries());
      this.pendingRankedUpdates.clear();

      const tasks: Array<Promise<unknown>> = [];

      if (messagesBatch.length > 0) {
        tasks.push(
          PublicMessageModel.insertMany(
            messagesBatch.map((message) => ({
              ...message,
              _id: message.id,
              loungeDate: getPublicLoungeDateKey(new Date(message.createdAt)),
            })),
            { ordered: false },
          ).catch((error: unknown) => {
            if (
              typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              error.code === 11000
            ) {
              return;
            }
            console.error('Failed to batch-archive public messages:', error);
          }),
        );
      }

      if (userIdsBatch.length > 0) {
        const userOps = userIdsBatch
          .map((id) => this.users.get(id))
          .filter((user): user is UserRecord => Boolean(user))
          .map((user) => {
            const { filter, update } = createUserPersistenceUpdate(user);
            return { updateOne: { filter, update, upsert: true } };
          });
        if (userOps.length > 0) {
          tasks.push(
            UserModel.bulkWrite(userOps, { ordered: false }).catch(
              (error: unknown) => {
                console.error('Failed to batch-persist users:', error);
              },
            ),
          );
        }
      }

      if (rankedBatch.length > 0) {
        tasks.push(
          RankedDailyActivityModel.bulkWrite(
            rankedBatch.map(([id, entry]) => ({
              updateOne: {
                filter: { _id: id },
                update: {
                  $inc: {
                    validPublicMessages: entry.validPublicMessagesInc,
                    xpMessages: entry.xpMessagesInc,
                    giftValueReceived: entry.giftValueReceivedInc,
                  },
                  $set: entry.snapshot,
                  $setOnInsert: {
                    userId: entry.userId,
                    date: entry.date,
                  },
                },
                upsert: true,
              },
            })),
            { ordered: false },
          ).catch((error: unknown) => {
            console.error(
              'Failed to batch-persist ranked daily activity:',
              error,
            );
          }),
        );
      }

      await Promise.all(tasks);
    };

    this.writeFlushPromise = runFlush().finally(() => {
      this.writeFlushPromise = null;
    });
    await this.writeFlushPromise;
  }

  enqueuePublicMessageArchive(message: PublicMessage): void {
    if (this.mode !== 'mongodb') return;
    this.pendingPublicMessages.push(message);
    this.scheduleWriteFlush();
  }

  async recordPublicMessageStats(
    userId: string,
    options: {
      isValidMessage: boolean;
      goldAward: number;
      deferFlush?: boolean;
    },
  ): Promise<number | null> {
    const user = this.users.get(userId);
    if (!user) return null;

    const now = new Date();
    const todayIso = now.toISOString();
    const todayDate = todayIso.slice(0, 10);
    const previousXp = user.experiencePoints ?? user.validMessages;
    const previousLevel = getLevelProgress(previousXp).level;
    const previousValid = user.validMessages;

    user.experiencePoints = previousXp + 1;
    const nextLevel = getLevelProgress(user.experiencePoints).level;
    const reachedLevel = nextLevel > previousLevel ? nextLevel : null;
    if (options.isValidMessage) {
      user.validMessages += 1;
    }
    user.lastActiveAt = todayIso;

    if (options.isValidMessage && options.goldAward > 0) {
      if (user.goldLastEarnedDate !== todayDate) {
        user.goldEarnedToday = 0;
        user.goldMessageEarnedToday = 0;
        user.goldLastEarnedDate = todayDate;
      }
      const allowance = this.getTierAllowance(user.rewardTier);
      const remaining = Math.min(
        Math.max(0, allowance.dailyGoldCap - user.goldEarnedToday),
        Math.max(
          0,
          this.rewardConfig.dailyMessageGoldCap -
            (user.goldMessageEarnedToday ?? 0),
        ),
      );
      if (remaining > 0) {
        const granted = Math.min(options.goldAward, remaining);
        user.goldEarnedTotal = this.getGoldEarnedTotal(user) + granted;
        user.gold += granted;
        user.goldEarnedToday += granted;
        user.goldMessageEarnedToday =
          (user.goldMessageEarnedToday ?? 0) + granted;
        user.rankingPoints += granted;
        user.rewardTier = computeTierForPoints(
          user.rankingPoints,
          this.rewardConfig.tiers,
        );
      }
    }

    this.evaluateAchievements(user);

    const validDelta = Math.max(0, user.validMessages - previousValid);
    const xpDelta = Math.max(
      0,
      (user.experiencePoints ?? user.validMessages) - previousXp,
    );
    const dateKey = getUtcDateKey(now);
    const rankedId = this.rankedDailyActivityId(user.id, dateKey);
    let activity = this.rankedDailyActivity.get(rankedId);
    if (!activity) {
      activity = {
        id: rankedId,
        userId: user.id,
        date: dateKey,
        validPublicMessages: 0,
        xpMessages: 0,
        giftValueReceived: 0,
        giftsReceivedTotal: this.giftsReceivedByUser.get(user.id) ?? 0,
        likesReceivedTotal: user.likesReceived,
        goldBalance: user.gold,
        validMessagesTotal: user.validMessages,
        experiencePointsTotal: user.experiencePoints ?? user.validMessages,
      };
      this.rankedDailyActivity.set(rankedId, activity);
      const activities = this.rankedActivityByUser.get(user.id) ?? [];
      activities.push(activity);
      activities.sort((a, b) => a.date.localeCompare(b.date));
      this.rankedActivityByUser.set(user.id, activities);
    }
    activity.validPublicMessages += validDelta;
    activity.xpMessages += xpDelta;
    activity.likesReceivedTotal = user.likesReceived;
    activity.goldBalance = user.gold;
    activity.validMessagesTotal = user.validMessages;
    activity.experiencePointsTotal =
      user.experiencePoints ?? user.validMessages;

    if (this.mode !== 'mongodb') return reachedLevel;

    if (options.deferFlush) {
      this.pendingUserIds.add(user.id);
      const existingPending = this.pendingRankedUpdates.get(rankedId);
      if (existingPending) {
        existingPending.validPublicMessagesInc += validDelta;
        existingPending.xpMessagesInc += xpDelta;
        existingPending.snapshot = {
          likesReceivedTotal: activity.likesReceivedTotal,
          goldBalance: activity.goldBalance,
          validMessagesTotal: activity.validMessagesTotal,
          experiencePointsTotal: activity.experiencePointsTotal,
          giftsReceivedTotal: activity.giftsReceivedTotal,
        };
      } else {
        this.pendingRankedUpdates.set(rankedId, {
          userId: user.id,
          date: dateKey,
          validPublicMessagesInc: validDelta,
          xpMessagesInc: xpDelta,
          giftValueReceivedInc: 0,
          snapshot: {
            likesReceivedTotal: activity.likesReceivedTotal,
            goldBalance: activity.goldBalance,
            validMessagesTotal: activity.validMessagesTotal,
            experiencePointsTotal: activity.experiencePointsTotal,
            giftsReceivedTotal: activity.giftsReceivedTotal,
          },
        });
      }
      this.scheduleWriteFlush();
      return reachedLevel;
    }

    await Promise.all([
      this.persistUser(user),
      this.recordRankedActivity(
        user,
        { validPublicMessages: validDelta, xpMessages: xpDelta },
        dateKey,
      ),
    ]);
    return reachedLevel;
  }

  private async persistUser(user: UserRecord): Promise<void> {
    const existing = this.users.get(user.id);
    this.users.set(user.id, user);
    if (!existing) {
      this.indexUser(user);
    } else if (
      existing.username !== user.username ||
      existing.email !== user.email
    ) {
      this.rebuildUserIndexes();
    }
    if (this.mode === 'mongodb') {
      const { filter, update } = createUserPersistenceUpdate(user);
      await UserModel.updateOne(filter, update, { upsert: true });
    }
  }

  private async persistSingleton(id: string, payload: unknown): Promise<void> {
    if (this.mode === 'mongodb') {
      await ConfigSingletonModel.updateOne(
        { _id: id },
        { $set: { payload } },
        { upsert: true },
      );
    }
  }

  async getYouTubeVideo(
    videoId: string,
  ): Promise<YouTubeVideoRecord | undefined> {
    const cached = this.youtubeVideos.get(videoId);
    if (cached) return { ...cached };
    if (this.mode !== 'mongodb') return undefined;

    const doc = await YouTubeVideoModel.findById(videoId).lean();
    if (!doc) return undefined;
    const record: YouTubeVideoRecord = {
      videoId: String(doc._id),
      title: doc.title,
      channelTitle: doc.channelTitle,
      thumbnailUrl: doc.thumbnailUrl,
      updatedAt: doc.updatedAt,
    };
    this.youtubeVideos.set(videoId, record);
    return { ...record };
  }

  async saveYouTubeVideo(
    video: Omit<YouTubeVideoRecord, 'updatedAt'>,
  ): Promise<YouTubeVideoRecord> {
    const record = { ...video, updatedAt: new Date().toISOString() };
    if (this.mode === 'mongodb') {
      const filter = { _id: record.videoId };
      const update = {
        $set: {
          title: record.title,
          channelTitle: record.channelTitle,
          thumbnailUrl: record.thumbnailUrl,
          updatedAt: record.updatedAt,
        },
      };
      try {
        await YouTubeVideoModel.updateOne(filter, update, { upsert: true });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        await YouTubeVideoModel.updateOne(filter, update);
      }
    }
    this.youtubeVideos.set(record.videoId, record);
    return { ...record };
  }

  async getYouTubeSearchCache(
    query: string,
  ): Promise<YouTubeSearchResult[] | undefined> {
    const key = normalizeYouTubeSearchQuery(query);
    const cached = this.youtubeSearchCache.get(key);
    if (cached) return structuredClone(cached);
    if (this.mode !== 'mongodb') return undefined;

    const doc = await YouTubeSearchCacheModel.findById(key).lean();
    if (!doc) return undefined;
    const items = doc.items.map((item) => ({
      videoId: item.videoId,
      title: item.title,
      channelTitle: item.channelTitle,
      ...(item.thumbnailUrl ? { thumbnailUrl: item.thumbnailUrl } : {}),
    }));
    this.youtubeSearchCache.set(key, items);
    return structuredClone(items);
  }

  async saveYouTubeSearchCache(
    query: string,
    items: YouTubeSearchResult[],
  ): Promise<void> {
    const key = normalizeYouTubeSearchQuery(query);
    const normalizedItems = structuredClone(items);
    if (this.mode === 'mongodb') {
      const filter = { _id: key };
      const update = {
        $set: {
          items: normalizedItems,
          updatedAt: new Date().toISOString(),
        },
      };
      try {
        await YouTubeSearchCacheModel.updateOne(filter, update, {
          upsert: true,
        });
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        await YouTubeSearchCacheModel.updateOne(filter, update);
      }
    }
    this.youtubeSearchCache.set(key, normalizedItems);
  }

  // --- Users ---
  getUserById(id: string): UserRecord | undefined {
    return this.users.get(id);
  }

  async addYouTubePlaylistEntry(
    userId: string,
    entry: YouTubePlaylistEntry,
  ): Promise<'added' | 'exists' | 'missing-user'> {
    const user = this.users.get(userId);
    if (!user) return 'missing-user';
    const playlist = (user.youtubePlaylist ??= []);
    if (playlist.some((item) => item.videoId === entry.videoId))
      return 'exists';
    playlist.push(entry);
    await this.persistUser(user);
    return 'added';
  }

  async reorderYouTubePlaylist(
    userId: string,
    videoIds: string[],
  ): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user) return false;
    const playlist = user.youtubePlaylist ?? [];
    if (
      videoIds.length !== playlist.length ||
      new Set(videoIds).size !== playlist.length
    ) {
      return false;
    }
    const entries = new Map(playlist.map((entry) => [entry.videoId, entry]));
    const orderedEntries: YouTubePlaylistEntry[] = [];
    for (const videoId of videoIds) {
      const entry = entries.get(videoId);
      if (!entry) return false;
      orderedEntries.push(entry);
    }
    user.youtubePlaylist = orderedEntries;
    await this.persistUser(user);
    return true;
  }

  async removeYouTubePlaylistEntry(
    userId: string,
    videoId: string,
  ): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user) return false;
    const playlist = user.youtubePlaylist ?? [];
    if (!playlist.some((entry) => entry.videoId === videoId)) return false;
    user.youtubePlaylist = playlist.filter(
      (entry) => entry.videoId !== videoId,
    );
    await this.persistUser(user);
    return true;
  }

  async getMainLoungeYouTubePlaylist(): Promise<YouTubePlaylistEntry[]> {
    if (this.mode === 'mongodb') {
      const doc = await ConfigSingletonModel.findById(
        'mainLoungeYouTubePlaylist',
      ).lean();
      this.mainLoungeYouTubePlaylist = Array.isArray(doc?.payload)
        ? (doc.payload as YouTubePlaylistEntry[])
        : [];
    }
    return structuredClone(this.mainLoungeYouTubePlaylist);
  }

  async addMainLoungeYouTubePlaylistEntry(
    entry: YouTubePlaylistEntry,
  ): Promise<'added' | 'exists'> {
    const playlist = await this.getMainLoungeYouTubePlaylist();
    if (playlist.some((item) => item.videoId === entry.videoId))
      return 'exists';
    playlist.push(entry);
    this.mainLoungeYouTubePlaylist = playlist;
    await this.persistSingleton(
      'mainLoungeYouTubePlaylist',
      this.mainLoungeYouTubePlaylist,
    );
    return 'added';
  }

  async updateMainLoungeYouTubePlaylistEntry(
    videoId: string,
    entry: YouTubePlaylistEntry,
  ): Promise<'updated' | 'exists' | 'missing'> {
    const playlist = await this.getMainLoungeYouTubePlaylist();
    const index = playlist.findIndex((item) => item.videoId === videoId);
    if (index < 0) return 'missing';
    if (
      entry.videoId !== videoId &&
      playlist.some((item) => item.videoId === entry.videoId)
    ) {
      return 'exists';
    }
    playlist[index] = entry;
    this.mainLoungeYouTubePlaylist = playlist;
    await this.persistSingleton(
      'mainLoungeYouTubePlaylist',
      this.mainLoungeYouTubePlaylist,
    );
    return 'updated';
  }

  async updateYouTubePlaylistEntry(
    userId: string,
    videoId: string,
    entry: YouTubePlaylistEntry,
  ): Promise<'updated' | 'exists' | 'missing'> {
    const user = this.users.get(userId);
    if (!user) return 'missing';
    const playlist = user.youtubePlaylist ?? [];
    const index = playlist.findIndex((item) => item.videoId === videoId);
    if (index < 0) return 'missing';
    if (
      entry.videoId !== videoId &&
      playlist.some((item) => item.videoId === entry.videoId)
    ) {
      return 'exists';
    }
    playlist[index] = entry;
    user.youtubePlaylist = playlist;
    await this.persistUser(user);
    return 'updated';
  }

  async reorderMainLoungeYouTubePlaylist(videoIds: string[]): Promise<boolean> {
    const playlist = await this.getMainLoungeYouTubePlaylist();
    if (
      videoIds.length !== playlist.length ||
      new Set(videoIds).size !== playlist.length
    ) {
      return false;
    }
    const entries = new Map(playlist.map((entry) => [entry.videoId, entry]));
    const orderedEntries: YouTubePlaylistEntry[] = [];
    for (const videoId of videoIds) {
      const entry = entries.get(videoId);
      if (!entry) return false;
      orderedEntries.push(entry);
    }
    this.mainLoungeYouTubePlaylist = orderedEntries;
    await this.persistSingleton(
      'mainLoungeYouTubePlaylist',
      this.mainLoungeYouTubePlaylist,
    );
    return true;
  }

  async removeMainLoungeYouTubePlaylistEntry(
    videoId: string,
  ): Promise<boolean> {
    const playlist = await this.getMainLoungeYouTubePlaylist();
    if (!playlist.some((entry) => entry.videoId === videoId)) return false;
    this.mainLoungeYouTubePlaylist = playlist.filter(
      (entry) => entry.videoId !== videoId,
    );
    await this.persistSingleton(
      'mainLoungeYouTubePlaylist',
      this.mainLoungeYouTubePlaylist,
    );
    return true;
  }

  listMentionUsers(): Array<{ id: string; username: string }> {
    if (this.mentionUsersDirty) {
      this.cachedMentionUsers = Array.from(this.users.values(), (user) => ({
        id: user.id,
        username: user.username,
      }));
      this.mentionUsersDirty = false;
    }
    return this.cachedMentionUsers;
  }

  registerGuestSession(guest: PublicUserSummary): void {
    if (guest.role !== 'GUEST') {
      throw new Error('Guest session summary must have the GUEST role');
    }
    const now = Date.now();
    if (this.guestSessions.size >= MAX_CACHED_GUEST_SESSIONS) {
      for (const [id, session] of this.guestSessions) {
        if (session.expiresAt <= now) this.guestSessions.delete(id);
      }
      while (this.guestSessions.size >= MAX_CACHED_GUEST_SESSIONS) {
        const oldestId = this.guestSessions.keys().next().value;
        if (!oldestId) break;
        this.guestSessions.delete(oldestId);
      }
    }
    this.guestSessions.set(guest.id, {
      summary: structuredClone(guest),
      expiresAt: now + GUEST_SESSION_TTL_MS,
    });
  }

  getGuestSummaryById(id: string): PublicUserSummary | undefined {
    const guestSession = this.guestSessions.get(id);
    if (!guestSession) return undefined;
    if (guestSession.expiresAt <= Date.now()) return undefined;
    return structuredClone(guestSession.summary);
  }

  updateGuestSummary(
    id: string,
    update: (summary: PublicUserSummary) => void,
  ): PublicUserSummary | undefined {
    const guestSession = this.guestSessions.get(id);
    if (!guestSession) return undefined;
    if (guestSession.expiresAt <= Date.now()) {
      this.guestSessions.delete(id);
      return undefined;
    }
    update(guestSession.summary);
    return structuredClone(guestSession.summary);
  }

  async cleanupExpiredGuestSessions(now = Date.now()): Promise<{
    expiredGuestIds: string[];
    removedConversations: Array<{ recipientId: string; guestId: string }>;
  }> {
    const activeGuestIds = new Set(
      Array.from(this.guestSessions)
        .filter(([, guest]) => guest.expiresAt > now)
        .map(([id]) => id),
    );
    const expiredGuestIds = new Set(
      Array.from(this.guestSessions)
        .filter(([, guest]) => guest.expiresAt <= now)
        .map(([id]) => id),
    );
    for (const conversation of this.conversations.values()) {
      for (const participantId of conversation.participants) {
        if (
          participantId.startsWith('guest_') &&
          !activeGuestIds.has(participantId)
        ) {
          expiredGuestIds.add(participantId);
        }
      }
    }

    for (const guestId of expiredGuestIds) {
      this.guestSessions.delete(guestId);
    }
    if (this.mode === 'mongodb') {
      await UserNotificationModel.deleteMany({
        userId: { $in: [...expiredGuestIds] },
      });
    }
    for (const guestId of expiredGuestIds) {
      this.userNotifications.delete(guestId);
    }

    const removedConversations: Array<{
      recipientId: string;
      guestId: string;
    }> = [];
    for (const conversation of [...this.conversations.values()]) {
      const expiredGuestId = conversation.participants.find((participantId) =>
        expiredGuestIds.has(participantId),
      );
      if (!expiredGuestId) continue;
      for (const participantId of conversation.participants) {
        if (participantId !== expiredGuestId && this.users.has(participantId)) {
          removedConversations.push({
            recipientId: participantId,
            guestId: expiredGuestId,
          });
        }
      }
      await this.deleteConversationForParticipants(
        conversation.participants[0],
        conversation.participants[1],
      );
    }

    return {
      expiredGuestIds: [...expiredGuestIds],
      removedConversations,
    };
  }

  async cancelScheduledAccountDeletion(
    userId: string,
    now = new Date(),
  ): Promise<UserRecord | null> {
    const nowIso = now.toISOString();
    if (this.mode === 'mongodb') {
      const document = await UserModel.findOneAndUpdate(
        { _id: userId, deletionScheduledAt: { $gt: nowIso } },
        { $unset: { deletionRequestedAt: 1, deletionScheduledAt: 1 } },
        { new: true },
      ).lean();
      if (!document) return null;
      const updated = normalizeUser({
        ...document,
        id: String(document._id),
      } as unknown as UserRecord);
      this.users.set(userId, updated);
      this.rebuildUserIndexes();
      return updated;
    }

    const user = this.users.get(userId);
    if (
      !user?.deletionScheduledAt ||
      Date.parse(user.deletionScheduledAt) <= now.getTime()
    ) {
      return null;
    }
    delete user.deletionRequestedAt;
    delete user.deletionScheduledAt;
    await this.persistUser(user);
    return user;
  }

  async scheduleAccountDeletion(
    userId: string,
    requestedAt: Date,
    scheduledAt: Date,
  ): Promise<UserRecord | null> {
    const deletionRequestedAt = requestedAt.toISOString();
    const deletionScheduledAt = scheduledAt.toISOString();
    if (this.mode === 'mongodb') {
      const document = await UserModel.findOneAndUpdate(
        {
          _id: userId,
          $or: [
            { deletionScheduledAt: { $exists: false } },
            { deletionScheduledAt: null },
          ],
        },
        { $set: { deletionRequestedAt, deletionScheduledAt } },
        { new: true },
      ).lean();
      if (!document) return null;
      const updated = normalizeUser({
        ...document,
        id: String(document._id),
      } as unknown as UserRecord);
      this.users.set(userId, updated);
      this.rebuildUserIndexes();
      return updated;
    }

    const user = this.users.get(userId);
    if (!user || user.deletionScheduledAt) return null;
    user.deletionRequestedAt = deletionRequestedAt;
    user.deletionScheduledAt = deletionScheduledAt;
    return user;
  }

  getPublicUserSummaryById(id: string): PublicUserSummary | undefined {
    const user = this.users.get(id);
    if (user) return toPublicUser(user, id);
    return this.getGuestSummaryById(id);
  }

  getUserByUsername(username: string): UserRecord | undefined {
    return this.usersByUsernameLower.get(username.trim().toLowerCase());
  }

  getUserByEmail(email: string): UserRecord | undefined {
    return this.usersByEmailLower.get(email.trim().toLowerCase());
  }

  getUserByIdentifier(identifier: string): UserRecord | undefined {
    const target = identifier.trim().toLowerCase();
    return (
      this.usersByUsernameLower.get(target) ??
      this.usersByEmailLower.get(target)
    );
  }

  listUsers(): UserRecord[] {
    return Array.from(this.users.values());
  }

  async createStaffApplicationSubmission(
    submission: Omit<
      StaffApplicationSubmission,
      'id' | 'username' | 'status' | 'submittedAt'
    >,
  ): Promise<StaffApplicationSubmission> {
    const user = this.users.get(submission.userId);
    if (!user) {
      throw new Error('A registered account is required');
    }

    const settings = this.getSiteSettings();
    if (!settings.staffApplicationsEnabled) {
      throw new Error('Staff applications are currently closed');
    }
    if (settings.staffApplicationVacancies[submission.role] <= 0) {
      throw new Error('There are no vacancies for this role');
    }
    if (
      Array.from(this.staffApplicationSubmissions.values()).some(
        (existing) => existing.userId === submission.userId,
      )
    ) {
      throw new Error('You already have an application awaiting review');
    }

    const created: StaffApplicationSubmission = {
      ...submission,
      id: randomUUID(),
      username: user.username,
      status: 'pending',
      submittedAt: new Date().toISOString(),
    };
    this.staffApplicationSubmissions.set(created.id, created);
    try {
      if (this.mode === 'mongodb') {
        await StaffApplicationSubmissionModel.create({
          ...created,
          _id: created.id,
        });
      }
    } catch (error) {
      this.staffApplicationSubmissions.delete(created.id);
      throw error;
    }
    return created;
  }

  listStaffApplicationSubmissions(): StaffApplicationSubmission[] {
    return Array.from(this.staffApplicationSubmissions.values()).sort(
      (left, right) =>
        Date.parse(right.submittedAt) - Date.parse(left.submittedAt),
    );
  }

  getStaffApplicationSubmission(
    id: string,
  ): StaffApplicationSubmission | undefined {
    return this.staffApplicationSubmissions.get(id);
  }

  async reviewStaffApplicationSubmission(
    id: string,
    decision: 'green_zone' | 'waiting_list' | 'rejected',
    reviewerId: string,
    reviewerUsername: string,
    reviewNote: string,
  ): Promise<StaffApplicationSubmission | undefined> {
    const submission = this.staffApplicationSubmissions.get(id);
    if (
      !submission ||
      !['pending', 'green_zone', 'waiting_list'].includes(submission.status)
    ) {
      return undefined;
    }
    const updated: StaffApplicationSubmission = {
      ...submission,
      status: decision,
      reviewedAt: new Date().toISOString(),
      reviewerId,
      reviewerUsername,
      reviewNote,
    };
    if (this.mode === 'mongodb') {
      const result = await StaffApplicationSubmissionModel.updateOne(
        { _id: id, status: { $in: ['pending', 'green_zone', 'waiting_list'] } },
        { $set: updated },
      );
      if (result.modifiedCount !== 1) return undefined;
    }
    this.staffApplicationSubmissions.set(id, updated);
    return updated;
  }

  async deleteStaffApplicationSubmission(id: string): Promise<boolean> {
    if (!this.staffApplicationSubmissions.has(id)) return false;
    if (this.mode === 'mongodb') {
      const result = await StaffApplicationSubmissionModel.deleteOne({
        _id: id,
      });
      if (result.deletedCount !== 1) return false;
    }
    this.staffApplicationSubmissions.delete(id);
    return true;
  }

  async createFemaleVoiceVerificationSubmission(
    submission: Omit<
      FemaleVoiceVerificationSubmission,
      'id' | 'status' | 'submittedAt'
    >,
  ): Promise<FemaleVoiceVerificationSubmission> {
    const user = this.users.get(submission.userId);
    if (!user || user.gender !== 'WOMAN') {
      throw new Error('Only woman-identified registered accounts can submit');
    }
    if (
      user.femaleVerificationStatus === 'verified' ||
      user.femaleVerificationStatus === 'pending'
    ) {
      throw new Error('This account cannot submit a verification right now');
    }
    if (
      Array.from(this.femaleVoiceVerificationSubmissions.values()).some(
        (existing) =>
          existing.userId === submission.userId &&
          existing.status === 'pending',
      )
    ) {
      throw new Error('A voice verification is already pending');
    }

    const created: FemaleVoiceVerificationSubmission = {
      ...submission,
      id: `fvr_${randomUUID()}`,
      status: 'pending',
      submittedAt: new Date().toISOString(),
    };
    const priorStatus = user.femaleVerificationStatus ?? 'unverified';
    const priorSubmittedAt = user.femaleVerificationSubmittedAt;
    const priorChallenge = user.femaleVerificationChallenge;
    this.femaleVoiceVerificationSubmissions.set(created.id, created);
    user.femaleVerificationStatus = 'pending';
    user.femaleVerificationSubmittedAt = created.submittedAt;
    delete user.femaleVerificationChallenge;
    try {
      if (this.mode === 'mongodb') {
        await FemaleVoiceVerificationSubmissionModel.create({
          ...created,
          _id: created.id,
        });
      }
      await this.persistUser(user);
    } catch (error) {
      this.femaleVoiceVerificationSubmissions.delete(created.id);
      if (this.mode === 'mongodb') {
        await FemaleVoiceVerificationSubmissionModel.deleteOne({
          _id: created.id,
        });
      }
      user.femaleVerificationStatus = priorStatus;
      if (priorSubmittedAt) {
        user.femaleVerificationSubmittedAt = priorSubmittedAt;
      } else {
        delete user.femaleVerificationSubmittedAt;
      }
      if (priorChallenge) {
        user.femaleVerificationChallenge = priorChallenge;
      }
      await this.persistUser(user);
      throw error;
    }
    return structuredClone(created);
  }

  listPendingFemaleVoiceVerificationSubmissions(): FemaleVoiceVerificationSubmission[] {
    return Array.from(this.femaleVoiceVerificationSubmissions.values())
      .filter((submission) => submission.status === 'pending')
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt))
      .map((submission) => structuredClone(submission));
  }

  async reviewFemaleVoiceVerificationSubmission(
    submissionId: string,
    reviewerId: string,
    reviewerUsername: string,
    approved: boolean,
    reviewNote: string,
  ): Promise<FemaleVoiceVerificationSubmission | null> {
    const submission =
      this.femaleVoiceVerificationSubmissions.get(submissionId);
    if (!submission || submission.status !== 'pending') return null;
    const user = this.users.get(submission.userId);
    if (!user || user.gender !== 'WOMAN') return null;

    const reviewedAt = new Date().toISOString();
    const reviewed: FemaleVoiceVerificationSubmission = {
      ...submission,
      status: approved ? 'approved' : 'rejected',
      reviewedAt,
      reviewerId,
      reviewerUsername,
      reviewNote,
    };
    delete reviewed.audioBase64;

    if (this.mode === 'mongodb') {
      const result = await FemaleVoiceVerificationSubmissionModel.updateOne(
        { _id: submissionId, status: 'pending' },
        {
          $set: {
            status: reviewed.status,
            reviewedAt,
            reviewerId,
            reviewerUsername,
            reviewNote,
          },
          $unset: { audioBase64: 1 },
        },
      );
      if (result.matchedCount === 0) return null;
    }
    this.femaleVoiceVerificationSubmissions.set(submissionId, reviewed);
    await this.updateUser(submission.userId, (current) => {
      current.femaleVerificationStatus = approved ? 'verified' : 'unverified';
      current.femaleVerificationReviewedAt = reviewedAt;
      current.femaleVerificationReviewNote = reviewNote;
      delete current.femaleVerificationChallenge;
    });
    return structuredClone(reviewed);
  }

  async clearPendingFemaleVoiceVerification(userId: string): Promise<void> {
    const pending = Array.from(
      this.femaleVoiceVerificationSubmissions.values(),
    ).filter(
      (submission) =>
        submission.userId === userId && submission.status === 'pending',
    );
    for (const submission of pending) {
      this.femaleVoiceVerificationSubmissions.delete(submission.id);
      if (this.mode === 'mongodb') {
        await FemaleVoiceVerificationSubmissionModel.deleteOne({
          _id: submission.id,
          status: 'pending',
        });
      }
    }
  }

  searchUsers(
    query: string,
    offset: number,
    limit: number,
  ): { users: UserRecord[]; total: number } {
    const normalized = query.trim().toLowerCase();
    const source = normalized
      ? Array.from(this.userIdsByInitial.get(normalized[0]!) ?? [])
          .map((id) => this.users.get(id))
          .filter((user): user is UserRecord => Boolean(user))
      : this.listUsers();
    const filtered = source
      .filter(
        (user) =>
          user.status !== 'banned' &&
          (!normalized || user.username.toLowerCase().includes(normalized)),
      )
      .sort((left, right) =>
        left.username.localeCompare(right.username, undefined, {
          sensitivity: 'base',
        }),
      );
    return {
      users: filtered.slice(offset, offset + limit),
      total: filtered.length,
    };
  }

  getActiveUnderageDeviceBlock(
    deviceHash: string,
  ): UnderageDeviceBlock | undefined {
    return this.underageDeviceBlocks.find(
      (block) => block.deviceHash === deviceHash && !block.restoredAt,
    );
  }

  listActiveUnderageDeviceBlocks(): UnderageDeviceBlock[] {
    return this.underageDeviceBlocks
      .filter((block) => !block.restoredAt)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async createUnderageDeviceBlock(
    deviceHash: string,
    source: UnderageDeviceBlock['source'],
  ): Promise<UnderageDeviceBlock> {
    const existing = this.getActiveUnderageDeviceBlock(deviceHash);
    if (existing) return existing;

    const block: UnderageDeviceBlock = {
      id: `underage_${randomUUID()}`,
      deviceHash,
      source,
      createdAt: new Date().toISOString(),
    };
    this.underageDeviceBlocks.push(block);
    await this.persistSingleton(
      'underageDeviceBlocks',
      this.underageDeviceBlocks,
    );
    return block;
  }

  async restoreUnderageDeviceBlock(
    id: string,
    ownerId: string,
  ): Promise<UnderageDeviceBlock | null> {
    const block = this.underageDeviceBlocks.find(
      (candidate) => candidate.id === id && !candidate.restoredAt,
    );
    if (!block) return null;

    block.restoredAt = new Date().toISOString();
    block.restoredBy = ownerId;
    await this.persistSingleton(
      'underageDeviceBlocks',
      this.underageDeviceBlocks,
    );
    return block;
  }

  private getGoldEarnedTotal(user: UserRecord): number {
    return (
      user.goldEarnedTotal ??
      user.gold + (this.goldSpentByUser.get(user.id) ?? 0)
    );
  }

  isIgnoring(userId: string, otherUserId: string): boolean {
    return (
      this.users.get(userId)?.ignoredUserIds?.includes(otherUserId) ?? false
    );
  }

  areUsersIgnoring(userId: string, otherUserId: string): boolean {
    const user = this.users.get(userId);
    const otherUser = this.users.get(otherUserId);
    if (!user || !otherUser) return false;

    return (
      (!UNIGNORABLE_ROLES.has(otherUser.role) &&
        this.isIgnoring(userId, otherUserId)) ||
      (!UNIGNORABLE_ROLES.has(user.role) &&
        this.isIgnoring(otherUserId, userId))
    );
  }

  async addIgnoredUser(userId: string, otherUserId: string): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user || !this.users.has(otherUserId) || userId === otherUserId) {
      return false;
    }
    if (user.ignoredUserIds?.includes(otherUserId)) return true;

    await this.updateUser(userId, (account) => {
      account.ignoredUserIds = [...(account.ignoredUserIds ?? []), otherUserId];
    });
    await this.removeFriend(userId, otherUserId);
    await this.deleteFriendRequest(userId, otherUserId);
    return true;
  }

  async removeIgnoredUser(
    userId: string,
    otherUserId: string,
  ): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user?.ignoredUserIds?.includes(otherUserId)) return false;
    await this.updateUser(userId, (account) => {
      account.ignoredUserIds = (account.ignoredUserIds ?? []).filter(
        (id) => id !== otherUserId,
      );
    });
    return true;
  }

  hasProfileLiked(targetId: string, likerId: string): boolean {
    return (
      this.users.get(targetId)?.profileLikedByIds?.includes(likerId) ?? false
    );
  }

  async addProfileLike(
    likerId: string,
    targetId: string,
  ): Promise<{ added: boolean; profileLikesReceived: number } | null> {
    const target = this.users.get(targetId);
    if (!target || !this.users.has(likerId) || likerId === targetId) {
      return null;
    }

    const likedBy = target.profileLikedByIds ?? [];
    if (likedBy.includes(likerId)) {
      return {
        added: false,
        profileLikesReceived: target.profileLikesReceived ?? likedBy.length,
      };
    }

    target.profileLikedByIds = [...likedBy, likerId];
    target.profileLikesReceived =
      (target.profileLikesReceived ?? likedBy.length) + 1;
    this.evaluateAchievements(target);
    await this.persistUser(target);
    await this.recordRankedActivity(target, {});
    return {
      added: true,
      profileLikesReceived: target.profileLikesReceived,
    };
  }

  async removeProfileLike(
    likerId: string,
    targetId: string,
  ): Promise<{ removed: boolean; profileLikesReceived: number } | null> {
    const target = this.users.get(targetId);
    if (!target || !this.users.has(likerId) || likerId === targetId) {
      return null;
    }

    const likedBy = target.profileLikedByIds ?? [];
    if (!likedBy.includes(likerId)) {
      return {
        removed: false,
        profileLikesReceived: target.profileLikesReceived ?? likedBy.length,
      };
    }

    target.profileLikedByIds = likedBy.filter((id) => id !== likerId);
    target.profileLikesReceived = Math.max(
      0,
      (target.profileLikesReceived ?? likedBy.length) - 1,
    );
    await this.persistUser(target);
    await this.recordRankedActivity(target, {});
    return {
      removed: true,
      profileLikesReceived: target.profileLikesReceived,
    };
  }

  async deleteUserAccount(userId: string): Promise<boolean> {
    if (!this.users.has(userId)) return false;
    await this.flushPendingWrites();
    const removedGiftCounts = new Map<string, number>();
    if (this.mode === 'mongodb') {
      const giftCounts: Array<{ _id: string; count: number }> =
        await GiftModel.aggregate([
          { $match: { senderId: userId, recipientId: { $ne: userId } } },
          { $group: { _id: '$recipientId', count: { $sum: 1 } } },
        ]);
      for (const giftCount of giftCounts) {
        removedGiftCounts.set(String(giftCount._id), giftCount.count);
      }
    } else {
      for (const gift of this.gifts) {
        if (gift.senderId === userId && gift.recipientId !== userId) {
          removedGiftCounts.set(
            gift.recipientId,
            (removedGiftCounts.get(gift.recipientId) ?? 0) + 1,
          );
        }
      }
    }

    if (this.mode === 'mongodb') {
      await FriendRequestModel.deleteMany({
        $or: [{ requesterId: userId }, { recipientId: userId }],
      });
      await FriendshipModel.deleteMany({ userIds: userId });
      await PrivateMessageModel.deleteMany({
        $or: [{ senderId: userId }, { recipientId: userId }],
      });
      await PublicMessageModel.deleteMany({ senderId: userId });
      await PrivateConversationModel.deleteMany({ participants: userId });
      await CommunityFeedPostModel.deleteMany({ authorId: userId });
      await CommunityFeedPostModel.updateMany(
        {
          $or: [{ 'reactions.userId': userId }, { 'comments.userId': userId }],
        },
        {
          $pull: {
            reactions: { userId },
            comments: { userId },
          },
        },
      );
      await GiftModel.deleteMany({
        $or: [{ senderId: userId }, { recipientId: userId }],
      });
      await MediaMetadataModel.deleteMany({ ownerId: userId });
      await ReportModel.deleteMany({
        $or: [{ reporterId: userId }, { targetUserId: userId }],
      });
      await UserNotificationModel.deleteMany({ userId });
      await SupportQueryModel.deleteMany({ senderId: userId });
      await FemaleVoiceVerificationSubmissionModel.deleteMany({ userId });
      await StaffApplicationSubmissionModel.deleteMany({
        userId,
        submittedAt: {
          $lte: new Date(
            Date.now() - STAFF_APPLICATION_RETENTION_MS,
          ).toISOString(),
        },
      });
      await RankedDailyActivityModel.deleteMany({ userId });
      await RankedPeriodSettlementModel.updateMany(
        { 'awards.userId': userId },
        { $pull: { awards: { userId } } },
      );
      await AuditEventModel.deleteMany({
        $or: [{ actorId: userId }, { targetId: userId }],
      });
      await UserModel.updateMany(
        { ignoredUserIds: userId },
        { $pull: { ignoredUserIds: userId } },
      );
      await UserModel.updateMany(
        { profileLikedByIds: userId },
        { $pull: { profileLikedByIds: userId } },
      );
      await UserModel.deleteOne({ _id: userId });
    }

    this.users.delete(userId);
    this.userNotifications.delete(userId);
    for (const [queryId, query] of this.supportQueries) {
      if (query.senderId === userId) this.supportQueries.delete(queryId);
    }
    for (const [submissionId, submission] of this
      .femaleVoiceVerificationSubmissions) {
      if (submission.userId === userId) {
        this.femaleVoiceVerificationSubmissions.delete(submissionId);
      }
    }
    for (const [submissionId, submission] of this.staffApplicationSubmissions) {
      if (
        submission.userId === userId &&
        !isStaffApplicationWithinRetention(submission.submittedAt)
      ) {
        this.staffApplicationSubmissions.delete(submissionId);
      }
    }
    this.rebuildUserIndexes();
    this.invalidateLeaderboardCache();
    for (const [recipientId, count] of removedGiftCounts) {
      const receivedCount = Math.max(
        0,
        (this.giftsReceivedByUser.get(recipientId) ?? 0) - count,
      );
      this.giftsReceivedByUser.set(recipientId, receivedCount);
      const recipient = this.users.get(recipientId);
      if (recipient) {
        await this.recordRankedActivity(recipient, {
          giftsReceivedTotal: receivedCount,
        });
      }
    }
    for (const user of this.users.values()) {
      const removesIgnore = user.ignoredUserIds?.includes(userId);
      const removesProfileLike = user.profileLikedByIds?.includes(userId);
      if (removesIgnore) {
        user.ignoredUserIds = (user.ignoredUserIds ?? []).filter(
          (ignoredId) => ignoredId !== userId,
        );
      }
      if (removesProfileLike) {
        user.profileLikedByIds = (user.profileLikedByIds ?? []).filter(
          (likerId) => likerId !== userId,
        );
        user.likesReceived = Math.max(0, user.likesReceived - 1);
      }
      if (removesIgnore || removesProfileLike) {
        if (this.mode === 'mongodb') {
          await this.persistUser(user);
        }
        await this.recordRankedActivity(user, {});
      }
    }
    this.goldSpentByUser.delete(userId);
    this.giftsReceivedByUser.delete(userId);
    for (const [id, activity] of this.rankedDailyActivity) {
      if (activity.userId === userId) this.rankedDailyActivity.delete(id);
    }
    this.rankedActivityByUser.delete(userId);
    for (const settlement of this.rankedPeriodSettlements.values()) {
      settlement.awards = settlement.awards.filter(
        (award) => award.userId !== userId,
      );
    }
    for (const [id, request] of this.friendRequests) {
      if (request.requesterId === userId || request.recipientId === userId) {
        this.friendRequests.delete(id);
      }
    }
    for (const [id, friendship] of this.friendships) {
      if (friendship.userIds.includes(userId)) this.friendships.delete(id);
    }
    for (const [id, conversation] of this.conversations) {
      if (conversation.participants.includes(userId)) {
        this.unindexConversation(conversation);
        this.conversations.delete(id);
      }
    }
    for (const [conversationId, messages] of this.pmMessages) {
      const remaining = messages.filter(
        (message) =>
          message.senderId !== userId && message.recipientId !== userId,
      );
      if (remaining.length === 0) this.pmMessages.delete(conversationId);
      else this.pmMessages.set(conversationId, remaining);
    }
    this.gifts = this.gifts.filter(
      (gift) => gift.senderId !== userId && gift.recipientId !== userId,
    );
    this.mediaItems = this.mediaItems.filter(
      (media) => media.ownerId !== userId,
    );
    this.communityFeedPosts = this.communityFeedPosts
      .filter((post) => post.authorId !== userId)
      .map((post) => ({
        ...post,
        reactions: (post.reactions ?? []).filter(
          (reaction) => reaction.userId !== userId,
        ),
        comments: (post.comments ?? []).filter(
          (comment) => comment.userId !== userId,
        ),
      }));
    this.reports = this.reports.filter(
      (report) =>
        report.reporterId !== userId && report.targetUserId !== userId,
    );
    this.auditEvents = this.auditEvents.filter(
      (event) => event.actorId !== userId && event.targetId !== userId,
    );
    return true;
  }

  listGiftCatalog(includeInactive = false): GiftCatalogItem[] {
    return this.giftCatalog.filter((item) => includeInactive || item.active);
  }

  async updateGiftCatalog(next: GiftCatalogItem[]): Promise<GiftCatalogItem[]> {
    this.giftCatalog = next;
    await this.persistSingleton('giftCatalog', next);
    return this.giftCatalog;
  }

  listReceivedGifts(recipientId: string, limit = 50): GiftRecord[] {
    return this.gifts
      .filter((gift) => gift.recipientId === recipientId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async sendGift(
    senderId: string,
    recipientId: string,
    item: GiftCatalogItem,
  ): Promise<{ gift: GiftRecord; sender: UserRecord } | null> {
    const sender = this.users.get(senderId);
    if (!sender || sender.gold < item.price) return null;
    sender.goldEarnedTotal ??= this.getGoldEarnedTotal(sender);

    if (this.mode === 'mongodb') {
      const debited = await UserModel.findOneAndUpdate(
        { _id: senderId, gold: { $gte: item.price } },
        {
          $inc: { gold: -item.price },
          $set: { goldEarnedTotal: sender.goldEarnedTotal },
        },
        { new: true },
      ).lean();
      if (!debited) return null;
      sender.gold = debited.gold;
    } else {
      sender.gold -= item.price;
      await this.persistUser(sender);
    }

    const gift: GiftRecord = {
      id: `gift_${randomUUID()}`,
      senderId,
      senderUsername: sender.username,
      recipientId,
      giftId: item.id,
      giftName: item.name,
      giftEmoji: item.emoji,
      price: item.price,
      createdAt: new Date().toISOString(),
    };

    try {
      if (this.mode === 'mongodb') {
        await GiftModel.create({ ...gift, _id: gift.id });
      }
    } catch (error) {
      if (this.mode === 'mongodb') {
        await UserModel.updateOne(
          { _id: senderId },
          { $inc: { gold: item.price } },
        );
        sender.gold += item.price;
      } else {
        sender.gold += item.price;
      }
      throw error;
    }
    this.gifts.unshift(gift);
    this.goldSpentByUser.set(
      senderId,
      (this.goldSpentByUser.get(senderId) ?? 0) + item.price,
    );
    await this.recordRankedActivity(sender, {});
    const recipient = this.users.get(recipientId);
    if (recipient) {
      const receivedCount =
        (this.giftsReceivedByUser.get(recipientId) ?? 0) + 1;
      this.giftsReceivedByUser.set(recipientId, receivedCount);
      await this.recordRankedActivity(recipient, {
        giftValueReceived: item.price,
        giftsReceivedTotal: receivedCount,
      });
    }
    return { gift, sender };
  }

  listFriends(userId: string): UserRecord[] {
    const friendIds = new Set(
      Array.from(this.friendships.values()).flatMap((friendship) =>
        friendship.userIds.includes(userId)
          ? friendship.userIds.filter((id) => id !== userId)
          : [],
      ),
    );
    return Array.from(friendIds)
      .map((id) => this.users.get(id))
      .filter((user): user is UserRecord => Boolean(user));
  }

  listFriendRequests(userId: string): {
    incoming: FriendRequestRecord[];
    outgoing: FriendRequestRecord[];
  } {
    const requests = Array.from(this.friendRequests.values());
    return {
      incoming: requests.filter((request) => request.recipientId === userId),
      outgoing: requests.filter((request) => request.requesterId === userId),
    };
  }

  async sendFriendRequest(
    requesterId: string,
    recipientId: string,
  ): Promise<'sent' | 'accepted' | 'already_friends' | 'already_pending'> {
    if (this.areFriends(requesterId, recipientId)) return 'already_friends';

    const incoming = this.getFriendRequest(recipientId, requesterId);
    if (incoming) {
      await this.acceptFriendRequest(requesterId, recipientId);
      return 'accepted';
    }

    if (this.getFriendRequest(requesterId, recipientId))
      return 'already_pending';

    const id = this.friendRequestId(requesterId, recipientId);
    const request: FriendRequestRecord = {
      id,
      requesterId,
      recipientId,
      createdAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      await FriendRequestModel.create({ ...request, _id: id });
    }
    this.friendRequests.set(id, request);
    return 'sent';
  }

  async acceptFriendRequest(
    recipientId: string,
    requesterId: string,
  ): Promise<boolean> {
    const request = this.getFriendRequest(requesterId, recipientId);
    if (!request) return false;
    const userIds = [requesterId, recipientId].sort() as [string, string];
    const id = this.friendshipId(...userIds);
    const friendship: FriendshipRecord = {
      id,
      userIds,
      createdAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      await FriendshipModel.updateOne(
        { _id: id },
        { $setOnInsert: { userIds, createdAt: friendship.createdAt } },
        { upsert: true },
      );
      await FriendRequestModel.deleteOne({ _id: request.id });
    }
    this.friendships.set(id, friendship);
    this.friendRequests.delete(request.id);
    return true;
  }

  async deleteFriendRequest(
    userId: string,
    otherUserId: string,
  ): Promise<boolean> {
    const request =
      this.getFriendRequest(userId, otherUserId) ??
      this.getFriendRequest(otherUserId, userId);
    if (!request) return false;
    if (this.mode === 'mongodb') {
      await FriendRequestModel.deleteOne({ _id: request.id });
    }
    for (const [id, storedRequest] of this.friendRequests) {
      if (
        storedRequest.requesterId === request.requesterId &&
        storedRequest.recipientId === request.recipientId
      ) {
        this.friendRequests.delete(id);
      }
    }
    return true;
  }

  async removeFriend(userId: string, otherUserId: string): Promise<boolean> {
    const id = this.friendshipId(userId, otherUserId);
    if (!this.friendships.has(id)) return false;
    if (this.mode === 'mongodb') {
      await FriendshipModel.deleteOne({ _id: id });
    }
    this.friendships.delete(id);
    return true;
  }

  areFriends(userId: string, otherUserId: string): boolean {
    return this.friendships.has(this.friendshipId(userId, otherUserId));
  }

  private getFriendRequest(
    requesterId: string,
    recipientId: string,
  ): FriendRequestRecord | undefined {
    return (
      this.friendRequests.get(this.friendRequestId(requesterId, recipientId)) ??
      Array.from(this.friendRequests.values()).find(
        (request) =>
          request.requesterId === requesterId &&
          request.recipientId === recipientId,
      )
    );
  }

  private friendRequestId(requesterId: string, recipientId: string): string {
    return `fr_${Buffer.from(
      JSON.stringify([requesterId, recipientId]),
    ).toString('base64url')}`;
  }

  private friendshipId(userA: string, userB: string): string {
    return `fs_${Buffer.from(JSON.stringify([userA, userB].sort())).toString(
      'base64url',
    )}`;
  }

  listCommunityFeedPosts(
    feed: CommunityFeedKind,
    viewerId: string,
  ): CommunityFeedPost[] {
    return this.communityFeedPosts
      .filter(
        (post) =>
          post.feed === feed &&
          (feed !== 'friends_wall' ||
            post.authorId === viewerId ||
            this.areFriends(viewerId, post.authorId)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((post) => {
        const author = this.users.get(post.authorId);
        return {
          ...post,
          ...(author
            ? {
                authorRole: author.role,
                authorGender: author.gender,
              }
            : {}),
          images: post.images ?? [],
          allowComments: post.allowComments ?? true,
          showReactionDetails: post.showReactionDetails ?? true,
          reactions: post.reactions ?? [],
          comments: post.comments ?? [],
        };
      })
      .slice(0, 100);
  }

  getCommunityFeedPostById(
    feed: CommunityFeedKind,
    postId: string,
  ): CommunityFeedPost | undefined {
    const post = this.communityFeedPosts.find(
      (post) => post.id === postId && post.feed === feed,
    );
    if (!post) return undefined;
    post.images ??= [];
    post.allowComments ??= true;
    post.showReactionDetails ??= true;
    post.reactions ??= [];
    post.comments ??= [];
    return post;
  }

  canViewCommunityFeedPost(viewerId: string, post: CommunityFeedPost): boolean {
    return (
      post.feed === 'news' ||
      post.authorId === viewerId ||
      this.areFriends(viewerId, post.authorId)
    );
  }

  getCommunityFeedUnreadCounts(userId: string): {
    friends_wall: number;
    news: number;
  } {
    const user = this.users.get(userId);
    if (!user) return { friends_wall: 0, news: 0 };

    const countUnread = (feed: CommunityFeedKind) => {
      const readAt = user.feedReadAt?.[feed] ?? '';
      return this.communityFeedPosts.filter(
        (post) =>
          post.feed === feed &&
          post.authorId !== userId &&
          (feed !== 'friends_wall' || this.areFriends(userId, post.authorId)) &&
          post.createdAt > readAt,
      ).length;
    };

    return {
      friends_wall: countUnread('friends_wall'),
      news: countUnread('news'),
    };
  }

  private parseSupportQueryCursor(
    cursor?: string,
  ): { updatedAt: string; id: string } | undefined {
    if (!cursor) return undefined;
    try {
      const [updatedAt, id] = JSON.parse(
        Buffer.from(cursor, 'base64url').toString('utf8'),
      ) as [string, string];
      return updatedAt && id ? { updatedAt, id } : undefined;
    } catch {
      return undefined;
    }
  }

  async listSupportQueriesPage(
    options: { senderId?: string; cursor?: string; limit?: number } = {},
  ): Promise<{ queries: SupportQueryItem[]; nextCursor?: string }> {
    const limit = Math.max(1, Math.min(100, options.limit ?? 50));
    const cursor = this.parseSupportQueryCursor(options.cursor);
    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.senderId) filter.senderId = options.senderId;
      if (cursor) {
        filter.$or = [
          { updatedAt: { $lt: cursor.updatedAt } },
          { updatedAt: cursor.updatedAt, _id: { $lt: cursor.id } },
        ];
      }
      const docs = await SupportQueryModel.find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean();
      const hasMore = docs.length > limit;
      const page = docs.slice(0, limit).map(
        (doc) =>
          ({
            ...doc,
            id: String(doc._id),
            replies: doc.replies ?? [],
            senderLastViewedAt: doc.senderLastViewedAt ?? doc.createdAt,
          }) as unknown as SupportQueryItem,
      );
      const last = page.at(-1);
      return {
        queries: page,
        ...(hasMore && last
          ? {
              nextCursor: Buffer.from(
                JSON.stringify([last.updatedAt, last.id]),
              ).toString('base64url'),
            }
          : {}),
      };
    }

    const all = [...this.supportQueries.values()]
      .filter(
        (query) => !options.senderId || query.senderId === options.senderId,
      )
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.id.localeCompare(left.id),
      );
    const afterCursor = cursor
      ? all.filter(
          (query) =>
            query.updatedAt < cursor.updatedAt ||
            (query.updatedAt === cursor.updatedAt && query.id < cursor.id),
        )
      : all;
    const page = afterCursor.slice(0, limit);
    const last = page.at(-1);
    return {
      queries: structuredClone(page),
      ...(last && afterCursor.length > limit
        ? {
            nextCursor: Buffer.from(
              JSON.stringify([last.updatedAt, last.id]),
            ).toString('base64url'),
          }
        : {}),
    };
  }

  async syncUserNotifications(
    userId: string,
    notifications: UserNotificationItem[],
  ): Promise<UserNotificationItem[]> {
    if (!this.users.has(userId)) {
      if (this.mode === 'mongodb') {
        await UserNotificationModel.deleteMany({ userId });
      }
      this.userNotifications.delete(userId);
      return [];
    }

    let items = this.userNotifications.get(userId) ?? new Map();
    if (this.mode === 'mongodb') {
      const docs = await UserNotificationModel.find({ userId })
        .sort({ createdAt: -1 })
        .limit(500)
        .lean();
      items = new Map(
        docs.map((doc) => [
          (doc.notification as UserNotificationItem).id,
          doc.notification as UserNotificationItem,
        ]),
      );
    }

    for (const notification of notifications) {
      const existing = items.get(notification.id);
      const openedAt =
        existing?.openedAt && notification.openedAt
          ? Date.parse(existing.openedAt) > Date.parse(notification.openedAt)
            ? existing.openedAt
            : notification.openedAt
          : (existing?.openedAt ?? notification.openedAt);
      items.set(notification.id, {
        ...existing,
        ...notification,
        read: Boolean(existing?.read || notification.read),
        opened: Boolean(existing?.opened || notification.opened),
        ...(openedAt ? { openedAt } : {}),
      });
    }

    const reconciledItems: UserNotificationItem[] = [];
    for (const notification of items.values()) {
      if (notification.category !== 'private_message') {
        reconciledItems.push(notification);
        continue;
      }
      const profile = notification.profiles?.[0];
      if (!profile) continue;
      const conversation = await this.getConversationForParticipants(
        userId,
        profile.userId,
      );
      if (conversation) reconciledItems.push(notification);
    }

    const sortedItems = reconciledItems
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 500);
    this.userNotifications.set(
      userId,
      new Map(
        sortedItems.map((notification) => [notification.id, notification]),
      ),
    );

    if (this.mode === 'mongodb') {
      await UserNotificationModel.deleteMany({ userId });
      if (sortedItems.length > 0) {
        await UserNotificationModel.bulkWrite(
          sortedItems.map((notification) => ({
            updateOne: {
              filter: { _id: `${userId}:${notification.id}` },
              update: {
                $set: {
                  userId,
                  notification,
                  createdAt: notification.createdAt,
                },
              },
              upsert: true,
            },
          })),
        );
      }
    }

    return structuredClone(sortedItems);
  }

  async broadcastUserNotification(
    notification: UserNotificationItem,
    silentUserId?: string,
  ): Promise<void> {
    const recipients = this.listUsers().filter(
      (user) => user.status !== 'banned',
    );
    for (const user of recipients) {
      const userNotification =
        user.id === silentUserId
          ? { ...notification, read: true }
          : notification;
      const items = this.userNotifications.get(user.id) ?? new Map();
      items.set(notification.id, structuredClone(userNotification));
      const retained = [...items.values()]
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .slice(0, 500);
      this.userNotifications.set(
        user.id,
        new Map(retained.map((item) => [item.id, item])),
      );
    }

    if (this.mode === 'mongodb' && recipients.length > 0) {
      await UserNotificationModel.bulkWrite(
        recipients.map((user) => {
          const userNotification =
            user.id === silentUserId
              ? { ...notification, read: true }
              : notification;
          return {
            updateOne: {
              filter: { _id: `${user.id}:${notification.id}` },
              update: {
                $set: {
                  userId: user.id,
                  notification: userNotification,
                  createdAt: notification.createdAt,
                },
              },
              upsert: true,
            },
          };
        }),
      );
    }
  }

  async getOpenSupportQueryCount(): Promise<number> {
    if (this.mode === 'mongodb') {
      return SupportQueryModel.countDocuments({ status: 'open' });
    }
    return [...this.supportQueries.values()].filter(
      (query) => query.status === 'open',
    ).length;
  }

  async getUnreadSupportQueryCount(senderId: string): Promise<number> {
    if (this.mode === 'mongodb') {
      return SupportQueryModel.countDocuments({
        senderId,
        $expr: {
          $gt: [
            {
              $max: {
                $map: {
                  input: { $ifNull: ['$replies', []] },
                  as: 'reply',
                  in: '$$reply.createdAt',
                },
              },
            },
            { $ifNull: ['$senderLastViewedAt', '$createdAt'] },
          ],
        },
      });
    }
    return [...this.supportQueries.values()].filter(
      (query) =>
        query.senderId === senderId &&
        query.replies.some(
          (reply) =>
            reply.createdAt > (query.senderLastViewedAt ?? query.createdAt),
        ),
    ).length;
  }

  async markSupportQueriesRead(senderId: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.mode === 'mongodb') {
      await SupportQueryModel.updateMany(
        { senderId },
        { $set: { senderLastViewedAt: now } },
      );
    }
    for (const query of this.supportQueries.values()) {
      if (query.senderId === senderId) query.senderLastViewedAt = now;
    }
  }

  async createSupportQuery(
    sender: UserRecord,
    subject: string,
    message: string,
  ): Promise<SupportQueryItem> {
    const now = new Date().toISOString();
    const query: SupportQueryItem = {
      id: `query_${randomUUID().replace(/-/g, '')}`,
      senderId: sender.id,
      senderUsername: sender.username,
      subject,
      message,
      status: 'open',
      replies: [],
      createdAt: now,
      updatedAt: now,
      senderLastViewedAt: now,
    };

    if (this.mode === 'mongodb') {
      await SupportQueryModel.create({ ...query, _id: query.id });
    }
    if (this.mode !== 'mongodb') this.supportQueries.set(query.id, query);
    return structuredClone(query);
  }

  async replyToSupportQuery(
    queryId: string,
    author: UserRecord,
    content: string,
  ): Promise<SupportQueryItem | undefined> {
    const reply: SupportQueryReply = {
      id: `reply_${randomUUID().replace(/-/g, '')}`,
      authorId: author.id,
      authorUsername: author.username,
      authorRole: author.role,
      content,
      createdAt: new Date().toISOString(),
    };
    const updatedAt = reply.createdAt;

    if (this.mode === 'mongodb') {
      const persisted = await SupportQueryModel.findOneAndUpdate(
        { _id: queryId },
        {
          $push: { replies: reply },
          $set: { status: 'answered', updatedAt },
        },
        { new: true },
      ).lean();
      if (!persisted) return undefined;
      const updated = {
        ...persisted,
        id: String(persisted._id),
        replies: persisted.replies ?? [],
        senderLastViewedAt: persisted.senderLastViewedAt ?? persisted.createdAt,
      } as unknown as SupportQueryItem;
      return structuredClone(updated);
    }

    const existing = this.supportQueries.get(queryId);
    if (!existing) return undefined;

    const updated: SupportQueryItem = {
      ...existing,
      status: 'answered',
      replies: [...existing.replies, reply],
      updatedAt,
    };
    this.supportQueries.set(queryId, updated);
    return structuredClone(updated);
  }

  async createCommunityFeedPost(
    feed: CommunityFeedKind,
    author: UserRecord,
    content: string,
    title?: string,
    options: {
      images?: CommunityFeedImage[];
      allowComments?: boolean;
      showReactionDetails?: boolean;
      isOfficial?: boolean;
    } = {},
  ): Promise<CommunityFeedPost> {
    const post: CommunityFeedPost = {
      id: `feed_${randomUUID().replace(/-/g, '')}`,
      feed,
      authorId: author.id,
      authorUsername: author.username,
      authorRole: author.role,
      authorGender: author.gender,
      isOfficial: options.isOfficial ?? false,
      ...(title ? { title } : {}),
      content,
      images: options.images ?? [],
      allowComments: options.allowComments ?? true,
      showReactionDetails: options.showReactionDetails ?? true,
      reactions: [],
      comments: [],
      createdAt: new Date().toISOString(),
    };

    if (this.mode === 'mongodb') {
      await CommunityFeedPostModel.create({ ...post, _id: post.id });
    }
    this.communityFeedPosts.unshift(post);
    if (this.communityFeedPosts.length > 500) {
      this.communityFeedPosts.length = 500;
    }
    return post;
  }

  async updateCommunityFeedPost(
    feed: CommunityFeedKind,
    postId: string,
    content: string,
    title?: string,
  ): Promise<CommunityFeedPost | undefined> {
    const post = this.getCommunityFeedPostById(feed, postId);
    if (!post) return undefined;

    if (this.mode === 'mongodb') {
      const $set: { content: string; title?: string } = { content };
      if (title !== undefined) $set.title = title;
      const result = await CommunityFeedPostModel.updateOne(
        { _id: post.id },
        { $set },
      );
      if (result.matchedCount !== 1) {
        throw new Error('Community post disappeared while saving its edit');
      }
    }

    post.content = content;
    if (title !== undefined) post.title = title;
    return post;
  }

  async setCommunityFeedReaction(
    feed: CommunityFeedKind,
    postId: string,
    reaction: CommunityReactionType,
    user: {
      userId: string;
      username: string;
      role: CommunityFeedReaction['role'];
      avatarUrl?: CommunityFeedReaction['avatarUrl'];
      avatarCrop?: CommunityFeedReaction['avatarCrop'];
    },
  ): Promise<CommunityFeedPost | undefined> {
    const post = this.getCommunityFeedPostById(feed, postId);
    if (!post) return undefined;

    const current = post.reactions.find((item) => item.userId === user.userId);
    const reactions = post.reactions.filter(
      (item) => item.userId !== user.userId,
    );
    if (current?.reaction !== reaction) {
      reactions.push({
        ...user,
        reaction,
        createdAt: new Date().toISOString(),
      });
    }

    if (this.mode === 'mongodb') {
      const result = await CommunityFeedPostModel.updateOne(
        { _id: post.id },
        { $set: { reactions } },
      );
      if (result.matchedCount !== 1) {
        throw new Error('News post disappeared while saving its reaction');
      }
    }
    post.reactions = reactions;
    return post;
  }

  async addCommunityFeedComment(
    feed: CommunityFeedKind,
    postId: string,
    user: {
      userId: string;
      username: string;
      role: CommunityFeedComment['role'];
      avatarUrl?: CommunityFeedComment['avatarUrl'];
      avatarCrop?: CommunityFeedComment['avatarCrop'];
    },
    content: string,
  ): Promise<CommunityFeedPost | undefined> {
    const post = this.getCommunityFeedPostById(feed, postId);
    if (!post || !post.allowComments || post.comments.length >= 500) {
      return undefined;
    }

    const comment: CommunityFeedComment = {
      id: `comment_${randomUUID().replace(/-/g, '')}`,
      ...user,
      content,
      createdAt: new Date().toISOString(),
    };
    const comments = [...post.comments, comment];

    if (this.mode === 'mongodb') {
      const result = await CommunityFeedPostModel.updateOne(
        { _id: post.id },
        { $set: { comments } },
      );
      if (result.matchedCount !== 1) {
        throw new Error('News post disappeared while saving its comment');
      }
    }
    post.comments = comments;
    return post;
  }

  async markCommunityFeedRead(
    userId: string,
    feed: CommunityFeedKind,
    readThroughAt: string,
  ): Promise<void> {
    const latestPost = this.listCommunityFeedPosts(feed, userId)[0];
    const requestedTime = Date.parse(readThroughAt);
    const latestTime = latestPost ? Date.parse(latestPost.createdAt) : 0;
    const safeReadThrough = new Date(
      Math.max(0, Math.min(requestedTime, latestTime)),
    ).toISOString();
    await this.updateUser(userId, (user) => {
      user.feedReadAt = {
        ...user.feedReadAt,
        [feed]: safeReadThrough,
      };
    });
  }

  async createUser(user: UserRecord): Promise<UserRecord> {
    const normalized = normalizeUser(user);
    await this.persistUser(normalized);
    await this.recordRankedActivity(normalized, {});
    return normalized;
  }

  async updateUser(
    userId: string,
    updater: (u: UserRecord) => void,
  ): Promise<UserRecord | null> {
    const existing = this.users.get(userId);
    if (!existing) return null;
    const previousExperience =
      existing.experiencePoints ?? existing.validMessages;
    const previousValidMessages = existing.validMessages;
    const previousUsername = existing.username;
    const previousEmail = existing.email;
    updater(existing);
    if (existing.ageRange && !VALID_AGE_RANGES.has(existing.ageRange)) {
      delete existing.ageRange;
    }
    existing.rewardTier = computeTierForPoints(
      existing.rankingPoints,
      this.rewardConfig.tiers,
    );
    if (
      previousUsername !== existing.username ||
      previousEmail !== existing.email
    ) {
      this.rebuildUserIndexes();
    }
    this.evaluateAchievements(existing);
    await this.persistUser(existing);
    await this.recordRankedActivity(existing, {
      validPublicMessages: Math.max(
        0,
        existing.validMessages - previousValidMessages,
      ),
      xpMessages: Math.max(
        0,
        (existing.experiencePoints ?? existing.validMessages) -
          previousExperience,
      ),
    });
    return existing;
  }

  private evaluateAchievements(user: UserRecord): void {
    for (const ach of this.achievements) {
      if (user.unlockedAchievements.includes(ach.id)) continue;
      if (ach.metric === 'event') continue;
      const value = user[ach.metric];
      if (typeof value === 'number' && value >= ach.target) {
        user.unlockedAchievements.push(ach.id);
      }
    }
  }

  getTierAllowance(tier: RewardTier): TierAllowance {
    return (
      this.rewardConfig.tiers.find((t) => t.tier === tier) ??
      this.rewardConfig.tiers[0]!
    );
  }

  // Bounded Gold reward helper
  async awardBoundedGold(
    userId: string,
    amount: number,
    options?: { isMessageReward?: boolean; dateKey?: string },
  ): Promise<{ awarded: number; capped: boolean }> {
    const user = this.users.get(userId);
    if (!user || amount <= 0) return { awarded: 0, capped: false };

    const today = options?.dateKey ?? new Date().toISOString().slice(0, 10);
    if (user.goldLastEarnedDate !== today) {
      user.goldEarnedToday = 0;
      user.goldMessageEarnedToday = 0;
      user.goldLastEarnedDate = today;
    }

    const allowance = this.getTierAllowance(user.rewardTier);
    let remaining = Math.max(0, allowance.dailyGoldCap - user.goldEarnedToday);
    if (options?.isMessageReward) {
      remaining = Math.min(
        remaining,
        Math.max(
          0,
          this.rewardConfig.dailyMessageGoldCap -
            (user.goldMessageEarnedToday ?? 0),
        ),
      );
    }
    if (remaining <= 0) {
      return { awarded: 0, capped: true };
    }

    const granted = Math.min(amount, remaining);

    user.goldEarnedTotal = this.getGoldEarnedTotal(user) + granted;
    user.gold += granted;
    user.goldEarnedToday += granted;
    if (options?.isMessageReward) {
      user.goldMessageEarnedToday =
        (user.goldMessageEarnedToday ?? 0) + granted;
    }
    user.rankingPoints += granted;
    user.rewardTier = computeTierForPoints(
      user.rankingPoints,
      this.rewardConfig.tiers,
    );
    this.evaluateAchievements(user);
    await this.persistUser(user);
    await this.recordRankedActivity(user, {});
    return { awarded: granted, capped: granted < amount };
  }

  async transferGold(
    senderId: string,
    recipientId: string,
    amount: number,
  ): Promise<{ sender: UserRecord; recipient: UserRecord } | null> {
    const sender = this.users.get(senderId);
    const recipient = this.users.get(recipientId);
    if (
      !sender ||
      !recipient ||
      senderId === recipientId ||
      recipient.role === 'GUEST' ||
      recipient.status === 'banned' ||
      !Number.isSafeInteger(amount) ||
      amount < 1000 ||
      sender.gold < amount
    ) {
      return null;
    }
    sender.goldEarnedTotal ??= this.getGoldEarnedTotal(sender);
    recipient.goldEarnedTotal ??= this.getGoldEarnedTotal(recipient);

    if (this.mode === 'mongodb') {
      const debited = await UserModel.findOneAndUpdate(
        { _id: senderId, gold: { $gte: amount } },
        {
          $inc: { gold: -amount },
          $set: { goldEarnedTotal: sender.goldEarnedTotal },
        },
        { new: true },
      ).lean();
      if (!debited) return null;
      sender.gold = debited.gold;

      let credited;
      try {
        credited = await UserModel.findOneAndUpdate(
          {
            _id: recipientId,
            role: { $ne: 'GUEST' },
            status: { $ne: 'banned' },
          },
          {
            $inc: { gold: amount },
            $set: { goldEarnedTotal: recipient.goldEarnedTotal },
          },
          { new: true },
        ).lean();
      } catch (error) {
        const refunded = await UserModel.findOneAndUpdate(
          { _id: senderId },
          { $inc: { gold: amount } },
          { new: true },
        ).lean();
        if (!refunded) {
          throw new Error(
            'Gold transfer failed and the sender refund was not confirmed',
          );
        }
        sender.gold = refunded.gold;
        throw error;
      }

      if (!credited) {
        const refunded = await UserModel.findOneAndUpdate(
          { _id: senderId },
          { $inc: { gold: amount } },
          { new: true },
        ).lean();
        if (!refunded) {
          throw new Error(
            'Gold transfer failed and the sender refund was not confirmed',
          );
        }
        sender.gold = refunded.gold;
        return null;
      }

      recipient.gold = credited.gold;
      await Promise.all([
        this.recordRankedActivity(sender, {}),
        this.recordRankedActivity(recipient, {}),
      ]);
      return { sender, recipient };
    }

    sender.gold -= amount;
    recipient.gold += amount;
    await Promise.all([this.persistUser(sender), this.persistUser(recipient)]);
    await Promise.all([
      this.recordRankedActivity(sender, {}),
      this.recordRankedActivity(recipient, {}),
    ]);
    return { sender, recipient };
  }

  async recordGifShare(userId: string): Promise<void> {
    const user = this.users.get(userId);
    if (!user) return;
    const today = new Date().toISOString().slice(0, 10);
    if (user.gifsLastDate !== today) {
      user.gifsSharedToday = 0;
      user.gifsLastDate = today;
    }
    const allowance = this.getTierAllowance(user.rewardTier);
    const earnsRankPoints = user.gifsSharedToday < allowance.gifsPerDay;
    user.gifsSharedToday += 1;
    user.gifsShared += 1;
    if (earnsRankPoints) user.rankingPoints += 5;
    user.rewardTier = computeTierForPoints(
      user.rankingPoints,
      this.rewardConfig.tiers,
    );
    this.evaluateAchievements(user);
    await this.persistUser(user);
  }

  // --- Config & Permissions ---
  getRewardConfig(): RewardConfigData {
    return this.rewardConfig;
  }

  async updateRewardConfig(next: RewardConfigData): Promise<RewardConfigData> {
    this.rewardConfig = next;
    await this.persistSingleton('rewardConfig', next);
    return this.rewardConfig;
  }

  getSiteSettings(): SiteSettingsData {
    return this.siteSettings;
  }

  getFmRadioStation(): FmRadioStation {
    return { ...this.fmRadioStation };
  }

  async setFmRadioStation(
    station: Omit<FmRadioStation, 'updatedAt'>,
  ): Promise<FmRadioStation> {
    this.fmRadioStation = {
      ...station,
      updatedAt: new Date().toISOString(),
    };
    await this.persistSingleton('fmRadioStation', this.fmRadioStation);
    return this.getFmRadioStation();
  }

  async updateSiteSettings(next: SiteSettingsData): Promise<SiteSettingsData> {
    this.siteSettings = next;
    await this.persistSingleton('siteSettings', next);
    return this.siteSettings;
  }

  getStaffRoomSecretConfig(): {
    passwordHash: string;
    version: number;
  } | null {
    return this.staffRoomSecret ? { ...this.staffRoomSecret } : null;
  }

  async setStaffRoomSecretHash(passwordHash: string): Promise<void> {
    const next = {
      passwordHash,
      version: (this.staffRoomSecret?.version ?? 0) + 1,
    };
    await this.persistSingleton('staffRoomSecret', next);
    this.staffRoomSecret = next;
  }

  getAchievements(): AchievementDef[] {
    return this.achievements;
  }

  getRewardNotificationCounts(
    userId: string,
  ): { unseenCount: number; unclaimedCount: number } | null {
    const user = this.users.get(userId);
    if (!user) return null;

    const unlocked = user.unlockedAchievements ?? [];
    const claimed = new Set(user.claimedAchievementIds ?? []);
    const seen = new Set(user.seenAchievementIds ?? []);
    return {
      unseenCount: unlocked.filter((id) => !seen.has(id)).length,
      unclaimedCount: unlocked.filter((id) => !claimed.has(id)).length,
    };
  }

  async markAchievementsSeen(userId: string): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user) return false;

    const seen = new Set(user.seenAchievementIds ?? []);
    const previousCount = seen.size;
    for (const id of user.unlockedAchievements ?? []) seen.add(id);
    if (seen.size === previousCount) return true;

    user.seenAchievementIds = [...seen];
    await this.persistUser(user);
    return true;
  }

  async claimAchievement(
    userId: string,
    achievementId: string,
  ): Promise<
    | { status: 'claimed'; user: UserRecord; awardedGold: number }
    | { status: 'already_claimed' | 'not_unlocked' | 'not_found' }
  > {
    const user = this.users.get(userId);
    const achievement = this.achievements.find(
      (item) => item.id === achievementId,
    );
    if (!achievement) return { status: 'not_found' };
    if (!user) return { status: 'not_unlocked' };
    if (!(user.unlockedAchievements ?? []).includes(achievementId)) {
      return { status: 'not_unlocked' };
    }

    const claimed = user.claimedAchievementIds ?? [];
    if (claimed.includes(achievementId)) {
      return { status: 'already_claimed' };
    }

    const awardedGold = achievement.goldBonus;
    user.claimedAchievementIds = [...claimed, achievementId];
    user.goldEarnedTotal = this.getGoldEarnedTotal(user) + awardedGold;
    user.gold += awardedGold;
    user.rankingPoints += awardedGold;
    user.rewardTier = computeTierForPoints(
      user.rankingPoints,
      this.rewardConfig.tiers,
    );
    this.evaluateAchievements(user);
    await this.persistUser(user);
    await this.recordRankedActivity(user, {});
    return { status: 'claimed', user, awardedGold };
  }

  getPermissionMatrix(): PermissionMatrixEntry[] {
    return this.permissionMatrix;
  }

  async updatePermissionMatrix(
    next: PermissionMatrixEntry[],
  ): Promise<PermissionMatrixEntry[]> {
    this.permissionMatrix = next;
    await this.persistSingleton('permissionMatrix', next);
    return this.permissionMatrix;
  }

  // --- Private Messaging (100-message cap per conversation) ---
  async listConversationsForUserOnDemand(userId: string): Promise<
    Array<{
      conversationId: string;
      peer: PublicUserSummary;
      unreadCount: number;
      lastMessageText: string;
      lastMessageAt: string;
    }>
  > {
    if (this.mode !== 'mongodb') return this.listConversationsForUser(userId);
    const results: Array<{
      conversationId: string;
      peer: PublicUserSummary;
      unreadCount: number;
      lastMessageText: string;
      lastMessageAt: string;
    }> = [];

    const conversations = (
      await PrivateConversationModel.find({
        participants: userId,
      })
        .sort({ updatedAt: -1, _id: -1 })
        .lean()
    ).map(
      (doc) =>
        ({
          ...doc,
          id: String(doc._id),
          unreadCounts: doc.unreadCounts ?? {},
          clearedBefore: doc.clearedBefore ?? {},
        }) as unknown as PrivateConversationRecord,
    );

    for (const conv of conversations) {
      if (!conv) continue;
      const peerId = conv.participants.find((p) => p !== userId);
      if (!peerId) continue;
      const peer = this.users.get(peerId);
      const guestPeer = peer ? undefined : this.getGuestSummaryById(peerId);
      const peerSummary = peer
        ? toPublicUser(peer, peerId)
        : (guestPeer ?? conv.participantSummaries?.[peerId]);
      if (!peerSummary) continue;

      const clearedAt = conv.clearedBefore[userId];
      const hasVisibleMessage = !clearedAt || conv.lastMessageAt > clearedAt;

      results.push({
        conversationId: conv.id,
        peer: peerSummary,
        unreadCount: conv.unreadCounts[userId] ?? 0,
        lastMessageText: hasVisibleMessage
          ? conv.lastMessageText
          : 'No messages yet',
        lastMessageAt: hasVisibleMessage ? conv.lastMessageAt : conv.updatedAt,
      });
    }

    return results.sort((a, b) =>
      b.lastMessageAt.localeCompare(a.lastMessageAt),
    );
  }

  listConversationsForUser(userId: string): Array<{
    conversationId: string;
    peer: PublicUserSummary;
    unreadCount: number;
    lastMessageText: string;
    lastMessageAt: string;
  }> {
    const results: Array<{
      conversationId: string;
      peer: PublicUserSummary;
      unreadCount: number;
      lastMessageText: string;
      lastMessageAt: string;
    }> = [];
    for (const conversationId of this.conversationIdsByUser.get(userId) ?? []) {
      const conv = this.conversations.get(conversationId);
      if (!conv) continue;
      const peerId = conv.participants.find(
        (participant) => participant !== userId,
      );
      if (!peerId) continue;
      const peer = this.users.get(peerId);
      const guestPeer = peer ? undefined : this.getGuestSummaryById(peerId);
      const peerSummary = peer
        ? toPublicUser(peer, peerId)
        : (guestPeer ?? conv.participantSummaries?.[peerId]);
      if (!peerSummary) continue;
      const clearedAt = conv.clearedBefore[userId];
      const hasVisibleMessage = !clearedAt || conv.lastMessageAt > clearedAt;
      results.push({
        conversationId: conv.id,
        peer: peerSummary,
        unreadCount: conv.unreadCounts[userId] ?? 0,
        lastMessageText: hasVisibleMessage
          ? conv.lastMessageText
          : 'No messages yet',
        lastMessageAt: hasVisibleMessage ? conv.lastMessageAt : conv.updatedAt,
      });
    }
    return results.sort((left, right) =>
      right.lastMessageAt.localeCompare(left.lastMessageAt),
    );
  }

  getConversationMessages(
    userId: string,
    peerId: string,
    after?: string,
  ): PrivateMessageItem[] {
    const convId = makeConversationId(userId, peerId);
    const conv = this.conversations.get(convId);
    const all = this.pmMessages.get(convId) ?? [];
    const clearedAt = conv?.clearedBefore[userId];
    const visible = all.filter(
      (m) =>
        (m.readAt
          ? !m.expiresAt || m.expiresAt > new Date().toISOString()
          : !m.maximumExpiresAt ||
            m.maximumExpiresAt > new Date().toISOString()) &&
        (!clearedAt || m.createdAt > clearedAt) &&
        (!after || m.createdAt >= after),
    );
    if (after) return visible;
    const recent = visible.slice(-MAX_PM_MESSAGES_PER_CONVERSATION);
    const unread = visible.filter((message) => !message.readAt);
    const ids = new Set(recent.map((message) => message.id));
    return [
      ...recent,
      ...unread.filter((message) => !ids.has(message.id)),
    ].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  getCachedPrivateMessageById(
    userId: string,
    peerId: string,
    messageId: string,
  ): PrivateMessageItem | null {
    const conversationId = makeConversationId(userId, peerId);
    const message =
      this.pmMessagesById.get(messageId) ??
      this.pmMessages
        .get(conversationId)
        ?.find((item) => item.id === messageId);
    const clearedAt =
      this.conversations.get(conversationId)?.clearedBefore[userId];
    const now = new Date().toISOString();
    if (
      !message ||
      message.conversationId !== conversationId ||
      (clearedAt && message.createdAt <= clearedAt) ||
      (message.readAt
        ? Boolean(message.expiresAt && message.expiresAt <= now)
        : Boolean(message.maximumExpiresAt && message.maximumExpiresAt <= now))
    )
      return null;
    return message;
  }

  private cachePrivateMessages(messages: PrivateMessageItem[]): void {
    for (const message of messages)
      this.pmMessagesById.set(message.id, message);
    while (this.pmMessagesById.size > 2_000) {
      const oldest = this.pmMessagesById.keys().next().value;
      if (!oldest) break;
      this.pmMessagesById.delete(oldest);
    }
  }

  async getPrivateMessageById(
    userId: string,
    peerId: string,
    messageId: string,
  ): Promise<PrivateMessageItem | null> {
    const conversationId = makeConversationId(userId, peerId);
    if (this.mode !== 'mongodb') {
      return (
        this.getConversationMessages(userId, peerId).find(
          (message) => message.id === messageId,
        ) ?? null
      );
    }

    const clearedAt = (await this.getConversationOnDemand(conversationId))
      ?.clearedBefore[userId];
    const doc = await PrivateMessageModel.findOne({
      _id: messageId,
      conversationId,
      $or: [
        {
          readAt: { $exists: true, $ne: null },
          expiresAt: { $gt: new Date().toISOString() },
        },
        {
          $or: [{ readAt: { $exists: false } }, { readAt: null }],
          maximumExpiresAt: { $gt: new Date().toISOString() },
        },
        { expiresAt: { $exists: false }, maximumExpiresAt: { $exists: false } },
      ],
      ...(clearedAt ? { createdAt: { $gt: clearedAt } } : {}),
    }).lean();
    if (!doc) return null;
    const message = {
      ...doc,
      id: String(doc._id),
    } as unknown as PrivateMessageItem;
    this.cachePrivateMessages([message]);
    return message;
  }

  async listConversationMessages(
    userId: string,
    peerId: string,
    after?: string,
  ): Promise<PrivateMessageItem[]> {
    if (this.mode !== 'mongodb') {
      return this.getConversationMessages(userId, peerId, after);
    }

    const convId = makeConversationId(userId, peerId);
    const conv = await this.getConversationOnDemand(convId);
    const createdAt: { $gt?: string; $gte?: string } = {};
    const clearedAt = conv?.clearedBefore[userId];
    if (clearedAt) createdAt.$gt = clearedAt;
    if (after) createdAt.$gte = after;
    const visibleFilter = {
      conversationId: convId,
      $or: [
        {
          readAt: { $exists: true, $ne: null },
          expiresAt: { $gt: new Date().toISOString() },
        },
        {
          $or: [{ readAt: { $exists: false } }, { readAt: null }],
          maximumExpiresAt: { $gt: new Date().toISOString() },
        },
        { expiresAt: { $exists: false }, maximumExpiresAt: { $exists: false } },
      ],
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    };
    const [recentDocs, unreadDocs] = await Promise.all([
      PrivateMessageModel.find(visibleFilter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(MAX_PM_MESSAGES_PER_CONVERSATION)
        .lean(),
      after
        ? Promise.resolve([])
        : PrivateMessageModel.find({
            ...visibleFilter,
            $and: [
              {
                $or: [
                  {
                    readAt: { $exists: true, $ne: null },
                    expiresAt: { $gt: new Date().toISOString() },
                  },
                  {
                    $or: [{ readAt: { $exists: false } }, { readAt: null }],
                    maximumExpiresAt: { $gt: new Date().toISOString() },
                  },
                  {
                    expiresAt: { $exists: false },
                    maximumExpiresAt: { $exists: false },
                  },
                ],
              },
              { $or: [{ readAt: { $exists: false } }, { readAt: null }] },
            ],
          })
            .sort({ createdAt: 1, _id: 1 })
            .lean(),
    ]);
    const docsById = new Map(
      [...recentDocs, ...unreadDocs].map((doc) => [String(doc._id), doc]),
    );
    const messages = Array.from(docsById.values())
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(
        (doc) =>
          ({ ...doc, id: String(doc._id) }) as unknown as PrivateMessageItem,
      );
    this.cachePrivateMessages(messages);
    return messages;
  }

  createRealtimePrivateMessage(
    senderId: string,
    recipientId: string,
    text: string,
    attachments: PrivateMessageItem['attachments'],
    replyTo: ReplyRef | undefined,
    clientMessageId: string,
    participantSummaries?: Record<string, PublicUserSummary>,
  ): {
    message: PrivateMessageItem;
    conversation: PrivateConversationRecord;
    queued: boolean;
    reachedLevel: number | null;
  } {
    const convId = makeConversationId(senderId, recipientId);
    const idempotencyKey = `${senderId}:${clientMessageId}`;
    const prior = this.pmClientMessageIds.get(idempotencyKey);
    if (prior) {
      const conversation = this.conversations.get(convId);
      if (conversation) {
        return {
          message: prior,
          conversation,
          queued: true,
          reachedLevel: null,
        };
      }
    }
    const now = new Date().toISOString();
    const message: PrivateMessageItem = {
      id: `pm_${createHash('sha256').update(`${senderId}:${clientMessageId}`).digest('hex')}`,
      conversationId: convId,
      senderId,
      recipientId,
      text,
      attachments,
      ...(replyTo ? { replyTo } : {}),
      createdAt: now,
      expiresAt: new Date(
        Date.parse(now) + config.CHAT_HISTORY_RETENTION_DAYS * UTC_DAY_MS,
      ).toISOString(),
      maximumExpiresAt: new Date(
        Date.parse(now) + config.CHAT_UNREAD_MAX_RETENTION_DAYS * UTC_DAY_MS,
      ).toISOString(),
      clientMessageId,
    };
    let conversation = this.conversations.get(convId);
    if (!conversation) {
      conversation = {
        id: convId,
        participants: [senderId, recipientId].sort() as [string, string],
        participantSummaries,
        unreadCounts: { [senderId]: 0, [recipientId]: 0 },
        clearedBefore: {},
        lastMessageText: '',
        lastMessageAt: now,
        updatedAt: now,
      };
    } else if (participantSummaries) {
      conversation.participantSummaries = {
        ...conversation.participantSummaries,
        ...participantSummaries,
      };
    }
    conversation.unreadCounts[recipientId] =
      (conversation.unreadCounts[recipientId] ?? 0) + 1;
    conversation.lastMessageText =
      text || `[${attachments[0]?.kind ?? 'media'}]`;
    conversation.lastMessageAt = now;
    conversation.updatedAt = now;
    this.conversations.set(convId, conversation);
    this.indexConversation(conversation);
    if (this.mode !== 'mongodb') {
      const messages = this.pmMessages.get(convId) ?? [];
      messages.push(message);
      while (messages.length > MAX_PM_MESSAGES_PER_CONVERSATION) {
        const oldestRead = messages.findIndex((item) => Boolean(item.readAt));
        if (oldestRead < 0) break;
        messages.splice(oldestRead, 1);
      }
      this.pmMessages.set(convId, messages);
    }
    this.pmClientMessageIds.set(idempotencyKey, message);
    this.cachePrivateMessages([message]);
    while (this.pmClientMessageIds.size > 2_000) {
      const oldest = this.pmClientMessageIds.keys().next().value;
      if (!oldest) break;
      this.pmClientMessageIds.delete(oldest);
    }
    let reachedLevel: number | null = null;
    const sender = this.users.get(senderId);
    if (sender) {
      const previousLevel = getLevelProgress(
        sender.experiencePoints ?? sender.validMessages,
      ).level;
      const update = this.updateUser(senderId, (user) => {
        user.experiencePoints =
          (user.experiencePoints ?? user.validMessages) + 1;
        user.lastActiveAt = now;
      });
      const updatedSender = this.users.get(senderId);
      if (updatedSender) {
        const nextLevel = getLevelProgress(
          updatedSender.experiencePoints ?? updatedSender.validMessages,
        ).level;
        if (nextLevel > previousLevel) reachedLevel = nextLevel;
      }
      void update.catch((error) =>
        console.error('Unable to persist private-message activity:', error),
      );
    }
    let queued = true;
    if (this.mode === 'mongodb') {
      if (this.pendingPrivateMessages.length >= PM_PERSISTENCE_MAX_QUEUE) {
        queued = false;
        console.error(
          'Private-message persistence queue full; online message history may be lost',
          { queueLength: this.pendingPrivateMessages.length },
        );
      } else {
        this.pendingPrivateMessages.push({
          message,
          conversation: structuredClone(conversation),
          attempt: 0,
        });
        this.schedulePrivateMessageFlush();
      }
    }
    return { message, conversation, queued, reachedLevel };
  }

  private schedulePrivateMessageFlush(delay = PM_PERSISTENCE_FLUSH_MS): void {
    if (
      this.privateMessageFlushTimer ||
      this.pendingPrivateMessages.length === 0
    )
      return;
    this.privateMessageFlushTimer = setTimeout(() => {
      this.privateMessageFlushTimer = null;
      void this.flushPrivateMessagePersistence();
    }, delay);
    this.privateMessageFlushTimer.unref?.();
  }

  getPrivateMessagePersistenceQueueLength(): number {
    return this.pendingPrivateMessages.length;
  }

  async listPendingPrivateMessages(
    userId: string,
    limit = 100,
    after?: { createdAt: string; id: string },
  ): Promise<PrivateMessageItem[]> {
    const now = new Date().toISOString();
    if (this.mode !== 'mongodb') {
      return Array.from(this.pmMessages.values())
        .flat()
        .filter(
          (message) =>
            message.recipientId === userId &&
            !message.deliveredAt &&
            !message.readAt &&
            (!message.expiresAt || message.expiresAt > now) &&
            (!message.maximumExpiresAt || message.maximumExpiresAt > now),
        )
        .filter(
          (message) =>
            !after ||
            message.createdAt > after.createdAt ||
            (message.createdAt === after.createdAt && message.id > after.id),
        )
        .sort(
          (a, b) =>
            a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
        )
        .slice(0, limit);
    }
    const docs = await PrivateMessageModel.find({
      recipientId: userId,
      deliveredAt: { $exists: false },
      readAt: { $exists: false },
      $or: [
        { maximumExpiresAt: { $gt: now } },
        { maximumExpiresAt: { $exists: false } },
      ],
      ...(after
        ? {
            $and: [
              {
                $or: [
                  { createdAt: { $gt: after.createdAt } },
                  { createdAt: after.createdAt, _id: { $gt: after.id } },
                ],
              },
            ],
          }
        : {}),
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(limit)
      .lean();
    return docs.map(
      (doc) =>
        ({ ...doc, id: String(doc._id) }) as unknown as PrivateMessageItem,
    );
  }

  registerPrivateMessageForDelivery(message: PrivateMessageItem): void {
    this.pmClientMessageIds.set(
      `${message.senderId}:${message.clientMessageId ?? message.id}`,
      message,
    );
  }

  private async flushPrivateMessagePersistence(): Promise<void> {
    if (this.privateMessageFlushPromise) return this.privateMessageFlushPromise;
    const batch = this.pendingPrivateMessages.splice(
      0,
      PM_PERSISTENCE_BATCH_SIZE,
    );
    if (!batch.length) return;
    this.privateMessageFlushPromise = (async () => {
      const persistenceStartedAt = performance.now();
      try {
        await PrivateMessageModel.bulkWrite(
          batch.map(({ message }) => ({
            updateOne: {
              filter: { _id: message.id },
              update: { $setOnInsert: { ...message, _id: message.id } },
              upsert: true,
            },
          })),
          { ordered: false },
        );
        const readBeforeInsert = batch.filter(({ message }) => message.readAt);
        if (readBeforeInsert.length) {
          await PrivateMessageModel.bulkWrite(
            readBeforeInsert.map(({ message }) => ({
              updateOne: {
                filter: { _id: message.id },
                update: { $set: { readAt: message.readAt } },
              },
            })),
            { ordered: false },
          );
        }
        const newest = new Map<string, (typeof batch)[number]>();
        for (const item of batch) {
          const current = newest.get(item.conversation.id);
          if (!current || current.message.createdAt < item.message.createdAt)
            newest.set(item.conversation.id, item);
        }
        await PrivateConversationModel.bulkWrite(
          Array.from(newest.values(), ({ message, conversation }) => ({
            updateOne: {
              filter: { _id: conversation.id },
              update: {
                $set: {
                  participants: conversation.participants,
                  participantSummaries: conversation.participantSummaries ?? {},
                  [`unreadCounts.${message.recipientId}`]:
                    conversation.unreadCounts[message.recipientId],
                  lastMessageText: conversation.lastMessageText,
                  lastMessageAt: conversation.lastMessageAt,
                  updatedAt: conversation.updatedAt,
                },
                $setOnInsert: { clearedBefore: {} },
              },
              upsert: true,
            },
          })),
          { ordered: false },
        );
        console.info('Private-message persistence batch completed', {
          batchSize: batch.length,
          persistenceMs: Number(
            (performance.now() - persistenceStartedAt).toFixed(2),
          ),
          queueLength: this.pendingPrivateMessages.length,
        });
      } catch (error) {
        console.error('Private-message background persistence failed', {
          batchSize: batch.length,
          error,
        });
        for (const item of batch) {
          item.attempt += 1;
          if (
            item.attempt < 4 &&
            this.pendingPrivateMessages.length < PM_PERSISTENCE_MAX_QUEUE
          )
            this.pendingPrivateMessages.push(item);
          else
            console.error('Private-message persistence retry limit reached', {
              messageId: item.message.id,
            });
        }
      } finally {
        this.privateMessageFlushPromise = null;
        this.schedulePrivateMessageFlush(
          this.pendingPrivateMessages[0]?.attempt
            ? Math.min(5_000, 250 * 2 ** this.pendingPrivateMessages[0].attempt)
            : PM_PERSISTENCE_FLUSH_MS,
        );
      }
    })();
    return this.privateMessageFlushPromise;
  }

  acknowledgePrivateMessageDelivery(
    messageId: string,
    recipientId: string,
  ): { senderId: string; deliveredAt: string } | null {
    const entry = Array.from(this.pmClientMessageIds.values()).find(
      (message) =>
        message.id === messageId && message.recipientId === recipientId,
    );
    if (!entry || this.privateMessageDeliveryAcks.has(messageId)) return null;
    this.privateMessageDeliveryAcks.add(messageId);
    if (this.privateMessageDeliveryAcks.size > 4_000)
      this.privateMessageDeliveryAcks.delete(
        this.privateMessageDeliveryAcks.values().next().value!,
      );
    const deliveredAt = new Date().toISOString();
    entry.deliveredAt = deliveredAt;
    if (this.mode === 'mongodb') {
      void PrivateMessageModel.updateOne(
        { _id: messageId, recipientId, deliveredAt: { $exists: false } },
        { $set: { deliveredAt } },
      ).catch((error) =>
        console.error(
          'Unable to persist private-message delivery receipt:',
          error,
        ),
      );
    }
    return { senderId: entry.senderId, deliveredAt };
  }

  async addPrivateMessage(
    senderId: string,
    recipientId: string,
    text: string,
    attachments: PrivateMessageItem['attachments'] = [],
    replyTo?: ReplyRef,
    clientMessageId?: string,
    participantSummaries?: Record<string, PublicUserSummary>,
  ): Promise<{
    conversation: PrivateConversationRecord;
    message: PrivateMessageItem;
    reachedLevel: number | null;
  }> {
    const convId = makeConversationId(senderId, recipientId);
    await this.getConversationOnDemand(convId);
    const idempotencyKey = clientMessageId
      ? `${senderId}:${clientMessageId}`
      : '';
    if (idempotencyKey && this.mode === 'mongodb') {
      const existing = await PrivateMessageModel.findOne({
        senderId,
        clientMessageId,
      }).lean();
      if (existing) {
        const conversation = this.conversations.get(convId);
        if (conversation)
          return {
            conversation,
            message: {
              ...existing,
              id: String(existing._id),
            } as unknown as PrivateMessageItem,
            reachedLevel: null,
          };
      }
    }
    if (idempotencyKey) {
      const existingMessage = this.pmClientMessageIds.get(idempotencyKey);
      const existingConversation = this.conversations.get(convId);
      if (existingMessage && existingConversation) {
        return {
          conversation: existingConversation,
          message: existingMessage,
          reachedLevel: null,
        };
      }
    }
    const now = new Date().toISOString();

    let conv = this.conversations.get(convId);
    if (!conv) {
      conv = {
        id: convId,
        participants: [senderId, recipientId].sort() as [string, string],
        participantSummaries,
        unreadCounts: { [senderId]: 0, [recipientId]: 0 },
        clearedBefore: {},
        lastMessageText: text,
        lastMessageAt: now,
        updatedAt: now,
      };
    } else if (participantSummaries) {
      conv.participantSummaries = {
        ...conv.participantSummaries,
        ...participantSummaries,
      };
    }

    const message: PrivateMessageItem = {
      id: `pm_${randomUUID()}`,
      conversationId: convId,
      senderId,
      recipientId,
      text,
      attachments,
      ...(replyTo ? { replyTo } : {}),
      createdAt: now,
      expiresAt: new Date(
        Date.parse(now) + config.CHAT_HISTORY_RETENTION_DAYS * UTC_DAY_MS,
      ).toISOString(),
      maximumExpiresAt: new Date(
        Date.parse(now) + config.CHAT_UNREAD_MAX_RETENTION_DAYS * UTC_DAY_MS,
      ).toISOString(),
      ...(clientMessageId ? { clientMessageId } : {}),
    };

    if (this.mode !== 'mongodb') {
      const list = this.pmMessages.get(convId) ?? [];
      list.push(message);
      while (list.length > MAX_PM_MESSAGES_PER_CONVERSATION) {
        const oldestRead = list.findIndex((item) => Boolean(item.readAt));
        if (oldestRead < 0) break;
        list.splice(oldestRead, 1);
      }
      this.pmMessages.set(convId, list);
    }

    conv.unreadCounts[recipientId] = (conv.unreadCounts[recipientId] ?? 0) + 1;
    conv.lastMessageText = text || `[${attachments[0]?.kind ?? 'media'}]`;
    conv.lastMessageAt = now;
    conv.updatedAt = now;
    this.conversations.set(convId, conv);
    this.indexConversation(conv);

    if (this.mode === 'mongodb') {
      const { id, ...rest } = conv;
      await Promise.all([
        PrivateMessageModel.create({ ...message, _id: message.id }),
        PrivateConversationModel.updateOne(
          { _id: id },
          { $set: rest },
          { upsert: true },
        ),
      ]);
      void PrivateMessageModel.find({
        conversationId: convId,
        readAt: { $exists: true, $ne: null },
      })
        .sort({ createdAt: -1, _id: -1 })
        .skip(MAX_PM_MESSAGES_PER_CONVERSATION)
        .select('_id')
        .lean()
        .then((overflow) =>
          overflow.length > 0
            ? PrivateMessageModel.deleteMany({
                _id: { $in: overflow.map((item) => item._id) },
              })
            : undefined,
        )
        .catch((error) =>
          console.error('Unable to trim private message history:', error),
        );
    }

    let reachedLevel: number | null = null;
    const sender = this.users.get(senderId);
    if (sender) {
      const previousLevel = getLevelProgress(
        sender.experiencePoints ?? sender.validMessages,
      ).level;
      const update = this.updateUser(senderId, (user) => {
        user.experiencePoints =
          (user.experiencePoints ?? user.validMessages) + 1;
        user.lastActiveAt = now;
      });
      const updatedSender = this.users.get(senderId);
      if (updatedSender) {
        const nextLevel = getLevelProgress(
          updatedSender.experiencePoints ?? updatedSender.validMessages,
        ).level;
        if (nextLevel > previousLevel) reachedLevel = nextLevel;
      }
      void update.catch((error) =>
        console.error('Unable to persist private-message activity:', error),
      );
    }

    if (idempotencyKey) {
      this.pmClientMessageIds.set(idempotencyKey, message);
      while (this.pmClientMessageIds.size > 2000) {
        const oldestKey = this.pmClientMessageIds.keys().next().value;
        if (!oldestKey) break;
        this.pmClientMessageIds.delete(oldestKey);
      }
    }
    this.cachePrivateMessages([message]);

    return { conversation: conv, message, reachedLevel };
  }

  async markConversationRead(
    userId: string,
    peerId: string,
  ): Promise<string | null> {
    const convId = makeConversationId(userId, peerId);
    const conv = await this.getConversationOnDemand(convId);
    if (!conv) return null;
    // Most thread opens are repeat visits with no unread items. Avoid two
    // MongoDB writes on every such open; only persist a read transition when
    // the in-memory conversation index says there is something to acknowledge.
    if ((conv.unreadCounts[userId] ?? 0) <= 0) return null;
    conv.unreadCounts[userId] = 0;
    const now = new Date().toISOString();
    if (this.mode !== 'mongodb') {
      const list = this.pmMessages.get(convId) ?? [];
      for (const msg of list) {
        if (msg.recipientId === userId && !msg.readAt) {
          msg.readAt = now;
        }
      }
    }
    if (this.mode === 'mongodb') {
      for (const pending of this.pendingPrivateMessages) {
        if (pending.message.recipientId === userId && !pending.message.readAt) {
          pending.message.readAt = now;
          pending.conversation.unreadCounts[userId] = 0;
        }
      }
      try {
        await Promise.all([
          PrivateConversationModel.updateOne(
            { _id: convId },
            { $set: { [`unreadCounts.${userId}`]: 0 } },
          ),
          PrivateMessageModel.updateMany(
            {
              conversationId: convId,
              recipientId: userId,
              readAt: { $exists: false },
            },
            { $set: { readAt: now } },
          ),
        ]);
      } catch (error) {
        console.error('Unable to persist private-message read state:', error);
        throw error;
      }
    }
    return now;
  }

  async clearConversationForUser(
    userId: string,
    peerId: string,
  ): Promise<void> {
    const convId = makeConversationId(userId, peerId);
    const conv = await this.getConversationOnDemand(convId);
    if (!conv) return;
    const now = new Date().toISOString();
    conv.clearedBefore[userId] = now;
    conv.unreadCounts[userId] = 0;
    if (this.mode === 'mongodb') {
      await PrivateConversationModel.updateOne(
        { _id: convId },
        {
          $set: {
            [`clearedBefore.${userId}`]: now,
            [`unreadCounts.${userId}`]: 0,
          },
        },
      );
    }
  }

  async deletePrivateMessageForSender(
    senderId: string,
    recipientId: string,
    messageId: string,
  ): Promise<{
    message: PrivateMessageItem;
    conversation: PrivateConversationRecord;
  } | null> {
    const conversationId = makeConversationId(senderId, recipientId);
    const conversation = await this.getConversationOnDemand(conversationId);
    if (
      !conversation ||
      !conversation.participants.includes(senderId) ||
      !conversation.participants.includes(recipientId)
    ) {
      return null;
    }

    let message =
      this.getCachedPrivateMessageById(senderId, recipientId, messageId) ??
      (await this.getPrivateMessageById(senderId, recipientId, messageId));
    if (
      !message ||
      message.senderId !== senderId ||
      message.recipientId !== recipientId
    ) {
      return null;
    }

    if (this.mode === 'mongodb') {
      await this.flushPendingWrites();
      if (this.privateMessageFlushPromise) {
        await this.privateMessageFlushPromise;
      }
      const persistedMessage = await this.getPrivateMessageById(
        senderId,
        recipientId,
        messageId,
      );
      if (!persistedMessage) return null;
      message = persistedMessage;
      const deleted = await PrivateMessageModel.deleteOne({
        _id: messageId,
        conversationId,
        senderId,
      });
      if (deleted.deletedCount === 0) return null;
    }

    const now = new Date().toISOString();
    const messages = this.pmMessages.get(conversationId) ?? [];
    const remaining = messages.filter((item) => item.id !== messageId);
    this.pmMessages.set(conversationId, remaining);
    this.pmMessagesById.delete(messageId);
    this.privateMessageDeliveryAcks.delete(messageId);
    for (const [key, cachedMessage] of this.pmClientMessageIds) {
      if (cachedMessage.id === messageId) this.pmClientMessageIds.delete(key);
    }

    conversation.unreadCounts[recipientId] =
      this.mode === 'mongodb'
        ? await PrivateMessageModel.countDocuments({
            conversationId,
            recipientId,
            readAt: { $exists: false },
            $or: [
              { maximumExpiresAt: { $gt: now } },
              { maximumExpiresAt: { $exists: false } },
            ],
          })
        : remaining.filter(
            (item) =>
              item.recipientId === recipientId &&
              !item.readAt &&
              (!item.maximumExpiresAt || item.maximumExpiresAt > now),
          ).length;

    let latestMessage: PrivateMessageItem | undefined;
    if (this.mode === 'mongodb') {
      const latestDoc = await PrivateMessageModel.findOne({
        conversationId,
        $or: [
          {
            readAt: { $exists: true, $ne: null },
            expiresAt: { $gt: now },
          },
          {
            $or: [{ readAt: { $exists: false } }, { readAt: null }],
            maximumExpiresAt: { $gt: now },
          },
          {
            expiresAt: { $exists: false },
            maximumExpiresAt: { $exists: false },
          },
        ],
      })
        .sort({ createdAt: -1, _id: -1 })
        .lean();
      if (latestDoc) {
        latestMessage = {
          ...latestDoc,
          id: String(latestDoc._id),
        } as unknown as PrivateMessageItem;
      }
    } else {
      latestMessage = remaining
        .filter((item) =>
          item.readAt
            ? !item.expiresAt || item.expiresAt > now
            : !item.maximumExpiresAt || item.maximumExpiresAt > now,
        )
        .sort((left, right) =>
          right.createdAt.localeCompare(left.createdAt),
        )[0];
    }

    conversation.lastMessageText = latestMessage
      ? latestMessage.text ||
        `[${latestMessage.attachments[0]?.kind ?? 'media'}]`
      : '';
    conversation.lastMessageAt = latestMessage?.createdAt ?? now;
    conversation.updatedAt = latestMessage?.createdAt ?? now;
    this.conversations.set(conversationId, conversation);
    this.indexConversation(conversation);

    if (this.mode === 'mongodb') {
      await PrivateConversationModel.updateOne(
        { _id: conversationId },
        {
          $set: {
            [`unreadCounts.${recipientId}`]:
              conversation.unreadCounts[recipientId] ?? 0,
            lastMessageText: conversation.lastMessageText,
            lastMessageAt: conversation.lastMessageAt,
            updatedAt: conversation.updatedAt,
          },
        },
      );
    }

    return { message, conversation };
  }

  async deleteConversationForParticipants(
    userId: string,
    peerId: string,
  ): Promise<boolean> {
    const convId = makeConversationId(userId, peerId);
    const conversation = await this.getConversationOnDemand(convId);
    if (
      !conversation ||
      !conversation.participants.includes(userId) ||
      !conversation.participants.includes(peerId)
    ) {
      return false;
    }

    if (this.mode === 'mongodb') {
      await PrivateMessageModel.deleteMany({ conversationId: convId });
      await PrivateConversationModel.deleteOne({ _id: convId });
    }

    this.pmMessages.delete(convId);
    this.unindexConversation(conversation);
    this.conversations.delete(convId);
    return true;
  }

  getTotalUnreadPmCount(userId: string): number {
    if (!this.users.has(userId) && !this.getGuestSummaryById(userId)) {
      return 0;
    }
    const now = new Date().toISOString();
    return Array.from(this.pmMessages.values())
      .flat()
      .filter(
        (message) =>
          message.recipientId === userId &&
          !message.readAt &&
          (!message.maximumExpiresAt || message.maximumExpiresAt > now),
      ).length;
  }

  async getTotalUnreadPmCountOnDemand(userId: string): Promise<number> {
    if (this.mode !== 'mongodb') return this.getTotalUnreadPmCount(userId);
    const now = new Date().toISOString();
    return PrivateMessageModel.countDocuments({
      recipientId: userId,
      readAt: { $exists: false },
      $or: [
        { maximumExpiresAt: { $gt: now } },
        { maximumExpiresAt: { $exists: false } },
      ],
    });
  }

  // --- Media Metadata & BGM Pool ---
  listMediaMetadata(): MediaMetadataItem[] {
    return this.mediaItems.filter((m) => m.status === 'active');
  }

  async listMediaMetadataOnDemand(): Promise<MediaMetadataItem[]> {
    if (this.mode !== 'mongodb') return this.listMediaMetadata();
    const docs = await MediaMetadataModel.find({ status: 'active' }).lean();
    return docs.map(
      (doc) => ({ ...doc, id: String(doc._id) }) as MediaMetadataItem,
    );
  }

  getMediaMetadataById(id: string): MediaMetadataItem | undefined {
    return this.mediaItems.find(
      (item) => item.id === id && item.status === 'active',
    );
  }

  listOwnerMediaMetadata(
    ownerId: string,
    mediaType: MediaMetadataItem['mediaType'],
  ): MediaMetadataItem[] {
    return this.mediaItems.filter(
      (item) =>
        item.ownerId === ownerId &&
        item.mediaType === mediaType &&
        item.status === 'active',
    );
  }

  async getMediaMetadataByIdOnDemand(
    id: string,
  ): Promise<MediaMetadataItem | undefined> {
    if (this.mode !== 'mongodb') return this.getMediaMetadataById(id);
    const item = await MediaMetadataModel.findOne({
      _id: id,
      status: 'active',
    }).lean();
    return item
      ? ({ ...item, id: String(item._id) } as MediaMetadataItem)
      : undefined;
  }

  async listOwnerMediaMetadataOnDemand(
    ownerId: string,
    mediaType: MediaMetadataItem['mediaType'],
  ): Promise<MediaMetadataItem[]> {
    if (this.mode !== 'mongodb') {
      return this.listOwnerMediaMetadata(ownerId, mediaType);
    }
    const docs = await MediaMetadataModel.find({
      ownerId,
      mediaType,
      status: 'active',
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    return docs.map(
      (doc) => ({ ...doc, id: String(doc._id) }) as MediaMetadataItem,
    );
  }

  async listMediaMetadataPage(
    cursor?: string,
    limit = 100,
  ): Promise<{ items: MediaMetadataItem[]; nextCursor?: string }> {
    const safeLimit = Math.max(1, Math.min(200, limit));
    if (this.mode !== 'mongodb') {
      const sorted = this.listMediaMetadata().sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      );
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const items = sorted.slice(offset, offset + safeLimit);
      return {
        items,
        ...(offset + safeLimit < sorted.length
          ? { nextCursor: String(offset + safeLimit) }
          : {}),
      };
    }

    let after: { createdAt: string; id: string } | undefined;
    if (cursor) {
      try {
        const [createdAt, id] = JSON.parse(
          Buffer.from(cursor, 'base64url').toString('utf8'),
        ) as [string, string];
        if (createdAt && id) after = { createdAt, id };
      } catch {
        after = undefined;
      }
    }
    const filter: Record<string, unknown> = { status: 'active' };
    if (after) {
      filter.$or = [
        { createdAt: { $lt: after.createdAt } },
        { createdAt: after.createdAt, _id: { $lt: after.id } },
      ];
    }
    const docs = await MediaMetadataModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();
    const items = docs
      .slice(0, safeLimit)
      .map((doc) => ({ ...doc, id: String(doc._id) }) as MediaMetadataItem);
    const last = items.at(-1);
    return {
      items,
      ...(docs.length > safeLimit && last
        ? {
            nextCursor: Buffer.from(
              JSON.stringify([last.createdAt, last.id]),
            ).toString('base64url'),
          }
        : {}),
    };
  }

  getBgmPoolUsageBytes(): number {
    return this.mediaItems
      .filter((m) => m.mediaType === 'bgm' && m.status === 'active')
      .reduce((acc, item) => acc + item.sizeBytes, 0);
  }

  async getBgmPoolUsageBytesOnDemand(): Promise<number> {
    if (this.mode !== 'mongodb') return this.getBgmPoolUsageBytes();
    const [result] = await MediaMetadataModel.aggregate<{
      total: number;
    }>([
      { $match: { mediaType: 'bgm', status: 'active' } },
      { $group: { _id: null, total: { $sum: '$sizeBytes' } } },
    ]);
    return result?.total ?? 0;
  }

  async registerMediaMetadata(
    item: MediaMetadataItem,
  ): Promise<MediaMetadataItem> {
    if (
      item.mediaType === 'avatar' ||
      item.mediaType === 'bgm' ||
      item.mediaType === 'profile_background'
    ) {
      for (const existing of this.mediaItems) {
        if (
          existing.ownerId === item.ownerId &&
          existing.mediaType === item.mediaType &&
          existing.status === 'active'
        ) {
          existing.status = 'removed';
        }
      }
    }
    if (this.mode === 'mongodb') {
      if (
        item.mediaType === 'avatar' ||
        item.mediaType === 'bgm' ||
        item.mediaType === 'profile_background'
      ) {
        await MediaMetadataModel.updateMany(
          {
            ownerId: item.ownerId,
            mediaType: item.mediaType,
            status: 'active',
          },
          { $set: { status: 'removed' } },
        );
      }
      await MediaMetadataModel.create({ ...item, _id: item.id });
    } else {
      this.mediaItems.unshift(item);
    }
    return item;
  }

  async removeMediaMetadata(
    id: string,
    ownerId: string,
  ): Promise<MediaMetadataItem | undefined> {
    if (this.mode === 'mongodb') {
      const removed = await MediaMetadataModel.findOneAndUpdate(
        { _id: id, ownerId, status: 'active' },
        { $set: { status: 'removed' } },
        { new: true },
      ).lean();
      return removed
        ? ({ ...removed, id: String(removed._id) } as MediaMetadataItem)
        : undefined;
    }
    const item = this.mediaItems.find(
      (media) =>
        media.id === id &&
        media.ownerId === ownerId &&
        media.status === 'active',
    );
    if (!item) return undefined;
    item.status = 'removed';
    return item;
  }

  async removeOwnerBgm(ownerId: string): Promise<void> {
    if (this.mode === 'mongodb') {
      await MediaMetadataModel.updateMany(
        { ownerId, mediaType: 'bgm', status: 'active' },
        { $set: { status: 'removed' } },
      );
    } else {
      for (const existing of this.mediaItems) {
        if (existing.ownerId === ownerId && existing.mediaType === 'bgm') {
          existing.status = 'removed';
        }
      }
    }
  }

  // --- Reports & Audit Trail ---
  listReports(): ReportItem[] {
    return this.reports;
  }

  async getReportById(reportId: string): Promise<ReportItem | undefined> {
    if (this.mode !== 'mongodb') {
      return this.reports.find((report) => report.id === reportId);
    }
    const doc = await ReportModel.findById(reportId).lean();
    return doc
      ? ({
          ...doc,
          id: String(doc._id),
          attachments: doc.attachments ?? [],
          actionHistory: doc.actionHistory ?? [],
        } as unknown as ReportItem)
      : undefined;
  }

  async countOpenReports(): Promise<number> {
    if (this.mode === 'mongodb') {
      return ReportModel.countDocuments({ status: 'open' });
    }
    return this.reports.filter((report) => report.status === 'open').length;
  }

  async listReportsPage(
    options: {
      reporterId?: string;
      status?: ReportItem['status'];
      hasActions?: boolean;
      cursor?: string;
      limit?: number;
    } = {},
  ): Promise<{ reports: ReportItem[]; nextCursor?: string }> {
    const limit = Math.max(1, Math.min(100, options.limit ?? 50));
    let cursor: { createdAt: string; id: string } | undefined;
    if (options.cursor) {
      try {
        const [createdAt, id] = JSON.parse(
          Buffer.from(options.cursor, 'base64url').toString('utf8'),
        ) as [string, string];
        if (createdAt && id) cursor = { createdAt, id };
      } catch {
        cursor = undefined;
      }
    }

    if (this.mode === 'mongodb') {
      const filter: Record<string, unknown> = {};
      if (options.reporterId) filter.reporterId = options.reporterId;
      if (options.status) filter.status = options.status;
      if (options.hasActions) filter['actionHistory.0'] = { $exists: true };
      if (cursor) {
        filter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
        ];
      }
      const docs = await ReportModel.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean();
      const page = docs.slice(0, limit).map(
        (doc) =>
          ({
            ...doc,
            id: String(doc._id),
            attachments: doc.attachments ?? [],
            actionHistory: doc.actionHistory ?? [],
          }) as unknown as ReportItem,
      );
      const last = page.at(-1);
      return {
        reports: page,
        ...(docs.length > limit && last
          ? {
              nextCursor: Buffer.from(
                JSON.stringify([last.createdAt, last.id]),
              ).toString('base64url'),
            }
          : {}),
      };
    }

    const all = this.reports
      .filter(
        (report) =>
          (!options.reporterId || report.reporterId === options.reporterId) &&
          (!options.status || report.status === options.status) &&
          (!options.hasActions || Boolean(report.actionHistory?.length)),
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      );
    const afterCursor = cursor
      ? all.filter(
          (report) =>
            report.createdAt < cursor.createdAt ||
            (report.createdAt === cursor.createdAt && report.id < cursor.id),
        )
      : all;
    const page = afterCursor.slice(0, limit);
    const last = page.at(-1);
    return {
      reports: structuredClone(page),
      ...(afterCursor.length > limit && last
        ? {
            nextCursor: Buffer.from(
              JSON.stringify([last.createdAt, last.id]),
            ).toString('base64url'),
          }
        : {}),
    };
  }

  async createReport(
    report: Omit<ReportItem, 'id' | 'createdAt' | 'status'>,
  ): Promise<ReportItem> {
    const full: ReportItem = {
      ...report,
      actionHistory: report.actionHistory ?? [],
      id: `rep_${randomUUID().slice(0, 8)}`,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      await ReportModel.create({ ...full, _id: full.id });
    } else {
      this.reports.unshift(full);
    }
    return full;
  }

  async addReportAction(
    reportId: string,
    action: Omit<ReportActionItem, 'createdAt'>,
  ): Promise<ReportItem | null> {
    const fullAction: ReportActionItem = {
      ...action,
      createdAt: new Date().toISOString(),
    };
    if (this.mode === 'mongodb') {
      const updated = await ReportModel.findOneAndUpdate(
        { _id: reportId },
        { $push: { actionHistory: fullAction } },
        { new: true },
      ).lean();
      return updated
        ? ({
            ...updated,
            id: String(updated._id),
            attachments: updated.attachments ?? [],
            actionHistory: updated.actionHistory ?? [],
          } as unknown as ReportItem)
        : null;
    }
    const report = this.reports.find((item) => item.id === reportId);
    if (!report) return null;
    report.actionHistory ??= [];
    report.actionHistory.push(fullAction);
    return report;
  }

  async resolveReport(
    reportId: string,
    status: 'resolved' | 'dismissed',
    resolvedBy: string,
    resolutionNote?: string,
  ): Promise<ReportItem | null> {
    if (this.mode === 'mongodb') {
      const resolvedAt = new Date().toISOString();
      const updated = await ReportModel.findOneAndUpdate(
        { _id: reportId },
        {
          $set: {
            status,
            resolvedBy,
            resolutionNote,
            resolvedAt,
          },
        },
        { new: true },
      ).lean();
      return updated
        ? ({
            ...updated,
            id: String(updated._id),
            attachments: updated.attachments ?? [],
            actionHistory: updated.actionHistory ?? [],
          } as unknown as ReportItem)
        : null;
    }
    const found = this.reports.find((r) => r.id === reportId);
    if (!found) return null;
    found.status = status;
    found.resolvedBy = resolvedBy;
    found.resolutionNote = resolutionNote;
    found.resolvedAt = new Date().toISOString();
    return found;
  }

  listAuditEvents(limit = 100): AuditEventItem[] {
    return this.auditEvents.slice(0, limit);
  }

  async recordAudit(
    event: Omit<AuditEventItem, 'id' | 'createdAt'>,
  ): Promise<AuditEventItem> {
    const full: AuditEventItem = {
      ...event,
      id: `aud_${randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.auditEvents.unshift(full);
    if (this.auditEvents.length > 500) {
      this.auditEvents.length = 500;
    }
    if (this.mode === 'mongodb') {
      await AuditEventModel.create({ ...full, _id: full.id });
    }
    return full;
  }

  private getDailyRankedScore(activity: RankedDailyActivityRecord): number {
    const validMessages = Math.min(
      100,
      Math.max(0, activity.validPublicMessages),
    );
    return validMessages * 0.22;
  }

  private getRankedActivitiesForRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): RankedDailyActivityRecord[] {
    const activities = this.rankedActivityByUser.get(userId) ?? [];
    let low = 0;
    let high = activities.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (activities[middle]!.date < startDate) low = middle + 1;
      else high = middle;
    }
    const startIndex = low;
    while (low < activities.length && activities[low]!.date <= endDate) {
      low += 1;
    }
    return activities.slice(startIndex, low);
  }

  private getRankedDailyScoreForRange(
    user: UserRecord,
    startDate: string,
    endDate: string,
  ): number {
    let score = 0;
    for (const activity of this.getRankedActivitiesForRange(
      user.id,
      startDate,
      endDate,
    )) {
      score += this.getDailyRankedScore(activity);
    }

    const streakDates = new Set<string>();
    const checkinDates = new Set(user.dailyCheckinDates ?? []);
    if (user.dailyCheckinDate) checkinDates.add(user.dailyCheckinDate);
    for (const checkinDate of checkinDates) {
      if (!isUtcDateKey(checkinDate)) continue;
      if (checkinDate >= startDate && checkinDate <= endDate) {
        streakDates.add(checkinDate);
      }
      const followingDate = addUtcDays(checkinDate, 1);
      if (followingDate >= startDate && followingDate <= endDate) {
        streakDates.add(followingDate);
      }
    }
    for (const date of streakDates) {
      score += getStreakAtDate(user, date) * 0.55;
    }
    return score;
  }

  private getRankedGiftValueForRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): number {
    let giftValue = 0;
    for (const activity of this.getRankedActivitiesForRange(
      userId,
      startDate,
      endDate,
    )) {
      giftValue += activity.giftValueReceived;
    }
    return giftValue;
  }

  private getRankedActivitySum(
    userId: string,
    startDate: string,
    endDate: string,
    field: 'validPublicMessages' | 'xpMessages',
  ): number {
    let total = 0;
    for (const activity of this.getRankedActivitiesForRange(
      userId,
      startDate,
      endDate,
    )) {
      total += activity[field];
    }
    return total;
  }

  private getRankedSnapshotAtEnd(
    userId: string,
    endDate: string,
  ): RankedDailyActivityRecord | undefined {
    const activities = this.rankedActivityByUser.get(userId) ?? [];
    let low = 0;
    let high = activities.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (activities[middle]!.date <= endDate) low = middle + 1;
      else high = middle;
    }
    return low === 0 ? undefined : activities[low - 1];
  }

  private async createRankedPeriodSettlement(
    periodType: RankedPeriodSettlementRecord['periodType'],
    periodStart: string,
    periodEnd: string,
  ): Promise<RankedPeriodSettlementRecord> {
    const id = `ranked-${periodType}-${periodStart}`;
    const existing = this.rankedPeriodSettlements.get(id);
    if (existing) return existing;

    const awardsByUser = new Map<string, number>();
    const awardsPerPlace =
      periodType === 'weekly' ? [100, 50, 25] : [500, 300, 150];
    for (const category of RANKED_MEDAL_CATEGORIES) {
      const rankedScores = this.listUsers()
        .filter((user) => user.status !== 'banned')
        .map((user) => {
          const snapshot = this.getRankedSnapshotAtEnd(user.id, periodEnd);
          let score = 0;
          switch (category) {
            case 'gold':
              score = snapshot?.goldBalance ?? 0;
              break;
            case 'chatters':
              score = this.getRankedActivitySum(
                user.id,
                periodStart,
                periodEnd,
                'validPublicMessages',
              );
              break;
            case 'xp':
              score = this.getRankedActivitySum(
                user.id,
                periodStart,
                periodEnd,
                'xpMessages',
              );
              break;
            case 'level':
              score = getLevelProgress(
                snapshot?.experiencePointsTotal ?? 0,
              ).level;
              break;
            case 'streak':
              score = getPeriodLongestStreak(user, periodStart, periodEnd);
              break;
            case 'likes':
              score = snapshot?.likesReceivedTotal ?? 0;
              break;
            case 'gifts':
              score = snapshot?.giftsReceivedTotal ?? 0;
              break;
            default:
              break;
          }
          return { user, score };
        })
        .filter((entry) => entry.score > 0)
        .sort(
          (a, b) => b.score - a.score || a.user.id.localeCompare(b.user.id),
        );

      rankedScores.slice(0, 3).forEach(({ user }, index) => {
        awardsByUser.set(
          user.id,
          (awardsByUser.get(user.id) ?? 0) + awardsPerPlace[index]!,
        );
      });
    }

    const settlement: RankedPeriodSettlementRecord = {
      id,
      periodType,
      periodStart,
      periodEnd,
      awards: Array.from(awardsByUser, ([userId, points]) => ({
        userId,
        points,
      })),
    };

    if (this.mode === 'mongodb') {
      try {
        const stored = await RankedPeriodSettlementModel.findOneAndUpdate(
          { _id: id },
          {
            $setOnInsert: {
              periodType,
              periodStart,
              periodEnd,
              awards: settlement.awards,
            },
          },
          { upsert: true, new: true },
        ).lean();
        if (stored) settlement.awards = stored.awards;
      } catch (error) {
        if (
          typeof error !== 'object' ||
          error === null ||
          !('code' in error) ||
          error.code !== 11000
        ) {
          throw error;
        }
        const stored = await RankedPeriodSettlementModel.findById(id).lean();
        if (!stored) throw error;
        settlement.awards = stored.awards;
      }
    }
    this.rankedPeriodSettlements.set(id, settlement);
    return settlement;
  }

  private async settleCompletedRankedPeriods(today: string): Promise<void> {
    if (!isUtcDateKey(this.rankedTrackingStartDate)) return;

    const currentWeekStart = getUtcWeekStart(today);
    let weekStart = getUtcWeekStart(this.rankedTrackingStartDate);
    if (weekStart < this.rankedTrackingStartDate) {
      weekStart = addUtcDays(weekStart, 7);
    }
    while (addUtcDays(weekStart, 7) <= currentWeekStart) {
      await this.createRankedPeriodSettlement(
        'weekly',
        weekStart,
        addUtcDays(weekStart, 6),
      );
      weekStart = addUtcDays(weekStart, 7);
    }

    const currentMonthStart = getUtcMonthStart(today);
    let monthStart = getUtcMonthStart(this.rankedTrackingStartDate);
    if (monthStart < this.rankedTrackingStartDate) {
      const [year, month] = monthStart.split('-').map(Number);
      monthStart = getUtcDateKey(new Date(Date.UTC(year!, month!, 1)));
    }
    while (monthStart < currentMonthStart) {
      const monthEnd = getUtcMonthEnd(monthStart);
      if (monthEnd < this.rankedTrackingStartDate) {
        const [year, month] = monthStart.split('-').map(Number);
        monthStart = getUtcDateKey(new Date(Date.UTC(year!, month!, 1)));
        continue;
      }
      await this.createRankedPeriodSettlement('monthly', monthStart, monthEnd);
      const [year, month] = monthStart.split('-').map(Number);
      monthStart = getUtcDateKey(new Date(Date.UTC(year!, month!, 1)));
    }
  }

  async getRankedLeaderboard(
    period: LeaderboardPeriod,
    referenceDate = new Date(),
  ) {
    const today = getUtcDateKey(referenceDate);
    await this.settleCompletedRankedPeriods(today);

    const currentWeekStart = getUtcWeekStart(today);
    const currentMonthStart = getUtcMonthStart(today);
    const previousWeekStart = addUtcDays(currentWeekStart, -7);
    const previousWeekEnd = addUtcDays(currentWeekStart, -1);
    const previousMonthEnd = addUtcDays(currentMonthStart, -1);
    const previousMonthStart = getUtcMonthStart(previousMonthEnd);

    const currentStart =
      period === 'weekly'
        ? currentWeekStart
        : period === 'monthly'
          ? currentMonthStart
          : this.rankedTrackingStartDate;
    const startDate =
      currentStart < this.rankedTrackingStartDate
        ? this.rankedTrackingStartDate
        : currentStart;

    return this.listUsers()
      .filter((user) => user.status !== 'banned')
      .map((user) => {
        let score = this.getRankedDailyScoreForRange(user, startDate, today);
        if (period === 'weekly') {
          score +=
            this.getRankedGiftValueForRange(
              user.id,
              previousWeekStart,
              previousWeekEnd,
            ) * 0.1;
          score +=
            this.rankedPeriodSettlements
              .get(`ranked-weekly-${previousWeekStart}`)
              ?.awards.find((award) => award.userId === user.id)?.points ?? 0;
        } else if (period === 'monthly') {
          score +=
            this.getRankedGiftValueForRange(
              user.id,
              previousMonthStart,
              previousMonthEnd,
            ) * 0.1;
          score +=
            this.rankedPeriodSettlements
              .get(`ranked-monthly-${previousMonthStart}`)
              ?.awards.find((award) => award.userId === user.id)?.points ?? 0;
        } else {
          for (const settlement of this.rankedPeriodSettlements.values()) {
            score +=
              settlement.awards.find((award) => award.userId === user.id)
                ?.points ?? 0;
          }
          for (const activity of this.rankedActivityByUser.get(user.id) ?? []) {
            const activityWeekStart = getUtcWeekStart(activity.date);
            const activityMonthStart = getUtcMonthStart(activity.date);
            if (addUtcDays(activityWeekStart, 6) < currentWeekStart) {
              score += activity.giftValueReceived * 0.1;
            }
            if (getUtcMonthEnd(activityMonthStart) < currentMonthStart) {
              score += activity.giftValueReceived * 0.1;
            }
          }
        }

        return { user: toPublicUser(user), score: roundRankedScore(score) };
      })
      .sort((a, b) => b.score - a.score || a.user.id.localeCompare(b.user.id))
      .map((entry, index) => ({ rank: index + 1, ...entry }));
  }

  private async getOverallLeaderboard(
    period: LeaderboardPeriod,
    referenceDate: Date,
  ) {
    const participants = this.listUsers().filter(
      (user) => user.role !== 'GUEST' && user.status !== 'banned',
    );
    const participantIds = new Set(participants.map((user) => user.id));
    const points = new Map(participants.map((user) => [user.id, 0]));
    const categories: LeaderboardCategory[] =
      period === 'all_time'
        ? [
            'likes',
            'gifts',
            'gold',
            'chatters',
            'xp',
            'level',
            'ranked',
            'streak',
          ]
        : ['gold', 'chatters', 'xp', 'ranked', 'streak'];
    const multiplier =
      period === 'weekly' ? 0.4 : period === 'monthly' ? 0.6 : 0.8;

    for (const category of categories) {
      const entries =
        category === 'ranked'
          ? await this.getRankedLeaderboard(period, referenceDate)
          : await this.getLeaderboard(category, period, referenceDate);
      let eligibleRank = 0;
      for (const entry of entries) {
        if (!participantIds.has(entry.user.id)) continue;
        eligibleRank += 1;
        const reverseRank = participants.length - eligibleRank + 1;
        points.set(
          entry.user.id,
          (points.get(entry.user.id) ?? 0) + reverseRank * multiplier,
        );
      }
    }

    return participants
      .map((user) => ({
        user: toPublicUser(user),
        score: roundRankedScore(points.get(user.id) ?? 0),
      }))
      .sort((a, b) => b.score - a.score || a.user.id.localeCompare(b.user.id))
      .map((entry, index) => ({ rank: index + 1, ...entry }));
  }

  async getOverallRankForUser(
    userId: string,
    referenceDate = new Date(),
  ): Promise<number | null> {
    const cacheKey = `overall:all_time:${getUtcDateKey(referenceDate)}`;
    const cached = this.leaderboardCache.get(cacheKey);
    if (!cached || cached.expiresAt <= Date.now()) {
      await this.getLeaderboard('overall', 'all_time', referenceDate);
    }
    return this.overallRankByUser.get(userId) ?? null;
  }

  // --- Leaderboards ---
  async getLeaderboard(
    category: LeaderboardCategory,
    period: LeaderboardPeriod,
    referenceDate = new Date(),
  ): Promise<LeaderboardRow[]> {
    const cacheKey = `${category}:${period}:${getUtcDateKey(referenceDate)}`;
    const cached = this.leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.rows;
    }

    let rows: LeaderboardRow[];
    if (category === 'overall') {
      rows = await this.getOverallLeaderboard(period, referenceDate);
      if (period === 'all_time') {
        this.overallRankByUser = new Map(
          rows.map((entry) => [entry.user.id, entry.rank]),
        );
      }
      this.leaderboardCache.set(cacheKey, {
        expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
        rows,
      });
      return rows;
    }
    if (category === 'ranked') {
      rows = await this.getRankedLeaderboard(period, referenceDate);
      this.leaderboardCache.set(cacheKey, {
        expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
        rows,
      });
      return rows;
    }

    const factor = period === 'weekly' ? 0.22 : period === 'monthly' ? 0.55 : 1;
    const referenceDateKey = getUtcDateKey(referenceDate);
    const periodStart =
      period === 'weekly'
        ? getUtcWeekStart(referenceDateKey)
        : period === 'monthly'
          ? getUtcMonthStart(referenceDateKey)
          : undefined;
    const periodActivityTotal =
      periodStart === undefined
        ? undefined
        : (
            userId: string,
            field: 'validPublicMessages' | 'xpMessages',
          ): number | undefined => {
            const activities = this.getRankedActivitiesForRange(
              userId,
              periodStart,
              referenceDateKey,
            );
            if (activities.length === 0) return undefined;
            return this.getRankedActivitySum(
              userId,
              periodStart,
              referenceDateKey,
              field,
            );
          };
    const streakMetrics = new Map<
      string,
      ReturnType<typeof getStreakLeaderboardMetrics>
    >();
    if (category === 'streak') {
      for (const user of this.users.values()) {
        streakMetrics.set(
          user.id,
          getStreakLeaderboardMetrics(user, period, referenceDate),
        );
      }
    }

    const getRawMetric = (u: UserRecord): number => {
      switch (category) {
        case 'likes':
          return u.likesReceived;
        case 'gifts':
          return this.giftsReceivedByUser.get(u.id) ?? 0;
        case 'gold':
          return u.gold;
        case 'level':
          return getLevelProgress(u.experiencePoints ?? u.validMessages).level;
        case 'xp':
          return (
            periodActivityTotal?.(u.id, 'xpMessages') ??
            u.experiencePoints ??
            u.validMessages
          );
        case 'chatters':
          return (
            periodActivityTotal?.(u.id, 'validPublicMessages') ??
            u.validMessages
          );
        case 'streak':
          return streakMetrics.get(u.id)?.longestStreak ?? 0;
        default:
          return 0;
      }
    };

    rows = this.listUsers()
      .filter((u) => u.status !== 'banned')
      .map((u) => {
        const base = getRawMetric(u);
        const periodScore =
          category === 'gifts' ||
          category === 'streak' ||
          category === 'gold' ||
          category === 'level'
            ? base
            : category === 'xp' && periodActivityTotal
              ? Math.max(0, Math.round(base * factor))
              : category === 'chatters' && periodActivityTotal
                ? Math.max(0, Math.round(base * factor))
                : category === 'xp'
                  ? base
                  : category === 'chatters'
                    ? base
                    : Math.max(0, Math.round(base * factor));
        return {
          user: toPublicUser(u),
          score: periodScore,
          ...(category === 'gold'
            ? {
                currentGold: u.gold,
                goldEarnedTotal: this.getGoldEarnedTotal(u),
              }
            : {}),
          ...(category === 'streak'
            ? {
                currentStreak: streakMetrics.get(u.id)?.currentStreak ?? 0,
              }
            : {}),
        };
      })
      .sort((a, b) => {
        const scoreDifference = b.score - a.score;
        if (scoreDifference !== 0 || category !== 'level') {
          return scoreDifference;
        }
        return (
          (b.user.experiencePoints ?? b.user.validMessages) -
          (a.user.experiencePoints ?? a.user.validMessages)
        );
      })
      .map((entry, idx) => ({
        rank: idx + 1,
        ...entry,
      }));

    this.leaderboardCache.set(cacheKey, {
      expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
      rows,
    });
    return rows;
  }
}

export const dataStore = new DataStore();
