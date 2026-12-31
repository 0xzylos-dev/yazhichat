import mongoose, { Schema } from 'mongoose';
import {
  CHAT_TEXT_APPEARANCE_VALUES,
  CHAT_TEXT_FONT_VALUES,
} from '../domain/types.js';

const UserSchema = new Schema(
  {
    _id: { type: String, required: true },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    email: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: [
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
      ],
      default: 'REGISTERED',
    },
    previousNonStaffRole: {
      type: String,
      enum: [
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
      ],
    },
    status: {
      type: String,
      enum: ['active', 'muted', 'restricted', 'banned'],
      default: 'active',
    },
    mutedUntil: { type: String },
    restrictedUntil: { type: String },
    kickedUntil: { type: String },
    restrictionReason: { type: String },
    deletionRequestedAt: { type: String },
    deletionScheduledAt: { type: String },
    registrationIp: { type: String },
    registrationLocation: { type: String },
    accessIpHistory: {
      type: [
        {
          _id: false,
          ip: { type: String, required: true },
          firstSeenAt: { type: String, required: true },
          lastSeenAt: { type: String, required: true },
          accessCount: { type: Number, default: 1 },
          location: { type: String },
        },
      ],
      default: [],
    },
    lastAccessIp: { type: String },
    lastAccessLocation: { type: String },
    lastAccessAt: { type: String },
    avatarUrl: { type: String, default: '' },
    avatarCrop: {
      x: { type: Number, min: -1, max: 1 },
      y: { type: Number, min: -1, max: 1 },
      zoom: { type: Number, min: 1, max: 3 },
    },
    avatarSizeBytes: { type: Number, default: 0 },
    bio: { type: String, default: '' },
    tagline: { type: String, default: '' },
    ageRange: {
      type: String,
      enum: ['18-24', '25-34', '35-44', '45-49', '50+'],
    },
    relationship: {
      type: String,
      enum: [
        'SINGLE',
        'IN_A_RELATIONSHIP',
        'ENGAGED',
        'MARRIED',
        'ITS_COMPLICATED',
        'PREFER_NOT_TO_SAY',
      ],
    },
    country: { type: String, trim: true, maxlength: 60 },
    language: { type: String, trim: true, maxlength: 60 },
    gender: {
      type: String,
      enum: [
        'WOMAN',
        'MAN',
        'NON_BINARY',
        'SELF_DESCRIBED',
        'PREFER_NOT_TO_SAY',
      ],
    },
    femaleVerificationStatus: {
      type: String,
      enum: ['unverified', 'pending', 'verified'],
    },
    femaleVerificationSubmittedAt: { type: String },
    femaleVerificationReviewedAt: { type: String },
    femaleVerificationReviewNote: { type: String, maxlength: 500 },
    femaleVerificationChallenge: {
      id: { type: String },
      text: { type: String, maxlength: 160 },
      expiresAt: { type: String },
      language: { type: String, enum: ['en', 'ta'] },
    },
    femaleVerificationLastChallengeAt: { type: String },
    accentColor: { type: String, default: '#a991ff' },
    rewardTier: {
      type: String,
      enum: ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND'],
      default: 'BRONZE',
    },
    gold: { type: Number, default: 0 },
    goldEarnedTotal: { type: Number, default: undefined },
    activeGameId: { type: String, default: undefined, select: false },
    gameFeeReservedId: { type: String, default: undefined, select: false },
    goldEarnedToday: { type: Number, default: 0 },
    goldMessageEarnedToday: { type: Number, default: 0 },
    goldLastEarnedDate: { type: String, default: '' },
    dailyCheckinDate: { type: String },
    dailyCheckinDates: { type: [String], default: [] },
    profileLikedByIds: { type: [String], default: [] },
    gifsSharedToday: { type: Number, default: 0 },
    gifsLastDate: { type: String, default: '' },
    streakDays: { type: Number, default: 0 },
    likesReceived: { type: Number, default: 0 },
    profileLikesReceived: { type: Number, default: undefined },
    gifsShared: { type: Number, default: 0 },
    validMessages: { type: Number, default: 0 },
    experiencePoints: { type: Number, default: 0 },
    rankingPoints: { type: Number, default: 0 },
    profileBackgroundUrl: { type: String },
    profileBackgroundType: { type: String, enum: ['image', 'video'] },
    profileBackgroundTheme: {
      type: String,
      enum: [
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
      ],
    },
    bgm: {
      title: { type: String },
      artist: { type: String },
      objectKey: { type: String },
      url: { type: String },
      sizeBytes: { type: Number },
      durationSec: { type: Number },
    },
    unlockedAchievements: { type: [String], default: [] },
    claimedAchievementIds: { type: [String], default: [] },
    seenAchievementIds: { type: [String], default: [] },
    preferences: {
      soundEnabled: { type: Boolean, default: true },
      mentionAlerts: { type: Boolean, default: true },
      chatSounds: { type: Boolean, default: undefined },
      privateSounds: { type: Boolean, default: undefined },
      notificationSounds: { type: Boolean, default: undefined },
      usernameSounds: { type: Boolean, default: undefined },
      callSounds: { type: Boolean, default: undefined },
      mainLoungeReplySounds: { type: Boolean, default: undefined },
      autoPlayProfileBgm: { type: Boolean, default: false },
      compactChat: { type: Boolean, default: false },
      showGiftsOnProfile: { type: Boolean, default: true },
      privateChatEnabled: { type: Boolean, default: true },
      memberTextColors: { type: Boolean, default: true },
      friendRequestsEnabled: { type: Boolean, default: true },
      loginMethod: {
        type: String,
        enum: ['USERNAME_OR_EMAIL', 'USERNAME', 'EMAIL'],
        default: 'USERNAME_OR_EMAIL',
      },
      loungeUsernameColor: { type: String, default: '#182b43' },
      loungeUsernameFont: {
        type: String,
        enum: CHAT_TEXT_FONT_VALUES,
        default: 'default',
      },
      loungeUsernameAppearance: {
        type: String,
        enum: CHAT_TEXT_APPEARANCE_VALUES,
        default: 'normal',
      },
      loungeUsernameGradientScale: {
        type: Number,
        min: 50,
        max: 250,
        default: 100,
      },
      loungeUsernameGradientColorSpacing: {
        type: Number,
        min: 100,
        max: 250,
        default: 100,
      },
      loungeMessageColor: { type: String, default: '#182b43' },
      loungeMessageFont: {
        type: String,
        enum: CHAT_TEXT_FONT_VALUES,
        default: 'default',
      },
      loungeMessageAppearance: {
        type: String,
        enum: CHAT_TEXT_APPEARANCE_VALUES,
        default: 'normal',
      },
      loungeMessageGradientScale: {
        type: Number,
        min: 50,
        max: 250,
        default: 100,
      },
      loungeMessageGradientColorSpacing: {
        type: Number,
        min: 100,
        max: 250,
        default: 100,
      },
    },
    profilePrivacy: {
      showAge: { type: Boolean, default: true },
      showGender: { type: Boolean, default: true },
      showLocation: { type: Boolean, default: true },
      showFriends: { type: Boolean, default: true },
      showGifts: { type: Boolean, default: true },
    },
    childSafety: {
      privateMessagesFromFriendsOnly: { type: Boolean, default: false },
    },
    ignoredUserIds: { type: [String], default: [] },
    youtubePlaylist: {
      type: [
        new Schema(
          {
            videoId: { type: String, required: true },
            displayName: { type: String, required: true, maxlength: 200 },
            addedAt: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    authVersion: { type: Number, default: 0 },
    feedReadAt: { type: Schema.Types.Mixed, default: {} },
    lastActiveAt: { type: String, required: true },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: false },
    versionKey: false,
  },
);
UserSchema.index({ status: 1, role: 1 });
UserSchema.index({ activeGameId: 1 }, { sparse: true });
UserSchema.index({ gameFeeReservedId: 1 }, { sparse: true });

const FemaleVoiceVerificationSubmissionSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    username: { type: String, required: true },
    challengeId: { type: String, required: true },
    challengeText: { type: String, required: true },
    audioBase64: { type: String, maxlength: 350_000 },
    mimeType: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      required: true,
    },
    submittedAt: { type: String, required: true },
    reviewedAt: { type: String },
    reviewerId: { type: String },
    reviewerUsername: { type: String },
    reviewNote: { type: String, maxlength: 500 },
  },
  { versionKey: false },
);
FemaleVoiceVerificationSubmissionSchema.index(
  { userId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
  },
);
FemaleVoiceVerificationSubmissionSchema.index({ status: 1, submittedAt: 1 });

const StaffApplicationSubmissionSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, unique: true },
    username: { type: String, required: true },
    role: {
      type: String,
      enum: ['ADMIN', 'MODERATOR', 'PATROL', 'RJ', 'DJ'],
      required: true,
    },
    audioId: { type: String, required: true },
    audioKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    durationSeconds: { type: Number, required: true },
    status: {
      type: String,
      enum: ['pending', 'green_zone', 'waiting_list', 'approved', 'rejected'],
      required: true,
      default: 'pending',
      index: true,
    },
    submittedAt: { type: String, required: true, index: true },
    reviewedAt: { type: String },
    reviewerId: { type: String },
    reviewerUsername: { type: String },
    reviewNote: { type: String },
  },
  { versionKey: false },
);

const PrivateConversationSchema = new Schema(
  {
    _id: { type: String, required: true },
    participants: { type: [String], required: true, index: true },
    participantSummaries: { type: Schema.Types.Mixed },
    unreadCounts: { type: Schema.Types.Mixed, default: {} },
    clearedBefore: { type: Schema.Types.Mixed, default: {} },
    lastMessageText: { type: String, default: '' },
    lastMessageAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);

const PrivateMessageSchema = new Schema(
  {
    _id: { type: String, required: true },
    conversationId: { type: String, required: true },
    senderId: { type: String, required: true },
    recipientId: { type: String, required: true },
    // Attachment-only private messages intentionally have an empty text body.
    // The PM route enforces that each message contains text or an attachment.
    text: { type: String, default: '' },
    attachments: { type: [Schema.Types.Mixed], default: [] },
    replyTo: { type: Schema.Types.Mixed },
    createdAt: { type: String, required: true },
    readAt: { type: String },
    deliveredAt: { type: String },
    expiresAt: { type: String },
    maximumExpiresAt: { type: String, required: true },
    clientMessageId: { type: String },
  },
  { versionKey: false },
);
PrivateMessageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });
PrivateMessageSchema.index({ conversationId: 1, recipientId: 1 });
PrivateMessageSchema.index({ recipientId: 1, createdAt: 1, readAt: 1 });
PrivateMessageSchema.index({ recipientId: 1, deliveredAt: 1, createdAt: 1 });
PrivateMessageSchema.index({ expiresAt: 1, readAt: 1, maximumExpiresAt: 1 });
PrivateMessageSchema.index(
  { senderId: 1, clientMessageId: 1 },
  { unique: true, sparse: true },
);

