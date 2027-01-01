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

export const PROFILE_BACKGROUND_THEMES = [
  'aurora',
  'solar',
  'ocean',
  'nebula',
  'blossom',
  'forest',
  'stardust',
  'prism',
  'rose',
  'glacier',
] as const;
export type ProfileBackgroundTheme = (typeof PROFILE_BACKGROUND_THEMES)[number];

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

export interface AvatarCrop {
  x: number;
  y: number;
  zoom: number;
}

export type AgeRange = '18-24' | '25-34' | '35-44' | '45-49' | '50+';
export type GenderIdentity =
  'WOMAN' | 'MAN' | 'NON_BINARY' | 'SELF_DESCRIBED' | 'PREFER_NOT_TO_SAY';
export type FemaleVerificationStatus = 'unverified' | 'pending' | 'verified';
export type FemaleVerificationLanguage = 'en' | 'ta';

export interface FemaleVerificationChallenge {
  id: string;
  text: string;
  expiresAt: string;
  language?: FemaleVerificationLanguage;
}

export interface FemaleVoiceVerificationSubmission {
  id: string;
  userId: string;
  username: string;
  challengeId: string;
  challengeText: string;
  audioBase64?: string;
  mimeType: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewerId?: string;
  reviewerUsername?: string;
  reviewNote?: string;
}

export const STAFF_APPLICATION_ROLES = [
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
] as const;
export type StaffApplicationRole = (typeof STAFF_APPLICATION_ROLES)[number];
export type StaffApplicationVacancies = Record<StaffApplicationRole, number>;

export interface StaffApplicationSubmission {
  id: string;
  userId: string;
  username: string;
  role: StaffApplicationRole;
  audioId: string;
  audioKey: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  status: 'pending' | 'green_zone' | 'waiting_list' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewerId?: string;
  reviewerUsername?: string;
  reviewNote?: string;
}
export type RelationshipStatus =
  | 'SINGLE'
  | 'IN_A_RELATIONSHIP'
  | 'ENGAGED'
  | 'MARRIED'
  | 'ITS_COMPLICATED'
  | 'PREFER_NOT_TO_SAY';

export interface ProfilePrivacySettings {
  showAge: boolean;
  showGender: boolean;
  showLocation: boolean;
  showFriends: boolean;
  showGifts: boolean;
  showLastSeen: boolean;
}

export interface ChildSafetySettings {
  privateMessagesFromFriendsOnly: boolean;
}

export type LoginMethod = 'USERNAME_OR_EMAIL' | 'USERNAME' | 'EMAIL';

export type PermissionKey =
  | 'public_chat:send'
  | 'public_chat:delete_own'
  | 'public_chat:delete_any'
  | 'pm:access'
  | 'profile:edit'
  | 'privacy:last_seen'
  | 'bgm:manage'
  | 'fm:control'
  | 'moderation:reports'
  | 'moderation:warn'
  | 'moderation:mute'
  | 'moderation:kick'
  | 'moderation:restrict'
  | 'moderation:ban'
  | 'staff:manage_moderators'
  | 'staff:manage_admins'
  | 'rewards:configure'
  | 'site:settings'
  | 'site:security'
  | 'media:manage_pool';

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
  userId: string;
  username: string;
  role: Role;
  avatarUrl?: string;
  avatarCrop?: AvatarCrop;
  reaction: CommunityReactionType;
  createdAt: string;
}

export interface CommunityFeedComment {
  id: string;
  userId: string;
  username: string;
  role: Role;
  avatarUrl?: string;
  avatarCrop?: AvatarCrop;
  content: string;
  createdAt: string;
}

export interface CommunityFeedPost {
  id: string;
  feed: CommunityFeedKind;
  authorId: string;
  authorUsername: string;
  authorRole: Role;
  authorGender?: GenderIdentity;
  isOfficial?: boolean;
  title?: string;
  content: string;
  images: CommunityFeedImage[];
  allowComments: boolean;
  showReactionDetails: boolean;
  reactions: CommunityFeedReaction[];
  comments: CommunityFeedComment[];
  createdAt: string;
}

