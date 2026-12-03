import { hashPassword } from '../domain/security.js';
import type {
  AchievementDef,
  AuditEventItem,
  GenderIdentity,
  MediaMetadataItem,
  PrivateConversationRecord,
  PrivateMessageItem,
  PublicMessage,
  ReportItem,
  RewardConfigData,
  Role,
  SiteSettingsData,
  UserRecord,
} from '../domain/types.js';

function svgAvatar(initials: string, bg1: string, bg2: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="128" height="128" rx="36" fill="url(#g)"/><text x="64" y="76" text-anchor="middle" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-size="44" font-weight="700">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function createAvatarRingDemoUsers(
  passwordHash: string,
  now: Date,
): UserRecord[] {
  const demoUsers: Array<{
    id: string;
    username: string;
    displayName: string;
    initials: string;
    gender: GenderIdentity;
    role: Role;
    colors: [string, string];
    accentColor: string;
  }> = [
    {
      id: 'usr_avatar_test_man_1',
      username: 'ringman_jordan',
      displayName: 'Jordan Lee',
      initials: 'JL',
      gender: 'MAN',
      role: 'PREMIUM',
      colors: ['#38bdf8', '#1d4ed8'],
      accentColor: '#38bdf8',
    },
    {
      id: 'usr_avatar_test_man_2',
      username: 'ringman_mateo',
      displayName: 'Mateo Cruz',
      initials: 'MC',
      gender: 'MAN',
      role: 'PREMIUM',
      colors: ['#14b8a6', '#0f766e'],
      accentColor: '#14b8a6',
    },
    {
      id: 'usr_avatar_test_woman_1',
      username: 'ringwoman_asha',
      displayName: 'Asha Patel',
      initials: 'AP',
      gender: 'WOMAN',
      role: 'YAZHI_SHARKS',
      colors: ['#f472b6', '#be185d'],
      accentColor: '#f472b6',
    },
    {
      id: 'usr_avatar_test_woman_2',
      username: 'ringwoman_olivia',
      displayName: 'Olivia Chen',
      initials: 'OC',
      gender: 'WOMAN',
      role: 'YAZHI_SHARKS',
      colors: ['#c084fc', '#7e22ce'],
      accentColor: '#c084fc',
    },
    {
      id: 'usr_avatar_test_other_1',
      username: 'ringother_sam',
      displayName: 'Sam Rivera',
      initials: 'SR',
      gender: 'NON_BINARY',
      role: 'YAZHI_QUEENS',
      colors: ['#a3e635', '#4d7c0f'],
      accentColor: '#a3e635',
    },
    {
      id: 'usr_avatar_test_other_2',
      username: 'ringother_alex',
      displayName: 'Alex Morgan',
      initials: 'AM',
      gender: 'PREFER_NOT_TO_SAY',
      role: 'YAZHI_QUEENS',
      colors: ['#fbbf24', '#b45309'],
      accentColor: '#fbbf24',
    },
    {
      id: 'usr_avatar_test_vip_1',
      username: 'badgevip_jules',
      displayName: 'Jules Rivera',
      initials: 'JR',
      gender: 'NON_BINARY',
      role: 'VIP',
      colors: ['#f59e0b', '#a16207'],
      accentColor: '#f59e0b',
    },
    {
      id: 'usr_avatar_test_vip_2',
      username: 'badgevip_ren',
      displayName: 'Ren Ito',
      initials: 'RI',
      gender: 'PREFER_NOT_TO_SAY',
      role: 'VIP',
      colors: ['#8b5cf6', '#5b21b6'],
      accentColor: '#8b5cf6',
    },
  ];

  return demoUsers.map((user) => {
    const avatarUrl = svgAvatar(user.initials, ...user.colors);
    return {
      id: user.id,
      username: user.username,
      email: `${user.username}@yazhichat.dev`,
      displayName: user.displayName,
      passwordHash,
      role: user.role,
      status: 'active',
      avatarUrl,
      avatarSizeBytes: avatarUrl.length,
      bio: 'Demo profile for verifying avatar ring colors in the main lounge.',
      tagline: 'Avatar and rank badge test account',
      gender: user.gender,
      accentColor: user.accentColor,
      rewardTier: 'BRONZE',
      gold: 0,
      goldEarnedToday: 0,
      goldLastEarnedDate: now.toISOString().slice(0, 10),
      gifsSharedToday: 0,
      gifsLastDate: now.toISOString().slice(0, 10),
      streakDays: 0,
      likesReceived: 0,
      profileLikesReceived: 0,
      gifsShared: 0,
      validMessages: 0,
      experiencePoints: 0,
      rankingPoints: 0,
      unlockedAchievements: [],
      preferences: {
        soundEnabled: true,
        mentionAlerts: true,
        autoPlayProfileBgm: false,
        compactChat: false,
        showGiftsOnProfile: true,
      },
      createdAt: now.toISOString(),
      lastActiveAt: now.toISOString(),
    };
  });
}

function createLoungeRoleTestUsers(
  passwordHash: string,
  now: Date,
): UserRecord[] {
  return [
    {
      id: 'usr_rj_test',
      username: 'rj_jacky',
      displayName: 'Radio Jacky',
      role: 'RJ' as const,
      initials: 'RJ',
      colors: ['#38bdf8', '#4338ca'] as [string, string],
    },
    {
      id: 'usr_dj_test',
      username: 'dj_test',
      displayName: 'DJ',
      role: 'DJ' as const,
      initials: 'DJ',
      colors: ['#a78bfa', '#4f46e5'] as [string, string],
    },
    {
      id: 'usr_seed_patrol',
      username: 'nova_patrol',
      displayName: 'Nova Patel',
      role: 'PATROL' as const,
      initials: 'NP',
      colors: ['#38bdf8', '#1e40af'] as [string, string],
    },
    {
      id: 'guest_seed_lounge',
      username: 'guest_sky',
      displayName: 'Sky (Guest)',
      role: 'GUEST' as const,
      initials: 'GS',
      colors: ['#94a3b8', '#475569'] as [string, string],
    },
  ].map((user) => {
    const avatarUrl = svgAvatar(user.initials, ...user.colors);
    const today = now.toISOString().slice(0, 10);
    return {
      id: user.id,
      username: user.username,
      email: `${user.username}@yazhichat.dev`,
      displayName: user.displayName,
      passwordHash,
      role: user.role,
      status: 'active',
      avatarUrl,
      avatarSizeBytes: avatarUrl.length,
      bio: 'Test account for verifying Main Lounge rank badges.',
      tagline: 'Main Lounge badge test account',
      accentColor: user.role === 'PATROL' ? '#38bdf8' : '#928ea3',
      rewardTier: 'BRONZE',
      gold: 0,
      goldEarnedToday: 0,
      goldLastEarnedDate: today,
      gifsSharedToday: 0,
      gifsLastDate: today,
      streakDays: 0,
      likesReceived: 0,
      profileLikesReceived: 0,
      gifsShared: 0,
      validMessages: 0,
      experiencePoints: 0,
      rankingPoints: 0,
      unlockedAchievements: [],
      preferences: {
        soundEnabled: true,
        mentionAlerts: true,
        autoPlayProfileBgm: false,
        compactChat: false,
        showGiftsOnProfile: true,
      },
      createdAt: now.toISOString(),
      lastActiveAt: now.toISOString(),
    };
  });
}

export const SEED_REWARD_CONFIG: RewardConfigData = {
  tiers: [
    {
      tier: 'BRONZE',
      minPoints: 0,
      gifsPerDay: 5,
      stickerSlots: 10,
      dailyGoldCap: 60,
      cosmeticPerks: ['Standard profile frame', 'Core emoji & sticker access'],
    },
    {
      tier: 'SILVER',
      minPoints: 500,
      gifsPerDay: 10,
      stickerSlots: 20,
      dailyGoldCap: 90,
      cosmeticPerks: [
        'Silver shimmer badge',
        'Custom tagline color',
        '10 GIFs/day',
      ],
    },
    {
      tier: 'GOLD',
      minPoints: 2000,
      gifsPerDay: 20,
      stickerSlots: 40,
      dailyGoldCap: 130,
      cosmeticPerks: [
        'Gilded profile aura',
        '40 sticker slots',
        'Priority mention chime',
      ],
    },
    {
      tier: 'PLATINUM',
      minPoints: 6000,
      gifsPerDay: 40,
      stickerSlots: 60,
      dailyGoldCap: 180,
      cosmeticPerks: [
        'Platinum gradient border',
        'Profile sparkle effect',
        '40 GIFs/day',
      ],
    },
    {
      tier: 'DIAMOND',
      minPoints: 15000,
      gifsPerDay: 60,
      stickerSlots: 80,
      dailyGoldCap: 240,
      cosmeticPerks: [
        'Diamond prism badge',
        '80 sticker slots',
        'Signature chat accent',
      ],
    },
  ],
  goldPerCheckin: 25,
  goldPerLikeReceived: 3,
  goldPerValidMessage: 2,
  dailyMessageGoldCap: 40,
  maxBgmBytes: 3 * 1024 * 1024,
  maxAvatarBytes: 500 * 1024,
  bgmPoolLimitBytes: 10 * 1024 * 1024 * 1024,
};

export const SEED_SITE_SETTINGS: SiteSettingsData = {
  roomName: 'Yazhi Main Lounge',
  roomTopic:
    'Realtime community lounge · Latest 500 messages live in memory · Tap any username to @mention',
  guestChatEnabled: true,
  slowModeSeconds: 0,
  maxMessageLength: 500,
  allowExternalMediaUrls: true,
  allowYouTubeEmbeds: true,
  maintenanceMode: false,
};

export const SEED_ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'likes_25',
    title: 'First Applause',
    description: 'Receive 25 likes on your Main Lounge media messages.',
    category: 'likes',
    target: 25,
    metric: 'likesReceived',
    badgeIcon: 'heart',
    goldBonus: 10,
  },
  {
    id: 'likes_100',
    title: 'Warm Reception',
    description: 'Receive 100 likes on your Main Lounge media messages.',
    category: 'likes',
    target: 100,
    metric: 'likesReceived',
    badgeIcon: 'heart',
    goldBonus: 40,
  },
  {
    id: 'likes_500',
    title: 'Community Beacon',
    description: 'Receive 500 likes on your Main Lounge media messages.',
    category: 'likes',
    target: 500,
    metric: 'likesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 100,
  },
  {
    id: 'likes_1000',
    title: 'Crowd Favorite',
    description: 'Receive 1,000 likes on your Main Lounge media messages.',
    category: 'likes',
    target: 1000,
    metric: 'likesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 150,
  },
  {
    id: 'likes_10000',
    title: '10K Luminary',
    description: 'Receive 10,000 likes on your Main Lounge media messages.',
    category: 'likes',
    target: 10000,
    metric: 'likesReceived',
    badgeIcon: 'crown',
    goldBonus: 500,
  },
  {
    id: 'profile_likes_25',
    title: 'Profile: First Applause',
    description: 'Receive 25 likes on your profile.',
    category: 'profileLikes',
    target: 25,
    metric: 'profileLikesReceived',
    badgeIcon: 'heart',
    goldBonus: 20,
  },
  {
    id: 'profile_likes_50',
    title: 'Profile: Rising Cheers',
    description: 'Receive 50 likes on your profile.',
    category: 'profileLikes',
    target: 50,
    metric: 'profileLikesReceived',
    badgeIcon: 'heart',
    goldBonus: 40,
  },
  {
    id: 'profile_likes_100',
    title: 'Profile: Warm Reception',
    description: 'Receive 100 likes on your profile.',
    category: 'profileLikes',
    target: 100,
    metric: 'profileLikesReceived',
    badgeIcon: 'heart',
    goldBonus: 60,
  },
  {
    id: 'profile_likes_150',
    title: 'Profile: Community Spark',
    description: 'Receive 150 likes on your profile.',
    category: 'profileLikes',
    target: 150,
    metric: 'profileLikesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 80,
  },
  {
    id: 'profile_likes_200',
    title: 'Profile: Crowd Favorite',
    description: 'Receive 200 likes on your profile.',
    category: 'profileLikes',
    target: 200,
    metric: 'profileLikesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 100,
  },
  {
    id: 'profile_likes_250',
    title: 'Profile: Popular Pulse',
    description: 'Receive 250 likes on your profile.',
    category: 'profileLikes',
    target: 250,
    metric: 'profileLikesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 120,
  },
  {
    id: 'profile_likes_300',
    title: 'Profile: Bright Presence',
    description: 'Receive 300 likes on your profile.',
    category: 'profileLikes',
    target: 300,
    metric: 'profileLikesReceived',
    badgeIcon: 'sparkles',
    goldBonus: 140,
  },
  {
    id: 'profile_likes_350',
    title: 'Profile: Beloved Voice',
    description: 'Receive 350 likes on your profile.',
    category: 'profileLikes',
    target: 350,
    metric: 'profileLikesReceived',
    badgeIcon: 'heart',
    goldBonus: 160,
  },
  {
    id: 'profile_likes_400',
    title: 'Profile: Lounge Star',
    description: 'Receive 400 likes on your profile.',
    category: 'profileLikes',
    target: 400,
    metric: 'profileLikesReceived',
    badgeIcon: 'crown',
    goldBonus: 180,
  },
  {
    id: 'profile_likes_450',
    title: 'Profile: Community Luminary',
    description: 'Receive 450 likes on your profile.',
    category: 'profileLikes',
    target: 450,
    metric: 'profileLikesReceived',
    badgeIcon: 'crown',
    goldBonus: 200,
  },
  {
    id: 'profile_likes_500',
    title: 'Profile: Beacon',
    description: 'Receive 500 likes on your profile.',
    category: 'profileLikes',
    target: 500,
    metric: 'profileLikesReceived',
    badgeIcon: 'crown',
    goldBonus: 220,
  },
  {
    id: 'gifs_25',
    title: 'Reaction Starter',
    description: 'Share 25 approved GIF reactions in chat.',
    category: 'gifs',
    target: 25,
    metric: 'gifsShared',
    badgeIcon: 'film',
    goldBonus: 15,
  },
  {
    id: 'gifs_100',
    title: 'Reaction Curator',
    description: 'Share 100 approved GIF reactions in chat.',
    category: 'gifs',
    target: 100,
    metric: 'gifsShared',
    badgeIcon: 'film',
    goldBonus: 50,
  },
  {
    id: 'gifs_250',
    title: 'GIF Connoisseur',
    description: 'Share 250 approved GIF reactions with the community.',
    category: 'gifs',
    target: 250,
    metric: 'gifsShared',
    badgeIcon: 'clapperboard',
    goldBonus: 75,
  },
  {
    id: 'gifs_1000',
    title: 'GIF Master',
    description: 'Share 1,000 GIFs with the community.',
    category: 'gifs',
    target: 1000,
    metric: 'gifsShared',
    badgeIcon: 'clapperboard',
    goldBonus: 250,
  },
  {
    id: 'gold_250',
    title: 'Pocketful of Starlight',
    description: 'Earn 250 Gold through community activity.',
    category: 'gold',
    target: 250,
    metric: 'gold',
    badgeIcon: 'coins',
    goldBonus: 20,
  },
  {
    id: 'gold_1000',
    title: 'Gilded Reserve',
    description: 'Accumulate 1,000 Gold through bounded community engagement.',
    category: 'gold',
    target: 1000,
    metric: 'gold',
    badgeIcon: 'coins',
    goldBonus: 60,
  },
  {
    id: 'gold_5000',
    title: 'Golden Orbit',
    description: 'Earn 5,000 Gold through community activity.',
    category: 'gold',
    target: 5000,
    metric: 'gold',
    badgeIcon: 'gem',
    goldBonus: 200,
  },
  {
    id: 'gold_10000',
    title: 'Treasury Patron',
    description: 'Earn 10,000 Gold across events, check-ins, and likes.',
    category: 'gold',
    target: 10000,
    metric: 'gold',
    badgeIcon: 'gem',
    goldBonus: 300,
  },
  {
    id: 'msg_100',
    title: 'Finding Your Voice',
    description:
      'Send 100 cumulative valid messages in the Main Lounge. This is a total, not a 100-message block.',
    category: 'messages',
    target: 100,
    metric: 'validMessages',
    badgeIcon: 'message-circle',
    goldBonus: 25,
  },
  {
    id: 'msg_1000',
    title: 'Lounge Regular',
    description: 'Reach 1,000 cumulative valid messages in the Main Lounge.',
    category: 'messages',
    target: 1000,
    metric: 'validMessages',
    badgeIcon: 'message-circle',
    goldBonus: 120,
  },
  {
    id: 'msg_5000',
    title: 'Lounge Luminary',
    description: 'Reach 5,000 cumulative valid messages in the Main Lounge.',
    category: 'messages',
    target: 5000,
    metric: 'validMessages',
    badgeIcon: 'messages-square',
    goldBonus: 300,
  },
  {
    id: 'streak_3',
    title: 'Three-Day Spark',
    description: 'Check in three days in a row.',
    category: 'streak',
    target: 3,
    metric: 'streakDays',
    badgeIcon: 'flame',
    goldBonus: 20,
  },
  {
    id: 'streak_7',
    title: '7-Day Pulse',
    description: 'Stay active in YazhiChat for 7 consecutive days.',
    category: 'streak',
    target: 7,
    metric: 'streakDays',
    badgeIcon: 'flame',
    goldBonus: 70,
  },
  {
    id: 'streak_14',
    title: 'Fortnight Flame',
    description: 'Keep a daily check-in streak for 14 days.',
    category: 'streak',
    target: 14,
    metric: 'streakDays',
    badgeIcon: 'zap',
    goldBonus: 100,
  },
  {
    id: 'streak_30',
    title: '30-Day Streak',
    description: 'Maintain a 30-day consecutive activity streak.',
    category: 'streak',
    target: 30,
    metric: 'streakDays',
    badgeIcon: 'zap',
    goldBonus: 220,
  },
  {
    id: 'streak_60',
    title: 'Two-Month Constellation',
    description: 'Keep a daily check-in streak for 60 days.',
    category: 'streak',
    target: 60,
    metric: 'streakDays',
    badgeIcon: 'award',
    goldBonus: 400,
  },
  {
    id: 'event_founders',
    title: 'Founding Nocturne',
    description: 'Joined YazhiChat during the 2026 platform launch window.',
    category: 'events',
    target: 1,
    metric: 'event',
    badgeIcon: 'award',
    goldBonus: 100,
  },
];