const PublicMessageSchema = new Schema(
  {
    _id: { type: String, required: true },
    loungeDate: { type: String, required: true },
    senderId: { type: String, required: true, index: true },
    senderUsername: { type: String, required: true },
    senderRole: {
      type: String,
      enum: [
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
      ],
      required: true,
    },
    senderGender: { type: String },
    senderTier: { type: String, required: true },
    senderAvatarUrl: { type: String, default: '' },
    senderAvatarCrop: { type: Schema.Types.Mixed },
    text: { type: String, default: '' },
    mentions: { type: [Schema.Types.Mixed], default: [] },
    attachments: { type: [Schema.Types.Mixed], default: [] },
    replyTo: { type: Schema.Types.Mixed },
    likes: { type: Number, default: 0 },
    likedBy: { type: [String], default: [] },
    createdAt: { type: String, required: true },
    expiresAt: { type: String },
  },
  { versionKey: false },
);
PublicMessageSchema.pre('validate', function validateMessageContent() {
  if (!this.text?.trim() && !this.attachments?.length) {
    this.invalidate('text', 'A public message needs text or an attachment');
  }
});
PublicMessageSchema.index({ loungeDate: 1, createdAt: -1 });
PublicMessageSchema.index({ expiresAt: 1 });
PublicMessageSchema.index({ 'attachments.expiresAt': 1 }, { sparse: true });
PublicMessageSchema.index(
  { 'replyTo.attachments.expiresAt': 1 },
  { sparse: true },
);
PublicMessageSchema.index({ createdAt: 1 });