export type SupportQueryStatus = 'open' | 'answered';

export interface SupportQueryReply {
  id: string;
  authorId: string;
  authorUsername: string;
  authorRole: Role;
  content: string;
  createdAt: string;
}

export interface SupportQueryItem {
  id: string;
  senderId: string;
  senderUsername: string;
  subject: string;
  message: string;
  status: SupportQueryStatus;
  replies: SupportQueryReply[];
  createdAt: string;
  updatedAt: string;
  senderLastViewedAt?: string;
}

export interface MentionRef {
  userId: string;
  username: string;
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
  expiresAt?: string;
}

export interface ReplyRef {
  messageId: string;
  senderUsername: string;
  excerpt: string;
  attachments?: MessageAttachment[];
}

export interface PublicMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderRole: Role;
  senderGender?: GenderIdentity;
  senderTier: RewardTier;
  senderAvatarUrl: string;
  senderAvatarCrop?: AvatarCrop;
  text: string;
  mentions: MentionRef[];
  attachments: MessageAttachment[];
  replyTo?: ReplyRef;
  likes: number;
  likedBy: string[];
  createdAt: string;
  expiresAt?: string;
}

export interface PrivateMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  attachments: MessageAttachment[];
  replyTo?: ReplyRef;
  createdAt: string;
  readAt?: string;
  deliveredAt?: string;
  expiresAt?: string;
  maximumExpiresAt?: string;
  clientMessageId?: string;
}

export interface PrivateConversationRecord {
  id: string;
  participants: [string, string];
  participantSummaries?: Record<string, PublicUserSummary>;
  unreadCounts: Record<string, number>;
  clearedBefore: Record<string, string>;
  lastMessageText: string;
  lastMessageAt: string;
  updatedAt: string;
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  role: Role;
  previousNonStaffRole?: Role;
  status: 'active' | 'muted' | 'restricted' | 'banned';
  mutedUntil?: string;
  restrictedUntil?: string;
  kickedUntil?: string;
  restrictionReason?: string;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string;
  registrationIp?: string;
  registrationLocation?: string;
  accessIpHistory?: ClientIpAccessRecord[];
  lastAccessIp?: string;
  lastAccessLocation?: string;
  lastAccessAt?: string;
  avatarUrl: string;
  avatarCrop?: AvatarCrop;
  avatarSizeBytes: number;
  bio: string;
  tagline: string;
  ageRange?: AgeRange;
  gender?: GenderIdentity;
  femaleVerificationStatus?: FemaleVerificationStatus;
  femaleVerificationSubmittedAt?: string;
  femaleVerificationReviewedAt?: string;
  femaleVerificationReviewNote?: string;
  femaleVerificationChallenge?: FemaleVerificationChallenge;
  femaleVerificationLastChallengeAt?: string;
  relationship?: RelationshipStatus;
  country?: string;
  language?: string;
  profilePrivacy?: ProfilePrivacySettings;
  childSafety?: ChildSafetySettings;
  ignoredUserIds?: string[];
  youtubePlaylist?: YouTubePlaylistEntry[];
  authVersion?: number;
  accentColor: string;
  rewardTier: RewardTier;
  gold: number;
  goldEarnedTotal?: number;
  goldEarnedToday: number;
  goldMessageEarnedToday?: number;
  goldLastEarnedDate: string;
  dailyCheckinDate?: string;
  dailyCheckinDates?: string[];
  profileLikedByIds?: string[];
  gifsSharedToday: number;
  gifsLastDate: string;
  streakDays: number;
  likesReceived: number;
  profileLikesReceived?: number;
  gifsShared: number;
  validMessages: number;
  experiencePoints: number;
  rankingPoints: number;
  profileBackgroundUrl?: string;
  profileBackgroundType?: 'image' | 'video';
  profileBackgroundTheme?: ProfileBackgroundTheme;
  bgm?: {
    title: string;
    artist: string;
    objectKey: string;
    url: string;
    sizeBytes: number;
    durationSec: number;
  };
  unlockedAchievements: string[];
  claimedAchievementIds?: string[];
  seenAchievementIds?: string[];
  preferences: {
    soundEnabled: boolean;
    mentionAlerts: boolean;
    chatSounds?: boolean;
    privateSounds?: boolean;
    notificationSounds?: boolean;
    usernameSounds?: boolean;
    callSounds?: boolean;
    mainLoungeReplySounds?: boolean;
    autoPlayProfileBgm: boolean;
    compactChat: boolean;
    showGiftsOnProfile: boolean;
    privateChatEnabled?: boolean;
    memberTextColors?: boolean;
    friendRequestsEnabled?: boolean;
    loginMethod?: LoginMethod;
    loungeUsernameColor?: string;
    loungeUsernameFont?: ChatTextFont;
    loungeUsernameAppearance?: ChatTextAppearance;
    loungeUsernameGradientScale?: number;
    loungeUsernameGradientColorSpacing?: number;
    loungeMessageColor?: string;
    loungeMessageFont?: ChatTextFont;
    loungeMessageAppearance?: ChatTextAppearance;
    loungeMessageGradientScale?: number;
    loungeMessageGradientColorSpacing?: number;
  };
  feedReadAt?: Partial<Record<CommunityFeedKind, string>>;
  createdAt: string;
  lastActiveAt: string;
}