export interface StickerPackItem {
  id: string;
  pack: string;
  label: string;
  code: string;
  url: string;
  accent: string;
}

function makeStickerSvg(
  emoji: string,
  label: string,
  c1: string,
  c2: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect x="10" y="10" width="140" height="140" rx="34" fill="url(#sg)" fill-opacity="0.22" stroke="${c1}" stroke-width="3"/><text x="80" y="88" text-anchor="middle" font-size="56">${emoji}</text><text x="80" y="128" text-anchor="middle" fill="#29243a" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="700" letter-spacing="0.8">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const STICKER_CATALOG: StickerPackItem[] = [
  {
    id: 'stk_yazhi_spark',
    pack: 'Nocturne',
    label: 'HYPE!',
    code: ':nocturne_hype:',
    url: makeStickerSvg('✨', 'HYPE!', '#a991ff', '#6d4aff'),
    accent: '#a991ff',
  },
  {
    id: 'stk_yazhi_gg',
    pack: 'Nocturne',
    label: 'GG WP',
    code: ':nocturne_gg_wp:',
    url: makeStickerSvg('🏆', 'GG WP', '#f7b955', '#e67e22'),
    accent: '#f7b955',
  },
  {
    id: 'stk_yazhi_vibe',
    pack: 'Nocturne',
    label: 'CHILL',
    code: ':nocturne_chill:',
    url: makeStickerSvg('🎧', 'CHILL', '#60d4a0', '#2b8a6e'),
    accent: '#60d4a0',
  },
  {
    id: 'stk_yazhi_love',
    pack: 'Nocturne',
    label: 'ADORED',
    code: ':nocturne_adored:',
    url: makeStickerSvg('💜', 'ADORED', '#f472b6', '#9333ea'),
    accent: '#f472b6',
  },
  {
    id: 'stk_yazhi_fire',
    pack: 'Nocturne',
    label: 'ON FIRE',
    code: ':nocturne_on_fire:',
    url: makeStickerSvg('🔥', 'ON FIRE', '#fb7185', '#f59e0b'),
    accent: '#fb7185',
  },
  {
    id: 'stk_yazhi_wave',
    pack: 'Nocturne',
    label: 'HELLO!',
    code: ':nocturne_hello:',
    url: makeStickerSvg('👋', 'HELLO!', '#38bdf8', '#6366f1'),
    accent: '#38bdf8',
  },
  {
    id: 'stk_yazhi_coffee',
    pack: 'Nocturne',
    label: 'LATE NIGHT',
    code: ':nocturne_late_night:',
    url: makeStickerSvg('☕', 'LATE NIGHT', '#c084fc', '#4f46e5'),
    accent: '#c084fc',
  },
  {
    id: 'stk_yazhi_crown',
    pack: 'Nocturne',
    label: 'ROYAL',
    code: ':nocturne_royal:',
    url: makeStickerSvg('👑', 'ROYAL', '#fbbf24', '#b45309'),
    accent: '#fbbf24',
  },
  {
    id: 'stk_yazhi_orbit',
    pack: 'Nocturne',
    label: 'IN ORBIT',
    code: ':nocturne_in_orbit:',
    url: makeStickerSvg('🪐', 'IN ORBIT', '#818cf8', '#4f46e5'),
    accent: '#818cf8',
  },
  {
    id: 'stk_yazhi_boop',
    pack: 'Nocturne',
    label: 'BOOP!',
    code: ':nocturne_boop:',
    url: makeStickerSvg('🫧', 'BOOP!', '#67e8f9', '#0ea5e9'),
    accent: '#67e8f9',
  },
  {
    id: 'stk_yazhi_sleepy',
    pack: 'Nocturne',
    label: 'SLEEPY',
    code: ':nocturne_sleepy:',
    url: makeStickerSvg('🌙', 'SLEEPY', '#a78bfa', '#312e81'),
    accent: '#a78bfa',
  },
  {
    id: 'stk_yazhi_thanks',
    pack: 'Nocturne',
    label: 'THANKS!',
    code: ':nocturne_thanks:',
    url: makeStickerSvg('🙏', 'THANKS!', '#f9a8d4', '#db2777'),
    accent: '#f9a8d4',
  },
  {
    id: 'stk_yazhi_oops',
    pack: 'Nocturne',
    label: 'OOPS',
    code: ':nocturne_oops:',
    url: makeStickerSvg('😅', 'OOPS', '#fcd34d', '#f97316'),
    accent: '#fcd34d',
  },
  {
    id: 'stk_yazhi_brb',
    pack: 'Nocturne',
    label: 'BRB',
    code: ':nocturne_brb:',
    url: makeStickerSvg('🏃', 'BRB', '#6ee7b7', '#059669'),
    accent: '#6ee7b7',
  },
  {
    id: 'stk_yazhi_afk',
    pack: 'Nocturne',
    label: 'AFK',
    code: ':nocturne_afk:',
    url: makeStickerSvg('💤', 'AFK', '#93c5fd', '#2563eb'),
    accent: '#93c5fd',
  },
  {
    id: 'stk_yazhi_ty',
    pack: 'Nocturne',
    label: 'TY',
    code: ':nocturne_ty:',
    url: makeStickerSvg('🙏', 'TY', '#f9a8d4', '#db2777'),
    accent: '#f9a8d4',
  },
  {
    id: 'stk_yazhi_np',
    pack: 'Nocturne',
    label: 'NP',
    code: ':nocturne_np:',
    url: makeStickerSvg('👌', 'NP', '#86efac', '#16a34a'),
    accent: '#86efac',
  },
  {
    id: 'stk_yazhi_lol',
    pack: 'Nocturne',
    label: 'LOL',
    code: ':nocturne_lol:',
    url: makeStickerSvg('😂', 'LOL', '#fde047', '#f97316'),
    accent: '#fde047',
  },
  {
    id: 'stk_yazhi_omg',
    pack: 'Nocturne',
    label: 'OMG',
    code: ':nocturne_omg:',
    url: makeStickerSvg('😱', 'OMG', '#c4b5fd', '#7c3aed'),
    accent: '#c4b5fd',
  },
  {
    id: 'stk_yazhi_omw',
    pack: 'Nocturne',
    label: 'OMW',
    code: ':nocturne_omw:',
    url: makeStickerSvg('🚗', 'OMW', '#67e8f9', '#0284c7'),
    accent: '#67e8f9',
  },
  {
    id: 'stk_yazhi_nvm',
    pack: 'Nocturne',
    label: 'NVM',
    code: ':nocturne_nvm:',
    url: makeStickerSvg('↩️', 'NVM', '#fdba74', '#ea580c'),
    accent: '#fdba74',
  },
  {
    id: 'stk_yazhi_idk',
    pack: 'Nocturne',
    label: 'IDK',
    code: ':nocturne_idk:',
    url: makeStickerSvg('🤷', 'IDK', '#d8b4fe', '#9333ea'),
    accent: '#d8b4fe',
  },
  {
    id: 'stk_yazhi_fyi',
    pack: 'Nocturne',
    label: 'FYI',
    code: ':nocturne_fyi:',
    url: makeStickerSvg('📌', 'FYI', '#fda4af', '#e11d48'),
    accent: '#fda4af',
  },
  {
    id: 'stk_yazhi_wip',
    pack: 'Nocturne',
    label: 'WIP',
    code: ':nocturne_wip:',
    url: makeStickerSvg('🛠️', 'WIP', '#fcd34d', '#b45309'),
    accent: '#fcd34d',
  },
  {
    id: 'stk_yazhi_ok',
    pack: 'Nocturne',
    label: 'OK',
    code: ':nocturne_ok:',
    url: makeStickerSvg('👌', 'OK', '#86efac', '#16a34a'),
    accent: '#86efac',
  },
  {
    id: 'stk_yazhi_gtg',
    pack: 'Nocturne',
    label: 'GTG',
    code: ':nocturne_gtg:',
    url: makeStickerSvg('🚶', 'GTG', '#93c5fd', '#2563eb'),
    accent: '#93c5fd',
  },
  {
    id: 'stk_yazhi_ttyl',
    pack: 'Nocturne',
    label: 'TTYL',
    code: ':nocturne_ttyl:',
    url: makeStickerSvg('👋', 'TTYL', '#c4b5fd', '#7c3aed'),
    accent: '#c4b5fd',
  },
  {
    id: 'stk_yazhi_eta',
    pack: 'Nocturne',
    label: 'ETA?',
    code: ':nocturne_eta:',
    url: makeStickerSvg('⏱️', 'ETA?', '#fda4af', '#e11d48'),
    accent: '#fda4af',
  },
  {
    id: 'stk_yazhi_love_u',
    pack: 'Nocturne',
    label: 'LOVE U',
    code: ':nocturne_love_u:',
    url: makeStickerSvg('💖', 'LOVE U', '#fb7185', '#be185d'),
    accent: '#fb7185',
  },
  {
    id: 'stk_yazhi_plot_twist',
    pack: 'Nocturne',
    label: 'PLOT TWIST',
    code: ':nocturne_plot_twist:',
    url: makeStickerSvg('🎭', 'PLOT TWIST', '#c4b5fd', '#7c3aed'),
    accent: '#c4b5fd',
  },
];

export interface GifCatalogItem {
  id: string;
  title: string;
  tags: string[];
  url: string;
}

function makeAnimatedGifCard(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" rx="16" fill="${bg}"/><circle cx="265" cy="45" r="55" fill="${fg}" fill-opacity="0.18"><animate attributeName="r" values="45;62;45" dur="2.6s" repeatCount="indefinite"/></circle><circle cx="55" cy="140" r="40" fill="${fg}" fill-opacity="0.14"><animate attributeName="r" values="35;50;35" dur="3.1s" repeatCount="indefinite"/></circle><rect x="16" y="16" width="44" height="22" rx="6" fill="${fg}" fill-opacity="0.24"/><text x="38" y="31" text-anchor="middle" fill="${fg}" font-family="Inter,sans-serif" font-size="11" font-weight="800">GIF</text><text x="160" y="95" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-size="24" font-weight="800">${title}</text><text x="160" y="122" text-anchor="middle" fill="${fg}" font-family="Inter,sans-serif" font-size="13" font-weight="600">${subtitle}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const GIF_CATALOG: GifCatalogItem[] = [
  {
    id: 'gif_applause',
    title: 'Standing Ovation',
    tags: ['clap', 'gg', 'celebrate', 'applause'],
    url: makeAnimatedGifCard(
      'STANDING OVATION',
      '👏 Well played!',
      '#1e1638',
      '#a991ff',
    ),
  },
  {
    id: 'gif_midnight_synth',
    title: 'Midnight Synth',
    tags: ['music', 'vibe', 'bgm', 'synth'],
    url: makeAnimatedGifCard(
      'MIDNIGHT SYNTH',
      '🎧 Tuning in live',
      '#12242c',
      '#60d4a0',
    ),
  },
  {
    id: 'gif_mindblown',
    title: 'Mind Blown',
    tags: ['wow', 'amazed', 'mindblown', 'shock'],
    url: makeAnimatedGifCard(
      'MIND BLOWN',
      '🤯 Wait what?!',
      '#29172b',
      '#f472b6',
    ),
  },
  {
    id: 'gif_gold_rain',
    title: 'Gold Shower',
    tags: ['gold', 'rich', 'reward', 'coins'],
    url: makeAnimatedGifCard(
      'GOLD RUSH',
      '🪙 +Reward unlocked',
      '#2a2011',
      '#fbbf24',
    ),
  },
  {
    id: 'gif_welcome',
    title: 'Welcome Aboard',
    tags: ['hello', 'hi', 'welcome', 'wave'],
    url: makeAnimatedGifCard(
      'WELCOME IN',
      '👋 Glad you are here',
      '#142038',
      '#38bdf8',
    ),
  },
  {
    id: 'gif_coffee_boost',
    title: 'Espresso Mode',
    tags: ['coffee', 'work', 'night', 'chill'],
    url: makeAnimatedGifCard(
      'ESPRESSO MODE',
      '☕ Late night chat',
      '#241a2e',
      '#c084fc',
    ),
  },
];

export interface BgmPreset {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  sizeBytes: number;
  freqHz: number;
}

export const BGM_PRESETS: BgmPreset[] = [
  {
    id: 'bgm_velvet',
    title: 'Velvet Horizon',
    artist: 'Yazhi Audio Lab',
    durationSec: 142,
    sizeBytes: 1_920_000,
    freqHz: 220,
  },
  {
    id: 'bgm_amethyst',
    title: 'Amethyst Rain',
    artist: 'Nocturne Collective',
    durationSec: 178,
    sizeBytes: 2_450_000,
    freqHz: 261.63,
  },
  {
    id: 'bgm_stargaze',
    title: 'Stargaze Lo-Fi',
    artist: 'Kaito Beats',
    durationSec: 124,
    sizeBytes: 1_640_000,
    freqHz: 293.66,
  },
];

export function createSeedUsers(): UserRecord[] {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const ownerPass = hashPassword('1234567890');
  const demoPass = hashPassword('YazhiDemo!2026');
  const minsAgo = (m: number) =>
    new Date(now.getTime() - m * 60_000).toISOString();

  return (
    [
      {
        id: 'usr_owner',
        username: 'zylos',
        email: 'zylos@gmail.com',
        displayName: 'Zylos',
        passwordHash: ownerPass,
        role: 'OWNER',
        status: 'active',
        avatarUrl: svgAvatar('ZY', '#a991ff', '#5e35b1'),
        avatarSizeBytes: 182_400,
        bio: 'Founder & Owner of YazhiChat. Building real-time community spaces.',
        tagline: 'Shipping live in real time',
        accentColor: '#a991ff',
        rewardTier: 'DIAMOND',
        gold: 26420,
        goldEarnedToday: 35,
        goldLastEarnedDate: today,
        gifsSharedToday: 4,
        gifsLastDate: today,
        streakDays: 91,
        likesReceived: 15340,
        profileLikesReceived: 0,
        gifsShared: 1185,
        validMessages: 4390,
        rankingPoints: 22850,
        bgm: {
          title: 'Velvet Horizon',
          artist: 'Yazhi Audio Lab',
          objectKey: 'bgm/usr_owner/velvet-horizon.mp3',
          url: 'preset://bgm_velvet',
          sizeBytes: 1_920_000,
          durationSec: 142,
          presetId: 'bgm_velvet',
        },
        unlockedAchievements: [
          'likes_100',
          'likes_1000',
          'likes_10000',
          'gifs_100',
          'gifs_1000',
          'gold_1000',
          'gold_10000',
          'msg_1000',
          'streak_7',
          'streak_30',
          'event_founders',
        ],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: false,
          compactChat: false,
        },
        createdAt: '2026-06-01T10:00:00.000Z',
        lastActiveAt: minsAgo(1),
      },
      {
        id: 'usr_admin',
        username: 'soren',
        email: 'soren@yazhichat.dev',
        displayName: 'Soren Vane',
        passwordHash: demoPass,
        role: 'ADMIN',
        status: 'active',
        avatarUrl: svgAvatar('SV', '#38bdf8', '#2563eb'),
        avatarSizeBytes: 214_000,
        bio: 'Lead community administrator. Handling escalations, events, and moderator coordination.',
        tagline: 'Community Operations',
        accentColor: '#38bdf8',
        rewardTier: 'PLATINUM',
        gold: 11400,
        goldEarnedToday: 22,
        goldLastEarnedDate: today,
        gifsSharedToday: 4,
        gifsLastDate: today,
        streakDays: 51,
        likesReceived: 7920,
        profileLikesReceived: 0,
        gifsShared: 540,
        validMessages: 2650,
        rankingPoints: 11900,
        bgm: {
          title: 'Amethyst Rain',
          artist: 'Nocturne Collective',
          objectKey: 'bgm/usr_admin/amethyst-rain.mp3',
          url: 'preset://bgm_amethyst',
          sizeBytes: 2_450_000,
          durationSec: 178,
          presetId: 'bgm_amethyst',
        },
        unlockedAchievements: [
          'likes_100',
          'likes_1000',
          'gifs_100',
          'gold_1000',
          'gold_10000',
          'msg_1000',
          'streak_7',
          'streak_30',
          'event_founders',
        ],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: false,
          compactChat: false,
        },
        createdAt: '2026-06-12T10:00:00.000Z',
        lastActiveAt: minsAgo(3),
      },
      {
        id: 'usr_mod',
        username: 'lyra',
        email: 'lyra@yazhichat.dev',
        displayName: 'Lyra Chen',
        passwordHash: demoPass,
        role: 'MODERATOR',
        status: 'active',
        avatarUrl: svgAvatar('LC', '#60d4a0', '#0d9488'),
        avatarSizeBytes: 164_000,
        bio: 'Night-shift moderator keeping the public lounge friendly and spam-free.',
        tagline: 'On Lounge Patrol',
        accentColor: '#60d4a0',
        rewardTier: 'GOLD',
        gold: 5420,
        goldEarnedToday: 18,
        goldLastEarnedDate: today,
        gifsSharedToday: 2,
        gifsLastDate: today,
        streakDays: 33,
        likesReceived: 4180,
        profileLikesReceived: 0,
        gifsShared: 310,
        validMessages: 1940,
        rankingPoints: 6850,
        bgm: {
          title: 'Stargaze Lo-Fi',
          artist: 'Kaito Beats',
          objectKey: 'bgm/usr_mod/stargaze-lofi.mp3',
          url: 'preset://bgm_stargaze',
          sizeBytes: 1_640_000,
          durationSec: 124,
          presetId: 'bgm_stargaze',
        },
        unlockedAchievements: [
          'likes_100',
          'likes_1000',
          'gifs_100',
          'gold_1000',
          'msg_1000',
          'streak_7',
          'streak_30',
          'event_founders',
        ],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: false,
          compactChat: false,
        },
        createdAt: '2026-07-04T10:00:00.000Z',
        lastActiveAt: minsAgo(2),
      },
      {
        id: 'usr_ranked',
        username: 'kaito',
        email: 'kaito@yazhichat.dev',
        displayName: 'Kaito Takahashi',
        passwordHash: demoPass,
        role: 'RANKED',
        status: 'active',
        avatarUrl: svgAvatar('KT', '#f7b955', '#d97706'),
        avatarSizeBytes: 312_000,
        bio: 'Lo-fi producer, GIF curator, and Top-3 lounge chatter. Drop a @kaito anytime!',
        tagline: 'Spinning midnight synths',
        accentColor: '#f7b955',
        rewardTier: 'PLATINUM',
        gold: 18240,
        goldEarnedToday: 44,
        goldLastEarnedDate: today,
        gifsSharedToday: 6,
        gifsLastDate: today,
        streakDays: 42,
        likesReceived: 12400,
        profileLikesReceived: 0,
        gifsShared: 820,
        validMessages: 3180,
        rankingPoints: 16200,
        bgm: {
          title: 'Stargaze Lo-Fi',
          artist: 'Kaito Beats',
          objectKey: 'bgm/usr_ranked/stargaze-lofi.mp3',
          url: 'preset://bgm_stargaze',
          sizeBytes: 1_640_000,
          durationSec: 124,
          presetId: 'bgm_stargaze',
        },
        unlockedAchievements: [
          'likes_100',
          'likes_1000',
          'likes_10000',
          'gifs_100',
          'gold_1000',
          'gold_10000',
          'msg_1000',
          'streak_7',
          'streak_30',
          'event_founders',
        ],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: true,
          compactChat: false,
        },
        createdAt: '2026-06-18T10:00:00.000Z',
        lastActiveAt: minsAgo(1),
      },
      {
        id: 'usr_reg_1',
        username: 'mira',
        email: 'mira@yazhichat.dev',
        displayName: 'Mira Kapoor',
        passwordHash: demoPass,
        role: 'REGISTERED',
        status: 'active',
        avatarUrl: svgAvatar('MK', '#f472b6', '#db2777'),
        avatarSizeBytes: 128_000,
        bio: 'Design enthusiast & weekend chatter. Collecting stickers and climbing the Gold board.',
        tagline: 'Tea + clean typography',
        accentColor: '#f472b6',
        rewardTier: 'SILVER',
        gold: 1620,
        goldEarnedToday: 12,
        goldLastEarnedDate: today,
        gifsSharedToday: 1,
        gifsLastDate: today,
        streakDays: 14,
        likesReceived: 860,
        profileLikesReceived: 0,
        gifsShared: 145,
        validMessages: 740,
        rankingPoints: 1420,
        unlockedAchievements: [
          'likes_100',
          'gifs_100',
          'gold_1000',
          'streak_7',
          'event_founders',
        ],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: false,
          compactChat: false,
        },
        createdAt: '2026-09-02T10:00:00.000Z',
        lastActiveAt: minsAgo(4),
      },
      {
        id: 'usr_reg_2',
        username: 'devon',
        email: 'devon@yazhichat.dev',
        displayName: 'Devon Brooks',
        passwordHash: demoPass,
        role: 'REGISTERED',
        status: 'muted',
        mutedUntil: new Date(now.getTime() + 45 * 60_000).toISOString(),
        restrictionReason: 'Rapid link posting in lounge (45m cooldown)',
        avatarUrl: svgAvatar('DB', '#94a3b8', '#475569'),
        avatarSizeBytes: 98_000,
        bio: 'Here for late-night playlists and community trivia.',
        tagline: 'Cooling down',
        accentColor: '#94a3b8',
        rewardTier: 'BRONZE',
        gold: 310,
        goldEarnedToday: 0,
        goldLastEarnedDate: today,
        gifsSharedToday: 0,
        gifsLastDate: today,
        streakDays: 3,
        likesReceived: 125,
        profileLikesReceived: 0,
        gifsShared: 28,
        validMessages: 210,
        rankingPoints: 340,
        unlockedAchievements: ['likes_100'],
        preferences: {
          soundEnabled: true,
          mentionAlerts: true,
          autoPlayProfileBgm: false,
          compactChat: false,
        },
        createdAt: '2026-10-14T10:00:00.000Z',
        lastActiveAt: minsAgo(15),
      },
      ...createLoungeRoleTestUsers(demoPass, now),
      ...createAvatarRingDemoUsers(demoPass, now),
    ] as UserRecord[]
  ).map((user) => ({
    ...user,
    experiencePoints: user.validMessages,
    preferences: { ...user.preferences, showGiftsOnProfile: true },
  }));
}

