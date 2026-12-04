import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LottieLight } from 'lottie-react';
import {
  Award,
  Camera,
  Check,
  Coins,
  Edit3,
  Flame,
  Gift,
  Heart,
  ImagePlus,
  Info,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  Music,
  Pause,
  Play,
  Shield,
  Sparkles,
  Eye,
  Settings,
  Send,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  UserCheck,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  Ban,
  ChevronDown,
  Globe2,
  X,
} from 'lucide-react';
import { apiRequest, apiUpload, resolveAssetUrl } from '../lib/api';
import { getLevelProgress } from '../lib/levels';
import {
  playCallChime,
  playChatChime,
  playLoungeReplyChime,
  playMentionChime,
  playNotificationChime,
  playPmChime,
  startBgmPlayback,
  stopBgmPlayback,
} from '../lib/sound';
import profileMusicAnimation from '../assets/profile-music-animation.json';
import {
  CHAT_TEXT_FONT_FAMILIES,
  CHAT_TEXT_GRADIENTS,
  CHAT_TEXT_NEON_COLORS,
  getChatTextColorStyle,
} from '../types';
import type {
  AchievementDef,
  BgmPreset,
  ChatTextFont,
  PublicUserSummary,
  GiftCatalogItem,
  GiftRecord,
  FriendDirectoryResponse,
  ModerationWarningCategory,
  OnlineUserPresence,
  ProfileBackgroundTheme,
  SessionState,
  UserPreferences,
} from '../types';
import { AUTHORITY_LEVEL, MODERATION_WARNING_CATEGORIES } from '../types';
import { MemberDirectoryFilter } from './MemberDirectoryPanel';
import { UserAvatar } from './RoleBadge';
import { UserRankBadge } from './UserRankBadge';

interface ProfileViewProps {
  session: SessionState;
  targetUserId: string;
  bgmPresets: BgmPreset[];
  onlineUsers: OnlineUserPresence[];
  onCloseProfile: () => void;
  onOpenProfile: (userId: string) => void;
  onOpenPm: (userId: string) => void;
  onUserUpdated: (user: PublicUserSummary, prefs?: UserPreferences) => void;
  onSwitchAccount: () => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}

interface ReceivedGiftSummary {
  giftId: string;
  emoji: string;
  count: number;
  tier: number;
  catalogOrder: number;
}

function summarizeReceivedGifts(
  gifts: GiftRecord[],
  catalog: GiftCatalogItem[],
): ReceivedGiftSummary[] {
  const catalogOrder = new Map(
    catalog.map((gift, index) => [
      gift.id,
      { tier: gift.tier, catalogOrder: index },
    ]),
  );
  const summaries = new Map<string, ReceivedGiftSummary>();

  for (const gift of gifts) {
    const summary = summaries.get(gift.giftId);
    if (summary) {
      summary.count += 1;
      continue;
    }

    const catalogItem = catalogOrder.get(gift.giftId);
    summaries.set(gift.giftId, {
      giftId: gift.giftId,
      emoji: gift.giftEmoji,
      count: 1,
      tier: catalogItem?.tier ?? Number.MAX_SAFE_INTEGER,
      catalogOrder: catalogItem?.catalogOrder ?? Number.MAX_SAFE_INTEGER,
    });
  }

  return [...summaries.values()].sort(
    (left, right) =>
      left.tier - right.tier ||
      left.catalogOrder - right.catalogOrder ||
      left.giftId.localeCompare(right.giftId),
  );
}

function formatProfileKickDuration(minutes: number): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

function formatDeletionCountdown(deadline: string, now: number): string {
  const remaining = Math.max(0, Date.parse(deadline) - now);
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return `${days}d ${hours}h ${minutes}m ${seconds}s`;
}

const ACCENT_SWATCHES = [
  '#a991ff',
  '#4cc2ff',
  '#5ad39c',
  '#f5b947',
  '#f472b6',
  '#fb7185',
  '#38bdf8',
  '#c084fc',
];

const COUNTRY_OPTIONS = (() => {
  const regions = new Intl.DisplayNames(['en'], { type: 'region' });
  const excludedRegions = new Set([
    'Eurozone',
    'European Union',
    'Outlying Oceania',
    'Pseudo-Accents',
    'Pseudo-Bidi',
    'United Nations',
    'Unknown Region',
  ]);
  const countries: string[] = [];
  for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
      const code = String.fromCharCode(first, second);
      const name = regions.of(code);
      if (name && name !== code && !excludedRegions.has(name)) {
        countries.push(name);
      }
    }
  }
  return [...new Set(countries)].sort((left, right) =>
    left.localeCompare(right),
  );
})();

const LANGUAGE_OPTIONS = (() => {
  const languages = new Intl.DisplayNames(['en'], { type: 'language' });
  const names: string[] = [];
  for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
      const code = String.fromCharCode(first, second);
      const name = languages.of(code);
      if (name && name.toLowerCase() !== code.toLowerCase()) {
        names.push(name);
      }
    }
  }
  return [...new Set(names)].sort((left, right) => left.localeCompare(right));
})();

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

const GIFT_TIERS = [
  { tier: 1, title: 'Classic' },
  { tier: 2, title: 'Premium' },
  { tier: 3, title: 'Luxury' },
  { tier: 4, title: 'Prestige' },
] as const;

type ProfileEditSection =
  'identity' | 'relationship' | 'about' | 'mood' | 'location';

type SettingsSheet =
  | 'bio'
  | 'avatar'
  | 'background'
  | 'bgm'
  | 'chat-display'
  | 'prefs'
  | 'privacy'
  | 'email'
  | 'password'
  | 'delete'
  | 'ignores'
  | 'friends'
  | 'child-safety'
  | 'logout'
  | null;

type ProfileModerationAction = 'mute' | 'restrict' | 'kick' | 'ban' | 'warn';
type ProfileKickUnit = 'minutes' | 'hours' | 'days';
type ProfileKickChoice = '' | '2' | '5' | '10' | '30' | 'custom';

type ChatDisplayDraft = Required<
  Pick<
    UserPreferences,
    | 'loungeUsernameColor'
    | 'loungeUsernameFont'
    | 'loungeMessageColor'
    | 'loungeMessageFont'
  >
>;
type ChatDisplayColorKey = 'loungeUsernameColor' | 'loungeMessageColor';
type ChatDisplayFontKey = 'loungeUsernameFont' | 'loungeMessageFont';
type ChatDisplayTab = 'username' | 'message';
type ChatDisplayColorCategory = 'solid' | 'neon' | 'gradient';
type ChatDisplayFontMenuPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

type BooleanPreferenceKey = {
  [Key in keyof UserPreferences]-?: UserPreferences[Key] extends
    boolean | undefined
    ? Key
    : never;
}[keyof UserPreferences];

const CHAT_TEXT_FONT_OPTIONS: Array<[ChatTextFont, string]> = [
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
];

const CHAT_DISPLAY_COLOR_CATEGORIES: Record<
  ChatDisplayColorCategory,
  Array<{ name: string; value: string }>
> = {
  solid: [
    { name: 'Ink', value: '#111827' },
    { name: 'Deep navy', value: '#182b43' },
    { name: 'Slate', value: '#475569' },
    { name: 'Gray', value: '#6b7280' },
    { name: 'Silver', value: '#cbd5e1' },
    { name: 'White', value: '#f8fafc' },
    { name: 'Brown', value: '#654321' },
    { name: 'Sand', value: '#d6a77a' },
    { name: 'Red', value: '#b91c1c' },
    { name: 'Orange', value: '#c2410c' },
    { name: 'Amber', value: '#b45309' },
    { name: 'Yellow', value: '#a16207' },
    { name: 'Green', value: '#15803d' },
    { name: 'Teal', value: '#0f766e' },
    { name: 'Cyan', value: '#0e7490' },
    { name: 'Blue', value: '#1d4ed8' },
    { name: 'Indigo', value: '#4338ca' },
    { name: 'Violet', value: '#6d28d9' },
    { name: 'Purple', value: '#7e22ce' },
    { name: 'Pink', value: '#be185d' },
    { name: 'Rose', value: '#be123c' },
    { name: 'Coral', value: '#e11d48' },
    { name: 'Mint', value: '#047857' },
    { name: 'Sky', value: '#0369a1' },
    { name: 'Electric red', value: '#ff1744' },
    { name: 'Electric orange', value: '#ff6d00' },
    { name: 'Electric amber', value: '#ffab00' },
    { name: 'Electric yellow', value: '#eaff00' },
    { name: 'Electric lime', value: '#76ff03' },
    { name: 'Electric green', value: '#00e676' },
    { name: 'Electric mint', value: '#00f5d4' },
    { name: 'Electric cyan', value: '#00e5ff' },
    { name: 'Electric sky', value: '#00b0ff' },
    { name: 'Electric blue', value: '#2979ff' },
    { name: 'Electric indigo', value: '#651fff' },
    { name: 'Electric violet', value: '#d500f9' },
    { name: 'Electric purple', value: '#e040fb' },
    { name: 'Electric pink', value: '#ff2d95' },
    { name: 'Electric rose', value: '#ff4081' },
  ],
  neon: [
    { name: 'Neon red', value: 'neon:red' },
    { name: 'Neon orange', value: 'neon:orange' },
    { name: 'Neon amber', value: 'neon:amber' },
    { name: 'Neon yellow', value: 'neon:yellow' },
    { name: 'Neon lime', value: 'neon:lime' },
    { name: 'Neon green', value: 'neon:green' },
    { name: 'Neon mint', value: 'neon:mint' },
    { name: 'Neon cyan', value: 'neon:cyan' },
    { name: 'Neon sky', value: 'neon:sky' },
    { name: 'Neon blue', value: 'neon:blue' },
    { name: 'Neon indigo', value: 'neon:indigo' },
    { name: 'Neon violet', value: 'neon:violet' },
    { name: 'Neon purple', value: 'neon:purple' },
    { name: 'Neon pink', value: 'neon:pink' },
    { name: 'Neon rose', value: 'neon:rose' },
  ],
  gradient: Object.entries(CHAT_TEXT_GRADIENTS).map(([name]) => ({
    name: `${name.charAt(0).toUpperCase()}${name.slice(1)} gradient`,
    value: `gradient:${name}`,
  })),
};

function isChatTextFont(value: string): value is ChatTextFont {
  return CHAT_TEXT_FONT_OPTIONS.some(([font]) => font === value);
}

function createChatDisplayDraft(
  preferences?: UserPreferences,
): ChatDisplayDraft {
  return {
    loungeUsernameColor: preferences?.loungeUsernameColor ?? '#182b43',
    loungeUsernameFont: preferences?.loungeUsernameFont ?? 'default',
    loungeMessageColor: preferences?.loungeMessageColor ?? '#182b43',
    loungeMessageFont: preferences?.loungeMessageFont ?? 'default',
  };
}

const PROFILE_BACKGROUND_THEMES: Array<{
  id: ProfileBackgroundTheme | null;
  name: string;
  description: string;
}> = [
  { id: null, name: 'Default', description: 'Soft YazhiChat gradient' },
  { id: 'aurora', name: 'Aurora', description: 'Slow mint and violet lights' },
  { id: 'solar', name: 'Solar Flare', description: 'Warm sunrise and gold' },
  { id: 'ocean', name: 'Ocean', description: 'Flowing aqua and blue' },
  { id: 'nebula', name: 'Nebula', description: 'Pastel cosmic clouds' },
  { id: 'blossom', name: 'Blossom', description: 'Petal pink and peach' },
  { id: 'forest', name: 'Forest', description: 'Fresh sage and lime' },
  { id: 'stardust', name: 'Stardust', description: 'Twinkling lavender sky' },
  { id: 'prism', name: 'Prism', description: 'Shifting pastel spectrum' },
  { id: 'rose', name: 'Rose Gold', description: 'Blush and copper shimmer' },
  { id: 'glacier', name: 'Glacier', description: 'Cool ice and cyan waves' },
];
const PROFILE_BACKGROUND_UPLOAD_ACCEPT =
  'image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm';
const PROFILE_BACKGROUND_UPLOAD_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
];
const PROFILE_BACKGROUND_IMAGE_MAX_BYTES = 2.5 * 1024 * 1024;
const PROFILE_BACKGROUND_VIDEO_MAX_BYTES = 2.5 * 1024 * 1024;

const PROFILE_WARNING_LABELS: Record<ModerationWarningCategory, string> = {
  inappropriate_username: 'Inappropriate username',
  inappropriate_avatar: 'Inappropriate avatar or profile image',
  inappropriate_profile_content: 'Inappropriate bio or tagline',
  harassment_bullying: 'Harassment or bullying',
  hateful_discriminatory_content: 'Hateful or discriminatory content',
  sexual_explicit_content: 'Sexual or explicit content',
  threatening_violent_content: 'Threatening or violent content',
  spam_flooding: 'Spam or message flooding',
  scam_phishing_unsafe_links: 'Scam, phishing, or unsafe links',
  impersonation_deceptive_identity: 'Impersonation or deceptive identity',
  personal_information_exposure: 'Sharing private or personal information',
  ban_evasion: 'Evading a moderation action',
  inappropriate_lounge_media: 'Inappropriate lounge text or media',
  disruptive_behavior: 'Disruptive or abusive behavior',
  other: 'Other community guideline violation',
};

const PROFILE_KICK_PRESETS = [
  { choice: '2', label: '2 min' },
  { choice: '5', label: '5 min' },
  { choice: '10', label: '10 min' },
  { choice: '30', label: '30 min' },
] as const;

const PROFILE_KICK_UNITS: Array<{ value: ProfileKickUnit; label: string }> = [
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];

const PROFILE_PRIVACY_DEFAULTS = {
  showAge: true,
  showGender: true,
  showLocation: true,
  showFriends: true,
  showGifts: true,
};

function isSheetBackdropClick(
  event: React.MouseEvent<HTMLDivElement>,
): boolean {
  return (
    event.target instanceof HTMLElement &&
    event.target.classList.contains('sheet-backdrop')
  );
}