export interface ClientIpAccessRecord {
  ip: string;
  firstSeenAt: string;
  lastSeenAt: string;
  accessCount: number;
  location?: string;
}

export interface YouTubePlaylistEntry {
  videoId: string;
  displayName: string;
  addedAt: string;
}

export interface YouTubeVideoRecord {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  updatedAt: string;
}

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
}

export const CHAT_TEXT_FONT_VALUES = [
  'default',
  'sans',
  'rounded',
  'serif',
  'elegant',
  'book',
  'monospace',
  'typewriter',
  'display',
  'condensed',
  'handwritten',
  'bold',
  'humanist',
  'system',
  'ui_sans',
  'ui_serif',
  'ui_monospace',
  'arial',
  'helvetica',
  'verdana',
  'tahoma',
  'trebuchet',
  'georgia',
  'times_new_roman',
  'palatino',
  'garamond',
  'baskerville',
  'bodoni',
  'didot',
  'courier_new',
  'lucida_console',
  'consolas',
  'segoe_ui',
  'calibri',
  'cambria',
  'candara',
  'corbel',
  'constantia',
  'franklin_gothic',
  'century_gothic',
  'bookman',
  'rockwell',
  'copperplate',
  'comic_sans',
  'impact',
  'bahnschrift',
  'aptos',
  'avenir',
  'futura',
  'optima',
  'papyrus',
  'brush_script',
  'lucida_handwriting',
  'noto_sans',
  'roboto',
  'open_sans',
  'lato',
  'montserrat',
  'oswald',
  'ubuntu',
  'source_code_pro',
  'inter',
  'liberation_sans',
  'archivo_black',
  'anton',
  'bebas_neue',
  'bungee',
  'cinzel',
  'cormorant_garamond',
  'exo_2',
  'manrope',
  'merriweather',
  'orbitron',
  'playfair_display',
  'poppins',
  'raleway',
  'rubik',
  'sora',
  'space_grotesk',
  'unbounded',
] as const;

export type ChatTextFont = (typeof CHAT_TEXT_FONT_VALUES)[number];