const FriendRequestSchema = new Schema(
  {
    _id: { type: String, required: true },
    requesterId: { type: String, required: true, index: true },
    recipientId: { type: String, required: true, index: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);
FriendRequestSchema.index({ requesterId: 1, recipientId: 1 }, { unique: true });

const FriendshipSchema = new Schema(
  {
    _id: { type: String, required: true },
    userIds: { type: [String], required: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);
FriendshipSchema.index({ userIds: 1 });

const CommunityFeedPostSchema = new Schema(
  {
    _id: { type: String, required: true },
    feed: {
      type: String,
      enum: ['friends_wall', 'news'],
      required: true,
      index: true,
    },
    authorId: { type: String, required: true, index: true },
    authorUsername: { type: String, required: true },
    authorRole: {
      type: String,
      enum: [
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
      ],
      required: true,
    },
    authorGender: {
      type: String,
      enum: [
        'WOMAN',
        'MAN',
        'NON_BINARY',
        'SELF_DESCRIBED',
        'PREFER_NOT_TO_SAY',
      ],
    },
    isOfficial: { type: Boolean, default: false },
    title: { type: String },
    content: { type: String, required: true },
    images: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            url: { type: String, required: true },
            title: { type: String, required: true },
            mimeType: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    allowComments: { type: Boolean, default: true },
    showReactionDetails: { type: Boolean, default: true },
    reactions: {
      type: [
        new Schema(
          {
            userId: { type: String, required: true },
            username: { type: String, required: true },
            role: { type: String, required: true },
            avatarUrl: { type: String },
            reaction: {
              type: String,
              enum: ['like', 'dislike', 'fire', 'heart', 'laugh', 'wow'],
              required: true,
            },
            createdAt: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    comments: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            userId: { type: String, required: true },
            username: { type: String, required: true },
            role: { type: String, required: true },
            avatarUrl: { type: String },
            content: { type: String, required: true },
            createdAt: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false },
);

const SupportQuerySchema = new Schema(
  {
    _id: { type: String, required: true },
    senderId: { type: String, required: true, index: true },
    senderUsername: { type: String, required: true },
    subject: { type: String, required: true },
    message: { type: String, required: true },
    status: {
      type: String,
      enum: ['open', 'answered'],
      required: true,
      default: 'open',
      index: true,
    },
    replies: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            authorId: { type: String, required: true },
            authorUsername: { type: String, required: true },
            authorRole: { type: String, required: true },
            content: { type: String, required: true },
            createdAt: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true, index: true },
    senderLastViewedAt: { type: String },
  },
  { versionKey: false },
);
SupportQuerySchema.index({ senderId: 1, updatedAt: -1, _id: -1 });
SupportQuerySchema.index({ updatedAt: -1, _id: -1 });

const UserNotificationSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    notification: { type: Schema.Types.Mixed, required: true },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false },
);
UserNotificationSchema.index({ userId: 1, createdAt: -1 });

const ConfigSingletonSchema = new Schema(
  {
    _id: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
  },
  { versionKey: false },
);

const YouTubeVideoSchema = new Schema(
  {
    _id: { type: String, required: true },
    title: { type: String, required: true },
    channelTitle: { type: String, required: true },
    thumbnailUrl: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);

const YouTubeSearchCacheSchema = new Schema(
  {
    _id: { type: String, required: true },
    items: {
      type: [
        new Schema(
          {
            videoId: { type: String, required: true },
            title: { type: String, required: true },
            channelTitle: { type: String, required: true },
            thumbnailUrl: { type: String },
          },
          { _id: false },
        ),
      ],
      required: true,
    },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);

const MediaMetadataSchema = new Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: String, required: true, index: true },
    ownerUsername: { type: String, required: true },
    objectKey: { type: String, required: true },
    url: { type: String, required: true },
    mediaType: {
      type: String,
      enum: [
        'avatar',
        'bgm',
        'sticker',
        'gif',
        'public_chat',
        'community_feed',
        'profile_background',
      ],
      required: true,
    },
    sizeBytes: { type: Number, required: true },
    mimeType: { type: String },
    title: { type: String },
    status: { type: String, enum: ['active', 'removed'], default: 'active' },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);

const ReportProfileSchema = new Schema(
  {
    userId: { type: String, required: true },
    username: { type: String, required: true },
    role: {
      type: String,
      enum: [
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
      ],
      required: true,
    },
    avatarUrl: { type: String },
    gender: { type: String },
    isProfileAvailable: { type: Boolean, required: true },
  },
  { _id: false },
);

const ReportSchema = new Schema(
  {
    _id: { type: String, required: true },
    reporterId: { type: String, required: true },
    reporterUsername: { type: String, required: true },
    reporterProfile: { type: ReportProfileSchema },
    targetUserId: { type: String, required: true },
    targetUsername: { type: String, required: true },
    targetRole: { type: String, required: true },
    targetProfile: { type: ReportProfileSchema },
    messageId: { type: String },
    messageExcerpt: { type: String },
    attachments: { type: [Schema.Types.Mixed], default: [] },
    reason: { type: String, required: true },
    category: {
      type: String,
      enum: ['spam', 'harassment', 'unsafe_link', 'impersonation', 'other'],
      default: 'other',
    },
    status: {
      type: String,
      enum: ['open', 'resolved', 'dismissed'],
      default: 'open',
    },
    resolvedBy: { type: String },
    resolutionNote: { type: String },
    actionHistory: {
      type: [
        new Schema(
          {
            action: {
              type: String,
              enum: [
                'muted',
                'restricted',
                'kicked',
                'banned',
                'resolved',
                'dismissed',
              ],
              required: true,
            },
            actorId: { type: String, required: true },
            actorUsername: { type: String, required: true },
            actorRole: { type: String, required: true },
            actorProfile: { type: ReportProfileSchema },
            targetProfile: { type: ReportProfileSchema },
            details: { type: String, required: true },
            reason: { type: String },
            createdAt: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdAt: { type: String, required: true },
    resolvedAt: { type: String },
  },
  { versionKey: false },
);
ReportSchema.index({ status: 1, createdAt: -1 });
ReportSchema.index({ reporterId: 1, createdAt: -1 });

const AuditEventSchema = new Schema(
  {
    _id: { type: String, required: true },
    actorId: { type: String, required: true },
    actorUsername: { type: String, required: true },
    actorRole: { type: String, required: true },
    targetId: { type: String },
    targetUsername: { type: String },
    action: { type: String, required: true },
    details: { type: String, required: true },
    reason: { type: String },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false },
);

const GiftSchema = new Schema(
  {
    _id: { type: String, required: true },
    senderId: { type: String, required: true, index: true },
    senderUsername: { type: String, required: true },
    recipientId: { type: String, required: true, index: true },
    giftId: { type: String, required: true },
    giftName: { type: String, required: true },
    giftEmoji: { type: String, required: true },
    price: { type: Number, required: true },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false },
);
GiftSchema.index({ recipientId: 1, createdAt: -1 });

const RankedDailyActivitySchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: String, required: true, index: true },
    date: { type: String, required: true, index: true },
    validPublicMessages: { type: Number, default: 0 },
    xpMessages: { type: Number, default: 0 },
    giftValueReceived: { type: Number, default: 0 },
    giftsReceivedTotal: { type: Number, default: 0 },
    likesReceivedTotal: { type: Number, default: 0 },
    goldBalance: { type: Number, default: 0 },
    validMessagesTotal: { type: Number, default: 0 },
    experiencePointsTotal: { type: Number, default: 0 },
  },
  { versionKey: false },
);
RankedDailyActivitySchema.index({ userId: 1, date: 1 }, { unique: true });

const RankedPeriodSettlementSchema = new Schema(
  {
    _id: { type: String, required: true },
    periodType: { type: String, enum: ['weekly', 'monthly'], required: true },
    periodStart: { type: String, required: true },
    periodEnd: { type: String, required: true },
    awards: {
      type: [
        new Schema(
          {
            userId: { type: String, required: true },
            points: { type: Number, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { versionKey: false },
);

const GameSessionSchema = new Schema(
  {
    _id: { type: String, required: true },
    gameType: {
      type: String,
      enum: [
        'tic-tac-toe',
        'bingo',
        'rps',
        'connect-four',
        'letter-clash',
        'emoji-trivia',
      ],
      required: true,
    },
    bingoSize: { type: Number, enum: [5, 8] },
    initiatorId: { type: String, required: true, index: true },
    targetId: { type: String },
    visibility: { type: String, enum: ['direct', 'open'], required: true },
    status: {
      type: String,
      enum: [
        'pending',
        'choosing_player',
        'setting_up',
        'active',
        'completed',
        'cancelled',
        'expired',
      ],
      required: true,
      index: true,
    },
    declinedBy: { type: [String], default: [] },
    acceptedBy: { type: String },
    participants: { type: [String], default: [], index: true },
    expiresAt: { type: String, required: true, index: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
    board: { type: [Schema.Types.Mixed], default: [] },
    bingoBoards: { type: Schema.Types.Mixed },
    calledNumbers: { type: [Number], default: [] },
    readyPlayerIds: { type: [String], default: [] },
    currentTurnId: { type: String },
    starterId: { type: String },
    startedAt: { type: String },
    winnerId: { type: String },
    result: { type: String, enum: ['win', 'draw'] },
    moveCount: { type: Number, default: 0 },
    version: { type: Number, default: 0 },
  },
  { versionKey: false },
);
GameSessionSchema.index({ status: 1, expiresAt: 1 });
GameSessionSchema.index({ participants: 1, status: 1 });

const GamePlayerStatsSchema = new Schema(
  {
    _id: { type: String, required: true },
    overallWins: { type: Number, default: 0 },
    overallPoints: { type: Number, default: 0 },
    overallGames: { type: Number, default: 0 },
    overallDraws: { type: Number, default: 0 },
    ticTacToeWins: { type: Number, default: 0 },
    ticTacToePoints: { type: Number, default: 0 },
    ticTacToeGames: { type: Number, default: 0 },
    ticTacToeDraws: { type: Number, default: 0 },
    bingoWins: { type: Number, default: 0 },
    bingoPoints: { type: Number, default: 0 },
    bingoGames: { type: Number, default: 0 },
    bingoDraws: { type: Number, default: 0 },
  },
  { versionKey: false },
);

export const UserModel = mongoose.model('User', UserSchema);
export const FemaleVoiceVerificationSubmissionModel = mongoose.model(
  'FemaleVoiceVerificationSubmission',
  FemaleVoiceVerificationSubmissionSchema,
);
export const StaffApplicationSubmissionModel = mongoose.model(
  'StaffApplicationSubmission',
  StaffApplicationSubmissionSchema,
);
export const PrivateConversationModel = mongoose.model(
  'PrivateConversation',
  PrivateConversationSchema,
);
export const PrivateMessageModel = mongoose.model(
  'PrivateMessage',
  PrivateMessageSchema,
);
export const PublicMessageModel = mongoose.model(
  'PublicMessage',
  PublicMessageSchema,
);
export const FriendRequestModel = mongoose.model(
  'FriendRequest',
  FriendRequestSchema,
);
export const FriendshipModel = mongoose.model('Friendship', FriendshipSchema);
export const CommunityFeedPostModel = mongoose.model(
  'CommunityFeedPost',
  CommunityFeedPostSchema,
);
export const SupportQueryModel = mongoose.model(
  'SupportQuery',
  SupportQuerySchema,
);
export const UserNotificationModel = mongoose.model(
  'UserNotification',
  UserNotificationSchema,
);
export const ConfigSingletonModel = mongoose.model(
  'ConfigSingleton',
  ConfigSingletonSchema,
);
export const YouTubeVideoModel = mongoose.model(
  'YouTubeVideo',
  YouTubeVideoSchema,
);
export const YouTubeSearchCacheModel = mongoose.model(
  'YouTubeSearchCache',
  YouTubeSearchCacheSchema,
);
export const MediaMetadataModel = mongoose.model(
  'MediaMetadata',
  MediaMetadataSchema,
);
export const ReportModel = mongoose.model('Report', ReportSchema);
export const AuditEventModel = mongoose.model('AuditEvent', AuditEventSchema);
export const GiftModel = mongoose.model('Gift', GiftSchema);
export const RankedDailyActivityModel = mongoose.model(
  'RankedDailyActivity',
  RankedDailyActivitySchema,
);
export const RankedPeriodSettlementModel = mongoose.model(
  'RankedPeriodSettlement',
  RankedPeriodSettlementSchema,
);
export const GameSessionModel = mongoose.model(
  'GameSession',
  GameSessionSchema,
);
export const GamePlayerStatsModel = mongoose.model(
  'GamePlayerStats',
  GamePlayerStatsSchema,
);

const CommunityRoomMemberSchema = new Schema(
  {
    _id: { type: String, required: true },
    roomId: {
      type: String,
      enum: ['adults_only', 'late_night_thoughts'],
      required: true,
      index: true,
    },
    userId: { type: String, required: true, index: true },
    acceptedAt: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);
CommunityRoomMemberSchema.index({ roomId: 1, userId: 1 }, { unique: true });

const CommunityRoomMessageSchema = new Schema(
  {
    _id: { type: String, required: true },
    roomId: {
      type: String,
      enum: ['adults_only', 'late_night_thoughts'],
      required: true,
      index: true,
    },
    authorId: { type: String, required: true, index: true },
    authorUsername: { type: String, required: true },
    authorRole: { type: String, required: true },
    authorGender: { type: String },
    authorAvatarUrl: { type: String },
    authorAvatarEffect: { type: String },
    authorNameEffect: { type: String },
    authorFont: { type: String },
    text: { type: String, default: '' },
    replyTo: {
      id: { type: String },
      authorUsername: { type: String },
      text: { type: String },
    },
    attachments: { type: [Schema.Types.Mixed], default: [] },
    reactions: {
      type: [
        new Schema(
          {
            emoji: { type: String, required: true },
            userIds: { type: [String], default: [] },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    editedAt: { type: String },
    deletedAt: { type: String },
    expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
    createdAt: { type: String, required: true, index: true },
  },
  { versionKey: false },
);
CommunityRoomMessageSchema.index({ roomId: 1, createdAt: -1 });

const ConfessionReactionSubSchema = new Schema(
  {
    userId: { type: String, required: true },
    type: {
      type: String,
      enum: ['like', 'dislike', 'fire', 'heart', 'laugh', 'sad', 'wow'],
      required: true,
    },
  },
  { _id: false },
);

const ConfessionSchema = new Schema(
  {
    _id: { type: String, required: true },
    authorId: { type: String, required: true, index: true },
    isAnonymous: { type: Boolean, default: true },
    content: { type: String, required: true },
    images: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            url: { type: String, required: true },
            mimeType: { type: String },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    reactions: { type: [ConfessionReactionSubSchema], default: [] },
    commentsCount: { type: Number, default: 0 },
    createdAt: { type: String, required: true, index: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);
ConfessionSchema.index({ createdAt: -1 });

const ConfessionCommentSchema = new Schema(
  {
    _id: { type: String, required: true },
    confessionId: { type: String, required: true, index: true },
    parentCommentId: { type: String, default: null },
    authorId: { type: String, required: true, index: true },
    isAnonymous: { type: Boolean, default: true },
    content: { type: String, required: true },
    reactions: { type: [ConfessionReactionSubSchema], default: [] },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);
ConfessionCommentSchema.index({ confessionId: 1, createdAt: 1 });

export const CommunityRoomMemberModel = mongoose.model(
  'CommunityRoomMember',
  CommunityRoomMemberSchema,
  'communityMembers',
);
export const CommunityRoomMessageModel = mongoose.model(
  'CommunityRoomMessage',
  CommunityRoomMessageSchema,
  'communityMessages',
);
export const ConfessionModel = mongoose.model(
  'Confession',
  ConfessionSchema,
  'confessions',
);
export const ConfessionCommentModel = mongoose.model(
  'ConfessionComment',
  ConfessionCommentSchema,
  'confessionComments',
);