function assertHttpsUrl(rawUrl: string, mediaLabel: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Paste a valid HTTPS ${mediaLabel} link`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`${mediaLabel} links must use HTTPS`);
  }
  return url.href;
}

async function compressAvatarImage(file: File): Promise<File> {
  const maxInputBytes = 1 * 1024 * 1024;
  const maxOutputBytes = 220_000;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP image file');
  }
  if (file.size > maxInputBytes) {
    throw new Error('Choose an image 1 MB or smaller');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    let scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt += 1) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare the avatar image');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const mimeType of ['image/webp', 'image/jpeg']) {
        if (mimeType === 'image/jpeg') {
          context.fillStyle = '#fff';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        }
        for (const quality of [0.86, 0.72, 0.58, 0.46]) {
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, mimeType, quality),
          );
          if (!blob || blob.type !== mimeType || blob.size > maxOutputBytes) {
            continue;
          }
          const extension = mimeType === 'image/webp' ? 'webp' : 'jpg';
          return new File([blob], `avatar.${extension}`, { type: mimeType });
        }
      }
      scale *= 0.75;
    }
    throw new Error('Could not compress the avatar below the 220 KB limit');
  } finally {
    bitmap.close();
  }
}

function verifyRemoteImage(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = window.setTimeout(() => {
      image.src = '';
      reject(
        new Error(
          'The image link did not load. Use a public direct image URL.',
        ),
      );
    }, 15_000);
    const finish = (error?: Error) => {
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (error) reject(error);
      else resolve();
    };
    image.onload = () => finish();
    image.onerror = () =>
      finish(
        new Error(
          'The image link did not load. Use a public direct image URL.',
        ),
      );
    image.src = url;
  });
}

function verifyRemoteAudio(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const timeout = window.setTimeout(() => {
      audio.pause();
      reject(
        new Error(
          'The audio link did not load. Use a public direct audio file URL.',
        ),
      );
    }, 15_000);
    const finish = (error?: Error, duration?: number) => {
      window.clearTimeout(timeout);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      if (error) reject(error);
      else resolve(duration ?? 0);
    };
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      if (!Number.isFinite(duration) || duration < 5 || duration > 600) {
        finish(
          new Error(
            'Audio must be a playable track between 5 seconds and 10 minutes.',
          ),
        );
        return;
      }
      finish(undefined, Math.ceil(duration));
    };
    audio.onerror = () =>
      finish(
        new Error(
          'The audio link did not load. Use a public direct audio file URL.',
        ),
      );
    audio.preload = 'metadata';
    audio.src = url;
    audio.load();
  });
}

export function ProfileView({
  session,
  targetUserId,
  bgmPresets,
  onlineUsers,
  onCloseProfile,
  onOpenProfile,
  onOpenPm,
  onUserUpdated,
  onSwitchAccount,
  onNotify,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<PublicUserSummary | null>(null);
  const [viewerHasLikedProfile, setViewerHasLikedProfile] = useState(false);
  const [profileLikeBusy, setProfileLikeBusy] = useState(false);
  const [overallRank, setOverallRank] = useState<number | null>(null);
  const [achievements, setAchievements] = useState<AchievementDef[]>([]);
  const [achFilter, setAchFilter] = useState<'unlocked' | 'all'>('unlocked');
  const [bgmPlaying, setBgmPlaying] = useState(false);
  const [avatarViewerOpen, setAvatarViewerOpen] = useState(false);
  const [avatarViewerImageFailed, setAvatarViewerImageFailed] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'account' | 'more'>(
    'account',
  );
  const [bioEditSection, setBioEditSection] =
    useState<ProfileEditSection>('identity');
  const [activeTab, setActiveTab] = useState<
    'info' | 'about' | 'friends' | 'gifts'
  >('info');
  const [profileFriends, setProfileFriends] = useState<PublicUserSummary[]>([]);
  const [profileFriendsHidden, setProfileFriendsHidden] = useState(false);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<
    PublicUserSummary[]
  >([]);
  const [outgoingFriendRequests, setOutgoingFriendRequests] = useState<
    PublicUserSummary[]
  >([]);
  const [profileFriendStatus, setProfileFriendStatus] = useState<
    'loading' | 'none' | 'incoming' | 'outgoing' | 'friends'
  >('loading');
  const [profileFriendActionBusy, setProfileFriendActionBusy] = useState(false);
  const [ignoredUsers, setIgnoredUsers] = useState<PublicUserSummary[]>([]);
  const [ignoreCandidates, setIgnoreCandidates] = useState<PublicUserSummary[]>(
    [],
  );
  const [ignoreSearch, setIgnoreSearch] = useState('');
  const [giftCatalog, setGiftCatalog] = useState<GiftCatalogItem[]>([]);
  const [receivedGifts, setReceivedGifts] = useState<GiftRecord[]>([]);
  const [giftHistoryHidden, setGiftHistoryHidden] = useState(false);
  const [giftError, setGiftError] = useState('');
  const [giftPickerOpen, setGiftPickerOpen] = useState(false);
  const [moderationPanelOpen, setModerationPanelOpen] = useState(false);
  const [moderationAction, setModerationAction] =
    useState<ProfileModerationAction | null>(null);
  const [moderationCategory, setModerationCategory] = useState<
    ModerationWarningCategory | ''
  >('');
  const moderationCategoryPickerRef = useRef<HTMLDetailsElement>(null);
  const [moderationNote, setModerationNote] = useState('');
  const [moderationBusy, setModerationBusy] = useState(false);
  const [kickChoice, setKickChoice] = useState<ProfileKickChoice>('');
  const [kickCustomAmount, setKickCustomAmount] = useState('');
  const [kickCustomUnit, setKickCustomUnit] =
    useState<ProfileKickUnit>('minutes');
  const [goldShareOpen, setGoldShareOpen] = useState(false);
  const [goldShareError, setGoldShareError] = useState('');
  const [goldShareBusy, setGoldShareBusy] = useState(false);
  const [goldRecipientId, setGoldRecipientId] = useState('');
  const [goldRecipientSearch, setGoldRecipientSearch] = useState('');
  const [goldTransferAmount, setGoldTransferAmount] = useState('1000');
  const [soundSettingsOpen, setSoundSettingsOpen] = useState(false);
  const [chatDisplayDraft, setChatDisplayDraft] = useState<ChatDisplayDraft>(
    () => createChatDisplayDraft(session.preferences),
  );
  const [chatDisplayTab, setChatDisplayTab] =
    useState<ChatDisplayTab>('username');
  const [chatDisplayFontOpen, setChatDisplayFontOpen] = useState(false);
  const [chatDisplayFontMenuPosition, setChatDisplayFontMenuPosition] =
    useState<ChatDisplayFontMenuPosition | null>(null);
  const [chatDisplayColorCategory, setChatDisplayColorCategory] =
    useState<ChatDisplayColorCategory>('solid');
  const chatDisplayFontRootRef = useRef<HTMLDivElement>(null);
  const chatDisplayFontMenuRef = useRef<HTMLDivElement>(null);
  const chatDisplayFontTriggerRef = useRef<HTMLButtonElement>(null);
  const [soundPopoverPosition, setSoundPopoverPosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const soundButtonRef = useRef<HTMLButtonElement>(null);
  const soundPopoverRef = useRef<HTMLDivElement>(null);
  const heroCardRef = useRef<HTMLElement>(null);
  const avatarViewerTriggerRef = useRef<HTMLButtonElement>(null);
  const avatarViewerCloseButtonRef = useRef<HTMLButtonElement>(null);
  const [giftUsers, setGiftUsers] = useState<PublicUserSummary[]>([]);
  const [giftUsersLoaded, setGiftUsersLoaded] = useState(false);
  const [giftUsersLoading, setGiftUsersLoading] = useState(false);
  const [giftRecipientId, setGiftRecipientId] = useState('');
  const [giftRecipientSearch, setGiftRecipientSearch] = useState('');
  const [selectedGiftTier, setSelectedGiftTier] = useState<number>(1);
  const giftSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const suppressGiftTap = useRef(false);
  const [selectedGiftId, setSelectedGiftId] = useState('');

  // Full-screen layered popup state
  const [activeSheet, setActiveSheet] = useState<SettingsSheet>(null);

  // Edit drafts
  const [tagline, setTagline] = useState('');
  const [bio, setBio] = useState('');
  const [ageRange, setAgeRange] = useState('');
  const [gender, setGender] = useState('');
  const [relationship, setRelationship] = useState('');
  const [country, setCountry] = useState('');
  const [language, setLanguage] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletionCountdownNow, setDeletionCountdownNow] = useState(Date.now());
  const [childSafetyEnabled, setChildSafetyEnabled] = useState(false);
  const [accentColor, setAccentColor] = useState('#a991ff');
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState('');
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const profileBackgroundFileInputRef = useRef<HTMLInputElement>(null);
  const [customBgmTitle, setCustomBgmTitle] = useState('');
  const [customBgmArtist, setCustomBgmArtist] = useState('');
  const [customBgmUrl, setCustomBgmUrl] = useState('');
  const [bgmPoolUsedBytes, setBgmPoolUsedBytes] = useState(0);
  const [bgmPoolLimitBytes, setBgmPoolLimitBytes] = useState(
    10 * 1024 * 1024 * 1024,
  );
  const [saving, setSaving] = useState(false);

  const isOwn = targetUserId === session.user.id;
  const isOwnGuest = isOwn && session.isGuest;
  const canBgm = isOwn && session.permissions.includes('bgm:manage');
  const higherStaffOnline = onlineUsers.some(
    (user) =>
      !user.isGuest &&
      user.status !== 'banned' &&
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
  );
  const canModerateTarget = Boolean(
    profile &&
    !isOwn &&
    !session.isGuest &&
    profile.role !== 'GUEST' &&
    AUTHORITY_LEVEL[session.user.role] > AUTHORITY_LEVEL[profile.role],
  );
  const canWarnProfile =
    canModerateTarget &&
    ['OWNER', 'ADMIN', 'MODERATOR'].includes(session.user.role) &&
    session.permissions.includes('moderation:warn');
  const canMuteProfile =
    canModerateTarget &&
    ['OWNER', 'ADMIN', 'MODERATOR', 'PATROL'].includes(session.user.role) &&
    session.permissions.includes('moderation:mute') &&
    (session.user.role !== 'PATROL' || !higherStaffOnline);
  const canRestrictProfile =
    canModerateTarget &&
    ['OWNER', 'ADMIN', 'MODERATOR'].includes(session.user.role) &&
    session.permissions.includes('moderation:restrict');
  const canKickProfile =
    canModerateTarget &&
    ['OWNER', 'ADMIN', 'MODERATOR'].includes(session.user.role) &&
    session.permissions.includes('moderation:kick');
  const canBanProfile =
    canModerateTarget &&
    ['OWNER', 'ADMIN'].includes(session.user.role) &&
    session.permissions.includes('moderation:ban');
  const canOpenModerationPanel =
    profile?.status === 'banned'
      ? canBanProfile
      : canWarnProfile ||
        canMuteProfile ||
        canRestrictProfile ||
        canKickProfile ||
        canBanProfile;
  const profileIsMuted = Boolean(
    profile?.mutedUntil
      ? Date.parse(profile.mutedUntil) > Date.now()
      : profile?.status === 'muted',
  );
  const profileIsRestricted = Boolean(
    profile?.restrictedUntil
      ? Date.parse(profile.restrictedUntil) > Date.now()
      : profile?.status === 'restricted',
  );
  const profileIsKicked = Boolean(
    profile?.kickedUntil && Date.parse(profile.kickedUntil) > Date.now(),
  );
  const canApplyModerationAction =
    moderationAction === 'warn'
      ? canWarnProfile
      : moderationAction === 'mute'
        ? canMuteProfile
        : moderationAction === 'restrict'
          ? canRestrictProfile
          : moderationAction === 'kick'
            ? canKickProfile
            : moderationAction === 'ban'
              ? canBanProfile
              : false;
  const currentPreferences: UserPreferences = {
    soundEnabled: true,
    mentionAlerts: true,
    autoPlayProfileBgm: false,
    compactChat: false,
    showGiftsOnProfile: true,
    privateChatEnabled: true,
    memberTextColors: true,
    friendRequestsEnabled: true,
    loginMethod: 'USERNAME_OR_EMAIL',
    ...session.preferences,
    chatSounds:
      session.preferences?.chatSounds ??
      session.preferences?.soundEnabled ??
      true,
    privateSounds:
      session.preferences?.privateSounds ??
      session.preferences?.soundEnabled ??
      true,
    notificationSounds:
      session.preferences?.notificationSounds ??
      session.preferences?.soundEnabled ??
      true,
    usernameSounds:
      session.preferences?.usernameSounds ??
      session.preferences?.mentionAlerts ??
      true,
    callSounds:
      session.preferences?.callSounds ??
      session.preferences?.soundEnabled ??
      true,
    mainLoungeReplySounds:
      session.preferences?.mainLoungeReplySounds ??
      session.preferences?.soundEnabled ??
      true,
    loungeUsernameColor: session.preferences?.loungeUsernameColor ?? '#182b43',
    loungeUsernameFont: session.preferences?.loungeUsernameFont ?? 'default',
    loungeMessageColor: session.preferences?.loungeMessageColor ?? '#182b43',
    loungeMessageFont: session.preferences?.loungeMessageFont ?? 'default',
  };

  useEffect(() => {
    if (!profile?.deletionScheduledAt) return;
    const timer = window.setInterval(
      () => setDeletionCountdownNow(Date.now()),
      1_000,
    );
    return () => window.clearInterval(timer);
  }, [profile?.deletionScheduledAt]);

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreviewUrl('');
      return;
    }
    const previewUrl = URL.createObjectURL(avatarFile);
    setAvatarPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [avatarFile]);

  useLayoutEffect(() => {
    if (!soundSettingsOpen) {
      setSoundPopoverPosition(null);
      return;
    }

    const positionPopover = () => {
      const anchor = soundButtonRef.current?.getBoundingClientRect();
      const card = heroCardRef.current?.getBoundingClientRect();
      const popover = soundPopoverRef.current;
      if (!anchor || !card || !popover) return;

      const width = Math.min(250, Math.max(1, window.innerWidth - 24));
      const height = popover.getBoundingClientRect().height;
      const maxLeft = Math.max(12, window.innerWidth - width - 12);
      const left = Math.min(
        Math.max(12, card.left + (card.width - width) / 2),
        maxLeft,
      );
      const maxTop = Math.max(12, window.innerHeight - height - 12);
      const below = anchor.bottom + 8;
      const top = Math.min(
        below + height <= window.innerHeight - 12
          ? below
          : anchor.top - height - 8,
        maxTop,
      );
      setSoundPopoverPosition({ top: Math.max(12, top), left, width });
    };

    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [soundSettingsOpen]);

  useEffect(() => {
    if (!soundSettingsOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        soundPopoverRef.current?.contains(event.target) ||
        soundButtonRef.current?.contains(event.target)
      ) {
        return;
      }
      setSoundSettingsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSoundSettingsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [soundSettingsOpen]);

  useEffect(() => {
    if (!chatDisplayFontOpen) return;
    const positionMenu = () => {
      const trigger = chatDisplayFontTriggerRef.current;
      if (!trigger) return;
      const triggerRect = trigger.getBoundingClientRect();
      const footer = chatDisplayFontRootRef.current
        ?.closest('.profile-chat-display-panel')
        ?.querySelector('.sheet-footer');
      const footerTop =
        footer?.getBoundingClientRect().top ?? window.innerHeight - 12;
      const width = Math.min(280, window.innerWidth - 24);
      const top = triggerRect.bottom + 5;
      const left = Math.max(
        12,
        Math.min(triggerRect.right - width, window.innerWidth - width - 12),
      );
      const maxHeight = Math.max(72, Math.min(220, footerTop - top - 8));
      setChatDisplayFontMenuPosition({ top, left, width, maxHeight });
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        !chatDisplayFontRootRef.current?.contains(event.target) &&
        !chatDisplayFontMenuRef.current?.contains(event.target)
      ) {
        setChatDisplayFontOpen(false);
      }
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      document.removeEventListener('pointerdown', closeOnOutsideClick);
    };
  }, [chatDisplayFontOpen]);

  useEffect(() => {
    if (!avatarViewerOpen) return;
    avatarViewerCloseButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAvatarViewerOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      avatarViewerTriggerRef.current?.focus();
    };
  }, [avatarViewerOpen]);

  useEffect(() => {
    stopBgmPlayback();
    setBgmPlaying(false);
    setAvatarViewerOpen(false);
    setActiveSheet(null);
    setGiftPickerOpen(false);
    setGoldShareOpen(false);
    setSoundSettingsOpen(false);
    setShowSettings(false);
    setSettingsSection('account');
    setActiveTab('info');
    setModerationPanelOpen(false);
    setViewerHasLikedProfile(false);
    setProfileLikeBusy(false);

    if (isOwnGuest) {
      setProfile(session.user);
      return;
    }

    apiRequest<{
      user: PublicUserSummary;
      overallRank: number | null;
      achievements: AchievementDef[];
      viewerHasLiked: boolean;
    }>(`/api/users/${targetUserId}`, { token: session.token })
      .then((res) => {
        setProfile(res.user);
        setViewerHasLikedProfile(res.viewerHasLiked);
        setOverallRank(res.overallRank);
        setAchievements(res.achievements);
        setTagline(res.user.tagline);
        setBio(res.user.bio);
        setAgeRange(res.user.ageRange ?? '');
        setGender(res.user.gender ?? '');
        setRelationship(res.user.relationship ?? '');
        setCountry(res.user.country ?? '');
        setLanguage(res.user.language ?? '');
        setEmailDraft(res.user.email ?? '');
        setChildSafetyEnabled(
          res.user.childSafety?.privateMessagesFromFriendsOnly ?? false,
        );
        setAccentColor(res.user.accentColor || '#a991ff');
      })
      .catch((err) => {
        onNotify(
          err instanceof Error ? err.message : 'Profile not found',
          'error',
        );
      });
    apiRequest<{
      bgmPoolUsedBytes: number;
      rewardConfig: { bgmPoolLimitBytes: number };
    }>('/api/rewards/overview', { token: session.token })
      .then((res) => {
        setBgmPoolUsedBytes(res.bgmPoolUsedBytes);
        setBgmPoolLimitBytes(res.rewardConfig.bgmPoolLimitBytes);
      })
      .catch(() => undefined);

    return () => {
      stopBgmPlayback();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetUserId, isOwnGuest, session.token]);

  useEffect(() => {
    if (!isOwn) return;
    setProfile((current) =>
      current
        ? {
            ...current,
            profileLikesReceived: session.user.profileLikesReceived,
          }
        : current,
    );
  }, [isOwn, session.user.profileLikesReceived]);

  useEffect(() => {
    if (session.isGuest) return;
    setGiftError('');
    void apiRequest<{ friends: PublicUserSummary[]; hidden?: boolean }>(
      `/api/users/${targetUserId}/friends`,
      { token: session.token },
    )
      .then((response) => {
        setProfileFriends(response.friends);
        setProfileFriendsHidden(Boolean(response.hidden));
      })
      .catch((error) =>
        setGiftError(
          error instanceof Error ? error.message : 'Could not load friends',
        ),
      );
    void apiRequest<{ catalog: GiftCatalogItem[] }>('/api/gifts/catalog', {
      token: session.token,
    })
      .then((response) => setGiftCatalog(response.catalog))
      .catch((error) =>
        setGiftError(
          error instanceof Error ? error.message : 'Could not load gifts',
        ),
      );
    void apiRequest<{ gifts: GiftRecord[]; hidden: boolean }>(
      `/api/gifts/${targetUserId}`,
      { token: session.token },
    )
      .then((response) => {
        setReceivedGifts(response.gifts);
        setGiftHistoryHidden(response.hidden);
      })
      .catch((error) =>
        setGiftError(
          error instanceof Error
            ? error.message
            : 'Could not load gift history',
        ),
      );
  }, [targetUserId, session.token, session.isGuest]);

  useEffect(() => {
    let active = true;
    if (isOwn || session.isGuest) {
      setProfileFriendStatus('none');
      return () => {
        active = false;
      };
    }

    setProfileFriendStatus('loading');
    void apiRequest<FriendDirectoryResponse>('/api/users/friends', {
      token: session.token,
    })
      .then((response) => {
        if (!active) return;
        const isFriend = response.friends.some(
          (friend) => friend.id === targetUserId,
        );
        const hasIncomingRequest = response.incomingRequests.some(
          (user) => user.id === targetUserId,
        );
        const hasOutgoingRequest = response.outgoingRequests.some(
          (user) => user.id === targetUserId,
        );
        setProfileFriendStatus(
          isFriend
            ? 'friends'
            : hasIncomingRequest
              ? 'incoming'
              : hasOutgoingRequest
                ? 'outgoing'
                : 'none',
        );
      })
      .catch((error) => {
        if (!active) return;
        setProfileFriendStatus('none');
        onNotify(
          error instanceof Error
            ? error.message
            : 'Could not load friend request status',
          'error',
        );
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn, session.isGuest, session.token, targetUserId]);

  useEffect(() => {
    if (
      (!giftPickerOpen && (!goldShareOpen || !isOwn)) ||
      giftUsersLoaded ||
      session.isGuest
    ) {
      return;
    }
    let active = true;
    setGiftUsersLoading(true);
    void apiRequest<{ users: PublicUserSummary[] }>('/api/users', {
      token: session.token,
    })
      .then((response) => {
        if (active) {
          setGiftUsers(
            response.users.filter(
              (user) =>
                user.id !== session.user.id &&
                user.status !== 'banned' &&
                user.role !== 'GUEST',
            ),
          );
          setGiftUsersLoaded(true);
        }
      })
      .catch((error) => {
        if (active) {
          const message =
            error instanceof Error ? error.message : 'Could not load members';
          if (giftPickerOpen) setGiftError(message);
          if (goldShareOpen) setGoldShareError(message);
        }
      })
      .finally(() => {
        if (active) setGiftUsersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    giftPickerOpen,
    goldShareOpen,
    isOwn,
    giftUsersLoaded,
    session.isGuest,
    session.token,
    session.user.id,
  ]);

  useEffect(() => {
    if (!profile?.bgm || !session.preferences?.autoPlayProfileBgm) return;
    const preset = bgmPresets.find((item) => item.id === profile.bgm?.presetId);
    startBgmPlayback(profile.bgm.url, preset?.freqHz ?? 220);
    setBgmPlaying(true);
    // The target-profile effect stops playback when leaving the profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    profile?.id,
    profile?.bgm?.url,
    session.preferences?.autoPlayProfileBgm,
    bgmPresets,
  ]);

  function openBioSheet(section: ProfileEditSection = 'identity') {
    if (!profile) return;
    setTagline(profile.tagline);
    setBio(profile.bio);
    setAgeRange(profile.ageRange ?? '');
    setGender(profile.gender ?? '');
    setRelationship(profile.relationship ?? '');
    setCountry(profile.country ?? '');
    setLanguage(profile.language ?? '');
    setAccentColor(profile.accentColor || '#a991ff');
    setBioEditSection(section);
    setActiveSheet('bio');
  }

  function toggleBgmPlay() {
    if (!profile?.bgm) return;
    if (bgmPlaying) {
      stopBgmPlayback();
      setBgmPlaying(false);
    } else {
      const preset = bgmPresets.find((p) => p.id === profile.bgm?.presetId);
      startBgmPlayback(profile.bgm.url, preset?.freqHz ?? 220);
      setBgmPlaying(true);
    }
  }

  function openGiftPicker(recipientId = '') {
    setGiftError('');
    setGiftRecipientId(recipientId === session.user.id ? '' : recipientId);
    setGiftRecipientSearch('');
    setSelectedGiftTier(1);
    setSelectedGiftId('');
    setGiftPickerOpen(true);
  }

  function openGoldShare() {
    setGoldShareError('');
    setGoldTransferAmount('1000');
    setGoldRecipientSearch('');
    setGoldRecipientId(isOwn ? '' : (profile?.id ?? ''));
    setGoldShareOpen(true);
    setSoundSettingsOpen(false);
  }

  async function handleGoldTransfer() {
    if (!selectedGoldRecipient || !canTransferGold) return;
    setGoldShareBusy(true);
    setGoldShareError('');
    try {
      const response = await apiRequest<{
        sender: PublicUserSummary;
        recipient: PublicUserSummary;
      }>('/api/users/me/gold/transfer', {
        method: 'POST',
        token: session.token,
        body: {
          recipientId: selectedGoldRecipient.id,
          amount: goldTransferAmountValue,
        },
      });
      onUserUpdated(response.sender);
      setProfile((current) =>
        current?.id === response.sender.id
          ? response.sender
          : current?.id === response.recipient.id
            ? response.recipient
            : current,
      );
      onNotify(
        `Shared ${goldTransferAmountValue.toLocaleString()} Gold with ${response.recipient.username}`,
      );
      setGoldTransferAmount('1000');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not share Gold';
      setGoldShareError(message);
      onNotify(message, 'error');
    } finally {
      setGoldShareBusy(false);
    }
  }

  function handleGiftSwipeStart(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    giftSwipeStart.current = { x: event.clientX, y: event.clientY };
    suppressGiftTap.current = false;
  }

  function handleGiftSwipeEnd(event: React.PointerEvent<HTMLElement>) {
    const start = giftSwipeStart.current;
    giftSwipeStart.current = null;
    if (!start) return;

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25)
      return;

    suppressGiftTap.current = true;
    setSelectedGiftTier((tier) =>
      Math.max(1, Math.min(GIFT_TIERS.length, tier + (deltaX < 0 ? 1 : -1))),
    );
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (bioEditSection === 'identity') {
        Object.assign(body, {
          ageRange: ageRange || null,
          gender: gender || null,
          accentColor,
        });
      } else if (bioEditSection === 'relationship') {
        body.relationship = relationship || null;
      } else if (bioEditSection === 'about') {
        body.bio = bio;
      } else if (bioEditSection === 'mood') {
        body.tagline = tagline;
      } else {
        Object.assign(body, {
          country: country || null,
          language: language || null,
        });
      }
      const res = await apiRequest<{
        user: PublicUserSummary;
        preferences: UserPreferences;
      }>('/api/users/me/profile', {
        method: 'PATCH',
        token: session.token,
        body,
      });
      setProfile(res.user);
      onUserUpdated(res.user, res.preferences);
      setActiveSheet(null);
      onNotify('Profile updated');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save profile',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  function openAvatarSheet() {
    setAvatarUrlInput(
      profile?.avatarUrl?.startsWith('https://') ? profile.avatarUrl : '',
    );
    setAvatarFile(null);
    setActiveSheet('avatar');
  }

  async function handleRemoveAvatar() {
    setSaving(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/users/me/avatar',
        { method: 'DELETE', token: session.token },
      );
      setProfile(response.user);
      setAvatarUrlInput('');
      setAvatarFile(null);
      onUserUpdated(response.user);
      onNotify('Profile avatar removed');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not remove avatar',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateAvatar(e: React.FormEvent) {
    e.preventDefault();
    if (!avatarFile && !avatarUrlInput.trim()) return;
    setSaving(true);
    try {
      let updatedUser: PublicUserSummary;
      if (avatarFile) {
        const compressedImage = await compressAvatarImage(avatarFile);
        const response = await apiUpload<{ user: PublicUserSummary }>(
          '/api/users/me/avatar/upload',
          compressedImage,
          session.token,
        );
        updatedUser = response.user;
      } else {
        const avatarUrl = assertHttpsUrl(avatarUrlInput, 'image');
        await verifyRemoteImage(avatarUrl);
        const response = await apiRequest<{ user: PublicUserSummary }>(
          '/api/users/me/avatar',
          {
            method: 'POST',
            token: session.token,
            body: { avatarUrl, sizeBytes: 180_000 },
          },
        );
        updatedUser = response.user;
      }
      setProfile(updatedUser);
      onUserUpdated(updatedUser);
      setAvatarUrlInput('');
      setAvatarFile(null);
      setActiveSheet(null);
      onNotify('Avatar updated');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Invalid avatar URL',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadBgm(file?: File) {
    if (!file) return;
    if (!customBgmTitle.trim() || !customBgmArtist.trim()) {
      onNotify(
        'Enter a track title and artist before choosing an audio file',
        'error',
      );
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      onNotify('Choose an audio file 1.5 MB or smaller', 'error');
      return;
    }

    const supportedTypes: Record<string, string> = {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      webm: 'audio/webm',
    };
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = supportedTypes[extension] || file.type;
    const uploadFile =
      mimeType && mimeType !== file.type
        ? new File([file], file.name, { type: mimeType })
        : file;
    const localUrl = URL.createObjectURL(file);
    let durationSec: number;
    try {
      durationSec = await verifyRemoteAudio(localUrl);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not read audio file',
        'error',
      );
      return;
    } finally {
      URL.revokeObjectURL(localUrl);
    }

    setSaving(true);
    try {
      const response = await apiUpload<{
        user: PublicUserSummary;
        bgmPoolUsedBytes: number;
        bgmPoolLimitBytes: number;
      }>('/api/users/me/bgm/upload', uploadFile, session.token, {
        'X-BGM-Title': encodeURIComponent(customBgmTitle.trim()),
        'X-BGM-Artist': encodeURIComponent(customBgmArtist.trim()),
        'X-BGM-Duration': String(durationSec),
      });
      setProfile(response.user);
      setBgmPoolUsedBytes(response.bgmPoolUsedBytes);
      setBgmPoolLimitBytes(response.bgmPoolLimitBytes);
      onUserUpdated(response.user);
      onNotify(`Profile music set to "${customBgmTitle.trim()}"`);
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not upload profile music',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSelectBgmPreset(preset: BgmPreset) {
    try {
      const res = await apiRequest<{
        user: PublicUserSummary;
        bgmPoolUsedBytes: number;
      }>('/api/users/me/bgm', {
        method: 'POST',
        token: session.token,
        body: {
          presetId: preset.id,
          title: preset.title,
          artist: preset.artist,
          sizeBytes: preset.sizeBytes,
          durationSec: preset.durationSec,
        },
      });
      setProfile(res.user);
      setBgmPoolUsedBytes(res.bgmPoolUsedBytes);
      onUserUpdated(res.user);
      onNotify(`BGM set to "${preset.title}"`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not update BGM',
        'error',
      );
    }
  }

  async function handleCustomBgm(e: React.FormEvent) {
    e.preventDefault();
    if (
      !customBgmTitle.trim() ||
      !customBgmArtist.trim() ||
      !customBgmUrl.trim()
    ) {
      onNotify('Enter a track title, artist, and direct audio URL', 'error');
      return;
    }
    setSaving(true);
    try {
      const url = assertHttpsUrl(customBgmUrl, 'audio');
      const durationSec = await verifyRemoteAudio(url);
      const res = await apiRequest<{
        user: PublicUserSummary;
        bgmPoolUsedBytes: number;
      }>('/api/users/me/bgm', {
        method: 'POST',
        token: session.token,
        body: {
          title: customBgmTitle.trim(),
          artist: customBgmArtist.trim(),
          url,
          sizeBytes: 2_100_000,
          durationSec,
        },
      });
      setProfile(res.user);
      setBgmPoolUsedBytes(res.bgmPoolUsedBytes);
      onUserUpdated(res.user);
      setCustomBgmTitle('');
      setCustomBgmArtist('');
      setCustomBgmUrl('');
      onNotify('Custom R2 BGM track attached');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to attach BGM',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveBgm() {
    try {
      const res = await apiRequest<{
        user: PublicUserSummary;
        bgmPoolUsedBytes: number;
      }>('/api/users/me/bgm', { method: 'DELETE', token: session.token });
      stopBgmPlayback();
      setBgmPlaying(false);
      setProfile(res.user);
      setBgmPoolUsedBytes(res.bgmPoolUsedBytes);
      onUserUpdated(res.user);
      onNotify('Profile BGM removed');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not remove BGM',
        'error',
      );
    }
  }

  async function updatePreferences(
    nextPrefs: UserPreferences,
  ): Promise<boolean> {
    try {
      const res = await apiRequest<{
        user: PublicUserSummary;
        preferences: UserPreferences;
      }>('/api/users/me/profile', {
        method: 'PATCH',
        token: session.token,
        body: { preferences: nextPrefs },
      });
      onUserUpdated(res.user, res.preferences);
      if (res.user.id === profile?.id) setProfile(res.user);
      if (!nextPrefs.autoPlayProfileBgm) {
        stopBgmPlayback();
        setBgmPlaying(false);
      }
      return true;
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not update preference',
        'error',
      );
      return false;
    }
  }

  function openChatDisplaySettings() {
    setChatDisplayDraft(createChatDisplayDraft(currentPreferences));
    setActiveSheet('chat-display');
  }

  async function saveChatDisplaySettings() {
    setSaving(true);
    try {
      const saved = await updatePreferences({
        ...currentPreferences,
        ...chatDisplayDraft,
      });
      if (saved) {
        setActiveSheet(null);
        onNotify('Chat display preferences updated');
      }
    } finally {
      setSaving(false);
    }
  }

  function renderChatDisplayColorControl(
    key: ChatDisplayColorKey,
    label: string,
  ) {
    const color = chatDisplayDraft[key].toLowerCase();

    return (
      <div className="profile-chat-display-control">
        <div className="profile-chat-display-color-heading">
          <div
            className="profile-chat-display-category-tabs"
            role="tablist"
            aria-label={`${label} category`}
          >
            {(
              [
                ['solid', 'Solid'],
                ['neon', 'Neon'],
                ['gradient', 'Gradient'],
              ] as const
            ).map(([category, categoryLabel]) => (
              <button
                key={category}
                id={`chat-display-category-${category}`}
                type="button"
                role="tab"
                aria-selected={chatDisplayColorCategory === category}
                className={
                  chatDisplayColorCategory === category ? 'is-active' : ''
                }
                onClick={() => setChatDisplayColorCategory(category)}
              >
                {categoryLabel}
              </button>
            ))}
          </div>
        </div>
        <div
          className="profile-chat-color-grid"
          role="group"
          aria-label={`${label} ${chatDisplayColorCategory} colors`}
        >
          {CHAT_DISPLAY_COLOR_CATEGORIES[chatDisplayColorCategory].map(
            (swatch) => (
              <button
                key={swatch.value}
                type="button"
                className="profile-chat-color-swatch"
                style={{
                  background:
                    CHAT_TEXT_GRADIENTS[
                      swatch.value.startsWith('gradient:')
                        ? swatch.value.slice('gradient:'.length)
                        : ''
                    ] ??
                    CHAT_TEXT_NEON_COLORS[
                      swatch.value.startsWith('neon:')
                        ? swatch.value.slice('neon:'.length)
                        : ''
                    ] ??
                    swatch.value,
                }}
                aria-label={swatch.name}
                title={swatch.name}
                aria-pressed={color === swatch.value}
                onClick={() =>
                  setChatDisplayDraft((current) => ({
                    ...current,
                    [key]: swatch.value,
                  }))
                }
              />
            ),
          )}
        </div>
      </div>
    );
  }

  function renderChatDisplayFontControl(
    key: ChatDisplayFontKey,
    label: string,
    ariaLabel: string,
  ) {
    const selectedFont = chatDisplayDraft[key];
    const selectedLabel =
      CHAT_TEXT_FONT_OPTIONS.find(([font]) => font === selectedFont)?.[1] ??
      'App default';
    const listboxId = 'chat-display-font-options';

    return (
      <div className="profile-chat-display-font-control">
        <span className="profile-chat-display-control-title">{label}</span>
        <div
          className={`profile-chat-display-font-dropdown${chatDisplayFontOpen ? ' open' : ''}`}
          ref={chatDisplayFontRootRef}
        >
          <button
            ref={chatDisplayFontTriggerRef}
            type="button"
            className="profile-chat-display-font-select"
            aria-label={ariaLabel}
            aria-haspopup="listbox"
            aria-expanded={chatDisplayFontOpen}
            aria-controls={listboxId}
            onClick={() => {
              if (!chatDisplayFontOpen) setChatDisplayFontOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && !chatDisplayFontOpen) {
                event.preventDefault();
                setChatDisplayFontOpen(true);
              }
            }}
          >
            <span style={{ fontFamily: CHAT_TEXT_FONT_FAMILIES[selectedFont] }}>
              {selectedLabel}
            </span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </div>
        {chatDisplayFontOpen &&
          chatDisplayFontMenuPosition &&
          createPortal(
            <div
              ref={chatDisplayFontMenuRef}
              id={listboxId}
              className="profile-chat-display-font-options"
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: 'fixed',
                top: chatDisplayFontMenuPosition.top,
                left: chatDisplayFontMenuPosition.left,
                width: chatDisplayFontMenuPosition.width,
                maxHeight: chatDisplayFontMenuPosition.maxHeight,
                zIndex: 110,
              }}
            >
              {CHAT_TEXT_FONT_OPTIONS.map(([font, optionLabel]) => (
                <button
                  key={font}
                  type="button"
                  role="option"
                  aria-selected={selectedFont === font}
                  className={
                    selectedFont === font
                      ? 'profile-chat-display-font-option selected'
                      : 'profile-chat-display-font-option'
                  }
                  style={{ fontFamily: CHAT_TEXT_FONT_FAMILIES[font] }}
                  onClick={() => {
                    if (isChatTextFont(font)) {
                      setChatDisplayDraft((current) => ({
                        ...current,
                        [key]: font,
                      }));
                    }
                  }}
                >
                  {optionLabel}
                </button>
              ))}
            </div>,
            document.body,
          )}
      </div>
    );
  }

  async function togglePreference(key: BooleanPreferenceKey) {
    await updatePreferences({
      ...currentPreferences,
      [key]: !currentPreferences[key],
    });
  }

  async function updateProfilePrivacy(
    key: keyof typeof PROFILE_PRIVACY_DEFAULTS,
    value: boolean,
  ) {
    const current = {
      ...PROFILE_PRIVACY_DEFAULTS,
      ...profile?.profilePrivacy,
    };
    try {
      const response = await apiRequest<{
        user: PublicUserSummary;
        preferences: UserPreferences;
      }>('/api/users/me/profile', {
        method: 'PATCH',
        token: session.token,
        body: { profilePrivacy: { ...current, [key]: value } },
      });
      setProfile(response.user);
      onUserUpdated(response.user, response.preferences);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not update privacy',
        'error',
      );
    }
  }

  async function updateChildSafety(value: boolean) {
    try {
      const response = await apiRequest<{
        user: PublicUserSummary;
        preferences: UserPreferences;
      }>('/api/users/me/profile', {
        method: 'PATCH',
        token: session.token,
        body: { childSafety: { privateMessagesFromFriendsOnly: value } },
      });
      setChildSafetyEnabled(value);
      onUserUpdated(response.user, response.preferences);
      onNotify('Child safety settings updated');
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not update child safety settings',
        'error',
      );
    }
  }

  async function handleChangeEmail(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/auth/email',
        {
          method: 'PATCH',
          token: session.token,
          body: { email: emailDraft, currentPassword },
        },
      );
      setProfile(response.user);
      onUserUpdated(response.user);
      setActiveSheet(null);
      setCurrentPassword('');
      onNotify('Email address updated');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not update email',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/auth/password', {
        method: 'PATCH',
        token: session.token,
        body: { currentPassword, newPassword },
      });
      setActiveSheet(null);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Password changed. Please sign in again.');
      onSwitchAccount();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not change password',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/users/me/account',
        {
          method: 'DELETE',
          token: session.token,
          body: { currentPassword, confirmation: deleteConfirmation },
        },
      );
      setProfile(response.user);
      onUserUpdated(response.user);
      setActiveSheet(null);
      setCurrentPassword('');
      setDeleteConfirmation('');
      onNotify('Account deletion is scheduled for seven days from now.');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not delete account',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelAccountDeletion() {
    setSaving(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/users/me/account/cancel-deletion',
        { method: 'POST', token: session.token },
      );
      setProfile(response.user);
      onUserUpdated(response.user);
      onNotify("Thanks for staying! We're happy to have you chatting with us.");
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not cancel account deletion',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoutAll() {
    try {
      await apiRequest('/api/auth/logout-all', {
        method: 'POST',
        token: session.token,
      });
      onNotify('Signed out from all sessions');
      onSwitchAccount();
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not sign out everywhere',
        'error',
      );
    }
  }

  async function openIgnoreSheet() {
    setIgnoreSearch('');
    setActiveSheet('ignores');
    try {
      const [ignored, users] = await Promise.all([
        apiRequest<{ ignoredUsers: PublicUserSummary[] }>(
          '/api/users/me/ignores',
          {
            token: session.token,
          },
        ),
        apiRequest<{ users: PublicUserSummary[] }>('/api/users', {
          token: session.token,
        }),
      ]);
      setIgnoredUsers(ignored.ignoredUsers);
      setIgnoreCandidates(
        users.users.filter(
          (user) =>
            user.id !== session.user.id &&
            !['OWNER', 'ADMIN', 'MODERATOR', 'PATROL'].includes(user.role),
        ),
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not load ignored users',
        'error',
      );
    }
  }

  async function updateIgnore(userId: string, ignore: boolean) {
    try {
      await apiRequest(`/api/users/me/ignores/${userId}`, {
        method: ignore ? 'POST' : 'DELETE',
        token: session.token,
      });
      const user = ignoreCandidates.find((item) => item.id === userId);
      setIgnoredUsers((current) =>
        ignore
          ? user && !current.some((item) => item.id === userId)
            ? [...current, user]
            : current
          : current.filter((item) => item.id !== userId),
      );
      onNotify(ignore ? 'User added to ignores' : 'User removed from ignores');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not update ignore list',
        'error',
      );
    }
  }

  async function removeFriend(userId: string) {
    try {
      await apiRequest(`/api/users/friends/${userId}`, {
        method: 'DELETE',
        token: session.token,
      });
      setProfileFriends((current) =>
        current.filter((friend) => friend.id !== userId),
      );
      if (userId === targetUserId) setProfileFriendStatus('none');
      onNotify('Friend removed');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not remove friend',
        'error',
      );
    }
  }

  async function loadFriendsManagement() {
    setActiveSheet('friends');
    try {
      const response = await apiRequest<{
        friends: PublicUserSummary[];
        incomingRequests: PublicUserSummary[];
        outgoingRequests: PublicUserSummary[];
      }>('/api/users/friends', { token: session.token });
      setProfileFriends(response.friends);
      setIncomingFriendRequests(response.incomingRequests);
      setOutgoingFriendRequests(response.outgoingRequests);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not load friends',
        'error',
      );
    }
  }

  async function updateFriendRequest(userId: string, accept: boolean) {
    try {
      await apiRequest(
        accept
          ? `/api/users/friends/requests/${userId}/accept`
          : `/api/users/friends/requests/${userId}`,
        {
          method: accept ? 'POST' : 'DELETE',
          token: session.token,
        },
      );
      if (accept) {
        if (userId === targetUserId) setProfileFriendStatus('friends');
        setIncomingFriendRequests((current) =>
          current.filter((user) => user.id !== userId),
        );
        await loadFriendsManagement();
      } else {
        if (userId === targetUserId) setProfileFriendStatus('none');
        setIncomingFriendRequests((current) =>
          current.filter((user) => user.id !== userId),
        );
        setOutgoingFriendRequests((current) =>
          current.filter((user) => user.id !== userId),
        );
      }
      onNotify(accept ? 'Friend request accepted' : 'Friend request removed');
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not update friend request',
        'error',
      );
    }
  }

  async function handleProfileFriendAction() {
    if (
      !profile ||
      isOwn ||
      session.isGuest ||
      profile.role === 'GUEST' ||
      profileFriendStatus === 'loading' ||
      profileFriendStatus === 'friends'
    ) {
      return;
    }

    const action = profileFriendStatus;
    const userId = encodeURIComponent(profile.id);
    const endpoint =
      action === 'incoming'
        ? `/api/users/friends/requests/${userId}/accept`
        : `/api/users/friends/requests/${userId}`;
    const method = action === 'outgoing' ? 'DELETE' : 'POST';

    setProfileFriendActionBusy(true);
    try {
      await apiRequest(endpoint, { method, token: session.token });
      setProfileFriendStatus(
        action === 'incoming'
          ? 'friends'
          : action === 'outgoing'
            ? 'none'
            : 'outgoing',
      );
      onNotify(
        action === 'incoming'
          ? 'Friend request accepted'
          : action === 'outgoing'
            ? 'Friend request canceled'
            : 'Friend request sent',
      );
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not update friend request',
        'error',
      );
    } finally {
      setProfileFriendActionBusy(false);
    }
  }

  async function handleProfileLike() {
    if (
      !profile ||
      isOwn ||
      session.isGuest ||
      profile.role === 'GUEST' ||
      profileLikeBusy
    ) {
      return;
    }

    setProfileLikeBusy(true);
    try {
      const response = await apiRequest<{
        liked: boolean;
        profileLikesReceived: number;
      }>(`/api/users/${encodeURIComponent(profile.id)}/like`, {
        method: viewerHasLikedProfile ? 'DELETE' : 'POST',
        token: session.token,
      });
      setViewerHasLikedProfile(response.liked);
      setProfile((current) =>
        current
          ? {
              ...current,
              profileLikesReceived: response.profileLikesReceived,
            }
          : current,
      );
      onNotify(
        response.liked
          ? `You liked ${profile.username}'s profile`
          : `You removed your like from ${profile.username}'s profile`,
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not like this profile',
        'error',
      );
    } finally {
      setProfileLikeBusy(false);
    }
  }

  async function handleSetBackgroundTheme(
    theme: ProfileBackgroundTheme | null,
  ) {
    setSaving(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/users/me/background',
        {
          method: 'PATCH',
          token: session.token,
          body: { theme },
        },
      );
      setProfile(response.user);
      onUserUpdated(response.user);
      setActiveSheet(null);
      onNotify(
        theme
          ? `Profile background set to ${PROFILE_BACKGROUND_THEMES.find((item) => item.id === theme)?.name ?? theme}`
          : 'Default profile background restored',
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not remove background',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadProfileBackground(file?: File) {
    if (!file) return;
    if (!PROFILE_BACKGROUND_UPLOAD_TYPES.includes(file.type)) {
      onNotify(
        'Choose a JPEG, PNG, GIF, WebP, AVIF, MP4, or WebM file',
        'error',
      );
      return;
    }

    const isVideo = file.type.startsWith('video/');
    const maxBytes = isVideo
      ? PROFILE_BACKGROUND_VIDEO_MAX_BYTES
      : PROFILE_BACKGROUND_IMAGE_MAX_BYTES;
    if (file.size > maxBytes) {
      onNotify('Profile background files must be 2.5 MB or smaller', 'error');
      return;
    }

    setSaving(true);
    try {
      const response = await apiUpload<{ user: PublicUserSummary }>(
        '/api/users/me/background/upload',
        file,
        session.token,
      );
      setProfile(response.user);
      onUserUpdated(response.user);
      setActiveSheet(null);
      onNotify('Profile card background updated');
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : 'Could not upload profile card background',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  function getProfileKickDurationMinutes(): number | null {
    if (!kickChoice) return null;
    if (kickChoice !== 'custom') return Number(kickChoice);
    const amount = Number(kickCustomAmount);
    if (!Number.isInteger(amount) || amount < 1) return null;
    const multiplier =
      kickCustomUnit === 'days' ? 1_440 : kickCustomUnit === 'hours' ? 60 : 1;
    const minutes = amount * multiplier;
    return minutes <= 525_600 ? minutes : null;
  }

  function openModerationPanel() {
    setModerationAction(null);
    setModerationCategory('');
    setModerationNote('');
    setKickChoice('');
    setKickCustomAmount('');
    setKickCustomUnit('minutes');
    setModerationPanelOpen(true);
  }

  async function applyProfileModerationAction() {
    if (!profile || !moderationAction || !moderationCategory) return;
    const categoryLabel = PROFILE_WARNING_LABELS[moderationCategory];
    const note = moderationNote.trim();
    const reason = note ? `${categoryLabel}: ${note}` : categoryLabel;
    const kickDurationMinutes =
      moderationAction === 'kick' ? getProfileKickDurationMinutes() : null;
    if (moderationAction === 'kick' && kickDurationMinutes === null) return;

    const body =
      moderationAction === 'warn'
        ? { category: moderationCategory, note }
        : moderationAction === 'mute'
          ? { minutes: 30, reason }
          : moderationAction === 'restrict'
            ? { hours: 24, reason }
            : moderationAction === 'kick'
              ? { durationMinutes: kickDurationMinutes, reason }
              : { reason };

    setModerationBusy(true);
    try {
      const response = await apiRequest<{
        user?: PublicUserSummary;
        kickedUntil?: string;
      }>(
        `/api/moderation/users/${encodeURIComponent(profile.id)}/${moderationAction}`,
        {
          method: 'POST',
          token: session.token,
          body,
        },
      );
      const updatedProfile =
        response.user ??
        (moderationAction === 'kick' && response.kickedUntil
          ? { ...profile, kickedUntil: response.kickedUntil }
          : undefined);
      if (updatedProfile) {
        setProfile(updatedProfile);
      }
      onNotify(
        moderationAction === 'warn'
          ? `Warned ${profile.username} for ${categoryLabel}`
          : moderationAction === 'mute'
            ? `Muted ${profile.username} for 30 minutes`
            : moderationAction === 'restrict'
              ? `Restricted ${profile.username} for 24 hours`
              : moderationAction === 'kick'
                ? `Kicked ${profile.username} for ${formatProfileKickDuration(kickDurationMinutes!)}`
                : `Banned ${profile.username}`,
      );
      setModerationPanelOpen(false);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Moderation action failed',
        'error',
      );
    } finally {
      setModerationBusy(false);
    }
  }

  async function restoreProfileModerationAction(
    action: 'mute' | 'restrict' | 'kick' | 'ban',
  ) {
    if (!profile) return;
    setModerationBusy(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        `/api/moderation/users/${encodeURIComponent(profile.id)}/un${action}`,
        { method: 'POST', token: session.token },
      );
      setProfile(response.user);
      onNotify(
        action === 'ban'
          ? `Unbanned ${profile.username}`
          : `Restored ${action} access for ${profile.username}`,
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not restore action',
        'error',
      );
    } finally {
      setModerationBusy(false);
    }
  }

  async function handleSendGift() {
    if (
      !selectedGiftId ||
      !giftRecipientId ||
      giftRecipientId === session.user.id
    ) {
      return;
    }
    try {
      const response = await apiRequest<{
        gift: GiftRecord;
        sender: PublicUserSummary;
      }>('/api/gifts/send', {
        method: 'POST',
        token: session.token,
        body: { recipientId: giftRecipientId, giftId: selectedGiftId },
      });
      if (response.gift.recipientId === targetUserId) {
        setReceivedGifts((items) => [response.gift, ...items]);
      }
      onUserUpdated(response.sender);
      setSelectedGiftId('');
      const recipient =
        giftUsers.find((user) => user.id === giftRecipientId) ??
        (profile?.id === giftRecipientId ? profile : undefined);
      onNotify(
        `Sent ${response.gift.giftName} to ${recipient?.username ?? 'your selected recipient'}`,
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not send gift',
        'error',
      );
    }
  }

  if (isOwnGuest) {
    return (
      <div
        className="page-scroll"
        style={{ display: 'grid', placeItems: 'center' }}
      >
        <div
          className="card-elevated"
          style={{
            maxWidth: 420,
            textAlign: 'center',
            padding: 28,
            position: 'relative',
          }}
        >
          <button
            type="button"
            className="profile-card-icon-btn profile-guest-close"
            onClick={onCloseProfile}
            title="Close profile and return to Main Lounge"
            aria-label="Close profile and return to Main Lounge"
          >
            <X size={17} />
          </button>
          <Lock size={28} color="#a991ff" style={{ marginBottom: 12 }} />
          <h2 style={{ fontFamily: 'var(--font-display)', margin: '0 0 8px' }}>
            Guest Session Profile
          </h2>
          <p
            style={{
              fontSize: 13,
              color: 'var(--text-secondary)',
              margin: '0 0 18px',
            }}
          >
            You are browsing as <strong>{session.user.username}</strong>. Create
            an account to unlock custom profiles, avatars, achievements, and
            Ranked BGM.
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={onSwitchAccount}
          >
            <LogOut size={15} /> Switch account / Sign out
          </button>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div
        className="page-scroll"
        onClick={(event) => {
          if (isSheetBackdropClick(event)) {
            setActiveSheet(null);
            setGiftPickerOpen(false);
            setGoldShareOpen(false);
          }
        }}
      >
        <div className="page-container">
          <div className="card">Loading profile...</div>
        </div>
      </div>
    );
  }

  const accent = profile.accentColor || '#a991ff';
  const profileIsOnline = onlineUsers.some(
    (presence) => presence.userId === profile.id,
  );
  const countryOptions =
    country && !COUNTRY_OPTIONS.includes(country)
      ? [country, ...COUNTRY_OPTIONS]
      : COUNTRY_OPTIONS;
  const languageOptions =
    language && !LANGUAGE_OPTIONS.includes(language)
      ? [language, ...LANGUAGE_OPTIONS]
      : LANGUAGE_OPTIONS;
  const displayedAchievements = achievements.filter((a) =>
    achFilter === 'unlocked'
      ? profile.unlockedAchievements.includes(a.id)
      : true,
  );
  const selectedGiftRecipient =
    giftUsers.find((user) => user.id === giftRecipientId) ??
    (profile.id === giftRecipientId ? profile : undefined);
  const matchingGiftRecipients = giftUsers.filter((user) => {
    const query = giftRecipientSearch.trim().toLowerCase();
    return (
      user.id !== session.user.id &&
      (!query || user.username.toLowerCase().includes(query))
    );
  });
  const selectedGoldRecipient =
    giftUsers.find((user) => user.id === goldRecipientId) ??
    (profile.id === goldRecipientId ? profile : undefined);
  const matchingGoldRecipients = giftUsers.filter((user) => {
    const query = goldRecipientSearch.trim().toLowerCase();
    return (
      user.id !== session.user.id &&
      user.status !== 'banned' &&
      user.role !== 'GUEST' &&
      (!query || user.username.toLowerCase().includes(query))
    );
  });
  const goldTransferAmountValue = Number(goldTransferAmount);
  const canTransferGold =
    Boolean(selectedGoldRecipient) &&
    Number.isSafeInteger(goldTransferAmountValue) &&
    goldTransferAmountValue >= 1000 &&
    goldTransferAmountValue <= session.user.gold &&
    !goldShareBusy;
  const selectedGiftTierDetails =
    GIFT_TIERS.find((group) => group.tier === selectedGiftTier) ??
    GIFT_TIERS[0];
  const selectedTierGifts = giftCatalog.filter(
    (item) => item.tier === selectedGiftTier,
  );
  const profilePrivacy = {
    ...PROFILE_PRIVACY_DEFAULTS,
    ...profile.profilePrivacy,
  };
  const relationshipLabels: Record<string, string> = {
    SINGLE: 'Single',
    IN_A_RELATIONSHIP: 'In a relationship',
    ENGAGED: 'Engaged',
    MARRIED: 'Married',
    ITS_COMPLICATED: "It's complicated",
    PREFER_NOT_TO_SAY: 'Prefer not to say',
  };
  const memberSince = new Date(profile.createdAt);
  const lastActive = new Date(profile.lastActiveAt);
  const infoRows = [
    [
      'Age',
      isOwn || profilePrivacy.showAge
        ? profile.ageRange || 'Not specified'
        : 'Private',
    ],
    [
      'Gender',
      isOwn || profilePrivacy.showGender
        ? profile.gender?.toLowerCase().replaceAll('_', ' ') || 'Not specified'
        : 'Private',
    ],
    [
      'Relationship',
      relationshipLabels[profile.relationship ?? ''] ?? 'Not specified',
    ],
    [
      'Country',
      isOwn || profilePrivacy.showLocation
        ? profile.country || 'Not specified'
        : 'Private',
    ],
    [
      'Language',
      isOwn || profilePrivacy.showLocation
        ? profile.language || 'Not specified'
        : 'Private',
    ],
    [
      'Member since',
      Number.isNaN(memberSince.getTime())
        ? 'Unknown'
        : memberSince.toLocaleDateString(),
    ],
    ['Current room', profile.currentRoom || 'Offline'],
    [
      'Last seen',
      Number.isNaN(lastActive.getTime())
        ? 'Unknown'
        : lastActive.toLocaleString(),
    ],
  ];

  return (
    <div className="page-scroll profile-page-scroll">
      <div className="page-container profile-page-container">
        <div className={`profile-hero-layout ${showSettings ? 'editing' : ''}`}>
          <section
            ref={heroCardRef}
            className={`profile-hero-card profile-theme-${profile.profileBackgroundTheme ?? 'default'}${profile.profileBackgroundUrl ? ' profile-hero-card--media-background' : ''}`}
          >
            {profile.profileBackgroundUrl &&
              (profile.profileBackgroundType === 'video' ? (
                <video
                  className="profile-background-media"
                  src={resolveAssetUrl(profile.profileBackgroundUrl)}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                />
              ) : (
                <img
                  className="profile-background-media"
                  src={resolveAssetUrl(profile.profileBackgroundUrl)}
                  alt=""
                  aria-hidden="true"
                />
              ))}
            <div
              className={`profile-background-overlay profile-background-theme-${profile.profileBackgroundTheme ?? 'default'}${profile.profileBackgroundUrl ? ' profile-background-overlay--uploaded' : ''}`}
              aria-hidden="true"
            />
            <button
              type="button"
              className={`profile-like-chip${viewerHasLikedProfile ? ' is-liked' : ''}`}
              onClick={() => void handleProfileLike()}
              disabled={
                isOwn ||
                session.isGuest ||
                profile.role === 'GUEST' ||
                profileLikeBusy
              }
              aria-label={
                isOwn
                  ? 'You cannot like your own profile'
                  : viewerHasLikedProfile
                    ? `Remove your like from ${profile.username}'s profile`
                    : `Like ${profile.username}'s profile`
              }
              title={
                isOwn
                  ? 'You cannot like your own profile'
                  : session.isGuest
                    ? 'Sign in to like profiles'
                    : profile.role === 'GUEST'
                      ? 'Guest profiles cannot be liked'
                      : viewerHasLikedProfile
                        ? 'Remove your like'
                        : 'Like this profile'
              }
              aria-pressed={viewerHasLikedProfile}
            >
              <Heart
                size={16}
                fill={viewerHasLikedProfile ? 'currentColor' : 'none'}
              />
              <span className="profile-like-count">
                {profile.profileLikesReceived.toLocaleString()}
              </span>
            </button>
            <div className="profile-cover">
              <div className="profile-cover-grid" />
            </div>

            <div className="profile-card-actions">
              <div className="profile-card-primary-actions">
                {isOwn && !session.isGuest && (
                  <button
                    type="button"
                    className="profile-card-icon-btn profile-chat-display-trigger"
                    onClick={openChatDisplaySettings}
                    title="Chat display preferences"
                    aria-label="Chat display preferences"
                  >
                    <span
                      className="profile-chat-display-icon-t"
                      aria-hidden="true"
                    >
                      T
                    </span>
                  </button>
                )}
                {!session.isGuest && (
                  <button
                    type="button"
                    className="profile-card-icon-btn"
                    onClick={openGoldShare}
                    title={
                      isOwn
                        ? 'Gold wallet and sharing'
                        : `Share Gold with ${profile.username}`
                    }
                    aria-label={
                      isOwn
                        ? 'Gold wallet and sharing'
                        : `Share Gold with ${profile.username}`
                    }
                  >
                    <Coins size={17} />
                    <span className="profile-action-label">
                      {isOwn ? 'Gold' : 'Share Gold'}
                    </span>
                  </button>
                )}
                {!session.isGuest && (
                  <button
                    type="button"
                    className="profile-card-icon-btn"
                    onClick={() => openGiftPicker(isOwn ? '' : profile.id)}
                    title="Send a gift"
                    aria-label="Send a gift"
                  >
                    <Gift size={17} />
                    <span className="profile-action-label">Gift</span>
                  </button>
                )}
                {!isOwn &&
                  !session.isGuest &&
                  profile.role !== 'GUEST' &&
                  profileFriendStatus !== 'loading' && (
                    <button
                      type="button"
                      className="profile-card-icon-btn"
                      onClick={() => void handleProfileFriendAction()}
                      disabled={
                        profileFriendActionBusy ||
                        profileFriendStatus === 'friends'
                      }
                      title={
                        profileFriendStatus === 'incoming'
                          ? `Accept friend request from ${profile.username}`
                          : profileFriendStatus === 'outgoing'
                            ? `Cancel friend request to ${profile.username}`
                            : profileFriendStatus === 'friends'
                              ? `Already friends with ${profile.username}`
                              : `Send friend request to ${profile.username}`
                      }
                      aria-label={
                        profileFriendStatus === 'incoming'
                          ? `Accept friend request from ${profile.username}`
                          : profileFriendStatus === 'outgoing'
                            ? `Cancel friend request to ${profile.username}`
                            : profileFriendStatus === 'friends'
                              ? `Already friends with ${profile.username}`
                              : `Send friend request to ${profile.username}`
                      }
                    >
                      {profileFriendStatus === 'incoming' ? (
                        <Check size={17} />
                      ) : profileFriendStatus === 'outgoing' ? (
                        <UserMinus size={17} />
                      ) : profileFriendStatus === 'friends' ? (
                        <Heart size={17} />
                      ) : (
                        <UserPlus size={17} />
                      )}
                      <span className="profile-action-label">
                        {profileFriendStatus === 'incoming'
                          ? 'Accept'
                          : profileFriendStatus === 'outgoing'
                            ? 'Pending'
                            : profileFriendStatus === 'friends'
                              ? 'Friends'
                              : 'Add friend'}
                      </span>
                    </button>
                  )}
                <button
                  type="button"
                  className="profile-card-icon-btn profile-card-close"
                  onClick={onCloseProfile}
                  title="Close profile and return to Main Lounge"
                  aria-label="Close profile and return to Main Lounge"
                >
                  <X size={17} />
                  <span className="profile-action-label">Close</span>
                </button>
              </div>
              <div className="profile-card-secondary-actions">
                {!isOwn && !session.isGuest && (
                  <button
                    type="button"
                    className="profile-card-icon-btn profile-message-chip"
                    onClick={() => onOpenPm(profile.id)}
                    aria-label={`Send a message to ${profile.username}`}
                    title={`Send a message to ${profile.username}`}
                  >
                    <MessageSquare size={17} />
                  </button>
                )}
                {isOwn && (
                  <button
                    type="button"
                    className="profile-card-icon-btn profile-card-logout"
                    onClick={onSwitchAccount}
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut size={16} />
                    <span className="profile-action-label">Sign out</span>
                  </button>
                )}
                {isOwn && (
                  <button
                    type="button"
                    className="profile-card-icon-btn"
                    onClick={() => setShowSettings((value) => !value)}
                    title={showSettings ? 'Return to profile' : 'Edit profile'}
                    aria-label={
                      showSettings ? 'Return to profile' : 'Edit profile'
                    }
                  >
                    {showSettings ? <Eye size={17} /> : <Edit3 size={17} />}
                    <span className="profile-action-label">
                      {showSettings ? 'Done' : 'Edit profile'}
                    </span>
                  </button>
                )}
                {isOwn && !session.isGuest && (
                  <div className="sound-settings-anchor">
                    <button
                      type="button"
                      className="profile-card-icon-btn"
                      ref={soundButtonRef}
                      onClick={() => setSoundSettingsOpen((open) => !open)}
                      title="Sound preferences"
                      aria-label="Sound preferences"
                      aria-expanded={soundSettingsOpen}
                    >
                      {currentPreferences.chatSounds ||
                      currentPreferences.privateSounds ||
                      currentPreferences.notificationSounds ||
                      currentPreferences.usernameSounds ||
                      currentPreferences.callSounds ||
                      currentPreferences.mainLoungeReplySounds ? (
                        <Volume2 size={17} />
                      ) : (
                        <VolumeX size={17} />
                      )}
                      <span className="profile-action-label">Sound</span>
                    </button>
                  </div>
                )}
                {!showSettings && canOpenModerationPanel && (
                  <button
                    type="button"
                    className={`profile-card-icon-btn profile-moderation-card-icon${profile.status === 'banned' || profileIsMuted || profileIsRestricted || profileIsKicked ? ' has-active-action' : ''}`}
                    onClick={openModerationPanel}
                    aria-label={`Open staff actions for ${profile.username}${profile.status === 'banned' ? ', banned' : profileIsMuted || profileIsRestricted || profileIsKicked ? ', active moderation action' : ''}`}
                    title={
                      profile.status === 'banned'
                        ? `Banned: manage ${profile.username}`
                        : `Moderate ${profile.username}`
                    }
                  >
                    <Shield size={16} />
                    <span className="profile-action-label">Staff</span>
                  </button>
                )}
              </div>
            </div>

            {isOwn &&
              !session.isGuest &&
              soundSettingsOpen &&
              createPortal(
                <div
                  ref={soundPopoverRef}
                  className="sound-settings-popover"
                  role="dialog"
                  aria-label="Sound preferences"
                  style={{
                    top: soundPopoverPosition?.top ?? 0,
                    left: soundPopoverPosition?.left ?? 0,
                    width: soundPopoverPosition?.width ?? 250,
                    visibility: soundPopoverPosition ? 'visible' : 'hidden',
                  }}
                >
                  <div className="sound-settings-header">
                    <strong>Sound preferences</strong>
                    <button
                      type="button"
                      className="sound-settings-close"
                      onClick={() => setSoundSettingsOpen(false)}
                      aria-label="Close sound preferences"
                      title="Close sound preferences"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  {(
                    [
                      ['chatSounds', 'Chat sounds', playChatChime],
                      ['privateSounds', 'Private sounds', playPmChime],
                      [
                        'notificationSounds',
                        'Notification sounds',
                        playNotificationChime,
                      ],
                      [
                        'usernameSounds',
                        'Username sounds (tagging)',
                        playMentionChime,
                      ],
                      ['callSounds', 'Call sounds', playCallChime],
                      [
                        'mainLoungeReplySounds',
                        'Main Lounge replies',
                        playLoungeReplyChime,
                      ],
                    ] as Array<[BooleanPreferenceKey, string, () => void]>
                  ).map(([key, title, playPreview]) => (
                    <div className="sound-settings-row" key={key}>
                      <span>{title}</span>
                      <div className="sound-settings-controls">
                        <button
                          type="button"
                          className="sound-settings-preview"
                          onClick={playPreview}
                          aria-label={`Preview ${title.toLowerCase()}`}
                          title={`Preview ${title.toLowerCase()}`}
                        >
                          <Play size={13} aria-hidden="true" />
                        </button>
                        <input
                          className="theme-checkbox"
                          type="checkbox"
                          checked={currentPreferences[key] ?? true}
                          onChange={() => void togglePreference(key)}
                          aria-label={`Enable ${title.toLowerCase()}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>,
                document.body,
              )}

            <div className="profile-hero-body">
              <div className="profile-avatar-stage">
                {bgmPlaying && (
                  <LottieLight
                    className="profile-avatar-music-animation"
                    src={profileMusicAnimation}
                    loop
                    autoplay
                    aria-hidden="true"
                  />
                )}
                <div className="profile-avatar-ring">
                  <button
                    ref={avatarViewerTriggerRef}
                    type="button"
                    className="profile-avatar-open-button"
                    onClick={() => {
                      setAvatarViewerImageFailed(false);
                      setAvatarViewerOpen(true);
                    }}
                    aria-label={`View ${profile.username}'s profile photo`}
                    title="View profile photo"
                  >
                    <UserAvatar
                      src={profile.avatarUrl}
                      name={profile.username}
                      size={68}
                      accentColor={accent}
                    />
                  </button>
                </div>
                <span
                  className={`profile-presence-indicator ${profileIsOnline ? 'online' : 'offline'}`}
                  role="img"
                  aria-label={`${profile.username} is ${profileIsOnline ? 'online' : 'offline'}`}
                  title={profileIsOnline ? 'Online' : 'Offline'}
                />
                {showSettings && (
                  <div
                    className="profile-media-control-pill profile-avatar-control-pill"
                    aria-label="Profile photo controls"
                  >
                    <button
                      type="button"
                      className="profile-media-edit-button"
                      onClick={openAvatarSheet}
                      aria-label="Edit profile photo"
                      title="Edit profile photo"
                    >
                      <Camera size={14} />
                    </button>
                    <button
                      type="button"
                      className="profile-media-delete-button"
                      onClick={() => void handleRemoveAvatar()}
                      aria-label="Remove profile photo"
                      title="Remove profile photo"
                      disabled={saving || !profile.avatarUrl}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                )}
              </div>

              <div className="profile-identity-copy">
                <div className="profile-name-line">
                  <UserRankBadge
                    role={profile.role}
                    size={32}
                    className="profile-name-rank-badge"
                  />
                  <h2>{profile.username}</h2>
                </div>
                <div className="profile-identity-details">
                  {profile.tagline || 'No mood or tagline set'}
                </div>
              </div>

              <div className="profile-music-level-row">
                {(profile.bgm || canBgm) && (
                  <div
                    className={`profile-music-actions ${profile.bgm ? '' : 'profile-music-add-actions'}`}
                  >
                    {profile.bgm ? (
                      <button
                        type="button"
                        className={`profile-music-control ${bgmPlaying ? 'playing' : ''}`}
                        onClick={toggleBgmPlay}
                        aria-label={
                          bgmPlaying
                            ? 'Pause profile music'
                            : 'Play profile music'
                        }
                        title={
                          bgmPlaying
                            ? 'Pause profile music'
                            : 'Play profile music'
                        }
                      >
                        {bgmPlaying ? <Pause size={13} /> : <Play size={13} />}
                      </button>
                    ) : !showSettings ? (
                      <button
                        type="button"
                        className="profile-music-control profile-music-add"
                        onClick={() => setActiveSheet('bgm')}
                        aria-label="Add profile music"
                        title="Add profile music"
                      >
                        <Music size={16} />
                      </button>
                    ) : null}
                    {showSettings && canBgm && (
                      <div
                        className="profile-media-control-pill profile-music-control-pill"
                        aria-label="Profile music controls"
                      >
                        <button
                          type="button"
                          className="profile-media-edit-button"
                          onClick={() => setActiveSheet('bgm')}
                          aria-label="Edit profile music"
                          title="Edit profile music"
                        >
                          <Music size={13} />
                        </button>
                        <button
                          type="button"
                          className="profile-media-delete-button"
                          onClick={() => void handleRemoveBgm()}
                          aria-label="Remove profile music"
                          title="Remove profile music"
                          disabled={saving || !profile.bgm}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="profile-xp-block">
                  {(() => {
                    const xp =
                      profile.experiencePoints ?? profile.validMessages;
                    const { level, xpProgress, xpRequired } =
                      getLevelProgress(xp);
                    return (
                      <>
                        <div className="profile-level-label">
                          <strong>
                            {level === 0
                              ? 'Newbie · Level 0'
                              : `Level ${level}`}
                          </strong>
                          <span>
                            {xpProgress}/{xpRequired} XP
                          </span>
                        </div>
                        <div
                          className="profile-xp-track"
                          role="progressbar"
                          aria-label={`Level ${level} experience`}
                          aria-valuemin={0}
                          aria-valuemax={xpRequired}
                          aria-valuenow={xpProgress}
                        >
                          <span
                            style={{
                              width: `${Math.min(100, (xpProgress / xpRequired) * 100)}%`,
                            }}
                          />
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
            {showSettings && (
              <div
                className="profile-media-control-pill profile-background-control-pill"
                role="group"
                aria-label="Profile card background controls"
              >
                <button
                  type="button"
                  className="profile-media-edit-button"
                  onClick={() => setActiveSheet('background')}
                  aria-label="Change profile card background"
                  title="Change profile card background"
                >
                  <ImagePlus size={14} />
                </button>
                <button
                  type="button"
                  className="profile-media-delete-button"
                  onClick={() => void handleSetBackgroundTheme(null)}
                  disabled={
                    saving ||
                    (!profile.profileBackgroundUrl &&
                      !profile.profileBackgroundTheme)
                  }
                  aria-label="Remove profile card background"
                  title="Remove profile card background"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </section>
        </div>

        {avatarViewerOpen &&
          createPortal(
            <div
              className="chat-image-viewer-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setAvatarViewerOpen(false);
                }
              }}
            >
              <section
                className="chat-image-viewer profile-avatar-viewer"
                role="dialog"
                aria-modal="true"
                aria-label={`${profile.username}'s profile photo`}
              >
                <button
                  ref={avatarViewerCloseButtonRef}
                  type="button"
                  className="chat-image-viewer-close"
                  onClick={() => setAvatarViewerOpen(false)}
                  aria-label="Close profile photo"
                >
                  <X size={20} />
                </button>
                {profile.avatarUrl && !avatarViewerImageFailed ? (
                  <img
                    className="profile-avatar-viewer-photo"
                    src={resolveAssetUrl(profile.avatarUrl)}
                    alt={`${profile.username}'s profile photo`}
                    onError={() => setAvatarViewerImageFailed(true)}
                  />
                ) : (
                  <div
                    className="profile-avatar-viewer-fallback"
                    role="img"
                    aria-label={`${profile.username}'s profile photo`}
                  >
                    {profile.username.trim().slice(0, 2).toUpperCase()}
                  </div>
                )}
              </section>
            </div>,
            document.body,
          )}

        {showSettings ? (
          <section className="card profile-settings-panel">
            <header className="profile-section-heading">
              <div>
                <h3>Account settings</h3>
                <p>Manage your account, profile, and privacy.</p>
              </div>
            </header>

            <nav
              className="profile-settings-tabs"
              aria-label="Settings sections"
            >
              <button
                type="button"
                className={settingsSection === 'account' ? 'active' : ''}
                onClick={() => setSettingsSection('account')}
              >
                Account
              </button>
              <button
                type="button"
                className={settingsSection === 'more' ? 'active' : ''}
                onClick={() => setSettingsSection('more')}
              >
                More
              </button>
            </nav>

            {settingsSection === 'account' ? (
              <div className="account-settings-list">
                <button onClick={() => openBioSheet('identity')}>
                  <UserRound size={17} /> <span>Edit info</span>
                </button>
                <button onClick={() => openBioSheet('relationship')}>
                  <Heart size={17} /> <span>Edit relationship</span>
                </button>
                <button onClick={() => openBioSheet('about')}>
                  <Info size={17} /> <span>Edit about me</span>
                </button>
                <button onClick={() => openBioSheet('mood')}>
                  <Sparkles size={17} /> <span>Edit mood</span>
                </button>
                <button
                  onClick={() => {
                    setCurrentPassword('');
                    setEmailDraft(profile.email ?? '');
                    setActiveSheet('email');
                  }}
                >
                  <Mail size={17} /> <span>Edit email</span>
                </button>
                <button
                  onClick={() => {
                    setCurrentPassword('');
                    setNewPassword('');
                    setActiveSheet('password');
                  }}
                >
                  <Lock size={17} /> <span>Change password</span>
                </button>
              </div>
            ) : (
              <div className="account-settings-list">
                <button onClick={() => openGiftPicker()}>
                  <Gift size={17} /> <span>Gifts</span>
                </button>
                <button onClick={() => void loadFriendsManagement()}>
                  <Users size={17} /> <span>Manage friends</span>
                </button>
                <button onClick={() => void openIgnoreSheet()}>
                  <Ban size={17} /> <span>Manage ignores</span>
                </button>
                <button onClick={() => setActiveSheet('prefs')}>
                  <Settings size={17} /> <span>Preferences</span>
                </button>
                <button onClick={() => setActiveSheet('privacy')}>
                  <Eye size={17} /> <span>Privacy settings</span>
                </button>
                <button onClick={() => openBioSheet('location')}>
                  <Globe2 size={17} /> <span>Language / Location</span>
                </button>
                <button onClick={() => setActiveSheet('child-safety')}>
                  <Shield size={17} /> <span>Child safety</span>
                </button>
                <button onClick={() => setActiveSheet('logout')}>
                  <LogOut size={17} /> <span>Logout options</span>
                </button>
                {profile.deletionScheduledAt && (
                  <p className="profile-settings-help">
                    Account deletion in{' '}
                    {formatDeletionCountdown(
                      profile.deletionScheduledAt,
                      deletionCountdownNow,
                    )}
                    .
                  </p>
                )}
                <button
                  className={profile.deletionScheduledAt ? '' : 'danger'}
                  disabled={saving}
                  onClick={() => {
                    if (profile.deletionScheduledAt) {
                      void handleCancelAccountDeletion();
                      return;
                    }
                    setCurrentPassword('');
                    setDeleteConfirmation('');
                    setActiveSheet('delete');
                  }}
                >
                  {profile.deletionScheduledAt ? (
                    <UserCheck size={17} />
                  ) : (
                    <Trash2 size={17} />
                  )}
                  <span>
                    {profile.deletionScheduledAt
                      ? 'Cancel account deletion'
                      : 'Delete account'}
                  </span>
                </button>
              </div>
            )}
          </section>
        ) : (
          <>
            <nav
              className="profile-tabs"
              role="tablist"
              aria-label="Profile sections"
            >
              {(
                [
                  ['info', <UserRound size={15} />, 'Info'],
                  ['about', <Info size={15} />, 'About'],
                  ['friends', <Users size={15} />, 'Friends'],
                  ['gifts', <Gift size={15} />, 'Gifts'],
                ] as const
              ).map(([key, icon, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === key}
                  className={`profile-tab ${activeTab === key ? 'active' : ''}`}
                  onClick={() => setActiveTab(key)}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </nav>

            {activeTab === 'about' && (
              <section className="card profile-tab-panel">
                <div className="profile-section-heading">
                  <h3>{isOwn ? 'About me' : `About ${profile.username}`}</h3>
                </div>
                <p className="profile-about-bio">
                  {profile.bio.trim() || 'No about me added yet.'}
                </p>
              </section>
            )}

            {activeTab === 'friends' && (
              <section className="card profile-tab-panel">
                <div className="profile-section-heading">
                  <h3>
                    Friends <span>{profileFriends.length}</span>
                  </h3>
                </div>
                {giftError && (
                  <p className="profile-inline-error">{giftError}</p>
                )}
                {profileFriendsHidden ? (
                  <p className="profile-empty-state">
                    This user has chosen to hide their friends list.
                  </p>
                ) : (
                  <div className="profile-friends-grid">
                    {profileFriends.map((friend) => (
                      <div className="profile-friend-card" key={friend.id}>
                        <button
                          type="button"
                          className="profile-friend-avatar-link"
                          aria-label={`Open ${friend.username}'s profile`}
                          onClick={() => onOpenProfile(friend.id)}
                        >
                          <UserAvatar
                            src={friend.avatarUrl}
                            name={friend.username}
                            size={38}
                            accentColor={friend.accentColor}
                            role={friend.role}
                            gender={friend.gender}
                          />
                        </button>
                        <strong>{friend.username}</strong>
                      </div>
                    ))}
                    {profileFriends.length === 0 && !giftError && (
                      <p className="profile-empty-state">
                        No friends to show yet.
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'gifts' && (
              <section className="card profile-tab-panel">
                <div className="profile-section-heading">
                  <div>
                    <h3>Gifts received</h3>
                    <p>Gifts received by {isOwn ? 'you' : profile.username}.</p>
                  </div>
                  {!session.isGuest && (
                    <span className="profile-gold-balance">
                      <Coins size={15} /> {session.user.gold.toLocaleString()}{' '}
                      gold
                    </span>
                  )}
                </div>
                {giftError && (
                  <p className="profile-inline-error">{giftError}</p>
                )}
                {giftHistoryHidden ? (
                  <p className="profile-empty-state">
                    This user has chosen to hide received gifts.
                  </p>
                ) : receivedGifts.length > 0 ? (
                  <div className="profile-gift-summary-grid">
                    {summarizeReceivedGifts(receivedGifts, giftCatalog).map(
                      (gift) => (
                        <div
                          className="profile-gift-summary-item"
                          key={gift.giftId}
                          role="img"
                          aria-label={`Gift received ${gift.count} ${gift.count === 1 ? 'time' : 'times'}`}
                        >
                          <span
                            className="profile-gift-summary-art"
                            aria-hidden="true"
                          >
                            {gift.emoji}
                          </span>
                          <span
                            className="profile-gift-summary-count"
                            aria-hidden="true"
                          >
                            {gift.count}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                ) : (
                  <p className="profile-empty-state">No gifts received yet.</p>
                )}
                {!isOwn && !session.isGuest && (
                  <button
                    type="button"
                    className="btn-primary profile-send-gift-btn"
                    onClick={() => openGiftPicker(profile.id)}
                  >
                    <Gift size={15} /> Send a gift to {profile.username}
                  </button>
                )}
              </section>
            )}

            {activeTab === 'info' && (
              <div className="profile-overview-grid">
                <div className="profile-overview-main">
                  <section className="card profile-info-card">
                    <div className="profile-section-heading">
                      <h3>Information</h3>
                    </div>
                    <dl className="profile-info-rows">
                      {infoRows.map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                </div>

                <aside className="profile-overview-aside">
                  <section className="card profile-overview-stats">
                    <div className="profile-section-heading">
                      <div>
                        <h3>Highlights</h3>
                        <p>Community activity at a glance.</p>
                      </div>
                    </div>
                    <div
                      className="bento-stats-grid"
                      role="group"
                      aria-label="Profile statistics"
                    >
                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(169 145 255 / 14%)' }}
                        >
                          <Trophy size={17} color="#a991ff" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            #{overallRank ?? '—'}
                          </div>
                          <div className="bento-stat-label">Overall Rank</div>
                        </div>
                      </div>

                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(245 158 11 / 14%)' }}
                        >
                          <Flame size={17} color="#f59e0b" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            {profile.streakDays}d
                          </div>
                          <div className="bento-stat-label">Active Streak</div>
                        </div>
                      </div>

                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(248 113 133 / 14%)' }}
                        >
                          <Heart size={17} color="#f87185" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            {profile.likesReceived.toLocaleString()}
                          </div>
                          <div className="bento-stat-label">
                            Main Lounge Likes
                          </div>
                        </div>
                      </div>

                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(248 113 133 / 14%)' }}
                        >
                          <Heart size={17} color="#f87185" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            {profile.profileLikesReceived.toLocaleString()}
                          </div>
                          <div className="bento-stat-label">Profile Likes</div>
                        </div>
                      </div>

                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(245 185 71 / 14%)' }}
                        >
                          <Coins size={17} color="#f5b947" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            {profile.gold.toLocaleString()}
                          </div>
                          <div className="bento-stat-label">Gold Balance</div>
                        </div>
                      </div>

                      <div className="bento-stat-tile">
                        <div
                          className="bento-stat-icon"
                          style={{ background: 'rgb(90 211 156 / 14%)' }}
                        >
                          <MessageCircle size={17} color="#5ad39c" />
                        </div>
                        <div>
                          <div className="bento-stat-val">
                            {profile.validMessages.toLocaleString()}
                          </div>
                          <div className="bento-stat-label">Messages</div>
                        </div>
                      </div>
                    </div>
                  </section>
                </aside>

                <div className="profile-overview-achievements">
                  <div className="profile-achievements-layout">
                    <section
                      className="card"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <h3
                          style={{
                            margin: 0,
                            fontFamily: 'var(--font-display)',
                            fontSize: 15,
                          }}
                        >
                          <Award
                            size={15}
                            color="#f5b947"
                            style={{ verticalAlign: 'middle', marginRight: 6 }}
                          />
                          Achievements ({profile.unlockedAchievements.length}/
                          {achievements.length})
                        </h3>
                        <div
                          className="segmented-tabs"
                          style={{
                            width: 'auto',
                            gridTemplateColumns: '1fr 1fr',
                          }}
                        >
                          <button
                            type="button"
                            className={`segmented-tab ${achFilter === 'unlocked' ? 'active' : ''}`}
                            style={{
                              minHeight: 26,
                              fontSize: 11,
                              padding: '0 9px',
                            }}
                            onClick={() => setAchFilter('unlocked')}
                          >
                            Unlocked
                          </button>
                          <button
                            type="button"
                            className={`segmented-tab ${achFilter === 'all' ? 'active' : ''}`}
                            style={{
                              minHeight: 26,
                              fontSize: 11,
                              padding: '0 9px',
                            }}
                            onClick={() => setAchFilter('all')}
                          >
                            All
                          </button>
                        </div>
                      </div>

                      <div className="achievement-grid">
                        {displayedAchievements.map((ach) => {
                          const unlocked =
                            profile.unlockedAchievements.includes(ach.id);
                          return (
                            <div
                              key={ach.id}
                              className={`achievement-tile ${unlocked ? 'unlocked' : ''}`}
                            >
                              <div
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: 9,
                                  background: unlocked
                                    ? 'rgb(90 211 156 / 16%)'
                                    : 'var(--bg-surface)',
                                  display: 'grid',
                                  placeItems: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {unlocked ? (
                                  <Check size={15} color="#5ad39c" />
                                ) : (
                                  <Award size={15} color="#7c7a91" />
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div
                                  style={{ fontSize: 12.5, fontWeight: 700 }}
                                >
                                  {ach.title}
                                </div>
                                <div
                                  style={{
                                    fontSize: 11,
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {ach.description}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        {displayedAchievements.length === 0 && (
                          <div
                            style={{
                              fontSize: 12.5,
                              color: 'var(--text-muted)',
                            }}
                          >
                            No achievements unlocked yet.
                          </div>
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* =========================================================
          FULL-SCREEN LAYERED POPUP SHEETS FOR EDITING
         ========================================================= */}

      {moderationPanelOpen && profile && (
        <div
          className="sheet-backdrop report-modal-backdrop profile-moderation-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-moderation-title"
        >
          <section className="sheet-panel report-modal-panel profile-moderation-panel">
            <header className="sheet-header">
              <div className="profile-moderation-heading">
                <UserAvatar
                  src={profile.avatarUrl}
                  name={profile.username}
                  size={36}
                  accentColor={profile.accentColor}
                  role={profile.role}
                  gender={profile.gender}
                />
                <div>
                  <h3 id="profile-moderation-title">
                    Moderate {profile.username}
                  </h3>
                  <p>Actions are limited by your staff permissions.</p>
                </div>
              </div>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setModerationPanelOpen(false)}
                aria-label="Close staff actions"
              >
                <X size={18} />
              </button>
            </header>

            <div className="sheet-body profile-moderation-body">
              <div
                className="profile-moderation-action-grid"
                aria-label="Current moderation status"
              >
                {profile.status === 'banned' ? (
                  <span className="pill-chip">Banned</span>
                ) : (
                  <>
                    {profileIsMuted && <span className="pill-chip">Muted</span>}
                    {profileIsRestricted && (
                      <span className="pill-chip">Restricted</span>
                    )}
                    {profileIsKicked && (
                      <span className="pill-chip">Kicked</span>
                    )}
                    {!profileIsMuted &&
                      !profileIsRestricted &&
                      !profileIsKicked && (
                        <span className="pill-chip">No active actions</span>
                      )}
                  </>
                )}
              </div>
              {profile.status === 'banned' ? (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void restoreProfileModerationAction('ban')}
                  disabled={moderationBusy || !canBanProfile}
                >
                  <UserCheck size={14} /> Unban account
                </button>
              ) : (
                <>
                  {(profileIsMuted ||
                    profileIsRestricted ||
                    profileIsKicked) && (
                    <div className="profile-moderation-action-grid">
                      {profileIsMuted &&
                        canMuteProfile &&
                        session.user.role !== 'PATROL' && (
                          <button
                            type="button"
                            className="reports-action-btn"
                            onClick={() =>
                              void restoreProfileModerationAction('mute')
                            }
                            disabled={moderationBusy}
                          >
                            Restore mute
                          </button>
                        )}
                      {profileIsRestricted && canRestrictProfile && (
                        <button
                          type="button"
                          className="reports-action-btn"
                          onClick={() =>
                            void restoreProfileModerationAction('restrict')
                          }
                          disabled={moderationBusy}
                        >
                          Restore restriction
                        </button>
                      )}
                      {profileIsKicked && canKickProfile && (
                        <button
                          type="button"
                          className="reports-action-btn"
                          onClick={() =>
                            void restoreProfileModerationAction('kick')
                          }
                          disabled={moderationBusy}
                        >
                          Restore kick
                        </button>
                      )}
                    </div>
                  )}
                  <div
                    className="profile-moderation-action-grid"
                    role="group"
                    aria-label="Available staff actions"
                  >
                    {canMuteProfile && (
                      <button
                        type="button"
                        className={`reports-action-btn ${moderationAction === 'mute' ? 'selected' : ''}`}
                        aria-pressed={moderationAction === 'mute'}
                        onClick={() => setModerationAction('mute')}
                        disabled={moderationBusy}
                      >
                        Mute 30m
                      </button>
                    )}
                    {canRestrictProfile && (
                      <button
                        type="button"
                        className={`reports-action-btn ${moderationAction === 'restrict' ? 'selected' : ''}`}
                        aria-pressed={moderationAction === 'restrict'}
                        onClick={() => setModerationAction('restrict')}
                        disabled={moderationBusy}
                      >
                        Restrict 24h
                      </button>
                    )}
                    {canKickProfile && (
                      <button
                        type="button"
                        className={`reports-action-btn ${moderationAction === 'kick' ? 'selected' : ''}`}
                        aria-pressed={moderationAction === 'kick'}
                        onClick={() => setModerationAction('kick')}
                        disabled={moderationBusy}
                      >
                        Kick
                      </button>
                    )}
                    {canBanProfile && (
                      <button
                        type="button"
                        className={`reports-action-btn danger ${moderationAction === 'ban' ? 'selected' : ''}`}
                        aria-pressed={moderationAction === 'ban'}
                        onClick={() => setModerationAction('ban')}
                        disabled={moderationBusy}
                      >
                        Ban
                      </button>
                    )}
                    {canWarnProfile && (
                      <button
                        type="button"
                        className={`reports-action-btn ${moderationAction === 'warn' ? 'selected' : ''}`}
                        aria-pressed={moderationAction === 'warn'}
                        onClick={() => setModerationAction('warn')}
                        disabled={moderationBusy}
                      >
                        Warn
                      </button>
                    )}
                  </div>

                  {moderationAction && (
                    <>
                      <div className="field-group">
                        <label
                          className="field-label"
                          htmlFor="profile-moderation-category"
                        >
                          Reason for action
                        </label>
                        <details
                          ref={moderationCategoryPickerRef}
                          className="profile-warning-picker"
                        >
                          <summary
                            id="profile-moderation-category"
                            aria-disabled={moderationBusy}
                            onClick={(event) => {
                              if (moderationBusy) event.preventDefault();
                            }}
                          >
                            {moderationCategory
                              ? PROFILE_WARNING_LABELS[moderationCategory]
                              : 'Choose a reason'}
                          </summary>
                          <div
                            className="profile-warning-options"
                            role="listbox"
                            aria-labelledby="profile-moderation-category"
                          >
                            {MODERATION_WARNING_CATEGORIES.map((category) => (
                              <button
                                key={category}
                                type="button"
                                role="option"
                                aria-selected={moderationCategory === category}
                                disabled={moderationBusy}
                                onClick={() => {
                                  setModerationCategory(category);
                                  if (moderationCategoryPickerRef.current) {
                                    moderationCategoryPickerRef.current.open = false;
                                  }
                                }}
                              >
                                {PROFILE_WARNING_LABELS[category]}
                              </button>
                            ))}
                          </div>
                        </details>
                      </div>
                      <div className="field-group">
                        <label
                          className="field-label"
                          htmlFor="profile-moderation-note"
                        >
                          Additional note (optional)
                        </label>
                        <textarea
                          id="profile-moderation-note"
                          className="textarea"
                          value={moderationNote}
                          maxLength={150}
                          rows={2}
                          placeholder="Add brief context for the user and audit log"
                          onChange={(event) =>
                            setModerationNote(event.target.value)
                          }
                          disabled={moderationBusy}
                        />
                      </div>
                    </>
                  )}

                  {moderationAction === 'kick' && (
                    <div className="reports-kick-config">
                      <span className="reports-kick-label">Kick duration</span>
                      <div
                        className="reports-kick-options"
                        role="group"
                        aria-label="Kick duration"
                      >
                        {PROFILE_KICK_PRESETS.map(({ choice, label }) => (
                          <button
                            key={choice}
                            type="button"
                            className={`reports-duration-option ${kickChoice === choice ? 'selected' : ''}`}
                            aria-pressed={kickChoice === choice}
                            onClick={() => setKickChoice(choice)}
                            disabled={moderationBusy}
                          >
                            {label}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`reports-duration-option ${kickChoice === 'custom' ? 'selected' : ''}`}
                          aria-pressed={kickChoice === 'custom'}
                          onClick={() => setKickChoice('custom')}
                          disabled={moderationBusy}
                        >
                          Custom
                        </button>
                      </div>
                      {kickChoice === 'custom' && (
                        <div className="reports-kick-custom">
                          <input
                            type="number"
                            className="input"
                            aria-label="Custom kick duration"
                            placeholder="Up to 365 days"
                            min="1"
                            max={
                              kickCustomUnit === 'days'
                                ? '365'
                                : kickCustomUnit === 'hours'
                                  ? '8760'
                                  : '525600'
                            }
                            step="1"
                            value={kickCustomAmount}
                            onChange={(event) =>
                              setKickCustomAmount(event.target.value)
                            }
                            disabled={moderationBusy}
                          />
                          <div
                            className="reports-kick-units"
                            role="group"
                            aria-label="Custom kick duration unit"
                          >
                            {PROFILE_KICK_UNITS.map(({ value, label }) => (
                              <button
                                key={value}
                                type="button"
                                className={`reports-duration-option ${kickCustomUnit === value ? 'selected' : ''}`}
                                aria-pressed={kickCustomUnit === value}
                                onClick={() => setKickCustomUnit(value)}
                                disabled={moderationBusy}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setModerationPanelOpen(false)}
                disabled={moderationBusy}
              >
                Cancel
              </button>
              {profile.status !== 'banned' && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void applyProfileModerationAction()}
                  disabled={
                    moderationBusy ||
                    !moderationAction ||
                    !canApplyModerationAction ||
                    !moderationCategory ||
                    (moderationAction === 'kick' &&
                      getProfileKickDurationMinutes() === null)
                  }
                >
                  {moderationBusy
                    ? 'Applying…'
                    : moderationAction === 'warn'
                      ? 'Send warning'
                      : `Apply ${moderationAction ?? 'action'}`}
                </button>
              )}
            </footer>
          </section>
        </div>
      )}

      {giftPickerOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Send a gift"
        >
          <section className="sheet-panel gift-picker-panel">
            <header className="sheet-header">
              <div>
                <h3>Send a gift</h3>
                <p className="gift-picker-balance">
                  <Coins size={14} /> {session.user.gold.toLocaleString()} gold
                </p>
              </div>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setGiftPickerOpen(false)}
                aria-label="Close gift picker"
                title="Close"
              >
                <X size={18} />
              </button>
            </header>

            <div
              className={`sheet-body ${bioEditSection === 'about' ? 'profile-about-sheet-body' : ''}`}
            >
              <div className="gift-recipient-picker">
                <label className="field-label" htmlFor="gift-recipient-search">
                  Choose a recipient
                </label>
                {selectedGiftRecipient && (
                  <div className="gift-selected-recipient">
                    <UserAvatar
                      src={selectedGiftRecipient.avatarUrl}
                      name={selectedGiftRecipient.username}
                      size={34}
                      accentColor={selectedGiftRecipient.accentColor}
                      role={selectedGiftRecipient.role}
                      gender={selectedGiftRecipient.gender}
                    />
                    <span>
                      <strong>{selectedGiftRecipient.username}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setGiftRecipientId('')}
                    >
                      Change
                    </button>
                  </div>
                )}
                {!selectedGiftRecipient && (
                  <input
                    id="gift-recipient-search"
                    className="input"
                    type="search"
                    value={giftRecipientSearch}
                    onChange={(event) =>
                      setGiftRecipientSearch(event.target.value)
                    }
                    placeholder="Search by username"
                    autoComplete="off"
                  />
                )}
                {giftUsersLoading && (
                  <p className="gift-picker-status">Loading members…</p>
                )}
                {!selectedGiftRecipient &&
                  giftRecipientSearch.trim() &&
                  !giftUsersLoading && (
                    <div className="gift-recipient-results">
                      {matchingGiftRecipients.slice(0, 8).map((recipient) => (
                        <button
                          type="button"
                          className="gift-recipient-option"
                          key={recipient.id}
                          onClick={() => {
                            setGiftRecipientId(recipient.id);
                            setGiftRecipientSearch('');
                          }}
                        >
                          <UserAvatar
                            src={recipient.avatarUrl}
                            name={recipient.username}
                            size={30}
                            accentColor={recipient.accentColor}
                            role={recipient.role}
                            gender={recipient.gender}
                          />
                          <span>
                            <strong>{recipient.username}</strong>
                          </span>
                        </button>
                      ))}
                      {matchingGiftRecipients.length === 0 && (
                        <p className="gift-picker-status">
                          No matching recipients.
                        </p>
                      )}
                      {matchingGiftRecipients.length > 8 &&
                        giftRecipientSearch.trim() && (
                          <p className="gift-picker-status">
                            Showing the first 8 matches. Refine your search to
                            find more.
                          </p>
                        )}
                    </div>
                  )}
              </div>

              <div className="gift-catalog-picker">
                <div className="gift-catalog-search-row">
                  <div>
                    <h4>Gift stickers</h4>
                    <p>Choose a level or swipe the stickers left or right.</p>
                  </div>
                </div>
                <div
                  className="gift-tier-selector"
                  role="group"
                  aria-label="Gift levels"
                >
                  {GIFT_TIERS.map((group) => (
                    <button
                      type="button"
                      key={group.tier}
                      className={`gift-tier-chip ${selectedGiftTier === group.tier ? 'selected' : ''}`}
                      onClick={() => setSelectedGiftTier(group.tier)}
                      aria-pressed={selectedGiftTier === group.tier}
                    >
                      {group.title}
                    </button>
                  ))}
                </div>
                {giftError && (
                  <p className="profile-inline-error">{giftError}</p>
                )}
                <section
                  className="gift-picker-tier"
                  aria-label={`${selectedGiftTierDetails.title} gifts`}
                  onPointerDown={handleGiftSwipeStart}
                  onPointerUp={handleGiftSwipeEnd}
                  onPointerCancel={() => {
                    giftSwipeStart.current = null;
                  }}
                  onClickCapture={(event) => {
                    if (suppressGiftTap.current) {
                      event.preventDefault();
                      event.stopPropagation();
                      suppressGiftTap.current = false;
                    }
                  }}
                >
                  <div className="profile-gift-catalog">
                    {selectedTierGifts.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={`profile-gift-card ${selectedGiftId === item.id ? 'selected' : ''}`}
                        onClick={() => setSelectedGiftId(item.id)}
                        aria-label={`${item.name}, ${item.price} gold`}
                        aria-pressed={selectedGiftId === item.id}
                      >
                        <span className="profile-gift-card-emoji">
                          {item.emoji}
                        </span>
                        <strong>{item.name}</strong>
                        <span>{item.description}</span>
                        <b title={`${item.price} gold`}>
                          <Coins size={13} aria-hidden="true" /> {item.price}
                        </b>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>

            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setGiftPickerOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  !giftRecipientId ||
                  giftRecipientId === session.user.id ||
                  !selectedGiftId ||
                  (giftCatalog.find((item) => item.id === selectedGiftId)
                    ?.price ?? Number.POSITIVE_INFINITY) > session.user.gold
                }
                onClick={() => void handleSendGift()}
              >
                <Gift size={15} /> Send gift
              </button>
            </footer>
          </section>
        </div>
      )}

      {goldShareOpen && (
        <div
          className="sheet-backdrop report-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gold-share-title"
        >
          <form
            className="sheet-panel report-modal-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void handleGoldTransfer();
            }}
          >
            <header className="sheet-header">
              <div>
                <h3 id="gold-share-title">
                  {isOwn
                    ? 'Gold wallet'
                    : `Share Gold with ${profile.username}`}
                </h3>
                <p className="gift-picker-balance">
                  <Coins size={14} /> Available:{' '}
                  {session.user.gold.toLocaleString()} Gold
                </p>
              </div>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setGoldShareOpen(false)}
                aria-label="Close Gold wallet"
                title="Close"
              >
                <X size={18} />
              </button>
            </header>

            <div className="sheet-body">
              {isOwn && !selectedGoldRecipient && (
                <div className="gift-recipient-picker">
                  <label
                    className="field-label"
                    htmlFor="gold-recipient-search"
                  >
                    Find a member to share Gold with
                  </label>
                  <input
                    id="gold-recipient-search"
                    className="input"
                    type="search"
                    value={goldRecipientSearch}
                    onChange={(event) =>
                      setGoldRecipientSearch(event.target.value)
                    }
                    placeholder="Search by username"
                    autoComplete="off"
                  />
                  {giftUsersLoading && (
                    <p className="gift-picker-status">Loading members…</p>
                  )}
                  {goldRecipientSearch.trim() && !giftUsersLoading && (
                    <div className="gift-recipient-results">
                      {matchingGoldRecipients.slice(0, 8).map((recipient) => (
                        <button
                          type="button"
                          className="gift-recipient-option"
                          key={recipient.id}
                          onClick={() => {
                            setGoldRecipientId(recipient.id);
                            setGoldRecipientSearch('');
                          }}
                        >
                          <UserAvatar
                            src={recipient.avatarUrl}
                            name={recipient.username}
                            size={30}
                            accentColor={recipient.accentColor}
                            role={recipient.role}
                            gender={recipient.gender}
                          />
                          <span>
                            <strong>{recipient.username}</strong>
                          </span>
                        </button>
                      ))}
                      {matchingGoldRecipients.length === 0 && (
                        <p className="gift-picker-status">
                          No matching members.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {selectedGoldRecipient && (
                <div className="gift-selected-recipient">
                  <UserAvatar
                    src={selectedGoldRecipient.avatarUrl}
                    name={selectedGoldRecipient.username}
                    size={34}
                    accentColor={selectedGoldRecipient.accentColor}
                    role={selectedGoldRecipient.role}
                    gender={selectedGoldRecipient.gender}
                  />
                  <span>
                    <strong>{selectedGoldRecipient.username}</strong>
                  </span>
                  {isOwn && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setGoldRecipientId('')}
                    >
                      Change
                    </button>
                  )}
                </div>
              )}

              <label className="field-label" htmlFor="gold-transfer-amount">
                Amount to share
              </label>
              <input
                id="gold-transfer-amount"
                className="input"
                type="number"
                min={1000}
                max={session.user.gold}
                step={1}
                inputMode="numeric"
                value={goldTransferAmount}
                onChange={(event) => setGoldTransferAmount(event.target.value)}
                aria-describedby="gold-transfer-help"
              />
              <p id="gold-transfer-help" className="gift-picker-status">
                Minimum transfer: 1,000 Gold. Shared Gold is not counted as Gold
                earned.
              </p>
              {goldShareError && (
                <p className="profile-inline-error" role="status">
                  {goldShareError}
                </p>
              )}
            </div>

            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setGoldShareOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={!canTransferGold}
              >
                <Send size={15} /> Share Gold
              </button>
            </footer>
          </form>
        </div>
      )}

      {activeSheet === 'bio' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Edit profile information"
        >
          <form
            onSubmit={handleSaveProfile}
            className={`sheet-panel ${bioEditSection === 'about' ? 'profile-about-sheet' : ''}`}
          >
            <div className="sheet-header">
              <h3>
                {
                  {
                    identity: 'Edit info',
                    relationship: 'Edit relationship',
                    about: 'Edit about me',
                    mood: 'Edit mood',
                    location: 'Language / Location',
                  }[bioEditSection]
                }
              </h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              {bioEditSection === 'mood' && (
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-tagline">
                    Status Tagline
                  </label>
                  <input
                    id="edit-tagline"
                    className="input"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="Short mood or activity..."
                    maxLength={60}
                  />
                </div>
              )}

              {bioEditSection === 'identity' && (
                <>
                  <p className="profile-demographic-note">
                    Age range and gender are optional and visible in public user
                    search.
                  </p>
                  <div className="profile-demographic-fields">
                    <fieldset className="relationship-options profile-demographic-options">
                      <legend className="field-label">Age range</legend>
                      {[
                        ['', 'Not specified'],
                        ['18-24', '18-24'],
                        ['25-34', '25-34'],
                        ['35-44', '35-44'],
                        ['45-49', '45-49'],
                        ['50+', '50+'],
                      ].map(([value, label]) => (
                        <label
                          className={`relationship-choice ${ageRange === value ? 'selected' : ''}`}
                          key={value || 'none'}
                        >
                          <input
                            className="theme-radio"
                            type="radio"
                            name="edit-age-range"
                            value={value}
                            checked={ageRange === value}
                            onChange={(event) =>
                              setAgeRange(event.target.value)
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </fieldset>
                    <fieldset className="relationship-options profile-demographic-options">
                      <legend className="field-label">Gender</legend>
                      {[
                        ['', 'Not specified'],
                        ['WOMAN', 'Woman'],
                        ['MAN', 'Man'],
                        ['NON_BINARY', 'Non-binary'],
                        ['SELF_DESCRIBED', 'Self-described'],
                        ['PREFER_NOT_TO_SAY', 'Prefer not to say'],
                      ].map(([value, label]) => (
                        <label
                          className={`relationship-choice ${gender === value ? 'selected' : ''}`}
                          key={value || 'none'}
                        >
                          <input
                            className="theme-radio"
                            type="radio"
                            name="edit-gender"
                            value={value}
                            checked={gender === value}
                            onChange={(event) => setGender(event.target.value)}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </fieldset>
                  </div>
                </>
              )}

              {bioEditSection === 'relationship' && (
                <fieldset className="relationship-options">
                  <legend className="field-label">Relationship status</legend>
                  {[
                    ['', 'Not specified'],
                    ['SINGLE', 'Single'],
                    ['IN_A_RELATIONSHIP', 'In a relationship'],
                    ['ENGAGED', 'Engaged'],
                    ['MARRIED', 'Married'],
                    ['ITS_COMPLICATED', 'It’s complicated'],
                    ['PREFER_NOT_TO_SAY', 'Prefer not to say'],
                  ].map(([value, label]) => (
                    <label
                      className={`relationship-choice ${relationship === value ? 'selected' : ''}`}
                      key={value || 'none'}
                    >
                      <input
                        className="theme-radio"
                        type="radio"
                        name="edit-relationship"
                        value={value}
                        checked={relationship === value}
                        onChange={(event) =>
                          setRelationship(event.target.value)
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              )}

              {bioEditSection === 'location' && (
                <div className="profile-demographic-fields">
                  <div className="field-group">
                    <MemberDirectoryFilter
                      id="edit-country"
                      label="Country"
                      value={country}
                      onChange={setCountry}
                      options={[
                        { value: '', label: 'Not specified' },
                        ...countryOptions.map((option) => ({
                          value: option,
                          label: option,
                        })),
                      ]}
                    />
                  </div>
                  <div className="field-group">
                    <MemberDirectoryFilter
                      id="edit-language"
                      label="Language"
                      value={language}
                      onChange={setLanguage}
                      options={[
                        { value: '', label: 'Not specified' },
                        ...languageOptions.map((option) => ({
                          value: option,
                          label: option,
                        })),
                      ]}
                    />
                  </div>
                </div>
              )}

              {bioEditSection === 'about' && (
                <div className="field-group profile-about-field">
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between' }}
                  >
                    <label className="field-label" htmlFor="edit-bio">
                      About / Bio
                    </label>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {bio.length}/1000
                    </span>
                  </div>
                  <textarea
                    id="edit-bio"
                    className="textarea"
                    rows={10}
                    maxLength={1000}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Tell the community about yourself..."
                  />
                </div>
              )}

              {bioEditSection === 'identity' && (
                <div className="field-group">
                  <span className="field-label">Profile Accent Aura</span>
                  <div className="swatch-row">
                    {ACCENT_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        className={`swatch-btn ${accentColor === swatch ? 'selected' : ''}`}
                        style={{ background: swatch }}
                        onClick={() => setAccentColor(swatch)}
                        aria-label={`Select color ${swatch}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      style={{
                        width: 32,
                        height: 32,
                        border: 'none',
                        background: 'none',
                        padding: 0,
                      }}
                      title="Custom color"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeSheet === 'avatar' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Change Avatar"
        >
          <form onSubmit={handleUpdateAvatar} className="sheet-panel">
            <div className="sheet-header">
              <h3>Profile Avatar</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <UserAvatar
                  src={
                    avatarPreviewUrl ||
                    avatarUrlInput.trim() ||
                    profile.avatarUrl
                  }
                  name={profile.username}
                  size={72}
                  accentColor={accent}
                />
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  Choose a local JPEG, PNG, or WebP image up to 1 MB
                  (automatically resized), or use a public direct HTTPS image
                  URL.
                </div>
              </div>

              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                aria-hidden="true"
                tabIndex={-1}
                disabled={saving}
                onChange={(event) => {
                  setAvatarFile(event.target.files?.[0] ?? null);
                  setAvatarUrlInput('');
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => avatarFileInputRef.current?.click()}
                disabled={saving}
              >
                <Camera size={15} />
                {avatarFile ? avatarFile.name : 'Choose local image'}
              </button>

              <div className="field-group">
                <label className="field-label" htmlFor="edit-avatar-url">
                  Public HTTPS image URL
                </label>
                <input
                  id="edit-avatar-url"
                  className="input"
                  type="url"
                  value={avatarUrlInput}
                  onChange={(e) => {
                    setAvatarFile(null);
                    setAvatarUrlInput(e.target.value.trim());
                  }}
                  placeholder="https://example.com/avatar.webp"
                />
                <p className="media-url-help">
                  Direct JPG, PNG, GIF, WebP, or AVIF image responses work.
                  Share pages and private links cannot be loaded.
                </p>
              </div>
            </div>

            <div className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={saving || (!avatarFile && !avatarUrlInput.trim())}
              >
                {saving ? 'Updating...' : 'Save Avatar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeSheet === 'background' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-background-title"
        >
          <div className="sheet-panel">
            <div className="sheet-header">
              <div>
                <h3 id="profile-background-title">Profile Card Background</h3>
                <p className="profile-background-picker-help">
                  Choose an animated theme. Your profile text stays clear and
                  readable.
                </p>
              </div>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close background settings"
              >
                <X size={18} />
              </button>
            </div>
            <div className="sheet-body">
              <div className="profile-background-upload">
                <div className="profile-background-upload-copy">
                  <p>JPEG, PNG, GIF, WebP, AVIF, MP4, WebM · max 2.5 MB</p>
                </div>
                <input
                  ref={profileBackgroundFileInputRef}
                  type="file"
                  accept={PROFILE_BACKGROUND_UPLOAD_ACCEPT}
                  hidden
                  disabled={saving}
                  onChange={(event) => {
                    const input = event.currentTarget;
                    const file = input.files?.[0];
                    input.value = '';
                    void handleUploadProfileBackground(file);
                  }}
                  aria-label="Upload a profile card background"
                />
                <button
                  type="button"
                  className="btn-secondary profile-background-upload-button"
                  onClick={() => profileBackgroundFileInputRef.current?.click()}
                  disabled={saving}
                >
                  <ImagePlus size={15} aria-hidden="true" />
                  {saving
                    ? 'Uploading...'
                    : profile.profileBackgroundUrl
                      ? 'Replace media'
                      : 'Add media'}
                </button>
              </div>
              <div
                className="profile-background-theme-grid"
                role="group"
                aria-label="Available profile card backgrounds"
              >
                {PROFILE_BACKGROUND_THEMES.map((theme) => (
                  <button
                    key={theme.name}
                    type="button"
                    className={`profile-background-theme-option${(profile.profileBackgroundTheme ?? null) === theme.id ? ' selected' : ''}`}
                    aria-pressed={
                      (profile.profileBackgroundTheme ?? null) === theme.id
                    }
                    disabled={saving}
                    onClick={() => void handleSetBackgroundTheme(theme.id)}
                  >
                    <span
                      className={`profile-theme-preview profile-background-theme-${theme.id ?? 'default'}`}
                      aria-hidden="true"
                    >
                      <span className="profile-theme-preview-orb" />
                      <span className="profile-theme-preview-lines" />
                    </span>
                    <span className="profile-background-theme-name">
                      {theme.name}
                    </span>
                    <span className="profile-background-theme-description">
                      {theme.description}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSheet === 'bgm' && canBgm && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="BGM Studio"
        >
          <div className="sheet-panel">
            <div className="sheet-header">
              <h3>Profile BGM Studio</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                <strong>Pool Quota:</strong> {formatBytes(bgmPoolUsedBytes)} /{' '}
                {formatBytes(bgmPoolLimitBytes)} (max 1.5 MB per file)
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: 8 }}>
                  Curated Ambient Presets
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {bgmPresets.map((p) => {
                    const selected = profile.bgm?.presetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void handleSelectBgmPreset(p)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '11px 13px',
                          borderRadius: 12,
                          border: `1px solid ${selected ? 'var(--border-accent)' : 'var(--border-subtle)'}`,
                          background: selected
                            ? 'var(--accent-soft)'
                            : 'var(--bg-surface)',
                          textAlign: 'left',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                            {p.title}
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-muted)',
                            }}
                          >
                            {p.artist} · {formatBytes(p.sizeBytes)}
                          </div>
                        </div>
                        {selected && <Check size={16} color="#a991ff" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <form
                onSubmit={handleCustomBgm}
                style={{
                  display: 'grid',
                  gap: 10,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <div className="field-label">Track details</div>
                <input
                  className="input"
                  placeholder="Track title"
                  value={customBgmTitle}
                  onChange={(e) => setCustomBgmTitle(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="Artist"
                  value={customBgmArtist}
                  onChange={(e) => setCustomBgmArtist(e.target.value)}
                />
                <label className="profile-upload-label profile-bgm-upload">
                  <Music size={15} />
                  <span>
                    Upload local audio (MP3, M4A, Ogg, WAV, or WebM, max 1.5 MB)
                  </span>
                  <input
                    type="file"
                    accept="audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,.mp3,.m4a,.ogg,.wav,.webm"
                    disabled={saving}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void handleUploadBgm(file);
                    }}
                  />
                </label>
                <p className="media-url-help">
                  Local and linked tracks must play in your browser and be
                  between 5 seconds and 10 minutes.
                </p>
                <div className="field-label">Or attach a public audio URL</div>
                <input
                  className="input"
                  type="url"
                  placeholder="https://example.com/track.mp3"
                  value={customBgmUrl}
                  onChange={(e) => setCustomBgmUrl(e.target.value.trim())}
                  inputMode="url"
                  required
                />
                <p className="media-url-help">
                  Use a direct public HTTPS audio file URL (MP3, M4A/AAC, Ogg,
                  WAV, or WebM where supported). Streaming/share pages are not
                  supported.
                </p>
                <button type="submit" className="btn-secondary">
                  Attach Custom Track
                </button>
              </form>
            </div>

            <div className="sheet-footer">
              {profile.bgm && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => void handleRemoveBgm()}
                >
                  <Trash2 size={13} /> Remove BGM
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                onClick={() => setActiveSheet(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSheet === 'prefs' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Preferences"
        >
          <div className="sheet-panel">
            <div className="sheet-header">
              <h3>Preferences</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              {(
                [
                  [
                    'privateChatEnabled',
                    'Private chat',
                    'Allow other users to start private conversations.',
                  ],
                  [
                    'autoPlayProfileBgm',
                    'Auto-play profile music',
                    'Automatically play music when viewing profiles.',
                  ],
                  [
                    'friendRequestsEnabled',
                    'Friend requests',
                    'Allow users to send you friend requests.',
                  ],
                  [
                    'mentionAlerts',
                    'Mention alerts',
                    'Play a sound when someone mentions you.',
                  ],
                  [
                    'compactChat',
                    'Compact chat',
                    'Use compact message spacing in chat.',
                  ],
                ] as Array<[BooleanPreferenceKey, string, string]>
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '13px 14px',
                    borderRadius: 14,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                      {title}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        marginTop: 2,
                      }}
                    >
                      {desc}
                    </div>
                  </div>
                  <input
                    className="theme-checkbox"
                    type="checkbox"
                    checked={currentPreferences[key] ?? false}
                    onChange={() => void togglePreference(key)}
                  />
                </label>
              ))}
              <div className="profile-preference-row profile-login-method-row">
                <span>
                  <strong>Allow login using</strong>
                  <small>Choose which account identifier is accepted.</small>
                </span>
                <fieldset className="relationship-options profile-login-method-options">
                  {(
                    [
                      ['USERNAME_OR_EMAIL', 'Username or email'],
                      ['USERNAME', 'Username only'],
                      ['EMAIL', 'Email only'],
                    ] as Array<
                      [NonNullable<UserPreferences['loginMethod']>, string]
                    >
                  ).map(([value, label]) => (
                    <label
                      className={`relationship-choice ${(currentPreferences.loginMethod ?? 'USERNAME_OR_EMAIL') === value ? 'selected' : ''}`}
                      key={value}
                    >
                      <input
                        className="theme-radio"
                        type="radio"
                        name="login-method"
                        value={value}
                        checked={
                          (currentPreferences.loginMethod ??
                            'USERNAME_OR_EMAIL') === value
                        }
                        onChange={() =>
                          void updatePreferences({
                            ...currentPreferences,
                            loginMethod: value,
                          })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
            </div>

            <div className="sheet-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setActiveSheet(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSheet === 'chat-display' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-chat-display-title"
        >
          <div className="sheet-panel profile-chat-display-panel">
            <div className="sheet-header">
              <div>
                <h3 id="profile-chat-display-title">
                  Chat display preferences
                </h3>
              </div>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close chat display preferences"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
            <section
              className="profile-chat-display-preview"
              aria-label="Chat display preview"
            >
              <strong
                className="profile-chat-display-preview-username"
                style={{
                  ...getChatTextColorStyle(
                    chatDisplayDraft.loungeUsernameColor,
                  ),
                  fontFamily:
                    CHAT_TEXT_FONT_FAMILIES[
                      chatDisplayDraft.loungeUsernameFont
                    ],
                }}
              >
                {session.user.username}
              </strong>
              <p
                className="profile-chat-display-preview-message"
                style={{
                  ...getChatTextColorStyle(chatDisplayDraft.loungeMessageColor),
                  fontFamily:
                    CHAT_TEXT_FONT_FAMILIES[chatDisplayDraft.loungeMessageFont],
                }}
              >
                Lorem ipsum dolor sit amet, consectetur adipiscing elit.
              </p>
            </section>
            <div className="sheet-body profile-chat-display-body">
              <div
                className="profile-chat-display-tabs"
                role="tablist"
                aria-label="Chat display settings"
              >
                <button
                  id="chat-display-tab-username"
                  type="button"
                  role="tab"
                  aria-selected={chatDisplayTab === 'username'}
                  aria-controls="chat-display-tabpanel"
                  className={chatDisplayTab === 'username' ? 'is-active' : ''}
                  onClick={() => setChatDisplayTab('username')}
                >
                  Username
                </button>
                <button
                  id="chat-display-tab-message"
                  type="button"
                  role="tab"
                  aria-selected={chatDisplayTab === 'message'}
                  aria-controls="chat-display-tabpanel"
                  className={chatDisplayTab === 'message' ? 'is-active' : ''}
                  onClick={() => setChatDisplayTab('message')}
                >
                  Messages
                </button>
              </div>
              <div
                id="chat-display-tabpanel"
                className="profile-chat-display-tabpanel"
                role="tabpanel"
                aria-labelledby={`chat-display-tab-${chatDisplayTab}`}
              >
                {chatDisplayTab === 'username' ? (
                  <>
                    {renderChatDisplayColorControl(
                      'loungeUsernameColor',
                      'Username color',
                    )}
                    {renderChatDisplayFontControl(
                      'loungeUsernameFont',
                      'Font',
                      'Lounge username font',
                    )}
                  </>
                ) : (
                  <>
                    {renderChatDisplayColorControl(
                      'loungeMessageColor',
                      'Message color',
                    )}
                    {renderChatDisplayFontControl(
                      'loungeMessageFont',
                      'Font',
                      'Main lounge message font',
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void saveChatDisplaySettings()}
                disabled={saving}
              >
                {saving ? 'Saving...' : 'Save preferences'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSheet === 'privacy' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Privacy settings"
        >
          <section className="sheet-panel">
            <header className="sheet-header">
              <h3>Privacy settings</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close privacy settings"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              {(
                [
                  ['showAge', 'Age'],
                  ['showGender', 'Gender'],
                  ['showLocation', 'Location'],
                  ['showFriends', 'Friend list'],
                  ['showGifts', 'Gift list'],
                ] as Array<[keyof typeof PROFILE_PRIVACY_DEFAULTS, string]>
              ).map(([key, title]) => (
                <label className="profile-preference-row" key={key}>
                  <span>{title}</span>
                  <input
                    className="theme-checkbox"
                    type="checkbox"
                    checked={profilePrivacy[key]}
                    onChange={(event) =>
                      void updateProfilePrivacy(key, event.target.checked)
                    }
                  />
                </label>
              ))}
            </div>
            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setActiveSheet(null)}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}

      {activeSheet === 'child-safety' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Child safety"
        >
          <section className="sheet-panel">
            <header className="sheet-header">
              <h3>Child safety</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close child safety settings"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <p className="profile-settings-help">
                Restrict private messages so only accepted friends can contact
                this account.
              </p>
              <label className="profile-preference-row">
                <span>Private messages from friends only</span>
                <input
                  className="theme-checkbox"
                  type="checkbox"
                  checked={childSafetyEnabled}
                  onChange={(event) =>
                    void updateChildSafety(event.target.checked)
                  }
                />
              </label>
            </div>
            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setActiveSheet(null)}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}

      {activeSheet === 'friends' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Manage friends"
        >
          <section className="sheet-panel">
            <header className="sheet-header">
              <h3>Manage friends</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close friends"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              {incomingFriendRequests.length > 0 && (
                <section className="account-user-list">
                  <h4>Incoming requests</h4>
                  {incomingFriendRequests.map((user) => (
                    <div className="account-user-row" key={user.id}>
                      <UserAvatar
                        src={user.avatarUrl}
                        name={user.username}
                        size={34}
                        accentColor={user.accentColor}
                        role={user.role}
                        gender={user.gender}
                      />
                      <span>
                        <strong>{user.username}</strong>
                      </span>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => void updateFriendRequest(user.id, true)}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void updateFriendRequest(user.id, false)}
                      >
                        Decline
                      </button>
                    </div>
                  ))}
                </section>
              )}
              {outgoingFriendRequests.length > 0 && (
                <section className="account-user-list">
                  <h4>Outgoing requests</h4>
                  {outgoingFriendRequests.map((user) => (
                    <div className="account-user-row" key={user.id}>
                      <UserAvatar
                        src={user.avatarUrl}
                        name={user.username}
                        size={34}
                        accentColor={user.accentColor}
                        role={user.role}
                        gender={user.gender}
                      />
                      <span>
                        <strong>{user.username}</strong>
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void updateFriendRequest(user.id, false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </section>
              )}
              <section className="account-user-list">
                <h4>Friends</h4>
                {profileFriends.map((friend) => (
                  <div className="account-user-row" key={friend.id}>
                    <UserAvatar
                      src={friend.avatarUrl}
                      name={friend.username}
                      size={34}
                      accentColor={friend.accentColor}
                      role={friend.role}
                      gender={friend.gender}
                    />
                    <span>
                      <strong>{friend.username}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => void removeFriend(friend.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {profileFriends.length === 0 && (
                  <p className="profile-empty-state">No friends to manage.</p>
                )}
              </section>
            </div>
          </section>
        </div>
      )}

      {activeSheet === 'ignores' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Manage ignores"
        >
          <section className="sheet-panel">
            <header className="sheet-header">
              <h3>Manage ignores</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close ignores"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <label className="field-group">
                <span className="field-label">Search users</span>
                <input
                  className="input"
                  type="search"
                  value={ignoreSearch}
                  onChange={(event) => setIgnoreSearch(event.target.value)}
                  placeholder="Search by username"
                />
              </label>
              <div className="account-user-list">
                {ignoredUsers.map((user) => (
                  <div className="account-user-row" key={user.id}>
                    <UserAvatar
                      src={user.avatarUrl}
                      name={user.username}
                      size={34}
                      accentColor={user.accentColor}
                      role={user.role}
                      gender={user.gender}
                    />
                    <span>
                      <strong>{user.username}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void updateIgnore(user.id, false)}
                    >
                      Unignore
                    </button>
                  </div>
                ))}
                {ignoreCandidates
                  .filter(
                    (user) =>
                      !ignoredUsers.some((ignored) => ignored.id === user.id),
                  )
                  .filter((user) => {
                    const query = ignoreSearch.trim().toLowerCase();
                    return query && user.username.toLowerCase().includes(query);
                  })
                  .slice(0, 8)
                  .map((user) => (
                    <div className="account-user-row" key={user.id}>
                      <UserAvatar
                        src={user.avatarUrl}
                        name={user.username}
                        size={34}
                        accentColor={user.accentColor}
                        role={user.role}
                        gender={user.gender}
                      />
                      <span>
                        <strong>{user.username}</strong>
                      </span>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => void updateIgnore(user.id, true)}
                      >
                        Ignore
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {activeSheet === 'email' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Edit email"
        >
          <form className="sheet-panel" onSubmit={handleChangeEmail}>
            <header className="sheet-header">
              <h3>Edit email</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close email form"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <label className="field-group">
                <span className="field-label">Email address</span>
                <input
                  className="input"
                  type="email"
                  required
                  value={emailDraft}
                  onChange={(event) => setEmailDraft(event.target.value)}
                  autoComplete="email"
                />
              </label>
              <label className="field-group">
                <span className="field-label">Current password</span>
                <input
                  className="input"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
            </div>
            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                Save email
              </button>
            </footer>
          </form>
        </div>
      )}

      {activeSheet === 'password' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Change password"
        >
          <form className="sheet-panel" onSubmit={handleChangePassword}>
            <header className="sheet-header">
              <h3>Change password</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close password form"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <label className="field-group">
                <span className="field-label">Current password</span>
                <input
                  className="input"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <label className="field-group">
                <span className="field-label">New password</span>
                <input
                  className="input"
                  type="password"
                  required
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                />
              </label>
              <p className="profile-settings-help">
                Changing your password signs you out so you can sign in with the
                new one.
              </p>
            </div>
            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                Change password
              </button>
            </footer>
          </form>
        </div>
      )}

      {activeSheet === 'delete' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Delete account"
        >
          <form className="sheet-panel" onSubmit={handleDeleteAccount}>
            <header className="sheet-header">
              <h3>Delete account</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close delete account form"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <p className="profile-inline-error">
                Your account and associated data will be permanently deleted
                seven days after you request deletion. You can cancel the
                request any time before then.
              </p>
              <label className="field-group">
                <span className="field-label">Current password</span>
                <input
                  className="input"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <label className="field-group">
                <span className="field-label">Type DELETE to confirm</span>
                <input
                  className="input"
                  required
                  value={deleteConfirmation}
                  onChange={(event) =>
                    setDeleteConfirmation(event.target.value)
                  }
                  autoComplete="off"
                />
              </label>
            </div>
            <footer className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActiveSheet(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-danger"
                disabled={saving || deleteConfirmation !== 'DELETE'}
              >
                Schedule deletion
              </button>
            </footer>
          </form>
        </div>
      )}

      {activeSheet === 'logout' && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Logout options"
        >
          <section className="sheet-panel">
            <header className="sheet-header">
              <h3>Logout options</h3>
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setActiveSheet(null)}
                aria-label="Close logout options"
              >
                <X size={18} />
              </button>
            </header>
            <div className="sheet-body">
              <p>
                Sign out on this device or revoke all active sessions for this
                account.
              </p>
              <button
                type="button"
                className="btn-secondary"
                onClick={onSwitchAccount}
              >
                <LogOut size={15} /> Sign out on this device
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => void handleLogoutAll()}
              >
                <LogOut size={15} /> Sign out everywhere
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