export const CHAT_TEXT_APPEARANCE_VALUES = [
  'normal',
  'bold',
  'italic',
  'bold_italic',
  'sharp',
  'sharp_bold',
  'sharp_italic',
  'sharp_bold_italic',
  'light',
  'wide',
  'small_caps',
  'uppercase',
] as const;

export type ChatTextAppearance = (typeof CHAT_TEXT_APPEARANCE_VALUES)[number];

export interface ChatDisplayPreferences {
  usernameColor: string;
  usernameFont: ChatTextFont;
  usernameAppearance: ChatTextAppearance;
  usernameGradientScale: number;
  usernameGradientColorSpacing: number;
  messageColor: string;
  messageFont: ChatTextFont;
  messageAppearance: ChatTextAppearance;
  messageGradientScale: number;
  messageGradientColorSpacing: number;
}

export const DEFAULT_CHAT_DISPLAY_PREFERENCES: ChatDisplayPreferences = {
  usernameColor: '#182b43',
  usernameFont: 'default',
  usernameAppearance: 'normal',
  usernameGradientScale: 100,
  usernameGradientColorSpacing: 100,
  messageColor: '#182b43',
  messageFont: 'default',
  messageAppearance: 'normal',
  messageGradientScale: 100,
  messageGradientColorSpacing: 100,
};

export function getPublicChatDisplayPreferences(
  preferences?: Partial<UserRecord['preferences']>,
): ChatDisplayPreferences {
  return {
    usernameColor:
      preferences?.loungeUsernameColor ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
    usernameFont:
      preferences?.loungeUsernameFont ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameFont,
    usernameAppearance:
      preferences?.loungeUsernameAppearance ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameAppearance,
    usernameGradientScale: Math.max(
      50,
      Math.min(
        150,
        preferences?.loungeUsernameGradientScale ??
          DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientScale,
      ),
    ),
    usernameGradientColorSpacing: Math.max(
      100,
      Math.min(
        250,
        preferences?.loungeUsernameGradientColorSpacing ??
          DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientColorSpacing,
      ),
    ),
    messageColor:
      preferences?.loungeMessageColor ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.messageColor,
    messageFont:
      preferences?.loungeMessageFont ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.messageFont,
    messageAppearance:
      preferences?.loungeMessageAppearance ??
      DEFAULT_CHAT_DISPLAY_PREFERENCES.messageAppearance,
    messageGradientScale: Math.max(
      50,
      Math.min(
        150,
        preferences?.loungeMessageGradientScale ??
          DEFAULT_CHAT_DISPLAY_PREFERENCES.messageGradientScale,
      ),
    ),
    messageGradientColorSpacing: Math.max(
      100,
      Math.min(
        250,
        preferences?.loungeMessageGradientColorSpacing ??
          DEFAULT_CHAT_DISPLAY_PREFERENCES.messageGradientColorSpacing,
      ),
    ),
  };
}

export interface PublicUserSummary {
  id: string;
  username: string;
  email?: string;
  role: Role;
  status: UserRecord['status'];
  mutedUntil?: string;
  restrictedUntil?: string;
  kickedUntil?: string;
  restrictionReason?: string;
  deletionRequestedAt?: string;
  deletionScheduledAt?: string;
  avatarUrl: string;
  avatarCrop?: AvatarCrop;
  bio: string;
  tagline: string;
  ageRange?: AgeRange;
  gender?: GenderIdentity;
  femaleVerificationStatus?: FemaleVerificationStatus;
  relationship?: RelationshipStatus;
  country?: string;
  language?: string;
  profilePrivacy?: ProfilePrivacySettings;
  childSafety?: ChildSafetySettings;
  chatDisplay?: ChatDisplayPreferences;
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
  bgm?: UserRecord['bgm'];
  unlockedAchievements: string[];
  createdAt: string;
  lastActiveAt: string;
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
  recipientId: string;
  giftId: string;
  giftName: string;
  giftEmoji: string;
  price: number;
  createdAt: string;
}

