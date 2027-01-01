import type { CSSProperties } from 'react';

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

export type FemaleVerificationLanguage = 'en' | 'ta';

export interface AvatarCrop {
  x: number;
  y: number;
  zoom: number;
}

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
export type FemaleVerificationStatus = 'unverified' | 'pending' | 'verified';

export type AppPage =
  | 'rooms'
  | 'chat'
  | 'staff-room'
  | 'pm'
  | 'leaderboards'
  | 'games'
  | 'reports'
  | 'queries'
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
  role?: Role;
  avatarUrl?: string;
  avatarCrop?: AvatarCrop;
  reaction: CommunityReactionType;
  createdAt?: string;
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
  isOfficial?: boolean;
  authorAvatarUrl?: string;
  authorAvatarCrop?: AvatarCrop;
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
}

export interface PublicJoinNotice {
  id: string;
  userId: string;
  username: string;
  joinedAt: string;
}

export interface BgmInfo {
  title: string;
  artist: string;
  objectKey: string;
  url: string;
  sizeBytes: number;
  durationSec: number;
}

export interface PublicUserSummary {
  id: string;
  username: string;
  role: Role;
  status: 'active' | 'muted' | 'restricted' | 'banned';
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
    showLastSeen: boolean;
  };
  chatDisplay?: ChatDisplayPreferences;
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

export const CHAT_TEXT_FONT_OPTIONS = [
  ['default', 'App default'],
  ['sans', 'Modern sans'],
  ['rounded', 'Rounded'],
  ['serif', 'Serif'],
  ['elegant', 'Elegant serif'],
  ['book', 'Book'],
  ['monospace', 'Monospace'],
  ['typewriter', 'Typewriter'],
  ['display', 'Display'],
  ['condensed', 'Condensed'],
  ['handwritten', 'Handwritten'],
  ['bold', 'Bold display'],
  ['humanist', 'Humanist'],
  ['system', 'System UI'],
  ['ui_sans', 'UI sans-serif'],
  ['ui_serif', 'UI serif'],
  ['ui_monospace', 'UI monospace'],
  ['arial', 'Arial'],
  ['helvetica', 'Helvetica'],
  ['verdana', 'Verdana'],
  ['tahoma', 'Tahoma'],
  ['trebuchet', 'Trebuchet MS'],
  ['georgia', 'Georgia'],
  ['times_new_roman', 'Times New Roman'],
  ['palatino', 'Palatino'],
  ['garamond', 'Garamond'],
  ['baskerville', 'Baskerville'],
  ['bodoni', 'Bodoni'],
  ['didot', 'Didot'],
  ['courier_new', 'Courier New'],
  ['lucida_console', 'Lucida Console'],
  ['consolas', 'Consolas'],
  ['segoe_ui', 'Segoe UI'],
  ['calibri', 'Calibri'],
  ['cambria', 'Cambria'],
  ['candara', 'Candara'],
  ['corbel', 'Corbel'],
  ['constantia', 'Constantia'],
  ['franklin_gothic', 'Franklin Gothic'],
  ['century_gothic', 'Century Gothic'],
  ['bookman', 'Bookman'],
  ['rockwell', 'Rockwell'],
  ['copperplate', 'Copperplate'],
  ['comic_sans', 'Comic Sans MS'],
  ['impact', 'Impact'],
  ['bahnschrift', 'Bahnschrift'],
  ['aptos', 'Aptos'],
  ['avenir', 'Avenir'],
  ['futura', 'Futura'],
  ['optima', 'Optima'],
  ['papyrus', 'Papyrus'],
  ['brush_script', 'Brush Script'],
  ['lucida_handwriting', 'Lucida Handwriting'],
  ['noto_sans', 'Noto Sans'],
  ['roboto', 'Roboto'],
  ['open_sans', 'Open Sans'],
  ['lato', 'Lato'],
  ['montserrat', 'Montserrat'],
  ['oswald', 'Oswald'],
  ['ubuntu', 'Ubuntu'],
  ['source_code_pro', 'Source Code Pro'],
  ['inter', 'Inter'],
  ['liberation_sans', 'Liberation Sans'],
  ['archivo_black', 'Archivo Black'],
  ['anton', 'Anton'],
  ['bebas_neue', 'Bebas Neue'],
  ['bungee', 'Bungee'],
  ['cinzel', 'Cinzel'],
  ['cormorant_garamond', 'Cormorant Garamond'],
  ['exo_2', 'Exo 2'],
  ['manrope', 'Manrope'],
  ['merriweather', 'Merriweather'],
  ['orbitron', 'Orbitron'],
  ['playfair_display', 'Playfair Display'],
  ['poppins', 'Poppins'],
  ['raleway', 'Raleway'],
  ['rubik', 'Rubik'],
  ['sora', 'Sora'],
  ['space_grotesk', 'Space Grotesk'],
  ['unbounded', 'Unbounded'],
] as const;

