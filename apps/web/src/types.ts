export type Role =
  | 'OWNER'
  | 'ADMIN'
  | 'MODERATOR'
  | 'PATROL'
  | 'RJ'
  | 'DJ'
  | 'PREMIUM'
  | 'YAZHI_SHARKS'
  | 'YAZHI_QUEENS'
  | 'VIP'
  | 'RANKED'
  | 'REGISTERED'
  | 'GUEST';

export type ProfileBackgroundTheme =
  | 'aurora'
  | 'solar'
  | 'ocean'
  | 'nebula'
  | 'blossom'
  | 'forest'
  | 'stardust'
  | 'prism'
  | 'rose'
  | 'glacier';

export const MODERATION_WARNING_CATEGORIES = [
  'inappropriate_username',
  'inappropriate_avatar',
  'inappropriate_profile_content',
  'harassment_bullying',
  'hateful_discriminatory_content',
  'sexual_explicit_content',
  'threatening_violent_content',
  'spam_flooding',
  'scam_phishing_unsafe_links',
  'impersonation_deceptive_identity',
  'personal_information_exposure',
  'ban_evasion',
  'inappropriate_lounge_media',
  'disruptive_behavior',
  'other',
] as const;

export type ModerationWarningCategory =
  (typeof MODERATION_WARNING_CATEGORIES)[number];

export const AUTHORITY_LEVEL: Record<Role, number> = {
  OWNER: 100,
  ADMIN: 80,
  MODERATOR: 60,
  PATROL: 50,
  RJ: 49,
  DJ: 49,
  PREMIUM: 45,
  YAZHI_SHARKS: 44,
  YAZHI_QUEENS: 43,
  VIP: 42,
  RANKED: 40,
  REGISTERED: 20,
  GUEST: 10,
};

export type RewardTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'DIAMOND';

export type AgeRange = '18-24' | '25-34' | '35-44' | '45-49' | '50+';
export type GenderIdentity =
  'WOMAN' | 'MAN' | 'NON_BINARY' | 'SELF_DESCRIBED' | 'PREFER_NOT_TO_SAY';

export type AppPage =
  | 'chat'
  | 'staff-room'
  | 'pm'
  | 'leaderboards'
  | 'rewards'
  | 'reports'
  | 'friends_wall'
  | 'news'
  | 'profile'
  | 'staff';

export type CommunityFeedKind = 'friends_wall' | 'news';

export type CommunityReactionType =
  'like' | 'dislike' | 'fire' | 'heart' | 'laugh' | 'wow';

export interface CommunityFeedImage {
  id: string;
  url: string;
  title: string;
  mimeType: string;
}

export interface CommunityFeedReaction {
  userId?: string;
  username?: string;
  displayName?: string;
  role?: Role;
  avatarUrl?: string;
  reaction: CommunityReactionType;
  createdAt?: string;
}

export interface CommunityFeedComment {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  role: Role;
  avatarUrl?: string;
  content: string;
  createdAt: string;
}

export interface CommunityFeedPost {
  id: string;
  feed: CommunityFeedKind;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorRole: Role;
  isOfficial?: boolean;
  authorAvatarUrl?: string;
  authorGender?: GenderIdentity;
  title?: string;
  content: string;
  images: CommunityFeedImage[];
  allowComments: boolean;
  showReactionDetails: boolean;
  reactions: CommunityFeedReaction[];
  reactionCounts?: Record<CommunityReactionType, number>;
  viewerReaction?: CommunityReactionType | null;
  comments: CommunityFeedComment[];
  createdAt: string;
}

export type LeaderboardCategory =
  | 'overall'
  | 'likes'
  | 'gifts'
  | 'gold'
  | 'chatters'
  | 'xp'
  | 'level'
  | 'ranked'
  | 'streak';

export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

export interface MentionRef {
  userId: string;
  username: string;
  displayName: string;
}

export interface MessageAttachment {
  kind: 'sticker' | 'gif' | 'image' | 'audio' | 'video' | 'youtube' | 'link';
  url: string;
  title?: string;
  provider?: 'giphy';
  providerId?: string;
  attribution?: string;
  attributionUrl?: string;
  mimeType?: string;
  stickerId?: string;
  position?: number;
  youtubeId?: string;
  previewUrl?: string;
}