export function createSeedPublicMessages(users: UserRecord[]): PublicMessage[] {
  const byId = new Map(users.map((u) => [u.id, u]));
  const now = Date.now();
  const at = (minsAgo: number) =>
    new Date(now - minsAgo * 60_000).toISOString();

  const owner = byId.get('usr_owner')!;
  const admin = byId.get('usr_admin')!;
  const mod = byId.get('usr_mod')!;
  const ranked = byId.get('usr_ranked')!;
  const mira = byId.get('usr_reg_1')!;
  const avatarRingChats = [
    ['usr_avatar_test_man_1', 'MAN should have a blue avatar ring.'],
    ['usr_avatar_test_man_2', 'Another MAN profile to check the blue ring.'],
    ['usr_avatar_test_woman_1', 'WOMAN should have a pink avatar ring.'],
    [
      'usr_avatar_test_woman_2',
      'Another WOMAN profile to check the pink ring.',
    ],
    [
      'usr_avatar_test_other_1',
      'NON_BINARY should keep the white avatar ring.',
    ],
    [
      'usr_avatar_test_other_2',
      'PREFER_NOT_TO_SAY should keep the white avatar ring.',
    ],
  ] as const;

  const messages: PublicMessage[] = [
    {
      id: 'pub_seed_1',
      senderId: owner.id,
      senderUsername: owner.username,
      senderDisplayName: owner.displayName,
      senderRole: owner.role,
      senderGender: owner.gender,
      senderTier: owner.rewardTier,
      senderAvatarUrl: owner.avatarUrl,
      text: 'Welcome to the Yazhi Main Lounge! Today\'s live messages reset at midnight Asia/Kolkata; older logs remain archived. Tap any username to @mention them.',
      mentions: [],
      attachments: [],
      likes: 18,
      likedBy: [admin.id, mod.id, ranked.id, mira.id],
      createdAt: at(18),
    },
    {
      id: 'pub_seed_2',
      senderId: ranked.id,
      senderUsername: ranked.username,
      senderDisplayName: ranked.displayName,
      senderRole: ranked.role,
      senderGender: ranked.gender,
      senderTier: ranked.rewardTier,
      senderAvatarUrl: ranked.avatarUrl,
      text: '@mira just dropped a fresh synth loop for tonight’s lounge session — check out the Ranked BGM player on my profile 🎧',
      mentions: [
        {
          userId: mira.id,
          username: mira.username,
          displayName: mira.displayName,
        },
      ],
      attachments: [
        {
          kind: 'sticker',
          url: STICKER_CATALOG[2]!.url,
          stickerId: STICKER_CATALOG[2]!.id,
          title: STICKER_CATALOG[2]!.label,
        },
      ],
      likes: 11,
      likedBy: [owner.id, mira.id],
      createdAt: at(14),
    },
    {
      id: 'pub_seed_3',
      senderId: mira.id,
      senderUsername: mira.username,
      senderDisplayName: mira.displayName,
      senderRole: mira.role,
      senderGender: mira.gender,
      senderTier: mira.rewardTier,
      senderAvatarUrl: mira.avatarUrl,
      text: '@kaito love the vibe! Also sharing this chill coding ambience track: https://www.youtube.com/watch?v=jfKfPfyJRdk',
      mentions: [
        {
          userId: ranked.id,
          username: ranked.username,
          displayName: ranked.displayName,
        },
      ],
      attachments: [
        {
          kind: 'youtube',
          url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
          youtubeId: 'jfKfPfyJRdk',
          previewUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
          title: 'YouTube Video',
        },
      ],
      likes: 9,
      likedBy: [ranked.id, mod.id],
      createdAt: at(10),
    },
    {
      id: 'pub_seed_4',
      senderId: mod.id,
      senderUsername: mod.username,
      senderDisplayName: mod.displayName,
      senderRole: mod.role,
      senderGender: mod.gender,
      senderTier: mod.rewardTier,
      senderAvatarUrl: mod.avatarUrl,
      text: 'Reminder: leaderboard tiers unlock bounded GIF & sticker allowances, while moderation tools remain strictly permission-gated. Have fun tonight ✨',
      mentions: [],
      attachments: [
        {
          kind: 'gif',
          url: GIF_CATALOG[1]!.url,
          title: GIF_CATALOG[1]!.title,
        },
      ],
      likes: 14,
      likedBy: [owner.id, admin.id, ranked.id],
      createdAt: at(5),
    },
    ...avatarRingChats.map(([userId, text], index): PublicMessage => {
      const user = byId.get(userId)!;
      return {
        id: `pub_seed_avatar_ring_${index + 1}`,
        senderId: user.id,
        senderUsername: user.username,
        senderDisplayName: user.displayName,
        senderRole: user.role,
        senderGender: user.gender,
        senderTier: user.rewardTier,
        senderAvatarUrl: user.avatarUrl,
        text,
        mentions: [],
        attachments: [],
        likes: 0,
        likedBy: [],
        createdAt: at(4 - index * 0.5),
      };
    }),
  ];
  return addMissingBadgeDemoMessages(messages, byId, at);
}