export type ChatTextFont = (typeof CHAT_TEXT_FONT_OPTIONS)[number][0];

export const CHAT_TEXT_APPEARANCE_OPTIONS = [
  ['normal', 'Regular'],
  ['bold', 'Bold'],
  ['italic', 'Italic'],
  ['bold_italic', 'Bold italic'],
  ['sharp', 'Sharp'],
  ['sharp_bold', 'Sharp bold'],
  ['sharp_italic', 'Sharp italic'],
  ['sharp_bold_italic', 'Sharp bold italic'],
  ['light', 'Light'],
  ['wide', 'Wide spaced'],
  ['small_caps', 'Small caps'],
  ['uppercase', 'Uppercase'],
] as const;

export type ChatTextAppearance =
  (typeof CHAT_TEXT_APPEARANCE_OPTIONS)[number][0];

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

export function getChatWallTextColor(color: string, defaultColor: string): string {
  return color === defaultColor
    ? 'var(--chat-wall-default-text-color)'
    : color;
}

export const CHAT_TEXT_FONT_FAMILIES: Record<ChatTextFont, string> = {
  default: 'var(--font-sans)',
  sans: 'Arial, "Helvetica Neue", sans-serif',
  rounded: '"Trebuchet MS", "Arial Rounded MT Bold", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  elegant: '"Palatino Linotype", "Book Antiqua", Palatino, serif',
  book: 'Garamond, "Times New Roman", serif',
  monospace: 'var(--font-mono)',
  typewriter: '"Courier New", Courier, monospace',
  display: 'var(--font-display)',
  condensed: '"Arial Narrow", "Roboto Condensed", sans-serif',
  handwritten: '"Comic Sans MS", "Bradley Hand", cursive',
  bold: 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif',
  humanist: 'Verdana, Geneva, sans-serif',
  system: 'system-ui, sans-serif',
  ui_sans: 'ui-sans-serif, system-ui, sans-serif',
  ui_serif: 'ui-serif, Georgia, serif',
  ui_monospace: 'ui-monospace, monospace',
  arial: 'Arial, sans-serif',
  helvetica: 'Helvetica, Arial, sans-serif',
  verdana: 'Verdana, Geneva, sans-serif',
  tahoma: 'Tahoma, sans-serif',
  trebuchet: '"Trebuchet MS", sans-serif',
  georgia: 'Georgia, serif',
  times_new_roman: '"Times New Roman", Times, serif',
  palatino: '"Palatino Linotype", Palatino, serif',
  garamond: 'Garamond, "Times New Roman", serif',
  baskerville: 'Baskerville, "Times New Roman", serif',
  bodoni: '"Bodoni MT", Didot, serif',
  didot: 'Didot, "Bodoni MT", serif',
  courier_new: '"Courier New", Courier, monospace',
  lucida_console: '"Lucida Console", Monaco, monospace',
  consolas: 'Consolas, "Courier New", monospace',
  segoe_ui: '"Segoe UI", Tahoma, sans-serif',
  calibri: 'Calibri, Candara, sans-serif',
  cambria: 'Cambria, Georgia, serif',
  candara: 'Candara, Calibri, sans-serif',
  corbel: 'Corbel, "Segoe UI", sans-serif',
  constantia: 'Constantia, Georgia, serif',
  franklin_gothic: '"Franklin Gothic Medium", Arial, sans-serif',
  century_gothic: '"Century Gothic", Arial, sans-serif',
  bookman: '"Bookman Old Style", Georgia, serif',
  rockwell: 'Rockwell, "Courier New", serif',
  copperplate: 'Copperplate, "Copperplate Gothic Light", serif',
  comic_sans: '"Comic Sans MS", cursive',
  impact: 'Impact, Haettenschweiler, sans-serif',
  bahnschrift: 'Bahnschrift, "Arial Narrow", sans-serif',
  aptos: 'Aptos, "Segoe UI", sans-serif',
  avenir: 'Avenir, "Avenir Next", sans-serif',
  futura: 'Futura, "Century Gothic", sans-serif',
  optima: 'Optima, "Segoe UI", sans-serif',
  papyrus: 'Papyrus, fantasy',
  brush_script: '"Brush Script MT", cursive',
  lucida_handwriting: '"Lucida Handwriting", cursive',
  noto_sans: '"Noto Sans", Arial, sans-serif',
  roboto: 'Roboto, Arial, sans-serif',
  open_sans: '"Open Sans", Arial, sans-serif',
  lato: 'Lato, Arial, sans-serif',
  montserrat: 'Montserrat, Arial, sans-serif',
  oswald: 'Oswald, "Arial Narrow", sans-serif',
  ubuntu: 'Ubuntu, Arial, sans-serif',
  source_code_pro: '"Source Code Pro", Consolas, monospace',
  inter: 'Inter, "Segoe UI", sans-serif',
  liberation_sans: '"Liberation Sans", Arial, sans-serif',
  archivo_black: '"Archivo Black", Impact, sans-serif',
  anton: 'Anton, Impact, sans-serif',
  bebas_neue: '"Bebas Neue", "Arial Narrow", sans-serif',
  bungee: 'Bungee, Impact, sans-serif',
  cinzel: 'Cinzel, Georgia, serif',
  cormorant_garamond: '"Cormorant Garamond", Georgia, serif',
  exo_2: '"Exo 2", "Segoe UI", sans-serif',
  manrope: 'Manrope, "Segoe UI", sans-serif',
  merriweather: 'Merriweather, Georgia, serif',
  orbitron: 'Orbitron, "Arial Narrow", sans-serif',
  playfair_display: '"Playfair Display", Georgia, serif',
  poppins: 'Poppins, "Segoe UI", sans-serif',
  raleway: 'Raleway, "Segoe UI", sans-serif',
  rubik: 'Rubik, "Segoe UI", sans-serif',
  sora: 'Sora, "Segoe UI", sans-serif',
  space_grotesk: '"Space Grotesk", "Segoe UI", sans-serif',
  unbounded: 'Unbounded, "Arial Narrow", sans-serif',
};