export interface ReplyRef {
  messageId: string;
  senderUsername: string;
  senderDisplayName: string;
  excerpt: string;
}

export interface PublicMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderDisplayName: string;
  senderRole: Role;
  senderGender?: GenderIdentity;
  senderTier: RewardTier;
  senderAvatarUrl: string;
  text: string;
  mentions: MentionRef[];
  attachments: MessageAttachment[];
  replyTo?: ReplyRef;
  likes: number;
  likedBy: string[];
  createdAt: string;
}

export interface BgmInfo {
  title: string;
  artist: string;
  objectKey: string;
  url: string;
  sizeBytes: number;
  durationSec: number;
  presetId?: string;
}

export interface PublicUserSummary {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  status: 'active' | 'muted' | 'restricted' | 'banned';
  mutedUntil?: string;
  restrictedUntil?: string;
  kickedUntil?: string;
  restrictionReason?: string;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string;
  avatarUrl: string;
  bio: string;
  tagline: string;
  ageRange?: AgeRange;
  gender?: GenderIdentity;
  relationship?:
    | 'SINGLE'
    | 'IN_A_RELATIONSHIP'
    | 'ENGAGED'
    | 'MARRIED'
    | 'ITS_COMPLICATED'
    | 'PREFER_NOT_TO_SAY';
  country?: string;
  language?: string;
  profilePrivacy?: {
    showAge: boolean;
    showGender: boolean;
    showLocation: boolean;
    showFriends: boolean;
    showGifts: boolean;
  };
  childSafety?: {
    privateMessagesFromFriendsOnly: boolean;
  };
  email?: string;
  currentRoom?: string;
  accentColor: string;
  rewardTier: RewardTier;
  gold: number;
  streakDays: number;
  likesReceived: number;
  profileLikesReceived: number;
  gifsShared: number;
  validMessages: number;
  experiencePoints: number;
  rankingPoints: number;
  profileBackgroundUrl?: string;
  profileBackgroundType?: 'image' | 'video';
  profileBackgroundTheme?: ProfileBackgroundTheme;
  bgm?: BgmInfo;
  unlockedAchievements: string[];
  createdAt: string;
  lastActiveAt: string;
}

export interface TemporaryAccessInfo {
  kind: 'kick' | 'restriction' | 'underage_ban';
  until?: string;
  reason: string;
}

export interface UnderageDeviceBlockSummary {
  id: string;
  source: 'register' | 'guest';
  createdAt: string;
}

export interface UserPreferences {
  soundEnabled: boolean;
  mentionAlerts: boolean;
  chatSounds?: boolean;
  privateSounds?: boolean;
  notificationSounds?: boolean;
  usernameSounds?: boolean;
  callSounds?: boolean;
  autoPlayProfileBgm: boolean;
  compactChat: boolean;
  showGiftsOnProfile: boolean;
  privateChatEnabled?: boolean;
  memberTextColors?: boolean;
  friendRequestsEnabled?: boolean;
  loginMethod?: 'USERNAME_OR_EMAIL' | 'USERNAME' | 'EMAIL';
}

export interface GiftCatalogItem {
  id: string;
  name: string;
  emoji: string;
  description: string;
  tier: 1 | 2 | 3 | 4;
  price: number;
  isCustom: boolean;
  active: boolean;
}

export interface GiftRecord {
  id: string;
  senderId: string;
  senderUsername: string;
  senderDisplayName: string;
  recipientId: string;
  giftId: string;
  giftName: string;
  giftEmoji: string;
  price: number;
  createdAt: string;
}

export interface OnlineUserPresence {
  userId: string;
  username: string;
  displayName: string;
  role: Role;
  gender?: GenderIdentity;
  rewardTier: RewardTier;
  avatarUrl: string;
  tagline: string;
  status: PublicUserSummary['status'];
  isGuest: boolean;
  connectedAt: string;
}

export interface FriendDirectoryResponse {
  friends: PublicUserSummary[];
  incomingRequests: PublicUserSummary[];
  outgoingRequests: PublicUserSummary[];
}

export interface TierAllowance {
  tier: RewardTier;
  minPoints: number;
  gifsPerDay: number;
  stickerSlots: number;
  dailyGoldCap: number;
  cosmeticPerks: string[];
}