type SeedPublicSender = Pick<
  UserRecord,
  'id' | 'username' | 'displayName' | 'role' | 'gender' | 'rewardTier' | 'avatarUrl'
>;

const BADGE_DEMO_ROLE_ORDER: Role[] = [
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
];

function addMissingBadgeDemoMessages(
  existingMessages: PublicMessage[],
  usersById: Map<string, UserRecord>,
  at: (minsAgo: number) => string,
): PublicMessage[] {
  const demoSender = (
    id: string,
    username: string,
    displayName: string,
    role: Role,
    initials: string,
    colors: [string, string],
  ): SeedPublicSender => {
    const user = usersById.get(id);
    if (user) {
      return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        gender: user.gender,
        rewardTier: user.rewardTier,
        avatarUrl: user.avatarUrl,
      };
    }
    return {
      id,
      username,
      displayName,
      role,
      rewardTier: 'BRONZE',
      avatarUrl: svgAvatar(initials, ...colors),
    };
  };

  const sendersByRole: Record<Role, SeedPublicSender[]> = {
    OWNER: [
      demoSender('usr_owner', 'zylos', 'Zylos', 'OWNER', 'ZY', [
        '#a991ff',
        '#5e35b1',
      ]),
    ],
    ADMIN: [
      demoSender('usr_admin', 'soren', 'Soren Vane', 'ADMIN', 'SV', [
        '#38bdf8',
        '#2563eb',
      ]),
    ],
    MODERATOR: [
      demoSender('usr_mod', 'lyra', 'Lyra Chen', 'MODERATOR', 'LC', [
        '#60d4a0',
        '#0d9488',
      ]),
    ],
    PATROL: [
      demoSender(
        'usr_seed_patrol',
        'nova_patrol',
        'Nova Patel',
        'PATROL',
        'NP',
        ['#38bdf8', '#1e40af'],
      ),
    ],
    RJ: [
      demoSender(
        'usr_rj_test',
        'rj_jacky',
        'Radio Jacky',
        'RJ',
        'RJ',
        ['#38bdf8', '#4338ca'],
      ),
    ],
    DJ: [
      demoSender('usr_dj_test', 'dj_test', 'DJ', 'DJ', 'DJ', [
        '#a78bfa',
        '#4f46e5',
      ]),
    ],
    PREMIUM: [
      demoSender(
        'usr_avatar_test_man_1',
        'ringman_jordan',
        'Jordan Lee',
        'PREMIUM',
        'JL',
        ['#38bdf8', '#1d4ed8'],
      ),
      demoSender(
        'usr_avatar_test_man_2',
        'ringman_mateo',
        'Mateo Cruz',
        'PREMIUM',
        'MC',
        ['#14b8a6', '#0f766e'],
      ),
    ],
    YAZHI_SHARKS: [
      demoSender(
        'usr_avatar_test_woman_1',
        'ringwoman_asha',
        'Asha Patel',
        'YAZHI_SHARKS',
        'AP',
        ['#f472b6', '#be185d'],
      ),
      demoSender(
        'usr_avatar_test_woman_2',
        'ringwoman_olivia',
        'Olivia Chen',
        'YAZHI_SHARKS',
        'OC',
        ['#c084fc', '#7e22ce'],
      ),
    ],
    YAZHI_QUEENS: [
      demoSender(
        'usr_avatar_test_other_1',
        'ringother_sam',
        'Sam Rivera',
        'YAZHI_QUEENS',
        'SR',
        ['#a3e635', '#4d7c0f'],
      ),
      demoSender(
        'usr_avatar_test_other_2',
        'ringother_alex',
        'Alex Morgan',
        'YAZHI_QUEENS',
        'AM',
        ['#fbbf24', '#b45309'],
      ),
    ],
    VIP: [
      demoSender(
        'usr_avatar_test_vip_1',
        'badgevip_jules',
        'Jules Rivera',
        'VIP',
        'JR',
        ['#f59e0b', '#a16207'],
      ),
      demoSender(
        'usr_avatar_test_vip_2',
        'badgevip_ren',
        'Ren Ito',
        'VIP',
        'RI',
        ['#8b5cf6', '#5b21b6'],
      ),
    ],
    RANKED: [
      demoSender('usr_ranked', 'kaito', 'Kaito Takahashi', 'RANKED', 'KT', [
        '#f7b955',
        '#d97706',
      ]),
    ],
    REGISTERED: [
      demoSender('usr_reg_1', 'mira', 'Mira Kapoor', 'REGISTERED', 'MK', [
        '#f472b6',
        '#db2777',
      ]),
    ],
    GUEST: [
      demoSender(
        'guest_seed_lounge',
        'guest_sky',
        'Sky (Guest)',
        'GUEST',
        'GS',
        ['#94a3b8', '#475569'],
      ),
    ],
  };

  const messagesByRole = new Map<Role, number>();
  for (const message of existingMessages) {
    messagesByRole.set(
      message.senderRole,
      (messagesByRole.get(message.senderRole) ?? 0) + 1,
    );
  }

  const roleMessages: Record<Role, [string, string, string]> = {
    OWNER: [
      'Glad to see everyone sharing the lounge tonight.',
      'Keep the conversation kind and welcoming for new members.',
      'What has everyone been listening to today?',
    ],
    ADMIN: [
      'The lounge is open; please keep things friendly.',
      'If something needs attention, use the message options to report it.',
      'Thanks to everyone helping make this community welcoming.',
    ],
    MODERATOR: [
      'I am around if anyone needs help with the chat tools.',
      'A quick reminder to keep replies respectful.',
      'Hope everyone is having a comfortable evening here.',
    ],
    PATROL: [
      'Checking in from the patrol team. Have a great chat!',
      'Remember, you can report a message from its options menu.',
      'Thanks for helping keep the Main Lounge welcoming.',
    ],
    RJ: [
      'Radio Jacky is tuning in on FM. What should we play next?',
      'FM is live for the lounge—send your song requests!',
      'This is Radio Jacky checking levels. Keep those recommendations coming!',
    ],
    DJ: [
      'DJ checking in—what should I put on the next mix?',
      'I have a fresh set ready for the lounge. Send me your vibe!',
      'Dropping a little more energy into the room. Keep those requests coming!',
    ],
    PREMIUM: [
      'This new badge animation looks great in the lounge.',
      'Sharing another hello from the Premium crew!',
      'The blue avatar ring is easy to spot beside the badge.',
    ],
    YAZHI_SHARKS: [
      'Hello everyone, happy to be here tonight.',
      'Sending a little positive energy to the lounge.',
      'The Sharks badge animation is looking bright today.',
    ],
    YAZHI_QUEENS: [
      'Stopping by to say hello to everyone.',
      'Hope your evening is going smoothly!',
      'The Queens badge adds a lovely glow to the chat.',
    ],
    VIP: [
      'VIP check-in: wishing everyone a lovely evening.',
      'I like how the badges show beside each name.',
      'Drop a song recommendation for the lounge!',
    ],
    RANKED: [
      'The lounge playlist is ready for another round.',
      'What is everyone listening to right now?',
      'I have a new lo-fi loop queued up for later.',
    ],
    REGISTERED: [
      'Happy to join the conversation!',
      'The chat is lively tonight.',
      'I am collecting good playlist recommendations.',
    ],
    GUEST: [
      'Hi everyone, visiting the lounge for the first time.',
      'This is a cozy place to chat.',
      'Thanks for making guests feel welcome!',
    ],
  };

  const generated: PublicMessage[] = [];
  for (let round = 0; round < 3; round += 1) {
    for (const role of BADGE_DEMO_ROLE_ORDER) {
      const existingCount = messagesByRole.get(role) ?? 0;
      if (existingCount >= 3 || round >= 3 - existingCount) continue;

      const roleSenders = sendersByRole[role];
      const messageIndex = existingCount + round;
      const sender = roleSenders[messageIndex % roleSenders.length]!;
      // Keep archived demo IDs stable through membership-rank renames.
      const seedRoleId =
        role === 'YAZHI_SHARKS' ? 'yazhi_kings' : role.toLowerCase();
      generated.push({
        id: `pub_seed_badge_${seedRoleId}_${messageIndex + 1}`,
        senderId: sender.id,
        senderUsername: sender.username,
        senderDisplayName: sender.displayName,
        senderRole: sender.role,
        senderGender: sender.gender,
        senderTier: sender.rewardTier,
        senderAvatarUrl: sender.avatarUrl,
        text: roleMessages[role][messageIndex]!,
        mentions: [],
        attachments: [],
        likes: 0,
        likedBy: [],
        createdAt: at(50 - generated.length),
      });
    }
  }

  return [...generated, ...existingMessages].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