export type UserNotificationCategory =
  | 'general'
  | 'mention'
  | 'private_message'
  | 'gift'
  | 'friend'
  | 'friends_wall'
  | 'news'
  | 'moderation'
  | 'account'
  | 'profile_like'
  | 'role_change'
  | 'owner_message'
  | 'gold_received'
  | 'mute'
  | 'warning'
  | 'confession';

export interface UserNotificationItem {
  id: string;
  text: string;
  kind: 'info' | 'error' | 'mention';
  profiles?: Array<{
    userId: string;
    username: string;
    role: Role;
    avatarUrl?: string;
    gender?: GenderIdentity;
    isProfileAvailable: boolean;
  }>;
  createdAt: string;
  read: boolean;
  opened: boolean;
  openedAt?: string;
  category: UserNotificationCategory;
  gift?: GiftRecord;
  brandLogo?: boolean;
  targetPage?: string;
  targetConfessionId?: string;
}

export interface RankedDailyActivityRecord {
  id: string;
  userId: string;
  date: string;
  validPublicMessages: number;
  xpMessages: number;
  giftValueReceived: number;
  giftsReceivedTotal: number;
  likesReceivedTotal: number;
  goldBalance: number;
  validMessagesTotal: number;
  experiencePointsTotal: number;
}

export interface RankedPeriodSettlementRecord {
  id: string;
  periodType: 'weekly' | 'monthly';
  periodStart: string;
  periodEnd: string;
  awards: Array<{ userId: string; points: number }>;
}

export interface FriendRequestRecord {
  id: string;
  requesterId: string;
  recipientId: string;
  createdAt: string;
}

export interface FriendshipRecord {
  id: string;
  userIds: [string, string];
  createdAt: string;
}

export interface OnlineUserPresence {
  userId: string;
  username: string;
  role: Role;
  gender?: GenderIdentity;
  femaleVerificationStatus?: FemaleVerificationStatus;
  rewardTier: RewardTier;
  avatarUrl: string;
  avatarCrop?: AvatarCrop;
  tagline: string;
  status: UserRecord['status'];
  chatDisplay?: ChatDisplayPreferences;
  isGuest: boolean;
  connectedAt: string;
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
  metric:
    | 'likesReceived'
    | 'profileLikesReceived'
    | 'gifsShared'
    | 'gold'
    | 'goldEarnedTotal'
    | 'validMessages'
    | 'streakDays'
    | 'event';
  badgeIcon: string;
  goldBonus: number;
}

export interface MediaMetadataItem {
  id: string;
  ownerId: string;
  ownerUsername: string;
  objectKey: string;
  url: string;
  mediaType:
    | 'avatar'
    | 'bgm'
    | 'sticker'
    | 'gif'
    | 'public_chat'
    | 'community_feed'
    | 'profile_background';
  sizeBytes: number;
  mimeType?: string;
  title?: string;
  status: 'active' | 'removed';
  createdAt: string;
}

export interface ReportProfile {
  userId: string;
  username: string;
  role: Role;
  avatarUrl?: string;
  avatarCrop?: AvatarCrop;
  gender?: GenderIdentity;
  isProfileAvailable: boolean;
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
  attachments?: MessageAttachment[];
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

export interface UnderageDeviceBlock {
  id: string;
  deviceHash: string;
  source: 'register' | 'guest';
  createdAt: string;
  restoredAt?: string;
  restoredBy?: string;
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
  staffApplicationsEnabled: boolean;
  staffApplicationVacancies: StaffApplicationVacancies;
}

export interface FmRadioStation {
  streamUrl: string;
  title: string;
  artist: string;
  updatedAt: string | null;
}

export interface StaffRoomMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderRole: Role;
  text: string;
  createdAt: string;
}

export interface PermissionMatrixEntry {
  key: PermissionKey;
  label: string;
  description: string;
  allowedRoles: Role[];
  ownerOnly?: boolean;
}