export interface RewardConfigData {
  tiers: TierAllowance[];
  goldPerCheckin: number;
  goldPerLikeReceived: number;
  goldPerValidMessage: number;
  dailyMessageGoldCap: number;
  maxBgmBytes: number;
  maxAvatarBytes: number;
  bgmPoolLimitBytes: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  category:
    | 'likes'
    | 'profileLikes'
    | 'gifs'
    | 'gold'
    | 'messages'
    | 'streak'
    | 'events';
  target: number;
  metric: string;
  badgeIcon: string;
  goldBonus: number;
}

export interface SessionState {
  token: string;
  isGuest: boolean;
  staffRoomAccess?: boolean;
  user: PublicUserSummary;
  permissions: string[];
  tierAllowance: TierAllowance;
  unreadPmCount: number;
  preferences?: UserPreferences;
  goldEarnedToday?: number;
  gifsSharedToday?: number;
  dailyCheckinDate?: string;
}

export interface FmRadioStation {
  streamUrl: string;
  title: string;
  artist: string;
  updatedAt: string | null;
}

export interface FmRadioResponse {
  station: FmRadioStation;
  canControl: boolean;
}

export interface StickerPackItem {
  id: string;
  pack: string;
  label: string;
  code: string;
  url: string;
  accent: string;
}

export interface GifCatalogItem {
  id: string;
  title: string;
  tags: string[];
  url: string;
}

export interface BgmPreset {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  sizeBytes: number;
  freqHz: number;
}

export interface SiteSettingsData {
  roomName: string;
  roomTopic: string;
  guestChatEnabled: boolean;
  slowModeSeconds: number;
  maxMessageLength: number;
  allowExternalMediaUrls: boolean;
  allowYouTubeEmbeds: boolean;
  maintenanceMode: boolean;
}

export interface StaffRoomMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderDisplayName: string;
  senderRole: Role;
  text: string;
  createdAt: string;
}

export interface PrivateMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  attachments: MessageAttachment[];
  createdAt: string;
  readAt?: string;
}

export interface ConversationSummary {
  conversationId: string;
  peer: PublicUserSummary;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: string;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterUsername: string;
  reporterProfile?: ReportProfile;
  targetUserId: string;
  targetUsername: string;
  targetRole: Role;
  targetProfile?: ReportProfile;
  messageId?: string;
  messageExcerpt?: string;
  reason: string;
  category: 'spam' | 'harassment' | 'unsafe_link' | 'impersonation' | 'other';
  status: 'open' | 'resolved' | 'dismissed';
  resolvedBy?: string;
  resolutionNote?: string;
  actionHistory?: ReportActionItem[];
  createdAt: string;
  resolvedAt?: string;
}

export interface ReportActionItem {
  action:
    'muted' | 'restricted' | 'kicked' | 'banned' | 'resolved' | 'dismissed';
  actorId: string;
  actorUsername: string;
  actorRole: Role;
  actorProfile?: ReportProfile;
  targetProfile?: ReportProfile;
  details: string;
  reason?: string;
  createdAt: string;
}

export interface ReportProfile {
  userId: string;
  username: string;
  displayName: string;
  role: Role;
  avatarUrl?: string;
  gender?: GenderIdentity;
  isProfileAvailable: boolean;
}

export interface ModerationWarningNotification {
  targetUserId: string;
  targetUsername: string;
  category: ModerationWarningCategory;
  categoryLabel: string;
  note?: string;
  details: string;
  actorProfile: ReportProfile;
  targetProfile: ReportProfile;
  createdAt: string;
}

export interface AuditEventItem {
  id: string;
  actorId: string;
  actorUsername: string;
  actorRole: Role;
  targetId?: string;
  targetUsername?: string;
  action: string;
  details: string;
  reason?: string;
  createdAt: string;
}

export interface PermissionMatrixEntry {
  key: string;
  label: string;
  description: string;
  allowedRoles: Role[];
  ownerOnly?: boolean;
}

export interface MediaMetadataItem {
  id: string;
  ownerId: string;
  ownerUsername: string;
  objectKey: string;
  url: string;
  mediaType: 'avatar' | 'bgm' | 'sticker' | 'gif';
  sizeBytes: number;
  status: 'active' | 'removed';
  createdAt: string;
}

export interface MentionNotification {
  messageId: string;
  fromUserId: string;
  fromUsername: string;
  fromDisplayName: string;
  fromProfile?: ReportProfile;
  text: string;
  createdAt: string;
}