export function createSeedPrivateData(): {
  conversations: PrivateConversationRecord[];
  messages: PrivateMessageItem[];
} {
  const now = Date.now();
  const at = (minsAgo: number) =>
    new Date(now - minsAgo * 60_000).toISOString();

  const conv1Id = 'pm_usr_owner_usr_ranked';
  const conv2Id = 'pm_usr_ranked_usr_reg_1';

  const messages: PrivateMessageItem[] = [
    {
      id: 'pm_msg_1',
      conversationId: conv1Id,
      senderId: 'usr_owner',
      recipientId: 'usr_ranked',
      text: 'Hey Kaito! Congrats on hitting #2 on the Top Likes leaderboard this week.',
      attachments: [],
      createdAt: at(48),
      readAt: at(40),
    },
    {
      id: 'pm_msg_2',
      conversationId: conv1Id,
      senderId: 'usr_ranked',
      recipientId: 'usr_owner',
      text: 'Thanks Zylos! The new Platinum tier 40 GIFs/day cap feels super balanced.',
      attachments: [],
      createdAt: at(35),
      readAt: at(30),
    },
    {
      id: 'pm_msg_3',
      conversationId: conv2Id,
      senderId: 'usr_ranked',
      recipientId: 'usr_reg_1',
      text: 'Hey Mira, want to test the sticker picker in the lounge after 9?',
      attachments: [],
      createdAt: at(19),
    },
  ];

  const conversations: PrivateConversationRecord[] = [
    {
      id: conv1Id,
      participants: ['usr_owner', 'usr_ranked'],
      unreadCounts: { usr_owner: 0, usr_ranked: 0 },
      clearedBefore: {},
      lastMessageText: messages[1]!.text,
      lastMessageAt: messages[1]!.createdAt,
      updatedAt: messages[1]!.createdAt,
    },
    {
      id: conv2Id,
      participants: ['usr_ranked', 'usr_reg_1'],
      unreadCounts: { usr_ranked: 0, usr_reg_1: 1 },
      clearedBefore: {},
      lastMessageText: messages[2]!.text,
      lastMessageAt: messages[2]!.createdAt,
      updatedAt: messages[2]!.createdAt,
    },
  ];

  return { conversations, messages };
}