export function getChatTextAppearanceStyle(
  appearance: ChatTextAppearance,
): CSSProperties {
  const baseStyle: CSSProperties = {
    fontWeight: 400,
    fontStyle: 'normal',
    fontVariant: 'normal',
    fontVariantCaps: 'normal',
    fontSynthesis: 'weight style small-caps',
    letterSpacing: 'normal',
    textRendering: 'auto',
    textTransform: 'none',
    filter: 'none',
  };

  switch (appearance) {
    case 'normal':
      return baseStyle;
    case 'bold':
      return { ...baseStyle, fontWeight: 800 };
    case 'italic':
      return { ...baseStyle, fontStyle: 'italic' };
    case 'bold_italic':
      return { ...baseStyle, fontWeight: 800, fontStyle: 'italic' };
    case 'sharp':
      return {
        ...baseStyle,
        fontWeight: 650,
        letterSpacing: '-0.035em',
        textRendering: 'geometricPrecision',
        filter: 'contrast(1.45)',
      };
    case 'sharp_bold':
      return {
        ...baseStyle,
        fontWeight: 900,
        letterSpacing: '-0.045em',
        textRendering: 'geometricPrecision',
        filter: 'contrast(1.45)',
      };
    case 'sharp_italic':
      return {
        ...baseStyle,
        fontWeight: 650,
        fontStyle: 'italic',
        letterSpacing: '-0.035em',
        textRendering: 'geometricPrecision',
        filter: 'contrast(1.45)',
      };
    case 'sharp_bold_italic':
      return {
        ...baseStyle,
        fontWeight: 900,
        fontStyle: 'italic',
        letterSpacing: '-0.045em',
        textRendering: 'geometricPrecision',
        filter: 'contrast(1.45)',
      };
    case 'light':
      return { ...baseStyle, fontWeight: 300 };
    case 'wide':
      return { ...baseStyle, letterSpacing: '0.08em' };
    case 'small_caps':
      return {
        ...baseStyle,
        fontVariant: 'small-caps',
        fontVariantCaps: 'all-small-caps',
        letterSpacing: '0.025em',
      };
    case 'uppercase':
      return { ...baseStyle, textTransform: 'uppercase' };
    default:
      return baseStyle;
  }
}