export function createSeedReports(): ReportItem[] {
  const now = Date.now();
  return [
    {
      id: 'rep_1',
      reporterId: 'usr_reg_1',
      reporterUsername: 'mira',
      targetUserId: 'usr_reg_2',
      targetUsername: 'devon',
      targetRole: 'REGISTERED',
      messageExcerpt: 'Check out my promo spam link x5 in a row...',
      reason: 'Repeated promotional links posted rapidly in the public lounge.',
      category: 'spam',
      status: 'open',
      createdAt: new Date(now - 24 * 60_000).toISOString(),
    },
    {
      id: 'rep_2',
      reporterId: 'usr_ranked',
      reporterUsername: 'kaito',
      targetUserId: 'usr_reg_2',
      targetUsername: 'devon',
      targetRole: 'REGISTERED',
      reason: 'Tagging users repeatedly without context.',
      category: 'harassment',
      status: 'resolved',
      resolvedBy: 'lyra',
      resolutionNote: 'Applied 45-minute mute cooldown and warned user.',
      createdAt: new Date(now - 120 * 60_000).toISOString(),
      resolvedAt: new Date(now - 95 * 60_000).toISOString(),
    },
  ];
}

export function createSeedAuditEvents(): AuditEventItem[] {
  const now = Date.now();
  return [
    {
      id: 'aud_1',
      actorId: 'usr_mod',
      actorUsername: 'lyra',
      actorRole: 'MODERATOR',
      targetId: 'usr_reg_2',
      targetUsername: 'devon',
      action: 'USER_MUTED',
      details: 'Muted devon for 45 minutes in public chat',
      reason: 'Rapid link posting in lounge',
      createdAt: new Date(now - 95 * 60_000).toISOString(),
    },
    {
      id: 'aud_2',
      actorId: 'usr_admin',
      actorUsername: 'soren',
      actorRole: 'ADMIN',
      targetId: 'usr_ranked',
      targetUsername: 'kaito',
      action: 'ROLE_UPDATED',
      details: 'Granted RANKED status after community verification',
      reason: 'Top contributor & verified creator',
      createdAt: new Date(now - 240 * 60_000).toISOString(),
    },
    {
      id: 'aud_3',
      actorId: 'usr_owner',
      actorUsername: 'zylos',
      actorRole: 'OWNER',
      action: 'REWARD_CONFIG_UPDATED',
      details:
        'Configured Diamond tier cap to 60 GIFs/day and 10 GB BGM pool limit',
      reason: 'Free-tier R2 storage safeguard',
      createdAt: new Date(now - 600 * 60_000).toISOString(),
    },
  ];
}

export function createSeedMediaMetadata(
  users: UserRecord[],
): MediaMetadataItem[] {
  const items: MediaMetadataItem[] = [];
  for (const user of users) {
    if (user.avatarSizeBytes > 0) {
      items.push({
        id: `med_av_${user.id}`,
        ownerId: user.id,
        ownerUsername: user.username,
        objectKey: `avatars/${user.id}.webp`,
        url: user.avatarUrl,
        mediaType: 'avatar',
        sizeBytes: user.avatarSizeBytes,
        status: 'active',
        createdAt: user.createdAt,
      });
    }
    if (user.bgm) {
      items.push({
        id: `med_bgm_${user.id}`,
        ownerId: user.id,
        ownerUsername: user.username,
        objectKey: user.bgm.objectKey,
        url: user.bgm.url,
        mediaType: 'bgm',
        sizeBytes: user.bgm.sizeBytes,
        status: 'active',
        createdAt: user.createdAt,
      });
    }
  }
  return items;
}