export const CHAT_TEXT_GRADIENTS: Record<string, string> = {
  sunset: 'linear-gradient(90deg, #fb7185, #f97316, #facc15)',
  ocean: 'linear-gradient(90deg, #22d3ee, #3b82f6, #6366f1)',
  aurora: 'linear-gradient(90deg, #34d399, #22d3ee, #818cf8)',
  candy: 'linear-gradient(90deg, #f472b6, #c084fc, #60a5fa)',
  fire: 'linear-gradient(90deg, #facc15, #f97316, #ef4444)',
  gold: 'linear-gradient(90deg, #fde68a, #f59e0b, #b45309)',
  ice: 'linear-gradient(90deg, #e0f2fe, #7dd3fc, #6366f1)',
  berry: 'linear-gradient(90deg, #f0abfc, #c026d3, #7e22ce)',
  lime: 'linear-gradient(90deg, #d9f99d, #84cc16, #059669)',
  twilight: 'linear-gradient(90deg, #818cf8, #a855f7, #ec4899)',
  lagoon: 'linear-gradient(90deg, #5eead4, #06b6d4, #2563eb)',
  rainbow:
    'linear-gradient(90deg, #ef4444, #f59e0b, #22c55e, #3b82f6, #a855f7)',
  citrus: 'linear-gradient(90deg, #fde047, #84cc16, #14b8a6)',
  coral: 'linear-gradient(90deg, #fb7185, #f97316, #fda4af)',
  emerald: 'linear-gradient(90deg, #a7f3d0, #10b981, #065f46)',
  forest: 'linear-gradient(90deg, #bef264, #16a34a, #064e3b)',
  lavender: 'linear-gradient(90deg, #ddd6fe, #a78bfa, #7c3aed)',
  peach: 'linear-gradient(90deg, #ffedd5, #fb7185, #c084fc)',
  plum: 'linear-gradient(90deg, #f0abfc, #a21caf, #4c1d95)',
  sapphire: 'linear-gradient(90deg, #7dd3fc, #2563eb, #312e81)',
  spring: 'linear-gradient(90deg, #f9a8d4, #4ade80, #38bdf8)',
  tropical: 'linear-gradient(90deg, #2dd4bf, #a3e635, #facc15)',
  obsidian: 'linear-gradient(90deg, #0f172a, #334155, #64748b)',
  midnight: 'linear-gradient(90deg, #020617, #1e1b4b, #4338ca)',
  crimson: 'linear-gradient(90deg, #450a0a, #991b1b, #ef4444)',
  abyss: 'linear-gradient(90deg, #042f2e, #0f766e, #2dd4bf)',
  eclipse: 'linear-gradient(90deg, #18181b, #581c87, #a855f7)',
  ember: 'linear-gradient(90deg, #27272a, #9a3412, #f97316)',
  venom: 'linear-gradient(90deg, #052e16, #15803d, #4ade80)',
  bloodmoon: 'linear-gradient(90deg, #1f2937, #7f1d1d, #f43f5e)',
  cyberpunk: 'linear-gradient(90deg, #3b0764, #be185d, #06b6d4)',
  ultraviolet: 'linear-gradient(90deg, #1e1b4b, #6d28d9, #e879f9)',
  shadow: 'linear-gradient(90deg, #09090b, #27272a, #71717a)',
  deepsea: 'linear-gradient(90deg, #082f49, #0369a1, #38bdf8)',
};

export const CHAT_TEXT_NEON_COLORS: Record<string, string> = {
  red: '#ff1744',
  orange: '#ff6d00',
  amber: '#ffab00',
  yellow: '#eaff00',
  lime: '#76ff03',
  green: '#00e676',
  mint: '#00f5d4',
  cyan: '#00e5ff',
  sky: '#00b0ff',
  blue: '#2979ff',
  indigo: '#651fff',
  violet: '#d500f9',
  purple: '#e040fb',
  pink: '#ff2d95',
  rose: '#ff4081',
  crimson: '#b91c1c',
  magenta: '#c026d3',
  cobalt: '#1d4ed8',
  emerald: '#047857',
  gold: '#d97706',
  electric: '#7c3aed',
};

export function normalizeChatGradientRotationValue(value: number): number {
  return Number.isFinite(value) ? Math.max(50, Math.min(150, value)) : 100;
}

export function getChatGradientRotationDegrees(value: number): number {
  return Math.round((normalizeChatGradientRotationValue(value) - 100) * 3.6);
}

export function getChatTextColorStyle(
  color: string,
  gradientRotation = 100,
  gradientColorSpacing = 100,
): CSSProperties {
  const neon = color.startsWith('neon:')
    ? CHAT_TEXT_NEON_COLORS[color.slice('neon:'.length)]
    : undefined;
  if (neon) {
    return {
      color: '#fff',
      textShadow: `0 0 1px ${neon}, 0 0 3px ${neon}, 0 0 5px color-mix(in srgb, ${neon} 45%, transparent)`,
    };
  }

  const gradient = color.startsWith('gradient:')
    ? CHAT_TEXT_GRADIENTS[color.slice('gradient:'.length)]
    : undefined;

  if (!gradient) return { color };

  const colorSpacing = Number.isFinite(gradientColorSpacing)
    ? Math.max(100, Math.min(250, gradientColorSpacing))
    : 100;
  const gradientColorList = gradient.match(
    /^linear-gradient\(90deg,\s*(.+)\)$/,
  )?.[1];
  const gradientColors =
    gradientColorList?.split(',').map((color) => color.trim()) ?? [];
  if (gradientColors.length === 0) return { backgroundImage: gradient };

  const seamlessColors = [...gradientColors, gradientColors[0]];
  const gradientAngle =
    (90 + getChatGradientRotationDegrees(gradientRotation) + 360) % 360;
  const repeatedGradient = `linear-gradient(${gradientAngle}deg, ${seamlessColors.join(', ')})`;
  return {
    backgroundImage: repeatedGradient,
    backgroundSize: `${10_000 / colorSpacing}% 100%`,
    backgroundRepeat: 'repeat-x',
    backgroundClip: 'text',
    color: 'transparent',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  };
}

export interface UserPreferences {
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
  loginMethod?: 'USERNAME_OR_EMAIL' | 'USERNAME' | 'EMAIL';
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
  status: PublicUserSummary['status'];
  chatDisplay?: ChatDisplayPreferences;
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
  staffApplicationVacancies: Record<
    'ADMIN' | 'MODERATOR' | 'PATROL' | 'RJ' | 'DJ',
    number
  >;
}

export type StaffApplicationRole =
  'ADMIN' | 'MODERATOR' | 'PATROL' | 'RJ' | 'DJ';

export interface StaffRoomMessage {
  id: string;
  senderId: string;
  senderUsername: string;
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
  replyTo?: ReplyRef;
  createdAt: string;
  readAt?: string;
  deliveredAt?: string;
  expiresAt?: string;
  maximumExpiresAt?: string;
  clientMessageId?: string;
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

export interface ReportProfile {
  userId: string;
  username: string;
  role: Role;
  avatarUrl?: string;
  avatarCrop?: AvatarCrop;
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
  fromProfile?: ReportProfile;
  text: string;
  createdAt: string;
}
