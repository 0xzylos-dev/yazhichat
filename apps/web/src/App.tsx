import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  Award,
  BriefcaseBusiness,
  Check,
  CircleArrowLeft,
  ChevronLeft,
  Coins,
  DoorOpen,
  Flag,
  Gamepad2,
  Gift,
  Heart,
  Languages,
  LogOut,
  Megaphone,
  Menu,
  Mic,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  UserRound,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { createPortal } from 'react-dom';
import type { ProfileQuickAction } from './components/ProfileView';
import { ProfileAvatarLink } from './components/ProfileAvatarLink';
import { DailyStreakPreviewDialog } from './components/DailyStreakPreviewDialog';
import { LoadingIndicator } from './components/LoadingIndicator';
import {
  StaffConsoleActionMenu,
  type StaffTab,
} from './components/StaffConsoleActionMenu';
import { RoleBadge, UserAvatar } from './components/RoleBadge';
import {
  cacheIncomingPrivateMessage,
  removeCachedPrivateMessage,
} from './lib/privateMessageCache';
import yazhiChatLogo from './assets/yazhichat-logo.svg';

const AuthGate = lazy(() =>
  import('./components/AuthGate').then(({ AuthGate: component }) => ({
    default: component,
  })),
);
const CommunityFeedView = lazy(() =>
  import('./components/CommunityFeedView').then(
    ({ CommunityFeedView: component }) => ({ default: component }),
  ),
);
const CommunitiesView = lazy(() =>
  import('./components/CommunitiesView').then(
    ({ CommunitiesView: component }) => ({ default: component }),
  ),
);
const QueryCenterView = lazy(() =>
  import('./components/QueryCenterView').then(
    ({ QueryCenterView: component }) => ({ default: component }),
  ),
);
const MaintenanceScreen = lazy(() =>
  import('./components/MaintenanceScreen').then(
    ({ MaintenanceScreen: component }) => ({ default: component }),
  ),
);
const LeaderboardsView = lazy(() =>
  import('./components/LeaderboardsView').then(
    ({ LeaderboardsView: component }) => ({ default: component }),
  ),
);
const GameRoomPage = lazy(() =>
  import('./components/GameRoomPage').then(({ GameRoomPage: component }) => ({
    default: component,
  })),
);
const GameChallengePrompt = lazy(() =>
  import('./components/GameRoomPage').then(
    ({ GameChallengePrompt: component }) => ({ default: component }),
  ),
);
const PrivateMessagesView = lazy(() =>
  import('./components/PrivateMessagesView').then(
    ({ PrivateMessagesView: component }) => ({ default: component }),
  ),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then(({ ProfileView: component }) => ({
    default: component,
  })),
);
const ReportModal = lazy(() =>
  import('./components/ReportModal').then(({ ReportModal: component }) => ({
    default: component,
  })),
);
const ReportsInboxView = lazy(() =>
  import('./components/ReportsInboxView').then(
    ({ ReportsInboxView: component }) => ({ default: component }),
  ),
);
const RewardsView = lazy(() =>
  import('./components/RewardsView').then(({ RewardsView: component }) => ({
    default: component,
  })),
);
const FemaleVerificationView = lazy(() =>
  import('./components/FemaleVerificationView').then(
    ({ FemaleVerificationView: component }) => ({ default: component }),
  ),
);
const StaffApplicationView = lazy(() =>
  import('./components/StaffApplicationView').then(
    ({ StaffApplicationView: component }) => ({ default: component }),
  ),
);
const FmRadioPanel = lazy(() =>
  import('./components/FmRadioPanel').then(({ FmRadioPanel: component }) => ({
    default: component,
  })),
);
const StaffConsoleView = lazy(() =>
  import('./components/StaffConsoleView').then(
    ({ StaffConsoleView: component }) => ({ default: component }),
  ),
);
const PublicChatView = lazy(() =>
  import('./components/PublicChatView').then(
    ({ PublicChatView: component }) => ({ default: component }),
  ),
);
const StaffLoungeView = lazy(() =>
  import('./components/StaffLoungeView').then(
    ({ StaffLoungeView: component }) => ({ default: component }),
  ),
);
const TemporaryAccessScreen = lazy(() =>
  import('./components/TemporaryAccessScreen').then(
    ({ TemporaryAccessScreen: component }) => ({ default: component }),
  ),
);
import {
  ApiError,
  apiRequest,
  getSocketBaseUrl,
  getTemporaryAccessInfo,
  persistTemporaryAccessInfo,
  readTemporaryAccessInfo,
} from './lib/api';
import { isPersistedSession } from './lib/persistedSession';
import {
  playCallChime,
  playChatChime,
  playLoungeReplyChime,
  playMentionChime,
  playNotificationChime,
  playPmChime,
  stopBgmPlayback,
} from './lib/sound';
import type {
  AppPage,
  FemaleVerificationLanguage,
  FemaleVerificationStatus,
  FriendDirectoryResponse,
  GiftRecord,
  ModerationWarningNotification,
  OnlineUserPresence,
  PrivateMessageItem,
  PublicJoinNotice,
  PublicMessage,
  PublicUserSummary,
  ReportActionItem,
  ReportItem,
  ReportProfile,
  Role,
  SessionState,
  SiteSettingsData,
  StickerPackItem,
  TierAllowance,
  TemporaryAccessInfo,
  UserPreferences,
} from './types';

const ChatMediaPlaybackControls = lazy(() =>
  import('./components/ChatMediaPlaybackControls').then(
    ({ ChatMediaPlaybackControls: component }) => ({ default: component }),
  ),
);
const STORAGE_KEY = 'yazhichat_session_v1';
const PUBLIC_CACHE_PREFIX = 'yazhichat_public_cache_v1:';
const NOTIFICATION_STORAGE_PREFIX = 'yazhichat_notifications_v1:';
const LOUNGE_PREFERENCE_PREFIX = 'yazhichat_lounge_preference_v1:';
const FEMALE_VERIFICATION_SEEN_PREFIX =
  'yazhichat_female_verification_seen_v1:';
const STAFF_APPLICATIONS_SEEN_PREFIX = 'yazhichat_staff_applications_seen_v1:';
const NOTIFICATION_RETENTION_MS = 24 * 60 * 60 * 1000;
const WELCOME_RULES_SECONDS = 5;
const ALLOW_EARLY_WELCOME_RULES_DISMISSAL = true;

type LoungePreference = 'main_lounge' | 'adults_only';

function readSavedSession(): SessionState | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed: unknown = JSON.parse(saved);
    if (!isPersistedSession(parsed)) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

function readSavedLoungePreference(userId: string): LoungePreference | null {
  try {
    const saved = localStorage.getItem(`${LOUNGE_PREFERENCE_PREFIX}${userId}`);
    return saved === 'main_lounge' || saved === 'adults_only' ? saved : null;
  } catch (error) {
    console.error('Unable to read the saved lounge preference.', error);
    return null;
  }
}

function saveLoungePreference(userId: string, preference: LoungePreference) {
  try {
    localStorage.setItem(`${LOUNGE_PREFERENCE_PREFIX}${userId}`, preference);
  } catch (error) {
    console.error('Unable to save the lounge preference.', error);
  }
}

function readInitialLoungePreference(): LoungePreference {
  const savedSession = readSavedSession();
  if (!savedSession || savedSession.isGuest) return 'main_lounge';
  const preference = readSavedLoungePreference(savedSession.user.id);
  if (preference) return preference;
  try {
    return localStorage.getItem('yazhichat_last_room_v1') === 'adults_only'
      ? 'adults_only'
      : 'main_lounge';
  } catch (error) {
    console.error('Unable to restore the lounge preference.', error);
    return 'main_lounge';
  }
}
const COMMUNITY_RULES = [
  {
    title: 'Be kind',
    detail: 'No harassment, hate, threats, or bullying.',
  },
  {
    title: 'Protect privacy',
    detail: 'Keep passwords and private details to yourself.',
  },
  {
    title: 'Stay genuine',
    detail: 'No spam, scams, impersonation, or harmful links.',
  },
  {
    title: 'Respect boundaries',
    detail: 'Honor blocks and moderator guidance.',
  },
];

type NotificationKind = 'info' | 'error';
type NavigationDrawerPage =
  | 'rewards'
  | 'female-verification'
  | 'staff-application'
  | 'friends_wall'
  | 'rooms'
  | 'news'
  | 'query-inbox'
  | 'raise-query'
  | 'premium';
type NotificationTargetPage = AppPage | 'friends_wall' | 'news';

interface NotificationItem {
  id: string;
  text: string;
  kind: NotificationKind | 'mention';
  profiles?: ReportProfile[];
  createdAt: string;
  read: boolean;
  opened: boolean;
  openedAt?: string;
  category: NotificationCategory;
  gift?: GiftRecord;
  brandLogo?: boolean;
  targetPage?: NotificationTargetPage;
  targetConfessionId?: string;
}

type NotificationCategory =
  | 'general'
  | 'mention'
  | 'private_message'
  | 'gift'
  | 'friend'
  | 'friends_wall'
  | 'rooms'
  | 'news'
  | 'moderation'
  | 'account'
  | 'profile_like'
  | 'role_change'
  | 'owner_message'
  | 'gold_received'
  | 'level_up'
  | 'mute'
  | 'warning'
  | 'confession';

const NOTIFICATION_CENTER_CATEGORIES = new Set<NotificationCategory>([
  'profile_like',
  'gift',
  'role_change',
  'owner_message',
  'friend',
  'gold_received',
  'level_up',
  'mute',
  'warning',
  'confession',
]);

function getNotificationStorageKey(userId: string): string {
  return `${NOTIFICATION_STORAGE_PREFIX}${encodeURIComponent(userId)}`;
}

function isNotificationItem(value: unknown): value is NotificationItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  const categories: NotificationCategory[] = [
    'general',
    'mention',
    'private_message',
    'gift',
    'friend',
    'friends_wall',
    'news',
    'moderation',
    'account',
    'profile_like',
    'role_change',
    'owner_message',
    'gold_received',
    'level_up',
    'mute',
    'warning',
    'confession',
  ];
  return (
    typeof item.id === 'string' &&
    typeof item.text === 'string' &&
    (item.kind === 'info' ||
      item.kind === 'error' ||
      item.kind === 'mention') &&
    typeof item.createdAt === 'string' &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    typeof item.read === 'boolean' &&
    typeof item.opened === 'boolean' &&
    (item.openedAt === undefined ||
      (typeof item.openedAt === 'string' &&
        Number.isFinite(Date.parse(item.openedAt)))) &&
    typeof item.category === 'string' &&
    categories.includes(item.category as NotificationCategory) &&
    (item.profiles === undefined || Array.isArray(item.profiles)) &&
    (item.targetConfessionId === undefined ||
      (typeof item.targetConfessionId === 'string' &&
        item.targetConfessionId.length <= 128)) &&
    (item.category !== 'confession' ||
      (typeof item.targetConfessionId === 'string' &&
        item.targetPage === 'rooms'))
  );
}

function pruneExpiredNotifications(
  items: NotificationItem[],
  now = Date.now(),
): NotificationItem[] {
  const retained = items.filter(
    (item) =>
      !item.opened ||
      !item.openedAt ||
      Date.parse(item.openedAt) + NOTIFICATION_RETENTION_MS > now,
  );
  const seenOwnerMessages: Array<{ text: string; createdAt: number }> = [];
  return retained.filter((item) => {
    if (item.category !== 'owner_message') return true;
    const createdAt = Date.parse(item.createdAt);
    if (
      seenOwnerMessages.some(
        (seen) =>
          seen.text === item.text &&
          Math.abs(seen.createdAt - createdAt) <= 1500,
      )
    ) {
      return false;
    }
    seenOwnerMessages.push({ text: item.text, createdAt });
    return true;
  });
}

function mergeNotificationHistory(
  localItems: NotificationItem[],
  remoteItems: NotificationItem[],
): NotificationItem[] {
  const merged = new Map<string, NotificationItem>();
  for (const notification of [...localItems, ...remoteItems]) {
    if (notification.category === 'mention') continue;
    const existing = merged.get(notification.id);
    const openedAt =
      existing?.openedAt && notification.openedAt
        ? Date.parse(existing.openedAt) > Date.parse(notification.openedAt)
          ? existing.openedAt
          : notification.openedAt
        : (existing?.openedAt ?? notification.openedAt);
    merged.set(notification.id, {
      ...existing,
      ...notification,
      read: Boolean(existing?.read || notification.read),
      opened: Boolean(existing?.opened || notification.opened),
      ...(openedAt ? { openedAt } : {}),
    });
  }
  return pruneExpiredNotifications(
    [...merged.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 500),
  );
}

function readNotificationHistory(userId: string): NotificationItem[] {
  try {
    const saved = localStorage.getItem(getNotificationStorageKey(userId));
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) {
      throw new Error('Saved notification history is invalid.');
    }
    return pruneExpiredNotifications(
      parsed
        .filter(isNotificationItem)
        .filter((item) => item.category !== 'mention'),
    );
  } catch (error) {
    console.error('Unable to restore saved notification history.', error);
    return [];
  }
}

function getFemaleVerificationSeenKey(
  userId: string,
  kind: 'reviewed' | 'pending',
): string {
  return `${FEMALE_VERIFICATION_SEEN_PREFIX}${encodeURIComponent(userId)}:${kind}`;
}

function getStaffApplicationsSeenKey(
  userId: string,
  kind: 'navigation' | 'list',
): string {
  return `${STAFF_APPLICATIONS_SEEN_PREFIX}${encodeURIComponent(userId)}:${kind}`;
}

function persistNotificationHistory(
  userId: string,
  items: NotificationItem[],
): void {
  localStorage.setItem(
    getNotificationStorageKey(userId),
    JSON.stringify(
      pruneExpiredNotifications(items).filter(
        (item) => item.category !== 'mention',
      ),
    ),
  );
}

interface NotificationOptions {
  id?: string;
  category?: NotificationCategory;
  gift?: GiftRecord;
  brandLogo?: boolean;
  targetPage?: NotificationTargetPage;
  targetConfessionId?: string;
  read?: boolean;
}

interface RewardNotificationCounts {
  unseenCount: number;
  unclaimedCount: number;
}

interface NavigationNotificationCounts {
  rewards: number;
  friendsWall: number;
  news: number;
  queries: number;
}

const EMPTY_NAVIGATION_NOTIFICATION_COUNTS: NavigationNotificationCounts = {
  rewards: 0,
  friendsWall: 0,
  news: 0,
  queries: 0,
};

const DEFAULT_SITE_SETTINGS: SiteSettingsData = {
  roomName: 'Yazhi Main Lounge',
  roomTopic: 'Realtime community lounge · Latest 500 messages live in memory',
  guestChatEnabled: true,
  slowModeSeconds: 0,
  maxMessageLength: 500,
  allowExternalMediaUrls: true,
  allowYouTubeEmbeds: true,
  maintenanceMode: false,
  staffApplicationsEnabled: false,
  staffApplicationVacancies: {
    ADMIN: 0,
    MODERATOR: 0,
    PATROL: 0,
    RJ: 0,
    DJ: 0,
  },
};

type HeaderSolidIconName =
  'refresh' | 'reports' | 'messages' | 'friends' | 'bell';

const HEADER_SOLID_ICON_PATHS: Record<HeaderSolidIconName, string> = {
  refresh:
    'M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z',
  reports:
    'M4 3h2v18H4zM6 4c2.6-2 5.2 2 7.8 0S19 6 21 4v10c-2.2 2-4.4-2-7.2 0S8.6 12 6 14z',
  messages: 'M20 2H4a2 2 0 0 0-2 2v17l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Z',
  friends:
    'M15 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM15 14c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4ZM5 7v3H2v2h3v3h2v-3h3v-2H7V7z',
  bell: 'M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6v-5a7 7 0 0 0-5-6.71V4a2 2 0 1 0-4 0v.29A7 7 0 0 0 5 11v5l-2 2v1h18v-1z',
};

function HeaderSolidIcon({ name }: { name: HeaderSolidIconName }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width="35"
      height="35"
      fill="currentColor"
    >
      <path d={HEADER_SOLID_ICON_PATHS[name]} />
      {name === 'messages' && (
        <path
          d="M7 10h.01M12 10h.01M17 10h.01"
          fill="none"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function App() {
  const [session, setSession] = useState<SessionState | null>(readSavedSession);
  const loungeSessionToken = session?.token;
  const loungeSessionUserId = session?.user.id;
  const loungeSessionIsGuest = session?.isGuest;
  const [loungePreference, setLoungePreference] = useState<LoungePreference>(
    readInitialLoungePreference,
  );
  const [canSwitchToAdultsRoom, setCanSwitchToAdultsRoom] = useState(false);
  const [fmRadioOpen, setFmRadioOpen] = useState(false);
  const [fmRadioMounted, setFmRadioMounted] = useState(false);
  const openFmRadio = useCallback(() => {
    setFmRadioMounted(true);
    setFmRadioOpen(true);
  }, []);
  const closeFmRadio = useCallback(() => setFmRadioOpen(false), []);
  const [temporaryAccess, setTemporaryAccess] =
    useState<TemporaryAccessInfo | null>(() => readTemporaryAccessInfo());
  const [apiOnline, setApiOnline] = useState(false);
  const [socketOnline, setSocketOnline] = useState(false);
  const [page, setPage] = useState<AppPage>(() => {
    const savedSession = readSavedSession();
    const preference =
      savedSession && !savedSession.isGuest
        ? readSavedLoungePreference(savedSession.user.id)
        : null;
    if (preference) return preference === 'adults_only' ? 'rooms' : 'chat';
    try {
      const saved = localStorage.getItem('yazhichat_last_room_v1');
      if (
        saved === 'adults_only' ||
        saved === 'secret_confessions' ||
        saved === 'late_night_thoughts'
      ) {
        return 'rooms';
      }
    } catch {
      // ignore
    }
    return 'chat';
  });
  const [selectedCommunityRoom, setSelectedCommunityRoom] = useState<
    'adults_only' | 'secret_confessions' | 'late_night_thoughts' | null
  >(() => {
    const savedSession = readSavedSession();
    const preference =
      savedSession && !savedSession.isGuest
        ? readSavedLoungePreference(savedSession.user.id)
        : null;
    if (preference) {
      return preference === 'adults_only' ? 'adults_only' : null;
    }
    try {
      const saved = localStorage.getItem('yazhichat_last_room_v1');
      if (
        saved === 'adults_only' ||
        saved === 'secret_confessions' ||
        saved === 'late_night_thoughts'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [notificationConfessionTargetId, setNotificationConfessionTargetId] =
    useState<string | null>(null);
  const clearNotificationConfessionTarget = useCallback(
    () => setNotificationConfessionTargetId(null),
    [],
  );

  const [adultsOnlyMemberIds, setAdultsOnlyMemberIds] =
    useState<Set<string> | null>(null);

  useEffect(() => {
    if (
      page !== 'rooms' ||
      selectedCommunityRoom !== 'adults_only' ||
      !session?.token
    ) {
      setAdultsOnlyMemberIds(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ memberIds: string[] }>(
      '/api/communities/rooms/adults_only/members',
      { token: session.token },
    )
      .then((res) => {
        if (!cancelled) setAdultsOnlyMemberIds(new Set(res.memberIds));
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [page, selectedCommunityRoom, session?.token]);

  useEffect(() => {
    if (!loungeSessionUserId || !loungeSessionToken || loungeSessionIsGuest) {
      setCanSwitchToAdultsRoom(false);
      return;
    }

    let cancelled = false;
    const userId = loungeSessionUserId;
    apiRequest<{ eligible: boolean; accepted: boolean }>(
      '/api/communities/rooms/adults_only/eligibility',
      { token: loungeSessionToken },
    )
      .then((result) => {
        if (cancelled) return;
        const isRegistered = result.eligible && result.accepted;
        setCanSwitchToAdultsRoom(isRegistered);
        const savedPreference = readSavedLoungePreference(userId);

        if (isRegistered && savedPreference) {
          setLoungePreference(savedPreference);
          setSelectedCommunityRoom(
            savedPreference === 'adults_only' ? 'adults_only' : null,
          );
          setPage(savedPreference === 'adults_only' ? 'rooms' : 'chat');
        } else if (!isRegistered && savedPreference === 'adults_only') {
          saveLoungePreference(userId, 'main_lounge');
          setLoungePreference('main_lounge');
          setSelectedCommunityRoom(null);
          setPage('chat');
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCanSwitchToAdultsRoom(false);
        console.error('Unable to check Adults Only lounge membership.', error);
      });

    return () => {
      cancelled = true;
    };
  }, [loungeSessionIsGuest, loungeSessionToken, loungeSessionUserId]);

  useEffect(() => {
    if (
      !loungeSessionUserId ||
      loungeSessionIsGuest ||
      !canSwitchToAdultsRoom ||
      loungePreference !== 'adults_only'
    ) {
      return;
    }
    if (readSavedLoungePreference(loungeSessionUserId) !== 'adults_only') {
      saveLoungePreference(loungeSessionUserId, 'adults_only');
    }
  }, [
    canSwitchToAdultsRoom,
    loungePreference,
    loungeSessionIsGuest,
    loungeSessionUserId,
  ]);

  useEffect(() => {
    try {
      if (page === 'rooms' && selectedCommunityRoom) {
        localStorage.setItem('yazhichat_last_room_v1', selectedCommunityRoom);
      } else {
        localStorage.removeItem('yazhichat_last_room_v1');
      }
    } catch {
      // ignore
    }
  }, [page, selectedCommunityRoom]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('yazhichat_theme_v1') === 'dark'
        ? 'dark'
        : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    if (theme === 'dark' && session) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem('yazhichat_theme_v1', theme);
    } catch {
      // ignore
    }
  }, [theme, session]);

  const [staffConsoleTab, setStaffConsoleTab] = useState<StaffTab>('reports');
  const [staffActionSelected, setStaffActionSelected] = useState(false);
  const pageRef = useRef(page);
  pageRef.current = page;

  const [messages, setMessages] = useState<PublicMessage[]>(() => {
    try {
      const rawSession = localStorage.getItem(STORAGE_KEY);
      if (!rawSession) return [];
      const parsedSession = JSON.parse(rawSession) as {
        user?: { id?: string };
      };
      const uid = parsedSession?.user?.id;
      if (!uid) return [];
      const cached = sessionStorage.getItem(`${PUBLIC_CACHE_PREFIX}${uid}`);
      if (!cached) return [];
      const parsed = JSON.parse(cached);
      return Array.isArray(parsed) ? (parsed as PublicMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [publicJoinNotices, setPublicJoinNotices] = useState<
    PublicJoinNotice[]
  >([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUserPresence[]>([]);
  const [onlineUsersOpen, setOnlineUsersOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 980,
  );
  const [allUsers, setAllUsers] = useState<PublicUserSummary[]>([]);
  const updateFemaleVerificationStatus = useCallback(
    (userId: string, status: FemaleVerificationStatus) => {
      setAllUsers((current) =>
        current.map((user) =>
          user.id === userId
            ? { ...user, femaleVerificationStatus: status }
            : user,
        ),
      );
      setOnlineUsers((current) =>
        current.map((user) =>
          user.userId === userId
            ? { ...user, femaleVerificationStatus: status }
            : user,
        ),
      );
      setSession((current) => {
        if (!current || current.user.id !== userId) return current;
        const next = {
          ...current,
          user: { ...current.user, femaleVerificationStatus: status },
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    [],
  );
  const [femaleVerificationWelcomeOpen, setFemaleVerificationWelcomeOpen] =
    useState(false);
  const [femaleVerificationLanguage, setFemaleVerificationLanguage] =
    useState<FemaleVerificationLanguage>('en');
  const [femaleVerificationUnread, setFemaleVerificationUnread] =
    useState(false);
  const markFemaleVerificationViewed = useCallback(
    (activity: { reviewedAt?: string; pendingSubmittedAt?: string }) => {
      const userId = session?.user.id;
      if (!userId) return;
      if (activity.reviewedAt) {
        localStorage.setItem(
          getFemaleVerificationSeenKey(userId, 'reviewed'),
          activity.reviewedAt,
        );
      }
      if (activity.pendingSubmittedAt) {
        localStorage.setItem(
          getFemaleVerificationSeenKey(userId, 'pending'),
          activity.pendingSubmittedAt,
        );
      }
      setFemaleVerificationUnread(false);
    },
    [session?.user.id],
  );
  const verificationUserId = session?.user.id;
  const verificationToken = session?.token;
  const verificationRole = session?.user.role;
  const verificationGender = session?.user.gender;
  const verificationIsGuest = session?.isGuest;
  useEffect(() => {
    if (!verificationUserId || !verificationToken || verificationIsGuest)
      return;
    let active = true;
    const userId = verificationUserId;
    const token = verificationToken;
    const isReviewer =
      verificationRole === 'OWNER' || verificationRole === 'ADMIN';

    if (isReviewer) {
      void apiRequest<{
        submissions: Array<{ submittedAt: string }>;
      }>('/api/verification/pending', { token })
        .then(({ submissions }) => {
          if (!active) return;
          const seenAt =
            localStorage.getItem(
              getFemaleVerificationSeenKey(userId, 'pending'),
            ) ?? '';
          if (submissions.some((item) => item.submittedAt > seenAt)) {
            setFemaleVerificationUnread(true);
          }
        })
        .catch((error: unknown) =>
          console.error(
            'Unable to check pending voice verification activity.',
            error,
          ),
        );
    }

    if (verificationGender === 'WOMAN') {
      void apiRequest<{
        status: FemaleVerificationStatus;
        reviewedAt?: string;
      }>('/api/verification/me', { token })
        .then((verification) => {
          if (!active || !verification.reviewedAt) return;
          const seenAt =
            localStorage.getItem(
              getFemaleVerificationSeenKey(userId, 'reviewed'),
            ) ?? '';
          if (
            verification.status !== 'verified' &&
            verification.reviewedAt > seenAt
          ) {
            setFemaleVerificationUnread(true);
          }
        })
        .catch((error: unknown) =>
          console.error(
            'Unable to check voice verification review activity.',
            error,
          ),
        );
    }

    return () => {
      active = false;
    };
  }, [
    verificationIsGuest,
    verificationToken,
    verificationGender,
    verificationUserId,
    verificationRole,
  ]);
  const [siteSettings, setSiteSettings] = useState<SiteSettingsData>(
    DEFAULT_SITE_SETTINGS,
  );
  const [, setSiteSettingsLoaded] = useState(false);
  const [stickers, setStickers] = useState<StickerPackItem[]>([]);

  const [profileTargetId, setProfileTargetId] = useState<string>('');
  const [profileQuickAction, setProfileQuickAction] =
    useState<ProfileQuickAction | null>(null);
  const profileQuickActionIdRef = useRef(0);
  const [pmInitialPeerId, setPmInitialPeerId] = useState<string | null>(null);
  const [pmInboxOpen, setPmInboxOpen] = useState(false);
  const [minimizedPmPeer, setMinimizedPmPeer] =
    useState<PublicUserSummary | null>(null);
  const [minimizedPmHasUnread, setMinimizedPmHasUnread] = useState(false);
  const minimizedPmPeerRef = useRef(minimizedPmPeer);
  minimizedPmPeerRef.current = minimizedPmPeer;
  const pmMobileThreadOpenRef = useRef(false);
  const pmReturnToInboxSheetRef = useRef(false);
  const [navExpanded, setNavExpanded] = useState(false);
  const navExpandedRef = useRef(navExpanded);
  navExpandedRef.current = navExpanded;
  const [staffApplicationsUnread, setStaffApplicationsUnread] = useState(false);
  const [staffApplicationsNew, setStaffApplicationsNew] = useState(false);
  const latestStaffApplicationAtRef = useRef('');
  const staffApplicationOwnerIdRef = useRef('');
  const [navDrawerPage, setNavDrawerPage] =
    useState<NavigationDrawerPage | null>(null);
  const navExpandButtonRef = useRef<HTMLButtonElement | null>(null);
  const firstNavShortcutRef = useRef<HTMLButtonElement | null>(null);
  const navDrawerBackButtonRef = useRef<HTMLButtonElement | null>(null);
  const navDrawerRef = useRef<HTMLElement | null>(null);
  const backGuardInitializedRef = useRef(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const notificationsPopoverRef = useRef<HTMLElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const friendRequestsRef = useRef<HTMLDivElement | null>(null);
  const friendRequestsPopoverRef = useRef<HTMLElement | null>(null);
  const welcomeRulesCloseRef = useRef<HTMLButtonElement | null>(null);
  const welcomeRulesPanelRef = useRef<HTMLElement | null>(null);
  const rulesLogoButtonRef = useRef<HTMLButtonElement | null>(null);
  const navWasExpandedRef = useRef(false);
  const staffApplicationOwnerId =
    session && !session.isGuest && session.user.role === 'OWNER'
      ? session.user.id
      : null;
  const staffApplicationOwnerToken = staffApplicationOwnerId
    ? session?.token
    : null;

  useEffect(() => {
    if (!staffApplicationOwnerId || !staffApplicationOwnerToken) {
      latestStaffApplicationAtRef.current = '';
      staffApplicationOwnerIdRef.current = '';
      setStaffApplicationsUnread(false);
      setStaffApplicationsNew(false);
      return;
    }

    let active = true;
    const userId = staffApplicationOwnerId;
    const token = staffApplicationOwnerToken;
    if (staffApplicationOwnerIdRef.current !== userId) {
      staffApplicationOwnerIdRef.current = userId;
      latestStaffApplicationAtRef.current = '';
      setStaffApplicationsUnread(false);
      setStaffApplicationsNew(false);
    }
    void apiRequest<{
      applications: Array<{ submittedAt: string }>;
    }>('/api/staff-applications', { token })
      .then(({ applications }) => {
        if (!active) return;
        const latestAt = applications.reduce(
          (latest, application) =>
            application.submittedAt > latest ? application.submittedAt : latest,
          latestStaffApplicationAtRef.current,
        );
        latestStaffApplicationAtRef.current = latestAt;
        const listSeenAt =
          localStorage.getItem(getStaffApplicationsSeenKey(userId, 'list')) ??
          '';
        const navigationSeenAt =
          localStorage.getItem(
            getStaffApplicationsSeenKey(userId, 'navigation'),
          ) ?? '';
        setStaffApplicationsUnread(latestAt > listSeenAt);
        if (latestAt > navigationSeenAt && navExpandedRef.current) {
          localStorage.setItem(
            getStaffApplicationsSeenKey(userId, 'navigation'),
            latestAt,
          );
          setStaffApplicationsNew(false);
        } else {
          setStaffApplicationsNew(latestAt > navigationSeenAt);
        }
      })
      .catch((error: unknown) => {
        console.error('Unable to check staff application activity.', error);
      });

    return () => {
      active = false;
    };
  }, [staffApplicationOwnerId, staffApplicationOwnerToken]);
  const [reportTargetMsg, setReportTargetMsg] = useState<PublicMessage | null>(
    null,
  );
  const [reportTargetUser, setReportTargetUser] =
    useState<PublicUserSummary | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const notificationItemsRef = useRef<NotificationItem[]>([]);
  notificationItemsRef.current = notifications;
  const skipNextNotificationSyncRef = useRef(false);
  const notificationSyncInFlightRef = useRef(false);
  const notificationCenterItems = notifications.filter((item) =>
    NOTIFICATION_CENTER_CATEGORIES.has(item.category),
  );
  const unreadNotificationCount = notificationCenterItems.filter(
    (item) => !item.read,
  ).length;
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [ownerMessageComposerOpen, setOwnerMessageComposerOpen] =
    useState(false);
  const [ownerMessageDraft, setOwnerMessageDraft] = useState('');
  const [ownerMessageError, setOwnerMessageError] = useState('');
  const [ownerMessageSending, setOwnerMessageSending] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const selectLounge = useCallback(
    (preference: LoungePreference) => {
      if (
        preference === 'adults_only' &&
        (!loungeSessionUserId || loungeSessionIsGuest || !canSwitchToAdultsRoom)
      ) {
        return;
      }
      if (loungeSessionUserId && !loungeSessionIsGuest) {
        saveLoungePreference(loungeSessionUserId, preference);
      }
      setLoungePreference(preference);
      setSelectedCommunityRoom(
        preference === 'adults_only' ? 'adults_only' : null,
      );
      setPage(preference === 'adults_only' ? 'rooms' : 'chat');
      setAccountMenuOpen(false);
    },
    [canSwitchToAdultsRoom, loungeSessionIsGuest, loungeSessionUserId],
  );
  const handleAdultsOnlyRoomRegistered = useCallback(() => {
    if (!loungeSessionUserId || loungeSessionIsGuest) return;
    setCanSwitchToAdultsRoom(true);
    setLoungePreference('adults_only');
    saveLoungePreference(loungeSessionUserId, 'adults_only');
  }, [loungeSessionIsGuest, loungeSessionUserId]);
  const [giftNotification, setGiftNotification] =
    useState<NotificationItem | null>(null);
  const [dailyStreakPreviewOpen, setDailyStreakPreviewOpen] = useState(false);
  const [dailyStreakPopupReason, setDailyStreakPopupReason] = useState<
    'login' | 'midnight' | null
  >(null);
  const [dailyStreakClaiming, setDailyStreakClaiming] = useState(false);
  const [dailyStreakError, setDailyStreakError] = useState('');
  const [dailyStreakData, setDailyStreakData] = useState<{
    streakDays: number;
    gold: number;
    reward: number;
    isInterrupted: boolean;
    canRestore: boolean;
  } | null>(null);
  const [welcomeRulesMode, setWelcomeRulesMode] = useState<
    'login' | 'info' | null
  >(null);
  const [welcomeSecondsLeft, setWelcomeSecondsLeft] = useState(
    WELCOME_RULES_SECONDS,
  );

  const updatePmMobileThreadState = useCallback((open: boolean) => {
    pmMobileThreadOpenRef.current = open;
  }, []);
  const handleProfileQuickActionDismissed = useCallback((requestId: number) => {
    setProfileQuickAction((current) =>
      current?.requestId === requestId ? null : current,
    );
  }, []);
  const [friendRequests, setFriendRequests] = useState<FriendDirectoryResponse>(
    { friends: [], incomingRequests: [], outgoingRequests: [] },
  );
  const [friendRequestsOpen, setFriendRequestsOpen] = useState(false);
  const [friendRequestBusyId, setFriendRequestBusyId] = useState<string | null>(
    null,
  );
  const [socket, setSocket] = useState<Socket | null>(null);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [queryUnreadCount, setQueryUnreadCount] = useState(0);
  const [communityUnread, setCommunityUnread] = useState({
    friends_wall: 0,
    news: 0,
  });
  const notificationSummaryErrorShown = useRef(false);
  const notificationSummaryInFlight = useRef(false);
  const notificationSummaryInitializedRef = useRef(false);
  const [rewardNotificationCounts, setRewardNotificationCounts] =
    useState<RewardNotificationCounts>({
      unseenCount: 0,
      unclaimedCount: 0,
    });
  const [navNotificationBaseline, setNavNotificationBaseline] =
    useState<NavigationNotificationCounts>(
      EMPTY_NAVIGATION_NOTIFICATION_COUNTS,
    );
  const navNotificationCountsRef = useRef<NavigationNotificationCounts>(
    EMPTY_NAVIGATION_NOTIFICATION_COUNTS,
  );
  navNotificationCountsRef.current = {
    rewards: rewardNotificationCounts.unclaimedCount,
    friendsWall: communityUnread.friends_wall,
    news: communityUnread.news,
    queries: queryUnreadCount,
  };
  const feedUnreadErrorShown = useRef(false);
  const rewardNotificationErrorShown = useRef(false);
  const friendRequestErrorShown = useRef(false);
  const reportCountErrorShown = useRef(false);
  const queryUnreadErrorShown = useRef(false);
  const seenReportOutcomesRef = useRef<Set<string> | null>(null);
  const soundPreferencesRef = useRef<UserPreferences | undefined>(
    session?.preferences,
  );
  soundPreferencesRef.current = session?.preferences;

  useEffect(() => {
    if (!session?.token || session.isGuest) {
      setDailyStreakPreviewOpen(false);
      setDailyStreakPopupReason(null);
      return;
    }

    let disposed = false;
    let midnightTimer = 0;
    let lastCheckedLocalDate = '';
    const timeZone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    const localDateKey = () => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    };
    const checkStreak = async (reason: 'login' | 'midnight') => {
      lastCheckedLocalDate = localDateKey();
      try {
        const overview = await apiRequest<{
          checkedInToday: boolean;
          isStreakInterrupted: boolean;
          canRestoreStreak: boolean;
          user: PublicUserSummary;
          rewardConfig: { goldPerCheckin: number };
        }>(`/api/rewards/overview?timeZone=${encodeURIComponent(timeZone)}`, {
          token: session.token,
        });
        if (disposed) return;
        setDailyStreakData({
          streakDays: overview.user.streakDays,
          gold: overview.user.gold,
          reward: overview.rewardConfig.goldPerCheckin,
          isInterrupted: overview.isStreakInterrupted,
          canRestore: overview.canRestoreStreak && overview.user.gold >= 2500,
        });
        if (overview.checkedInToday) {
          setDailyStreakPreviewOpen(false);
          setDailyStreakPopupReason(null);
        } else {
          setDailyStreakPopupReason(reason);
          setDailyStreakPreviewOpen(true);
        }
      } catch (error) {
        console.error('Unable to load daily streak state.', error);
      }
    };
    const scheduleMidnightCheck = () => {
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        0,
        50,
      );
      midnightTimer = window.setTimeout(
        () => {
          void checkStreak('midnight').finally(scheduleMidnightCheck);
        },
        Math.max(1000, nextMidnight.getTime() - now.getTime()),
      );
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        localDateKey() !== lastCheckedLocalDate
      ) {
        void checkStreak('midnight');
      }
    };

    void checkStreak('login');
    scheduleMidnightCheck();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      window.clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [session?.isGuest, session?.token]);

  useEffect(() => {
    if (page !== 'chat') setPublicJoinNotices([]);
  }, [page]);

  const clearTemporaryAccess = useCallback(() => {
    persistTemporaryAccessInfo(null);
    setTemporaryAccess(null);
  }, []);

  const notify = useCallback(
    (
      text: string,
      kind: NotificationKind = 'info',
      profiles?: ReportProfile[],
      options: NotificationOptions = {},
    ) => {
      const id =
        options.id ?? `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      if (
        options.id &&
        notificationItemsRef.current.some((item) => item.id === options.id)
      ) {
        return;
      }
      const notification: NotificationItem = {
        id,
        text,
        kind,
        ...(profiles?.length ? { profiles } : {}),
        createdAt: new Date().toISOString(),
        read: Boolean(options.read),
        opened: false,
        category: options.category ?? 'general',
        ...(options.gift ? { gift: options.gift } : {}),
        ...(options.brandLogo ? { brandLogo: true } : {}),
        ...(options.targetPage ? { targetPage: options.targetPage } : {}),
        ...(options.targetConfessionId
          ? { targetConfessionId: options.targetConfessionId }
          : {}),
      };
      const nextNotifications = pruneExpiredNotifications([
        notification,
        ...notificationItemsRef.current,
      ]);
      notificationItemsRef.current = nextNotifications;
      setNotifications(nextNotifications);
      if (session?.user.id) {
        try {
          persistNotificationHistory(session.user.id, nextNotifications);
        } catch (error) {
          console.error('Unable to save notification history.', error);
        }
      }
    },
    [session?.user.id],
  );
  const updateGameGold = useCallback((gold: number) => {
    setSession((current) => {
      if (!current) return current;
      const next = {
        ...current,
        user: { ...current.user, gold },
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  const notifyGameRoom = useCallback(
    (message: string) => notify(message),
    [notify],
  );

  const sessionToken = session?.token;
  async function sendOwnerMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || session.user.role !== 'OWNER') return;
    const message = ownerMessageDraft.trim();
    if (!message) return;

    setOwnerMessageSending(true);
    setOwnerMessageError('');
    try {
      const response = await apiRequest<{
        sent: boolean;
        notificationId?: string;
        sentAt?: string;
      }>('/api/community/owner-message', {
        method: 'POST',
        token: session.token,
        body: { message },
      });
      notify(`Message from Owner: ${message}`, 'info', [], {
        category: 'owner_message',
        brandLogo: true,
        read: true,
        ...(response.notificationId ? { id: response.notificationId } : {}),
      });
      setOwnerMessageDraft('');
      setOwnerMessageComposerOpen(false);
    } catch (error) {
      setOwnerMessageError(
        error instanceof Error ? error.message : 'Could not send message',
      );
    } finally {
      setOwnerMessageSending(false);
    }
  }

  const openProfileFromNotification = (
    userId: string,
    notificationId?: string,
  ) => {
    if (notificationId) {
      const openedAt = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) =>
          item.id === notificationId
            ? { ...item, opened: true, openedAt, read: true }
            : item,
        ),
      );
    }
    setGiftNotification(null);
    setProfileTargetId(userId);
    setPage('profile');
    setNotificationsOpen(false);
    setFriendRequestsOpen(false);
  };

  function recordNavigationExpansion() {
    setNavNotificationBaseline({ ...navNotificationCountsRef.current });
    if (session?.user.role === 'OWNER') {
      const latestAt = latestStaffApplicationAtRef.current;
      if (latestAt) {
        localStorage.setItem(
          getStaffApplicationsSeenKey(session.user.id, 'navigation'),
          latestAt,
        );
      }
      setStaffApplicationsNew(false);
    }
  }

  const markStaffApplicationsViewed = useCallback(
    (latestAt: string) => {
      if (session?.user.role !== 'OWNER') return;
      const seenAtKey = getStaffApplicationsSeenKey(session.user.id, 'list');
      const previousSeenAt = localStorage.getItem(seenAtKey) ?? '';
      if (latestAt) localStorage.setItem(seenAtKey, latestAt);
      setStaffApplicationsUnread(
        latestStaffApplicationAtRef.current > (latestAt || previousSeenAt),
      );
    },
    [session?.user.id, session?.user.role],
  );

  const openNotification = (notification: NotificationItem) => {
    const openedAt = new Date().toISOString();
    setNotifications((current) =>
      current.map((item) =>
        item.id === notification.id
          ? { ...item, opened: true, openedAt, read: true }
          : item,
      ),
    );
    if (notification.gift) {
      setGiftNotification(notification);
      return;
    }
    if (
      notification.category === 'private_message' &&
      notification.profiles?.[0]
    ) {
      setPmInitialPeerId(notification.profiles[0].userId);
    }
    if (notification.targetConfessionId) {
      setSelectedCommunityRoom('secret_confessions');
      setNotificationConfessionTargetId(notification.targetConfessionId);
    }
    if (notification.targetPage) {
      setNotificationsOpen(false);
      if (
        notification.targetPage === 'friends_wall' ||
        notification.targetPage === 'news'
      ) {
        if (!navExpanded) recordNavigationExpansion();
        setNavDrawerPage(notification.targetPage);
        setNavExpanded(true);
      } else {
        setPage(notification.targetPage);
      }
    }
  };

  const profileFromPublicUser = (
    user: PublicUserSummary | undefined,
  ): ReportProfile[] =>
    user
      ? [
          {
            userId: user.id,
            username: user.username,
            role: user.role,
            avatarUrl: user.avatarUrl || undefined,
            gender: user.gender,
            isProfileAvailable: true,
          },
        ]
      : [];

  const refreshOpenReportsCount = useCallback(async () => {
    if (
      !session?.token ||
      !session.permissions.includes('moderation:reports')
    ) {
      setOpenReportsCount(0);
      return;
    }
    try {
      const response = await apiRequest<{ reports: ReportItem[] }>(
        '/api/moderation/reports',
        { token: session.token },
      );
      setOpenReportsCount(
        response.reports.filter(
          (report) => report.status === 'open' && !report.actionHistory?.length,
        ).length,
      );
      reportCountErrorShown.current = false;
    } catch (error) {
      if (!reportCountErrorShown.current) {
        notify(
          error instanceof Error ? error.message : 'Could not refresh reports',
          'error',
        );
        reportCountErrorShown.current = true;
      }
    }
  }, [notify, session?.permissions, session?.token]);

  const refreshQueryUnreadCount = useCallback(async () => {
    if (!session?.token || session.isGuest) {
      setQueryUnreadCount(0);
      return;
    }
    try {
      const response = await apiRequest<{ count: number }>(
        '/api/queries/unread-count',
        { token: session.token },
      );
      setQueryUnreadCount(response.count);
      queryUnreadErrorShown.current = false;
    } catch (error) {
      if (!queryUnreadErrorShown.current) {
        notify(
          error instanceof Error
            ? `Query updates unavailable: ${error.message}`
            : 'Query updates are temporarily unavailable',
          'error',
        );
        queryUnreadErrorShown.current = true;
      }
    }
  }, [notify, session?.isGuest, session?.token]);

  const handleSenderQueriesRead = useCallback(() => {
    void refreshQueryUnreadCount();
  }, [refreshQueryUnreadCount]);

  const notifyReportOutcome = useCallback(
    (
      reportId: string,
      targetUsername: string,
      targetProfile: ReportProfile | undefined,
      action: ReportActionItem,
    ) => {
      const userId = session?.user.id;
      if (!userId || action.actorId === userId) return;
      const storageKey = `yazhichat_report_outcomes_v1_${userId}`;
      if (!seenReportOutcomesRef.current) {
        let seen: string[] = [];
        try {
          const saved = localStorage.getItem(storageKey);
          const parsed: unknown = saved ? JSON.parse(saved) : [];
          if (
            Array.isArray(parsed) &&
            parsed.every((item) => typeof item === 'string')
          ) {
            seen = parsed;
          }
        } catch {
          seen = [];
        }
        seenReportOutcomesRef.current = new Set(seen);
      }
      const key = `${reportId}:${action.createdAt}:${action.action}`;
      if (seenReportOutcomesRef.current.has(key)) return;
      seenReportOutcomesRef.current.add(key);
      const recentSeen = [...seenReportOutcomesRef.current].slice(-200);
      seenReportOutcomesRef.current = new Set(recentSeen);
      const actorProfile = action.actorProfile ?? {
        userId: action.actorId,
        username: action.actorUsername,
        role: action.actorRole,
        isProfileAvailable: false,
      };
      const profiles = [
        actorProfile,
        action.targetProfile ?? targetProfile,
      ].filter((profile): profile is ReportProfile => Boolean(profile));
      notify(
        `${action.actorUsername} (${action.actorRole}) ${action.action} the report on ${targetUsername}: ${action.details}`,
        'info',
        profiles,
        { category: 'moderation' },
      );
      try {
        localStorage.setItem(storageKey, JSON.stringify(recentSeen));
      } catch {
        seenReportOutcomesRef.current.delete(key);
      }
    },
    [notify, session?.user.id],
  );

  const refreshMyReportOutcomes = useCallback(async () => {
    if (!session?.token) return;
    try {
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({ outcomesOnly: 'true' });
        if (cursor) query.set('cursor', cursor);
        const response = await apiRequest<{
          reports: ReportItem[];
          nextCursor?: string;
        }>(`/api/moderation/my-reports?${query.toString()}`, {
          token: session.token,
        });
        for (const report of response.reports) {
          for (const action of report.actionHistory ?? []) {
            notifyReportOutcome(
              report.id,
              report.targetUsername,
              report.targetProfile,
              action,
            );
          }
        }
        cursor = response.nextCursor;
      } while (cursor);
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : 'Could not refresh report updates',
        'error',
      );
    }
  }, [notify, notifyReportOutcome, session?.token]);

  useEffect(() => {
    seenReportOutcomesRef.current = null;
  }, [session?.user.id]);

  useEffect(() => {
    if (!session?.token) {
      setOpenReportsCount(0);
      return;
    }
    void refreshOpenReportsCount();
    void refreshMyReportOutcomes();
  }, [refreshMyReportOutcomes, refreshOpenReportsCount, session?.token]);
  const refreshFriendRequests = useCallback(async () => {
    if (!sessionToken || session?.isGuest) {
      setFriendRequests({
        friends: [],
        incomingRequests: [],
        outgoingRequests: [],
      });
      return;
    }

    try {
      const response = await apiRequest<FriendDirectoryResponse>(
        '/api/users/friends',
        { token: sessionToken },
      );
      setFriendRequests(response);
      friendRequestErrorShown.current = false;
    } catch (err) {
      if (!friendRequestErrorShown.current) {
        notify(
          err instanceof Error
            ? `Friend requests unavailable: ${err.message}`
            : 'Friend requests are temporarily unavailable',
          'error',
        );
        friendRequestErrorShown.current = true;
      }
    }
  }, [notify, session?.isGuest, sessionToken]);

  useEffect(() => {
    if (!sessionToken || session?.isGuest) {
      setFriendRequests({
        friends: [],
        incomingRequests: [],
        outgoingRequests: [],
      });
      return;
    }
    void refreshFriendRequests();
  }, [refreshFriendRequests, session?.isGuest, sessionToken]);

  const refreshCommunityUnread = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const response = await apiRequest<{
        counts: { friends_wall: number; news: number };
      }>('/api/community/unread', { token: sessionToken });
      setCommunityUnread(response.counts);
      feedUnreadErrorShown.current = false;
    } catch (err) {
      if (!feedUnreadErrorShown.current) {
        notify(
          err instanceof Error
            ? `Feed notifications unavailable: ${err.message}`
            : 'Feed notifications are temporarily unavailable',
          'error',
        );
        feedUnreadErrorShown.current = true;
      }
    }
  }, [notify, sessionToken]);

  const handleCommunityFeedRead = useCallback(() => {
    void refreshCommunityUnread();
  }, [refreshCommunityUnread]);

  const markRewardNotificationsViewed = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const counts = await apiRequest<RewardNotificationCounts>(
        '/api/rewards/notifications/viewed',
        { method: 'POST', token: sessionToken },
      );
      setRewardNotificationCounts(counts);
      rewardNotificationErrorShown.current = false;
    } catch (err) {
      if (!rewardNotificationErrorShown.current) {
        notify(
          err instanceof Error
            ? `Reward notifications unavailable: ${err.message}`
            : 'Reward notifications are temporarily unavailable',
          'error',
        );
        rewardNotificationErrorShown.current = true;
      }
    }
  }, [notify, sessionToken]);

  const refreshNotificationSummary = useCallback(async () => {
    if (!sessionToken || notificationSummaryInFlight.current) return;
    notificationSummaryInFlight.current = true;
    try {
      const summary = await apiRequest<{
        communityUnread: { friends_wall: number; news: number };
        rewardNotifications: RewardNotificationCounts;
        queryUnreadCount: number;
      }>('/api/notifications/summary', { token: sessionToken });
      if (!notificationSummaryInitializedRef.current) {
        setNavNotificationBaseline({
          rewards: summary.rewardNotifications.unclaimedCount,
          friendsWall: summary.communityUnread.friends_wall,
          news: summary.communityUnread.news,
          queries: summary.queryUnreadCount,
        });
        notificationSummaryInitializedRef.current = true;
      }
      setCommunityUnread(summary.communityUnread);
      setRewardNotificationCounts(summary.rewardNotifications);
      setQueryUnreadCount(summary.queryUnreadCount);
      notificationSummaryErrorShown.current = false;
      feedUnreadErrorShown.current = false;
      rewardNotificationErrorShown.current = false;
      queryUnreadErrorShown.current = false;
    } catch (error) {
      if (!notificationSummaryErrorShown.current) {
        notify(
          error instanceof Error
            ? `Notification counts unavailable: ${error.message}`
            : 'Notification counts are temporarily unavailable',
          'error',
        );
        notificationSummaryErrorShown.current = true;
      }
    } finally {
      notificationSummaryInFlight.current = false;
    }
  }, [notify, sessionToken]);

  useEffect(() => {
    if (!sessionToken) {
      setCommunityUnread({ friends_wall: 0, news: 0 });
      setRewardNotificationCounts({ unseenCount: 0, unclaimedCount: 0 });
      setQueryUnreadCount(0);
      setNavNotificationBaseline(EMPTY_NAVIGATION_NOTIFICATION_COUNTS);
      notificationSummaryInitializedRef.current = false;
      return;
    }
    void refreshNotificationSummary();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshNotificationSummary();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshNotificationSummary();
      }
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [refreshNotificationSummary, sessionToken]);

  useEffect(() => {
    if (!navExpanded) return;
    setNavNotificationBaseline((baseline) => ({
      rewards: Math.min(
        baseline.rewards,
        rewardNotificationCounts.unclaimedCount,
      ),
      friendsWall: Math.min(baseline.friendsWall, communityUnread.friends_wall),
      news: Math.min(baseline.news, communityUnread.news),
      queries: Math.min(baseline.queries, queryUnreadCount),
    }));
  }, [
    navExpanded,
    rewardNotificationCounts.unclaimedCount,
    communityUnread.friends_wall,
    communityUnread.news,
    queryUnreadCount,
  ]);

  useEffect(() => {
    if (!giftNotification) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGiftNotification(null);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [giftNotification]);

  useEffect(() => {
    if (navExpanded) {
      if (navDrawerPage) {
        navDrawerBackButtonRef.current?.focus();
      } else {
        firstNavShortcutRef.current?.focus();
      }
      navWasExpandedRef.current = true;
    } else if (navWasExpandedRef.current) {
      navExpandButtonRef.current?.focus();
      navWasExpandedRef.current = false;
    }
  }, [navExpanded, navDrawerPage]);

  useEffect(() => {
    if (!navExpanded) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[data-preserve-nav-drawer]')
      ) {
        return;
      }
      if (
        navDrawerRef.current?.contains(event.target) ||
        navExpandButtonRef.current?.contains(event.target)
      ) {
        return;
      }
      setNavDrawerPage(null);
      setNavExpanded(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.querySelector('[data-preserve-nav-drawer]')) return;
        setNavDrawerPage(null);
        setNavExpanded(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [navExpanded]);

  useEffect(() => {
    if (!backGuardInitializedRef.current) {
      window.history.pushState(
        { ...window.history.state, yazhiChatBackGuard: true },
        '',
        window.location.href,
      );
      backGuardInitializedRef.current = true;
    }

    const handleBackNavigation = () => {
      setNavDrawerPage(null);
      setNavExpanded(false);
      setOnlineUsersOpen(false);
      setNotificationsOpen(false);
      setFriendRequestsOpen(false);
      setReportsOpen(false);
      if (
        pageRef.current === 'pm' &&
        window.innerWidth < 768 &&
        pmMobileThreadOpenRef.current
      ) {
        pmMobileThreadOpenRef.current = false;
        if (pmReturnToInboxSheetRef.current) {
          pmReturnToInboxSheetRef.current = false;
          pageRef.current = 'chat';
          setPage('chat');
          setPmInitialPeerId(null);
          setPmInboxOpen(true);
        }
        window.history.pushState(
          { ...window.history.state, yazhiChatBackGuard: true },
          '',
          window.location.href,
        );
        return;
      }
      if (pageRef.current !== 'chat') {
        pageRef.current = 'chat';
        setPage('chat');
      }
      window.history.pushState(
        { ...window.history.state, yazhiChatBackGuard: true },
        '',
        window.location.href,
      );
    };

    window.addEventListener('popstate', handleBackNavigation);
    return () => window.removeEventListener('popstate', handleBackNavigation);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !notificationsRef.current?.contains(event.target) &&
        !notificationsPopoverRef.current?.contains(event.target)
      ) {
        setNotificationsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !accountMenuRef.current?.contains(event.target)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
        accountMenuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!welcomeRulesMode) return;

    if (welcomeRulesMode === 'login' && !ALLOW_EARLY_WELCOME_RULES_DISMISSAL) {
      welcomeRulesPanelRef.current?.focus();
    } else {
      welcomeRulesCloseRef.current?.focus();
    }
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        (welcomeRulesMode === 'info' || ALLOW_EARLY_WELCOME_RULES_DISMISSAL)
      ) {
        setWelcomeRulesMode(null);
        window.requestAnimationFrame(() => rulesLogoButtonRef.current?.focus());
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(
        welcomeRulesPanelRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleDialogKeys);

    let remaining = WELCOME_RULES_SECONDS;
    let timerId: number | undefined;
    if (welcomeRulesMode === 'login') {
      setWelcomeSecondsLeft(remaining);
      timerId = window.setInterval(() => {
        remaining -= 1;
        setWelcomeSecondsLeft(remaining);
        if (remaining <= 0) {
          setWelcomeRulesMode(null);
          window.requestAnimationFrame(() =>
            rulesLogoButtonRef.current?.focus(),
          );
        }
      }, 1000);
    }

    return () => {
      if (timerId !== undefined) window.clearInterval(timerId);
      document.removeEventListener('keydown', handleDialogKeys);
    };
  }, [welcomeRulesMode]);

  useEffect(() => {
    if (!friendRequestsOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !friendRequestsRef.current?.contains(event.target) &&
        !friendRequestsPopoverRef.current?.contains(event.target)
      ) {
        setFriendRequestsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFriendRequestsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [friendRequestsOpen]);

  useEffect(() => {
    if (page !== 'chat') {
      setFriendRequestsOpen(false);
      setNotificationsOpen(false);
      setReportsOpen(false);
    }
    setAccountMenuOpen(false);
  }, [page]);

  useEffect(() => {
    const userId = session?.user.id;
    if (!userId || session.isGuest) return;
    notificationItemsRef.current = notifications;
    const retained = pruneExpiredNotifications(notifications);
    if (retained.length !== notifications.length) {
      notificationItemsRef.current = retained;
      setNotifications(retained);
      return;
    }
    try {
      persistNotificationHistory(userId, retained);
    } catch (error) {
      console.error('Unable to save notification history.', error);
    }
  }, [notifications, session?.isGuest, session?.user.id]);

  const syncNotificationsWithServer = useCallback(async () => {
    const token = session?.token;
    if (!token || session?.isGuest || notificationSyncInFlightRef.current)
      return;
    notificationSyncInFlightRef.current = true;
    try {
      const currentItems = mergeNotificationHistory(
        notificationItemsRef.current,
        [],
      );
      const response = await apiRequest<{ notifications: unknown[] }>(
        '/api/notifications/sync',
        {
          method: 'POST',
          token,
          body: { notifications: currentItems },
        },
      );
      if (!Array.isArray(response.notifications)) return;
      const remoteItems = response.notifications.filter(isNotificationItem);
      const mergedBase = mergeNotificationHistory(currentItems, remoteItems);
      const remotePrivateIds = new Set(
        remoteItems
          .filter((item) => item.category === 'private_message')
          .map((item) => item.id),
      );
      const merged = mergedBase.filter(
        (item) =>
          item.category !== 'private_message' || remotePrivateIds.has(item.id),
      );
      if (
        JSON.stringify(merged) !== JSON.stringify(notificationItemsRef.current)
      ) {
        skipNextNotificationSyncRef.current = true;
        notificationItemsRef.current = merged;
        setNotifications(merged);
      }
    } catch (error) {
      console.error('Unable to sync notification history.', error);
    } finally {
      notificationSyncInFlightRef.current = false;
    }
  }, [session?.isGuest, session?.token]);

  useEffect(() => {
    if (!session?.token || session.isGuest) return;
    void syncNotificationsWithServer();
  }, [session?.isGuest, session?.token, syncNotificationsWithServer]);

  useEffect(() => {
    if (!session?.token || session.isGuest || !notificationsOpen) return;
    void syncNotificationsWithServer();
    const timer = window.setInterval(
      () => void syncNotificationsWithServer(),
      30_000,
    );
    return () => window.clearInterval(timer);
  }, [
    notificationsOpen,
    session?.isGuest,
    session?.token,
    syncNotificationsWithServer,
  ]);

  useEffect(() => {
    if (!session?.token) return;
    if (skipNextNotificationSyncRef.current) {
      skipNextNotificationSyncRef.current = false;
      return;
    }
    const timer = window.setTimeout(
      () => void syncNotificationsWithServer(),
      900,
    );
    return () => window.clearTimeout(timer);
  }, [notifications, session?.token, syncNotificationsWithServer]);

  useEffect(() => {
    const nextExpiry = notifications
      .filter(
        (item): item is NotificationItem & { openedAt: string } =>
          item.opened && typeof item.openedAt === 'string',
      )
      .reduce(
        (earliest, item) =>
          Math.min(
            earliest,
            Date.parse(item.openedAt) + NOTIFICATION_RETENTION_MS,
          ),
        Number.POSITIVE_INFINITY,
      );
    if (!Number.isFinite(nextExpiry)) return;

    const timer = window.setTimeout(
      () => setNotifications((current) => pruneExpiredNotifications(current)),
      Math.max(0, nextExpiry - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [notifications]);

  // Restore saved session if still valid
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    let active = true;
    try {
      const parsed = JSON.parse(saved) as SessionState;
      if (!parsed.token) return;
      apiRequest<SessionState>('/api/auth/me', {
        token: parsed.token,
      })
        .then((me) => {
          if (!active) return;
          const hydrated: SessionState = {
            ...me,
            token: me.token || parsed.token,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(hydrated));
          const history = hydrated.isGuest
            ? []
            : readNotificationHistory(hydrated.user.id);
          notificationItemsRef.current = history;
          setNotifications(history);
          setSession(hydrated);
          setProfileTargetId(hydrated.user.id);
        })
        .catch((error: unknown) => {
          if (!active) return;
          const access = getTemporaryAccessInfo(error);
          if (access) {
            persistTemporaryAccessInfo(access);
            setTemporaryAccess(access);
          }
          if (
            error instanceof ApiError &&
            [401, 403, 404].includes(error.status)
          ) {
            localStorage.removeItem(STORAGE_KEY);
            setSession((current) =>
              current?.token === parsed.token ? null : current,
            );
          }
        });
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
    return () => {
      active = false;
    };
  }, []);

  const mutedUserId = session?.user.id;
  const mutedStatus = session?.user.status;
  const mutedUntil = session?.user.mutedUntil;

  useEffect(() => {
    if (mutedStatus !== 'muted' || !mutedUntil) return;
    const delay = Date.parse(mutedUntil) - Date.now();
    const restoreComposer = () => {
      setSession((current) =>
        current !== null &&
        current.user.id === mutedUserId &&
        current.user.status === 'muted' &&
        current.user.mutedUntil === mutedUntil
          ? {
              ...current,
              user: {
                ...current.user,
                status: 'active',
                mutedUntil: undefined,
                restrictionReason: undefined,
              },
            }
          : current,
      );
    };
    if (delay <= 0) {
      restoreComposer();
      return;
    }
    const timer = window.setTimeout(restoreComposer, delay);
    return () => window.clearTimeout(timer);
  }, [mutedStatus, mutedUntil, mutedUserId]);

  // Check lightweight site-status immediately pre-auth; fetch bootstrap + directory only when authenticated
  useEffect(() => {
    let active = true;
    if (!session?.user.id) {
      setMessages([]);
      setOnlineUsers([]);
      setAllUsers([]);
      apiRequest<{ siteSettings: SiteSettingsData }>('/api/chat/site-status')
        .then((status) => {
          if (!active) return;
          setSiteSettings(status.siteSettings);
          setSiteSettingsLoaded(true);
          setApiOnline(true);
        })
        .catch(() => {
          if (!active) return;
          setApiOnline(false);
          setSiteSettingsLoaded(true);
        });
      return () => {
        active = false;
      };
    }

    apiRequest<{
      siteSettings: SiteSettingsData;
      stickers: StickerPackItem[];
    }>('/api/chat/bootstrap?includeMessages=0&includePresence=0')
      .then((boot) => {
        if (!active) return;
        setSiteSettings(boot.siteSettings);
        setSiteSettingsLoaded(true);
        setStickers(boot.stickers);
        setApiOnline(true);
        if (boot.siteSettings.maintenanceMode) {
          setAllUsers([]);
        } else {
          void apiRequest<{ users: PublicUserSummary[] }>(
            '/api/users?limit=500',
          )
            .then((response) => {
              if (active) setAllUsers(response.users);
            })
            .catch(() => undefined);
        }
      })
      .catch(() => {
        if (active) setSiteSettingsLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [session?.user.id]);

  useEffect(() => {
    if (!session?.user.id || messages.length === 0) return;
    try {
      sessionStorage.setItem(
        `${PUBLIC_CACHE_PREFIX}${session.user.id}`,
        JSON.stringify(messages.slice(-60)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [messages, session?.user.id]);

  useEffect(() => {
    if (
      !session?.token ||
      session.isGuest ||
      !session.permissions.includes('pm:access')
    ) {
      return;
    }
    let active = true;
    void import('./components/PrivateMessagesView')
      .then(({ prefetchPmConversations }) => {
        if (active)
          void prefetchPmConversations(session.user.id, session.token);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [
    session?.isGuest,
    session?.permissions,
    session?.token,
    session?.user.id,
  ]);

  // Socket.IO realtime connection tied to current session token
  useEffect(() => {
    setPublicJoinNotices([]);
    if (!session) return;

    const nextSocket = io(getSocketBaseUrl(), {
      withCredentials: true,
      auth: { token: session.token },
    });
    let kickNoticeShown = false;
    let hasConnectedOnce = false;
    setSocket(nextSocket);

    nextSocket.on('connect', () => {
      setSocketOnline(true);
      if (hasConnectedOnce) {
        void refreshFriendRequests();
        void refreshOpenReportsCount();
        void refreshMyReportOutcomes();
        void refreshQueryUnreadCount();
      }
      hasConnectedOnce = true;
    });
    nextSocket.on('disconnect', (reason) => {
      setSocketOnline(false);
      if (reason === 'io server disconnect' && !kickNoticeShown) {
        notify('Your current chat session was disconnected by staff.', 'error');
      }
    });
    nextSocket.on('connect_error', () => setSocketOnline(false));
    nextSocket.on('account:deleted', () => {
      handleLogout();
      notify('Your account has been permanently deleted.', 'error');
    });
    nextSocket.on('guest:session_expired', () => {
      kickNoticeShown = true;
      handleLogout();
      notify('Your guest session expired. Enter as a guest to continue.');
    });
    nextSocket.on('friends:updated', () => {
      void refreshFriendRequests();
    });
    nextSocket.on('moderation:reports_updated', () => {
      void refreshOpenReportsCount();
    });
    nextSocket.on('support-query:inbox_updated', () => {
      void refreshQueryUnreadCount();
    });
    nextSocket.on('support-query:reply_received', () => {
      void refreshQueryUnreadCount();
    });
    nextSocket.on('female-verification:submissions-updated', () => {
      if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN')
        return;
      void apiRequest<{
        submissions: Array<{ submittedAt: string }>;
      }>('/api/verification/pending', { token: session.token })
        .then(({ submissions }) => {
          const seenAt =
            localStorage.getItem(
              getFemaleVerificationSeenKey(session.user.id, 'pending'),
            ) ?? '';
          setFemaleVerificationUnread(
            submissions.some((item) => item.submittedAt > seenAt),
          );
        })
        .catch((error: unknown) =>
          console.error(
            'Unable to refresh pending voice verification activity.',
            error,
          ),
        );
    });
    nextSocket.on('staff-application:submissions-updated', () => {
      if (session.user.role !== 'OWNER') return;
      latestStaffApplicationAtRef.current = '';
      void apiRequest<{
        applications: Array<{ submittedAt: string }>;
      }>('/api/staff-applications', { token: session.token })
        .then(({ applications }) => {
          const latestAt = applications.reduce(
            (latest, application) =>
              application.submittedAt > latest
                ? application.submittedAt
                : latest,
            '',
          );
          latestStaffApplicationAtRef.current = latestAt;
          const listSeenAt =
            localStorage.getItem(
              getStaffApplicationsSeenKey(session.user.id, 'list'),
            ) ?? '';
          const navigationSeenAt =
            localStorage.getItem(
              getStaffApplicationsSeenKey(session.user.id, 'navigation'),
            ) ?? '';
          setStaffApplicationsUnread(latestAt > listSeenAt);
          setStaffApplicationsNew(latestAt > navigationSeenAt);
        })
        .catch((error: unknown) =>
          console.error('Unable to refresh staff application activity.', error),
        );
    });
    nextSocket.on(
      'moderation:report_received',
      (payload: { report: ReportItem }) => {
        if (payload.report.reporterId !== session.user.id) {
          const profiles = [
            payload.report.reporterProfile,
            payload.report.targetProfile,
          ].filter((profile): profile is ReportProfile => Boolean(profile));
          notify(
            `New report submitted by ${payload.report.reporterUsername}`,
            'info',
            profiles,
            { category: 'moderation' },
          );
        }
      },
    );
    nextSocket.on(
      'moderation:report_outcome',
      (
        payload: ReportActionItem & {
          reportId: string;
          targetUsername: string;
          targetProfile?: ReportProfile;
        },
      ) => {
        notifyReportOutcome(
          payload.reportId,
          payload.targetUsername,
          payload.targetProfile,
          payload,
        );
      },
    );
    nextSocket.on(
      'moderation:user_warning',
      (warning: ModerationWarningNotification) => {
        if (warning.targetUserId !== session.user.id) return;
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        notify(
          `You received a staff warning for ${warning.categoryLabel}${warning.note ? `: ${warning.note}` : ''}.`,
          'error',
          [warning.actorProfile],
          { category: 'warning' },
        );
      },
    );
    nextSocket.on(
      'moderation:higher_staff_action',
      (action: {
        actorUsername: string;
        actorRole: Role;
        targetUsername: string;
        details: string;
        action: string;
        actorProfile?: ReportProfile;
        targetProfile?: ReportProfile;
      }) => {
        const profiles = [action.actorProfile, action.targetProfile].filter(
          (profile): profile is ReportProfile => Boolean(profile),
        );
        notify(
          `${action.actorUsername} (${action.actorRole}) ${action.action} ${action.targetUsername}: ${action.details}`,
          'info',
          profiles,
          { category: 'moderation' },
        );
      },
    );
    nextSocket.on(
      'friend:accepted',
      (payload: { username: string; profile?: PublicUserSummary }) => {
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        const username = payload.username;
        notify(
          `${username} accepted your friend request.`,
          'info',
          profileFromPublicUser(payload.profile),
          { category: 'friend' },
        );
        void refreshFriendRequests();
      },
    );
    nextSocket.on(
      'friend:rejected',
      (payload: { username: string; profile?: PublicUserSummary }) => {
        const username = payload.username;
        notify(
          `${username} declined your friend request.`,
          'info',
          profileFromPublicUser(payload.profile),
          { category: 'friend' },
        );
        void refreshFriendRequests();
      },
    );
    nextSocket.on(
      'notification:gold_received',
      (payload: { amount: number; sender?: PublicUserSummary }) => {
        if (!Number.isFinite(payload.amount) || payload.amount <= 0) return;
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        notify(
          `${payload.sender?.username ?? 'Someone'} shared ${payload.amount.toLocaleString()} Gold with you.`,
          'info',
          profileFromPublicUser(payload.sender),
          { category: 'gold_received' },
        );
      },
    );
    nextSocket.on(
      'notification:confession',
      (payload: {
        id?: unknown;
        text?: unknown;
        targetConfessionId?: unknown;
      }) => {
        if (
          typeof payload.id !== 'string' ||
          typeof payload.text !== 'string' ||
          typeof payload.targetConfessionId !== 'string' ||
          payload.targetConfessionId.length > 128
        ) {
          return;
        }
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        notify(payload.text, 'info', undefined, {
          id: payload.id,
          category: 'confession',
          targetPage: 'rooms',
          targetConfessionId: payload.targetConfessionId,
        });
      },
    );
    nextSocket.on(
      'community:wall_published',
      (publication: {
        authorId?: string;
        authorUsername?: string;
        authorProfile?: ReportProfile;
        contentPreview?: string;
      }) => {
        void refreshCommunityUnread();
        if (publication.authorId === session.user.id) return;
        const authorName =
          publication.authorUsername ??
          publication.authorProfile?.username ??
          'A friend';
        const excerpt = publication.contentPreview?.trim();
        notify(
          excerpt
            ? `${authorName} shared a Friends Wall post: “${excerpt}”`
            : `${authorName} shared a post on Friends Wall.`,
          'info',
          publication.authorProfile ? [publication.authorProfile] : [],
          { category: 'friends_wall', targetPage: 'friends_wall' },
        );
      },
    );
    nextSocket.on(
      'community:news_published',
      (publication: {
        authorId?: string;
        authorUsername?: string;
        authorProfile?: ReportProfile;
        title?: string;
        contentPreview?: string;
        isOfficial?: boolean;
        brandLogo?: boolean;
      }) => {
        void refreshCommunityUnread();
        if (publication.authorId === session.user.id) return;
        const title = publication.title?.trim() || publication.contentPreview;
        const authorName = publication.authorUsername ?? 'YazhiChat Team';
        notify(
          title
            ? `${authorName} posted News: “${title}”`
            : `${authorName} published a News Broadcast.`,
          'info',
          publication.authorProfile ? [publication.authorProfile] : [],
          {
            category: 'news',
            targetPage: 'news',
            brandLogo: publication.brandLogo,
          },
        );
      },
    );

    nextSocket.on('public:history', (history: PublicMessage[]) =>
      setMessages(history),
    );
    nextSocket.on('public:user_joined', (notice: PublicJoinNotice) => {
      if (pageRef.current !== 'chat') return;
      setPublicJoinNotices((current) => {
        const withoutSameUser = current.filter(
          (item) => item.userId !== notice.userId,
        );
        return [...withoutSameUser.slice(-49), notice];
      });
    });
    nextSocket.on('public:message', (msg: PublicMessage) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev.slice(-499), msg];
      });
      if (msg.senderId !== session?.user.id) {
        const soundPreferences = soundPreferencesRef.current;
        if (msg.replyTo && soundPreferences?.mainLoungeReplySounds !== false) {
          playLoungeReplyChime();
        } else if (soundPreferences?.chatSounds !== false) {
          playChatChime();
        }
      }
    });
    nextSocket.on('public:message_updated', (updated: PublicMessage) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m)),
      );
    });
    nextSocket.on(
      'user:likes_updated',
      (update: { userId: string; likesReceived: number }) => {
        setAllUsers((current) =>
          current.map((user) =>
            user.id === update.userId
              ? { ...user, likesReceived: update.likesReceived }
              : user,
          ),
        );
        setSession((current) => {
          if (!current || current.user.id !== update.userId) return current;
          const next = {
            ...current,
            user: { ...current.user, likesReceived: update.likesReceived },
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      },
    );
    nextSocket.on(
      'user:profile_likes_updated',
      (update: { userId: string; profileLikesReceived: number }) => {
        setAllUsers((current) =>
          current.map((user) =>
            user.id === update.userId
              ? { ...user, profileLikesReceived: update.profileLikesReceived }
              : user,
          ),
        );
        setSession((current) => {
          if (!current || current.user.id !== update.userId) return current;
          const next = {
            ...current,
            user: {
              ...current.user,
              profileLikesReceived: update.profileLikesReceived,
            },
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      },
    );
    nextSocket.on(
      'public:message_deleted',
      ({ messageId }: { messageId: string }) => {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      },
    );
    nextSocket.on('presence:update', (list: OnlineUserPresence[]) => {
      setOnlineUsers(list);
    });
    nextSocket.on('presence:joined', (presence: OnlineUserPresence) => {
      setOnlineUsers((current) => [
        ...current.filter((item) => item.userId !== presence.userId),
        presence,
      ]);
    });
    nextSocket.on('presence:changed', (presence: OnlineUserPresence) => {
      setOnlineUsers((current) => {
        const index = current.findIndex(
          (item) => item.userId === presence.userId,
        );
        if (index === -1) return [...current, presence];
        if (current[index] === presence) return current;
        const next = current.slice();
        next[index] = presence;
        return next;
      });
    });
    nextSocket.on(
      'female-verification:status-changed',
      (update: { userId: string; status: FemaleVerificationStatus }) => {
        updateFemaleVerificationStatus(update.userId, update.status);
      },
    );
    nextSocket.on(
      'female-verification:submission-received',
      (activity: { submittedAt: string }) => {
        if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
          return;
        }
        const seenAt =
          localStorage.getItem(
            getFemaleVerificationSeenKey(session.user.id, 'pending'),
          ) ?? '';
        if (activity.submittedAt > seenAt) {
          setFemaleVerificationUnread(true);
        }
      },
    );
    nextSocket.on(
      'staff-application:received',
      (activity: { submittedAt: string }) => {
        if (session.user.role !== 'OWNER') return;
        if (activity.submittedAt > latestStaffApplicationAtRef.current) {
          latestStaffApplicationAtRef.current = activity.submittedAt;
        }
        setStaffApplicationsUnread(true);
        const seenAt =
          localStorage.getItem(
            getStaffApplicationsSeenKey(session.user.id, 'navigation'),
          ) ?? '';
        if (activity.submittedAt > seenAt) {
          setStaffApplicationsNew(true);
        }
      },
    );
    nextSocket.on(
      'female-verification:reviewed',
      (activity: { status: FemaleVerificationStatus; reviewedAt: string }) => {
        if (activity.status === 'verified' || session.user.gender !== 'WOMAN') {
          return;
        }
        const seenAt =
          localStorage.getItem(
            getFemaleVerificationSeenKey(session.user.id, 'reviewed'),
          ) ?? '';
        if (activity.reviewedAt > seenAt) {
          setFemaleVerificationUnread(true);
        }
      },
    );
    nextSocket.on('presence:left', ({ userId }: { userId: string }) => {
      setOnlineUsers((current) =>
        current.some((item) => item.userId === userId)
          ? current.filter((item) => item.userId !== userId)
          : current,
      );
    });
    nextSocket.on(
      'user:identity_updated',
      (identity: {
        userId: string;
        username: string;
        tagline: string;
        chatDisplay: NonNullable<PublicUserSummary['chatDisplay']>;
      }) => {
        setAllUsers((current) =>
          current.map((user) =>
            user.id === identity.userId
              ? {
                  ...user,
                  username: identity.username,
                  tagline: identity.tagline,
                  chatDisplay: identity.chatDisplay,
                }
              : user,
          ),
        );
        setSession((current) => {
          if (!current || current.user.id !== identity.userId) return current;
          const next = {
            ...current,
            user: {
              ...current.user,
              username: identity.username,
              tagline: identity.tagline,
              chatDisplay: identity.chatDisplay,
            },
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      },
    );
    nextSocket.on('room:settings', (next: SiteSettingsData) => {
      setSiteSettings(next);
      if (next.maintenanceMode) {
        setMessages([]);
        setOnlineUsers([]);
        setAllUsers([]);
        const token = session.token;
        void apiRequest<SessionState>('/api/auth/me', {
          token,
        })
          .then((me) => {
            setSession((current) => {
              if (current?.token !== token) return current;
              const hydrated = { ...me, token: me.token || token };
              localStorage.setItem(STORAGE_KEY, JSON.stringify(hydrated));
              return hydrated;
            });
            if (
              me.staffRoomAccess &&
              me.permissions.includes('moderation:reports')
            ) {
              nextSocket.emit('staff-room:join');
            }
          })
          .catch(() => {
            setSession((current) => {
              if (current?.token !== token) return current;
              const revoked = { ...current, staffRoomAccess: false };
              localStorage.setItem(STORAGE_KEY, JSON.stringify(revoked));
              return revoked;
            });
          });
      } else {
        nextSocket.emit('public:join');
        if (session.permissions.includes('moderation:reports')) {
          nextSocket.emit('staff-room:join');
        }
        void apiRequest<{ users: PublicUserSummary[] }>('/api/users?limit=500')
          .then((response) => setAllUsers(response.users))
          .catch(() => undefined);
      }
    });
    nextSocket.on('staff-room:access-revoked', () => {
      setSession((current) => {
        if (!current?.staffRoomAccess) return current;
        const revoked = { ...current, staffRoomAccess: false };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(revoked));
        return revoked;
      });
    });
    nextSocket.on('permissions:updated', async () => {
      try {
        const updatedSession = await apiRequest<SessionState>('/api/auth/me', {
          token: session.token,
        });
        setSession((current) => {
          if (!current || current.token !== session.token) return current;
          const next = {
            ...updatedSession,
            token: updatedSession.token || current.token,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      } catch (error) {
        console.error(
          'Unable to refresh permissions after a matrix change.',
          error,
        );
      }
    });

    nextSocket.on(
      'notification:profile_like_received',
      (payload: { actor?: PublicUserSummary }) => {
        notify(
          payload.actor
            ? `${payload.actor.username} liked your profile`
            : 'Someone liked your profile',
          'info',
          profileFromPublicUser(payload.actor),
          { category: 'profile_like' },
        );
      },
    );
    nextSocket.on(
      'notification:owner_message',
      (payload: {
        id?: string;
        ownerId?: string;
        sentAt?: string;
        message: string;
      }) => {
        if (typeof payload.message !== 'string' || !payload.message.trim()) {
          return;
        }
        notify(`Message from Owner: ${payload.message.trim()}`, 'info', [], {
          category: 'owner_message',
          brandLogo: true,
          read: payload.ownerId === session.user.id,
          ...(payload.id ? { id: payload.id } : {}),
        });
      },
    );
    nextSocket.on('account:role', async (payload: { role: Role }) => {
      notify(`Your role changed to ${payload.role}.`, 'info', undefined, {
        category: 'role_change',
      });
      try {
        const updatedSession = await apiRequest<SessionState>('/api/auth/me', {
          token: session.token,
        });
        setSession((current) => {
          if (!current || current.token !== session.token) return current;
          const next = {
            ...updatedSession,
            token: updatedSession.token || current.token,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      } catch (error) {
        console.error(
          'Unable to refresh the session after a role change.',
          error,
        );
      }
    });
    nextSocket.on('account:level_up', (payload: { level: number }) => {
      if (!Number.isInteger(payload.level) || payload.level < 1) return;
      if (soundPreferencesRef.current?.notificationSounds !== false) {
        playNotificationChime();
      }
      notify(`You have reached level ${payload.level}!`, 'info', undefined, {
        category: 'level_up',
        id: `level-up-${payload.level}`,
      });
    });

    nextSocket.on('mention:notify', () => {
      const soundPreferences = soundPreferencesRef.current;
      if (
        soundPreferences?.mentionAlerts !== false &&
        soundPreferences?.usernameSounds !== false
      ) {
        playMentionChime();
      }
    });

    nextSocket.on(
      'pm:receive',
      (payload: {
        sender?: PublicUserSummary;
        totalUnread?: number;
        message?: PrivateMessageItem;
      }) => {
        if (
          payload.message?.recipientId === session.user.id &&
          payload.message.id
        ) {
          cacheIncomingPrivateMessage(session.user.id, payload.message);
          nextSocket.emit('pm:delivered', { messageId: payload.message.id });
        }
        if (payload.sender?.id === minimizedPmPeerRef.current?.id) {
          setMinimizedPmHasUnread(true);
        }
        setSession((prev) => {
          if (!prev) return prev;
          const unreadPmCount = Number.isFinite(payload.totalUnread)
            ? Math.max(0, payload.totalUnread ?? 0)
            : prev.unreadPmCount + 1;
          return { ...prev, unreadPmCount };
        });
        if (soundPreferencesRef.current?.privateSounds !== false) {
          requestAnimationFrame(() => {
            playPmChime();
          });
        }
        const senderName = payload.sender?.username;
        notify(
          senderName
            ? `${senderName} sent you a private message`
            : 'New private message received',
          'info',
          profileFromPublicUser(payload.sender),
          {
            id: payload.message?.id
              ? `private_message:${payload.message.id}`
              : undefined,
            category: 'private_message',
            targetPage: 'pm',
          },
        );
      },
    );
    nextSocket.on(
      'pm:conversation_deleted',
      (payload: { peerId: string; totalUnread: number }) => {
        if (minimizedPmPeerRef.current?.id === payload.peerId) {
          setMinimizedPmPeer(null);
          setMinimizedPmHasUnread(false);
        }
        setSession((current) =>
          current
            ? { ...current, unreadPmCount: payload.totalUnread }
            : current,
        );
      },
    );
    nextSocket.on(
      'pm:message_deleted',
      (payload: { peerId: string; messageId: string; totalUnread: number }) => {
        removeCachedPrivateMessage(
          session.user.id,
          payload.peerId,
          payload.messageId,
        );
        setSession((current) =>
          current
            ? { ...current, unreadPmCount: payload.totalUnread }
            : current,
        );
      },
    );
    nextSocket.on(
      'gift:received',
      ({ gift, sender }: { gift: GiftRecord; sender?: PublicUserSummary }) => {
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        notify(
          `${gift.senderUsername} sent you ${gift.giftEmoji} ${gift.giftName}`,
          'info',
          profileFromPublicUser(sender),
          { category: 'gift', gift },
        );
      },
    );

    nextSocket.on(
      'account:status',
      (payload: {
        status: PublicUserSummary['status'];
        reason?: string;
        mutedUntil?: string;
        restrictedUntil?: string;
        kickedUntil?: string;
      }) => {
        if (soundPreferencesRef.current?.notificationSounds !== false) {
          playNotificationChime();
        }
        if (payload.status === 'banned') {
          notify(
            payload.reason || 'Your account has been suspended',
            'error',
            undefined,
            { category: 'account' },
          );
          handleLogout();
        } else if (payload.status === 'restricted' && payload.restrictedUntil) {
          const access: TemporaryAccessInfo = {
            kind: 'restriction',
            until: payload.restrictedUntil,
            reason: payload.reason || 'Your account is temporarily restricted',
          };
          persistTemporaryAccessInfo(access);
          setTemporaryAccess(access);
          handleLogout();
        } else if (payload.status === 'muted') {
          setSession((current) =>
            current
              ? {
                  ...current,
                  user: {
                    ...current.user,
                    status: 'muted',
                    mutedUntil: payload.mutedUntil,
                    restrictionReason: payload.reason,
                  },
                }
              : current,
          );
          notify(
            payload.reason || 'Your account is temporarily muted',
            'error',
            undefined,
            { category: 'mute' },
          );
        } else {
          persistTemporaryAccessInfo(null);
          setTemporaryAccess(null);
          setSession((current) =>
            current
              ? {
                  ...current,
                  user: {
                    ...current.user,
                    status: payload.status,
                    mutedUntil: undefined,
                    restrictedUntil: undefined,
                    restrictionReason: undefined,
                  },
                }
              : current,
          );
          notify(
            `Account status updated: ${payload.status}`,
            'error',
            undefined,
            { category: 'account' },
          );
        }
      },
    );
    nextSocket.on(
      'account:kicked',
      (payload: {
        actorUsername: string;
        reason: string;
        kickedUntil?: string;
      }) => {
        kickNoticeShown = true;
        if (payload.kickedUntil) {
          const access: TemporaryAccessInfo = {
            kind: 'kick',
            until: payload.kickedUntil,
            reason: payload.reason || `Kicked by ${payload.actorUsername}`,
          };
          persistTemporaryAccessInfo(access);
          setTemporaryAccess(access);
          handleLogout();
        } else {
          notify(
            `Kicked by ${payload.actorUsername}. ${payload.reason}`,
            'error',
            undefined,
            { category: 'account' },
          );
        }
      },
    );

    nextSocket.on('call:incoming', () => {
      if (soundPreferencesRef.current?.callSounds !== false) playCallChime();
    });

    return () => {
      nextSocket.disconnect();
      setSocket(null);
      setSocketOnline(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.token]);

  function closeWelcomeRules() {
    if (
      welcomeRulesMode === 'login' &&
      !ALLOW_EARLY_WELCOME_RULES_DISMISSAL &&
      welcomeSecondsLeft > 0
    ) {
      return;
    }
    setWelcomeRulesMode(null);
    setWelcomeSecondsLeft(WELCOME_RULES_SECONDS);
    window.requestAnimationFrame(() => rulesLogoButtonRef.current?.focus());
  }

  function handleAuthenticated(
    nextSession: SessionState,
    source: 'login' | 'register' | 'guest' = 'login',
  ) {
    persistTemporaryAccessInfo(null);
    setTemporaryAccess(null);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    setCanSwitchToAdultsRoom(false);
    setLoungePreference(
      nextSession.isGuest
        ? 'main_lounge'
        : (readSavedLoungePreference(nextSession.user.id) ?? 'main_lounge'),
    );
    const history = nextSession.isGuest
      ? []
      : readNotificationHistory(nextSession.user.id);
    notificationItemsRef.current = history;
    setNotifications(history);
    setSession(nextSession);
    setFemaleVerificationUnread(false);
    setDailyStreakPreviewOpen(false);
    setDailyStreakPopupReason(null);
    setWelcomeSecondsLeft(WELCOME_RULES_SECONDS);
    setWelcomeRulesMode(nextSession.isGuest ? 'login' : null);
    setNotificationsOpen(false);
    setProfileTargetId(nextSession.user.id);
    setPage('chat');
    setFemaleVerificationLanguage('en');
    setFemaleVerificationWelcomeOpen(
      source === 'register' &&
        nextSession.user.gender === 'WOMAN' &&
        nextSession.user.femaleVerificationStatus !== 'verified',
    );
  }

  function openFemaleVerificationFromWelcome() {
    setFemaleVerificationWelcomeOpen(false);
    setNavDrawerPage('female-verification');
    recordNavigationExpansion();
    setNavExpanded(true);
  }

  function handleStaffRoomAuthenticated(nextSession: SessionState) {
    persistTemporaryAccessInfo(null);
    setTemporaryAccess(null);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
    setCanSwitchToAdultsRoom(false);
    setLoungePreference(
      readSavedLoungePreference(nextSession.user.id) ?? 'main_lounge',
    );
    setSession(nextSession);
    setDailyStreakPreviewOpen(false);
    setDailyStreakPopupReason(null);
    setProfileTargetId(nextSession.user.id);
    setPage('staff-room');
  }

  async function handleDailyStreakClaim(action: 'claim' | 'restore' | 'reset') {
    if (!session?.token || dailyStreakClaiming) return;
    setDailyStreakClaiming(true);
    setDailyStreakError('');
    const timeZone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
    try {
      const response = await apiRequest<{
        awardedGold: number;
        capped: boolean;
        restored: boolean;
        restoreCost: number;
        streakDays: number;
        user: PublicUserSummary;
      }>('/api/rewards/daily-checkin', {
        method: 'POST',
        token: session.token,
        body: { action, timeZone },
      });
      const updatedSession = { ...session, user: response.user };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedSession));
      setSession(updatedSession);
      setDailyStreakPreviewOpen(false);
      const popupReason = dailyStreakPopupReason;
      setDailyStreakPopupReason(null);
      if (popupReason === 'login') {
        setWelcomeSecondsLeft(WELCOME_RULES_SECONDS);
        setWelcomeRulesMode('login');
      }
      notify(
        `Claimed +${response.awardedGold} Gold! Streak is now ${response.streakDays} days.${response.restored ? ' Your streak was restored.' : ''}`,
      );
    } catch (error) {
      setDailyStreakError(
        error instanceof Error ? error.message : 'Daily check-in unavailable',
      );
    } finally {
      setDailyStreakClaiming(false);
    }
  }

  async function disableMaintenanceMode() {
    if (!session) return;
    try {
      const response = await apiRequest<{ siteSettings: SiteSettingsData }>(
        '/api/moderation/config/site',
        {
          method: 'PUT',
          token: session.token,
          body: { ...siteSettings, maintenanceMode: false },
        },
      );
      setSiteSettings(response.siteSettings);
      setPage('chat');
      notify('Maintenance mode ended');
    } catch (error) {
      notify(
        error instanceof Error ? error.message : 'Could not end maintenance',
        'error',
      );
    }
  }

  function handleLogout() {
    stopBgmPlayback();
    localStorage.removeItem(STORAGE_KEY);
    setCanSwitchToAdultsRoom(false);
    setSession(null);
    setFemaleVerificationUnread(false);
    setPmInboxOpen(false);
    setDailyStreakPreviewOpen(false);
    setWelcomeRulesMode(null);
    setMinimizedPmPeer(null);
    setMinimizedPmHasUnread(false);
    setPmInitialPeerId(null);
    notificationItemsRef.current = [];
    setNotifications([]);
    setNotificationsOpen(false);
    setPage('chat');
  }

  function navigateToOwnProfile(action: ProfileQuickAction['action']) {
    if (!session) return;
    setAccountMenuOpen(false);

    if (action === 'view') {
      setProfileQuickAction(null);
      setProfileTargetId(session.user.id);
      setPage('profile');
      return;
    }

    profileQuickActionIdRef.current += 1;
    setProfileQuickAction({
      action,
      requestId: profileQuickActionIdRef.current,
    });
    setPage('chat');
  }

  function collapseNavShortcuts() {
    setNavDrawerPage(null);
    setNavExpanded(false);
  }

  function openNavigationDrawerPage(nextPage: NavigationDrawerPage) {
    setNavDrawerPage(nextPage);
  }

  function navigateFromExpandedNav(nextPage: AppPage) {
    if (nextPage === 'staff') setStaffActionSelected(false);
    setPage(nextPage);
    collapseNavShortcuts();
  }

  function openStaffConsoleAction(tab: StaffTab) {
    setStaffConsoleTab(tab);
    setStaffActionSelected(true);
    setPage('staff');
    setPmInboxOpen(false);
    setReportsOpen(false);
    setOnlineUsersOpen(false);
    setFriendRequestsOpen(false);
    setNotificationsOpen(false);
    setAccountMenuOpen(false);
    collapseNavShortcuts();
  }

  function openInbox() {
    pmReturnToInboxSheetRef.current = false;
    setPmInitialPeerId(null);
    setPmInboxOpen(true);
    setOnlineUsersOpen(false);
    setFriendRequestsOpen(false);
    setNotificationsOpen(false);
    setReportsOpen(false);
  }

  function closePmInboxSheet() {
    if (pmInboxOpen) {
      setPmInboxOpen(false);
      return;
    }
    if (pageRef.current !== 'pm' || pmMobileThreadOpenRef.current) return;
    setPmInitialPeerId(null);
    setPage('chat');
  }

  function toggleOnlineUsersSheet() {
    const opening = !onlineUsersOpen;
    setOnlineUsersOpen(opening);
    if (opening) {
      setFriendRequestsOpen(false);
      setNotificationsOpen(false);
      setReportsOpen(false);
      closePmInboxSheet();
    }
  }

  function openReportsSheet() {
    setReportsOpen(true);
    setNotificationsOpen(false);
    setFriendRequestsOpen(false);
    setOnlineUsersOpen(false);
    closePmInboxSheet();
  }

  function toggleReportsSheet() {
    if (reportsOpen) {
      setReportsOpen(false);
    } else {
      openReportsSheet();
    }
  }

  async function handleFriendRequestAction(
    userId: string,
    action: 'accept' | 'remove',
  ) {
    setFriendRequestBusyId(userId);
    try {
      await apiRequest(
        `/api/users/friends/requests/${encodeURIComponent(userId)}${action === 'accept' ? '/accept' : ''}`,
        {
          method: action === 'accept' ? 'POST' : 'DELETE',
          token: session?.token,
        },
      );
      await refreshFriendRequests();
      if (action === 'accept') notify('Friend request accepted.');
    } catch (err) {
      notify(
        err instanceof Error
          ? `Could not ${action === 'accept' ? 'accept' : 'remove'} friend request: ${err.message}`
          : 'Could not update friend request',
        'error',
      );
    } finally {
      setFriendRequestBusyId(null);
    }
  }

  function resumeMinimizedPmChat() {
    if (!minimizedPmPeer) return;
    setMinimizedPmHasUnread(false);
    setPmInitialPeerId(minimizedPmPeer.id);
    setPage('pm');
  }

  function handleUserUpdated(
    updatedUser: PublicUserSummary,
    tierOrPrefs?: TierAllowance | UserPreferences,
  ) {
    setMessages((current) =>
      current.map((message) =>
        message.senderId === updatedUser.id
          ? {
              ...message,
              senderAvatarUrl: updatedUser.avatarUrl,
              senderRole: updatedUser.role,
              senderGender: updatedUser.gender,
            }
          : message,
      ),
    );
    setAllUsers((current) =>
      current.map((user) => (user.id === updatedUser.id ? updatedUser : user)),
    );
    setOnlineUsers((current) =>
      current.map((user) =>
        user.userId === updatedUser.id
          ? {
              ...user,
              avatarUrl: updatedUser.avatarUrl,
              role: updatedUser.role,
              gender: updatedUser.gender,
              chatDisplay: updatedUser.chatDisplay,
            }
          : user,
      ),
    );
    setMinimizedPmPeer((current) =>
      current?.id === updatedUser.id ? updatedUser : current,
    );
    setSession((prev) => {
      if (!prev) return prev;
      const isTier = tierOrPrefs && 'gifsPerDay' in tierOrPrefs;
      const next: SessionState = {
        ...prev,
        user: updatedUser,
        tierAllowance: isTier
          ? (tierOrPrefs as TierAllowance)
          : prev.tierAllowance,
        preferences:
          tierOrPrefs && !isTier
            ? (tierOrPrefs as UserPreferences)
            : prev.preferences,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }

  if (temporaryAccess) {
    return (
      <Suspense
        fallback={
          <main className="site-status-loading" aria-live="polite">
            <LoadingIndicator label="Loading YazhiChat…" />
          </main>
        }
      >
        <TemporaryAccessScreen
          access={temporaryAccess}
          onReturnToSignIn={clearTemporaryAccess}
        />
      </Suspense>
    );
  }

  const isStaff = Boolean(session?.permissions.includes('moderation:reports'));
  const isQueryStaff =
    session?.user.role === 'OWNER' || session?.user.role === 'ADMIN';
  const canReviewFemaleVerification =
    session?.user.role === 'OWNER' || session?.user.role === 'ADMIN';
  const queryNavigationLabel = isQueryStaff ? 'Query Inbox' : 'Raise Query';
  const queryUnreadDescription = isQueryStaff
    ? `${queryUnreadCount} unanswered quer${queryUnreadCount === 1 ? 'y' : 'ies'}`
    : `${queryUnreadCount} new repl${queryUnreadCount === 1 ? 'y' : 'ies'}`;
  const navCurrentCounts = navNotificationCountsRef.current;
  const navHasPendingNotifications =
    rewardNotificationCounts.unclaimedCount > 0 ||
    communityUnread.friends_wall > 0 ||
    communityUnread.news > 0 ||
    queryUnreadCount > 0 ||
    staffApplicationsUnread ||
    staffApplicationsNew;
  const navHasNewNotifications =
    navCurrentCounts.rewards > navNotificationBaseline.rewards ||
    navCurrentCounts.friendsWall > navNotificationBaseline.friendsWall ||
    navCurrentCounts.news > navNotificationBaseline.news ||
    navCurrentCounts.queries > navNotificationBaseline.queries ||
    staffApplicationsNew;
  const navNotificationTone = !navHasPendingNotifications
    ? null
    : navHasNewNotifications
      ? 'new'
      : 'unseen';
  const navNotificationDescription =
    navNotificationTone === 'new'
      ? 'new notifications available'
      : navNotificationTone === 'unseen'
        ? 'unseen notifications in navigation'
        : '';

  if (siteSettings.maintenanceMode && !(isStaff && session?.staffRoomAccess)) {
    return (
      <Suspense
        fallback={
          <main className="site-status-loading" aria-live="polite">
            <LoadingIndicator label="Loading YazhiChat…" />
          </main>
        }
      >
        <MaintenanceScreen onAuthenticated={handleStaffRoomAuthenticated} />
      </Suspense>
    );
  }

  if (siteSettings.maintenanceMode && session && isStaff) {
    return (
      <main className="staff-room-maintenance-shell">
        <Suspense
          fallback={
            <div className="site-status-loading" aria-live="polite">
              <LoadingIndicator label="Loading Staff Lounge…" />
            </div>
          }
        >
          <StaffLoungeView
            session={session}
            socket={socket}
            onLeave={handleLogout}
            leaveLabel="Sign out"
            onDisableMaintenance={
              session.user.role === 'OWNER'
                ? () => void disableMaintenanceMode()
                : undefined
            }
          />
        </Suspense>
      </main>
    );
  }

  if (!session) {
    return (
      <Suspense
        fallback={
          <main className="site-status-loading" aria-live="polite">
            <LoadingIndicator label="Loading YazhiChat…" />
          </main>
        }
      >
        <AuthGate onAuthenticated={handleAuthenticated} apiOnline={apiOnline} />
      </Suspense>
    );
  }

  const pendingFriendRequests =
    friendRequests.incomingRequests.length +
    friendRequests.outgoingRequests.length;

  function renderPrivateMessagesView(inboxOnly: boolean) {
    return (
      <PrivateMessagesView
        session={session!}
        onOpenFm={openFmRadio}
        socket={socket}
        onlineUsers={onlineUsers}
        allUsers={
          page === 'rooms' &&
          selectedCommunityRoom === 'adults_only' &&
          adultsOnlyMemberIds
            ? allUsers.filter((u) => adultsOnlyMemberIds.has(u.id))
            : allUsers
        }
        allowedUserIds={
          page === 'rooms' && selectedCommunityRoom === 'adults_only'
            ? adultsOnlyMemberIds
            : null
        }
        stickers={stickers}
        showOnlineUsers={onlineUsersOpen}
        onToggleOnlineUsers={toggleOnlineUsersSheet}
        onCloseOnlineUsers={() => setOnlineUsersOpen(false)}
        onOpenProfile={(userId) => {
          setPmInboxOpen(false);
          setProfileTargetId(userId);
          setPage('profile');
        }}
        initialPeerId={inboxOnly ? null : pmInitialPeerId}
        onUnreadCountChange={(count) =>
          setSession((prev) =>
            prev ? { ...prev, unreadPmCount: count } : prev,
          )
        }
        onMinimizedPmRead={(peerId) => {
          if (minimizedPmPeerRef.current?.id === peerId) {
            setMinimizedPmHasUnread(false);
          }
        }}
        onSwitchAccount={handleLogout}
        onMinimizeChat={(peer) => {
          setMinimizedPmPeer(peer);
          setMinimizedPmHasUnread(false);
          setPmInitialPeerId(peer.id);
          setPmInboxOpen(false);
          setPage('chat');
        }}
        onCloseChat={(peerId) => {
          if (minimizedPmPeerRef.current?.id === peerId) {
            setMinimizedPmPeer(null);
            setMinimizedPmHasUnread(false);
          }
          setPmInitialPeerId(null);
          setPmInboxOpen(false);
          setPage('chat');
        }}
        onReportUser={(user) => {
          setPmInboxOpen(false);
          setReportTargetUser(user);
        }}
        onConversationDeleted={(peerId) => {
          setPmInitialPeerId((current) =>
            current === peerId ? null : current,
          );
        }}
        onMobileThreadOpenChange={updatePmMobileThreadState}
        initialInboxOnly={inboxOnly}
        inboxBackdropExternal={inboxOnly}
        onCloseInbox={() => setPmInboxOpen(false)}
        onOpenInboxThread={(userId) => {
          pmReturnToInboxSheetRef.current = true;
          setPmInboxOpen(false);
          setPmInitialPeerId(userId);
          setPage('pm');
        }}
        onNotify={notify}
      />
    );
  }

  return (
    <div className="app-shell" inert={Boolean(welcomeRulesMode)}>
      {femaleVerificationWelcomeOpen && (
        <div
          className="female-verification-welcome-backdrop"
          role="presentation"
        >
          <section
            className="female-verification-welcome"
            lang={femaleVerificationLanguage}
            role="dialog"
            aria-modal="true"
            aria-labelledby="female-verification-welcome-title"
          >
            <div className="female-verification-welcome-topline">
              <div className="female-verification-welcome-icon">
                <Mic size={22} />
              </div>
              <button
                type="button"
                className="female-verification-language-toggle"
                onClick={() =>
                  setFemaleVerificationLanguage((current) =>
                    current === 'en' ? 'ta' : 'en',
                  )
                }
                aria-label={
                  femaleVerificationLanguage === 'en'
                    ? 'Read these instructions in Tamil'
                    : 'Read these instructions in English'
                }
              >
                <Languages size={16} />
                {femaleVerificationLanguage === 'en' ? 'தமிழ்' : 'English'}
              </button>
            </div>
            <h2 id="female-verification-welcome-title">
              {femaleVerificationLanguage === 'en'
                ? 'Verify your account'
                : 'உங்கள் கணக்கைச் சரிபார்க்கவும்'}
            </h2>
            <p>
              {femaleVerificationLanguage === 'en'
                ? 'Your account was registered with Woman selected. Open verification from the three-bar menu and read a short random phrase for owner/admin review.'
                : 'பதிவின்போது பெண் என்பதைத் தேர்ந்தெடுத்துள்ளீர்கள். மூன்று கோடு மெனுவிலிருந்து சரிபார்ப்பைத் திறந்து, உரிமையாளர் அல்லது நிர்வாகி மதிப்பாய்வுக்காக வழங்கப்படும் சீரற்ற குறுகிய வாக்கியத்தை வாசிக்கவும்.'}
            </p>
            <p className="female-verification-welcome-warning">
              {femaleVerificationLanguage === 'en'
                ? 'Until approved, your account stays unverified. A failed check alone does not ban you; evidence of deliberate impersonation or fraud may lead to immediate account action after review.'
                : 'உங்கள் சரிபார்ப்பு அங்கீகரிக்கப்படும் வரை கணக்கு சரிபார்க்கப்படாததாக இருக்கும். ஒரு தோல்வியடைந்த முயற்சி மட்டும் தானாகத் தடை செய்யாது; திட்டமிட்ட போலி அடையாளம் அல்லது மோசடிக்கான ஆதாரம் மதிப்பாய்வுக்குப் பிறகு உடனடி கணக்கு நடவடிக்கைக்கு வழிவகுக்கலாம்.'}
            </p>
            <div className="female-verification-welcome-actions">
              <button
                type="button"
                className="female-verification-welcome-primary"
                onClick={openFemaleVerificationFromWelcome}
              >
                {femaleVerificationLanguage === 'en'
                  ? 'Go to verification'
                  : 'சரிபார்ப்புக்குச் செல்லவும்'}
              </button>
              <button
                type="button"
                className="female-verification-welcome-secondary"
                onClick={() => setFemaleVerificationWelcomeOpen(false)}
              >
                {femaleVerificationLanguage === 'en'
                  ? 'Continue unverified'
                  : 'சரிபார்க்கப்படாமல் தொடரவும்'}
              </button>
            </div>
          </section>
        </div>
      )}
      <nav
        id="primary-navigation"
        ref={navDrawerRef}
        className={`nav-rail ${navExpanded ? 'open' : ''}${navDrawerPage ? ' has-page' : ''}`}
        aria-label="Primary navigation"
        aria-hidden={!navExpanded}
        inert={!navExpanded}
      >
        {navDrawerPage ? (
          <div className="nav-drawer-page">
            <header className="nav-drawer-page-toolbar">
              <button
                ref={navDrawerBackButtonRef}
                type="button"
                className="nav-drawer-page-back"
                onClick={() => setNavDrawerPage(null)}
                aria-label="Back to navigation menu"
              >
                <ChevronLeft size={18} />
                <span>Menu</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={collapseNavShortcuts}
                aria-label="Close navigation"
                title="Close navigation"
              >
                <X size={16} />
              </button>
            </header>
            <div className="nav-drawer-page-content">
              <Suspense
                fallback={
                  <div className="site-status-loading" aria-live="polite">
                    <LoadingIndicator label="Loading…" />
                  </div>
                }
              >
                {navDrawerPage === 'rewards' && (
                  <RewardsView
                    session={session}
                    onUserUpdated={(user, tier) =>
                      handleUserUpdated(user, tier)
                    }
                    onRewardsViewed={() => void markRewardNotificationsViewed()}
                    onNotify={notify}
                  />
                )}
                {navDrawerPage === 'female-verification' && session && (
                  <FemaleVerificationView
                    session={session}
                    initialLanguage={femaleVerificationLanguage}
                    onLanguageChanged={setFemaleVerificationLanguage}
                    onVerificationViewed={markFemaleVerificationViewed}
                    onStatusChanged={updateFemaleVerificationStatus}
                    onNotify={notify}
                  />
                )}
                {navDrawerPage === 'staff-application' &&
                  session &&
                  session.user.role !== 'GUEST' &&
                  session.user.role !== 'OWNER' &&
                  siteSettings.staffApplicationsEnabled &&
                  Object.values(siteSettings.staffApplicationVacancies).some(
                    (vacancies) => vacancies > 0,
                  ) && (
                    <StaffApplicationView
                      session={session}
                      vacancies={siteSettings.staffApplicationVacancies}
                      onNotify={notify}
                    />
                  )}
                {navDrawerPage === 'rooms' && (
                  <CommunitiesView
                    mode="sheet"
                    activeRoom={page === 'rooms' ? selectedCommunityRoom : null}
                    socket={socket}
                    token={session?.token ?? null}
                    onSelectRoom={(room) => {
                      setSelectedCommunityRoom(room);
                      setNavDrawerPage(null);
                      setNavExpanded(false);
                      setPage('rooms');
                    }}
                    onSelectMainLounge={() => {
                      setNavDrawerPage(null);
                      setNavExpanded(false);
                      selectLounge('main_lounge');
                    }}
                  />
                )}
                {navDrawerPage === 'friends_wall' && (
                  <CommunityFeedView
                    key="nav-friends-wall"
                    feed="friends_wall"
                    session={session}
                    onNotify={notify}
                    onFeedRead={handleCommunityFeedRead}
                    onOpenProfile={(uid) => {
                      setProfileTargetId(uid);
                      setPage('profile');
                      collapseNavShortcuts();
                    }}
                    socket={socket}
                  />
                )}
                {navDrawerPage === 'news' && (
                  <CommunityFeedView
                    key="nav-news"
                    feed="news"
                    session={session}
                    onNotify={notify}
                    onFeedRead={handleCommunityFeedRead}
                    onOpenProfile={(uid) => {
                      setProfileTargetId(uid);
                      setPage('profile');
                      collapseNavShortcuts();
                    }}
                    socket={socket}
                  />
                )}
                {navDrawerPage === 'query-inbox' && isQueryStaff && (
                  <QueryCenterView
                    mode="inbox"
                    session={session}
                    onNotify={notify}
                    socket={socket}
                    inDrawer
                  />
                )}
                {navDrawerPage === 'raise-query' && !isQueryStaff && (
                  <QueryCenterView
                    mode="sender"
                    session={session}
                    onNotify={notify}
                    onSenderQueriesRead={handleSenderQueriesRead}
                    socket={socket}
                    inDrawer
                  />
                )}
                {navDrawerPage === 'premium' && (
                  <section className="page-scroll">
                    <div className="page-container">
                      <div className="card-elevated premium-preview-card">
                        <Sparkles size={22} aria-hidden="true" />
                        <div>
                          <h2>Explore Premium</h2>
                          <p>
                            Premium features are being prepared. Check back soon
                            for details.
                          </p>
                        </div>
                      </div>
                    </div>
                  </section>
                )}
              </Suspense>
            </div>
          </div>
        ) : (
          <>
            <div className="nav-rail-top">
              {isStaff && (
                <button
                  ref={firstNavShortcutRef}
                  type="button"
                  className={`rail-btn ${page === 'staff-room' ? 'active' : ''}`}
                  onClick={() => navigateFromExpandedNav('staff-room')}
                  title="Staff Lounge"
                  aria-label="Staff Lounge"
                >
                  <DoorOpen size={19} />
                  <span className="nav-rail-label">Staff Lounge</span>
                </button>
              )}

              {isStaff && (
                <button
                  type="button"
                  className={`rail-btn ${page === 'staff' ? 'active' : ''}`}
                  onClick={() => navigateFromExpandedNav('staff')}
                  title="Staff"
                  aria-label="Staff"
                >
                  <Shield size={19} />
                  <span className="nav-rail-label">Staff</span>
                </button>
              )}
            </div>

            <div className="nav-shortcuts-panel" aria-hidden={!navExpanded}>
              <button
                ref={!isStaff ? firstNavShortcutRef : undefined}
                type="button"
                className={`nav-shortcut-btn ${
                  page === 'games' ? 'active' : ''
                }`}
                title="Game Room"
                aria-label="Game Room"
                onClick={() => navigateFromExpandedNav('games')}
                tabIndex={navExpanded ? 0 : -1}
              >
                <Gamepad2 size={19} />
                <span className="nav-rail-label">Game Room</span>
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${navDrawerPage === 'rooms' || page === 'rooms' ? 'active' : ''}`}
                onClick={() => openNavigationDrawerPage('rooms')}
                title="Rooms"
                aria-label="Rooms"
                tabIndex={navExpanded ? 0 : -1}
              >
                <DoorOpen size={19} />
                <span className="nav-rail-label">Rooms</span>
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${navDrawerPage === 'friends_wall' ? 'active' : ''}`}
                onClick={() => openNavigationDrawerPage('friends_wall')}
                title={
                  communityUnread.friends_wall > 0
                    ? `Friends Wall, ${communityUnread.friends_wall} unread`
                    : 'Friends Wall'
                }
                aria-label="Friends Wall"
                tabIndex={navExpanded ? 0 : -1}
              >
                <Users size={19} />
                <span className="nav-rail-label">Friends Wall</span>
                {communityUnread.friends_wall > 0 && (
                  <span className="nav-shortcut-unread" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${navDrawerPage === 'news' ? 'active' : ''}`}
                onClick={() => openNavigationDrawerPage('news')}
                title={
                  communityUnread.news > 0
                    ? `News Broadcast, ${communityUnread.news} unread`
                    : 'News Broadcast'
                }
                aria-label="News Broadcast"
                tabIndex={navExpanded ? 0 : -1}
              >
                <Megaphone size={19} />
                <span className="nav-rail-label">News Broadcast</span>
                {communityUnread.news > 0 && (
                  <span className="nav-shortcut-unread" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${page === 'leaderboards' ? 'active' : ''}`}
                onClick={() => navigateFromExpandedNav('leaderboards')}
                title="Leaderboard"
                aria-label="Leaderboard"
                tabIndex={navExpanded ? 0 : -1}
              >
                <Trophy size={19} />
                <span className="nav-rail-label">Leaderboard</span>
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${navDrawerPage === 'rewards' ? 'active' : ''}`}
                onClick={() => openNavigationDrawerPage('rewards')}
                title={
                  rewardNotificationCounts.unclaimedCount > 0
                    ? `Rewards, ${rewardNotificationCounts.unclaimedCount} unclaimed`
                    : 'Rewards'
                }
                aria-label={
                  rewardNotificationCounts.unclaimedCount > 0
                    ? `Rewards, ${rewardNotificationCounts.unclaimedCount} unclaimed`
                    : 'Rewards'
                }
                tabIndex={navExpanded ? 0 : -1}
              >
                <Award size={19} />
                <span className="nav-rail-label">Rewards</span>
                {rewardNotificationCounts.unclaimedCount > 0 && (
                  <span className="nav-shortcut-unread" aria-hidden="true" />
                )}
              </button>
              {(canReviewFemaleVerification ||
                (session.user.gender === 'WOMAN' &&
                  session.user.femaleVerificationStatus !== 'verified')) && (
                <button
                  type="button"
                  className={`nav-shortcut-btn ${navDrawerPage === 'female-verification' ? 'active' : ''}`}
                  onClick={() =>
                    openNavigationDrawerPage('female-verification')
                  }
                  title={
                    canReviewFemaleVerification
                      ? 'Voice verification review'
                      : 'Verify female account'
                  }
                  aria-label={
                    canReviewFemaleVerification
                      ? 'Voice verification review'
                      : 'Verify female account'
                  }
                  tabIndex={navExpanded ? 0 : -1}
                >
                  <Mic size={19} />
                  <span className="nav-rail-label">
                    {canReviewFemaleVerification
                      ? 'Voice verification'
                      : 'Verify account'}
                  </span>
                  {femaleVerificationUnread && (
                    <span
                      className="nav-shortcut-unread"
                      aria-label="New verification activity"
                    />
                  )}
                </button>
              )}
              {session &&
                session.user.role !== 'GUEST' &&
                session.user.role !== 'OWNER' &&
                siteSettings.staffApplicationsEnabled &&
                Object.values(siteSettings.staffApplicationVacancies).some(
                  (vacancies) => vacancies > 0,
                ) && (
                  <button
                    type="button"
                    className={`nav-shortcut-btn ${navDrawerPage === 'staff-application' ? 'active' : ''}`}
                    onClick={() =>
                      openNavigationDrawerPage('staff-application')
                    }
                    title="Staff Application"
                    aria-label="Staff Application"
                    tabIndex={navExpanded ? 0 : -1}
                  >
                    <BriefcaseBusiness size={19} />
                    <span className="nav-rail-label">Staff Application</span>
                  </button>
                )}
              <button
                type="button"
                className={`nav-shortcut-btn ${navDrawerPage === 'premium' ? 'active' : ''}`}
                onClick={() => openNavigationDrawerPage('premium')}
                title="Explore Premium"
                aria-label="Explore Premium"
                tabIndex={navExpanded ? 0 : -1}
              >
                <Sparkles size={19} />
                <span className="nav-rail-label">Explore Premium</span>
              </button>
              <button
                type="button"
                className={`nav-shortcut-btn ${
                  (isQueryStaff && navDrawerPage === 'query-inbox') ||
                  (!isQueryStaff && navDrawerPage === 'raise-query')
                    ? 'active'
                    : ''
                }`}
                onClick={() =>
                  isQueryStaff
                    ? openNavigationDrawerPage('query-inbox')
                    : openNavigationDrawerPage('raise-query')
                }
                title={
                  queryUnreadCount > 0
                    ? `${queryNavigationLabel}, ${queryUnreadDescription}`
                    : queryNavigationLabel
                }
                aria-label={
                  queryUnreadCount > 0
                    ? `${queryNavigationLabel}, ${queryUnreadDescription}`
                    : queryNavigationLabel
                }
                tabIndex={navExpanded ? 0 : -1}
              >
                <MessageSquare size={19} />
                <span className="nav-rail-label">{queryNavigationLabel}</span>
                {queryUnreadCount > 0 && (
                  <span
                    className="nav-shortcut-unread query-unread-dot"
                    aria-hidden="true"
                  />
                )}
              </button>
              <button
                type="button"
                className="nav-shortcut-btn nav-collapse-btn"
                onClick={collapseNavShortcuts}
                title="Close navigation"
                aria-label="Close navigation"
                tabIndex={navExpanded ? 0 : -1}
              >
                <ChevronLeft size={19} />
                <span className="nav-rail-label">Close navigation</span>
              </button>
            </div>

            <div className="nav-rail-bottom">
              <div
                className="rail-health"
                title={`Socket: ${socketOnline ? 'Live' : 'Offline'}`}
                aria-label={`Socket: ${socketOnline ? 'Live' : 'Offline'}`}
              >
                <span
                  className={`status-dot ${socketOnline ? 'online' : 'offline'}`}
                  aria-hidden="true"
                />
              </div>
            </div>
          </>
        )}
      </nav>

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="topbar-left">
            <button
              ref={navExpandButtonRef}
              type="button"
              className="topbar-nav-toggle"
              onClick={() => {
                if (navExpanded) {
                  collapseNavShortcuts();
                } else {
                  setNavDrawerPage(null);
                  recordNavigationExpansion();
                  setNavExpanded(true);
                }
              }}
              title={`${navExpanded ? 'Close navigation' : 'Open navigation'}${navNotificationDescription ? `, ${navNotificationDescription}` : ''}`}
              aria-label={`${navExpanded ? 'Close navigation' : 'Open navigation'}${navNotificationDescription ? `, ${navNotificationDescription}` : ''}`}
              aria-expanded={navExpanded}
              aria-controls="primary-navigation"
            >
              {navExpanded ? <CircleArrowLeft size={18} /> : <Menu size={18} />}
              {navNotificationTone && (
                <span
                  className={`topbar-nav-notification-chip is-${navNotificationTone}`}
                  aria-hidden="true"
                >
                  <span />
                </span>
              )}
            </button>
            <button
              ref={rulesLogoButtonRef}
              type="button"
              className="topbar-brand-mark topbar-brand-button"
              onClick={() =>
                setWelcomeRulesMode((mode) => (mode === 'info' ? null : 'info'))
              }
              title={
                welcomeRulesMode === 'info'
                  ? 'Close community rules'
                  : 'Community rules'
              }
              aria-label={
                welcomeRulesMode === 'info'
                  ? 'Close YazhiChat community rules'
                  : 'Open YazhiChat community rules'
              }
              aria-haspopup="dialog"
              aria-expanded={welcomeRulesMode === 'info'}
            >
              <svg
                viewBox="0 0 64 64"
                width="30"
                height="30"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient
                    id="yazhiTopbarOrb"
                    x1="0"
                    y1="0"
                    x2="1"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#7b5cff" />
                    <stop offset="100%" stopColor="#14c8a8" />
                  </linearGradient>
                </defs>
                <ellipse
                  cx="32"
                  cy="34"
                  rx="26"
                  ry="10"
                  fill="none"
                  stroke="url(#yazhiTopbarOrb)"
                  strokeWidth="2.5"
                  strokeOpacity="0.45"
                  className="topbar-brand-orbit"
                  transform="rotate(-18 32 34)"
                />
                <path
                  d="M32 10 C45 10, 52 20, 50 33 C48 46, 38 52, 29 51 C18 50, 12 41, 14 29 C16 17, 23 10, 32 10 Z"
                  fill="url(#yazhiTopbarOrb)"
                />
                <circle cx="26" cy="29" r="3.2" fill="#ffffff" />
                <circle cx="38" cy="29" r="3.2" fill="#ffffff" />
                <path
                  d="M27 37 Q32 41 37 37"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              <span className="topbar-brand-satellite" aria-hidden="true" />
            </button>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className={`icon-btn topbar-action-btn topbar-refresh-btn${manualRefreshing ? ' is-refreshing' : ''}`}
              disabled={manualRefreshing}
              onClick={() => {
                if (manualRefreshing) return;
                setManualRefreshing(true);
                window.location.reload();
              }}
              title="Reload app"
              aria-label="Reload app"
            >
              <HeaderSolidIcon name="refresh" />
            </button>
            {isStaff && (
              <button
                type="button"
                className={`icon-btn topbar-action-btn ${reportsOpen ? 'active' : ''}`}
                onClick={toggleReportsSheet}
                title={
                  reportsOpen
                    ? 'Close reports'
                    : `Reports${openReportsCount ? ` (${openReportsCount} open)` : ''}`
                }
                aria-label={
                  reportsOpen
                    ? 'Close reports'
                    : `Open reports${openReportsCount ? `, ${openReportsCount} open` : ''}`
                }
                aria-expanded={reportsOpen}
              >
                <HeaderSolidIcon name="reports" />
                {openReportsCount > 0 && (
                  <span className="reports-count-dot" aria-hidden="true">
                    {openReportsCount > 99 ? '99+' : openReportsCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              className={`icon-btn topbar-action-btn topbar-pm-btn ${page === 'pm' || pmInboxOpen ? 'active' : ''}`}
              onClick={() => {
                if (pmInboxOpen) {
                  setPmInboxOpen(false);
                } else if (page === 'pm') {
                  setPmInboxOpen(true);
                  setOnlineUsersOpen(false);
                  setFriendRequestsOpen(false);
                  setNotificationsOpen(false);
                  setReportsOpen(false);
                } else {
                  openInbox();
                }
              }}
              title={
                pmInboxOpen
                  ? 'Close Direct Inbox'
                  : page === 'pm'
                    ? 'Open Direct Inbox'
                    : 'Private Chats'
              }
              aria-label={
                pmInboxOpen
                  ? 'Close Direct Inbox'
                  : page === 'pm'
                    ? `Open Direct Inbox${session.unreadPmCount > 0 ? `, ${session.unreadPmCount} unread` : ''}`
                    : `Private Chats${session.unreadPmCount > 0 ? `, ${session.unreadPmCount} unread` : ''}`
              }
              aria-current={page === 'pm' ? 'page' : undefined}
              aria-expanded={pmInboxOpen}
              aria-haspopup="dialog"
            >
              <HeaderSolidIcon name="messages" />
              {session.unreadPmCount > 0 && (
                <span className="topbar-notification-badge">
                  {Math.min(9, session.unreadPmCount)}
                </span>
              )}
            </button>
            {!session.isGuest && (
              <div
                className="topbar-friend-requests-anchor"
                ref={friendRequestsRef}
              >
                <button
                  type="button"
                  className={`icon-btn topbar-action-btn ${friendRequestsOpen ? 'active' : ''}`}
                  onClick={() => {
                    const opening = !friendRequestsOpen;
                    setFriendRequestsOpen(opening);
                    if (opening) {
                      setNotificationsOpen(false);
                      setOnlineUsersOpen(false);
                      setReportsOpen(false);
                      closePmInboxSheet();
                      void refreshFriendRequests();
                    }
                  }}
                  title={
                    pendingFriendRequests > 0
                      ? `${pendingFriendRequests} friend request${pendingFriendRequests === 1 ? '' : 's'}`
                      : 'Friend requests'
                  }
                  aria-label={`Friend requests${pendingFriendRequests > 0 ? ` (${pendingFriendRequests} pending)` : ''}`}
                  aria-expanded={friendRequestsOpen}
                  aria-haspopup="dialog"
                >
                  <HeaderSolidIcon name="friends" />
                  {pendingFriendRequests > 0 && (
                    <span className="topbar-notification-badge">
                      {Math.min(9, pendingFriendRequests)}
                    </span>
                  )}
                </button>
              </div>
            )}
            <div className="topbar-notifications-anchor" ref={notificationsRef}>
              <button
                type="button"
                className={`icon-btn topbar-action-btn ${notificationsOpen ? 'active' : ''}`}
                onClick={() => {
                  const opening = !notificationsOpen;
                  setNotificationsOpen(opening);
                  if (opening) {
                    setFriendRequestsOpen(false);
                    setOnlineUsersOpen(false);
                    setReportsOpen(false);
                    closePmInboxSheet();
                    setNotifications((current) =>
                      current.map((notification) =>
                        NOTIFICATION_CENTER_CATEGORIES.has(
                          notification.category,
                        )
                          ? { ...notification, read: true }
                          : notification,
                      ),
                    );
                  }
                }}
                title="Notifications"
                aria-label={`Notifications${unreadNotificationCount ? ` (${unreadNotificationCount} unread)` : ''}`}
                aria-expanded={notificationsOpen}
                aria-haspopup="dialog"
              >
                <HeaderSolidIcon name="bell" />
                {unreadNotificationCount > 0 && (
                  <span className="topbar-notification-badge">
                    {Math.min(9, unreadNotificationCount)}
                  </span>
                )}
              </button>
            </div>
            <div
              className={`account-menu-anchor${accountMenuOpen ? ' is-open' : ''}`}
              ref={accountMenuRef}
            >
              <button
                ref={accountMenuTriggerRef}
                type="button"
                className={`profile-open-btn ${page === 'profile' || accountMenuOpen ? 'active' : ''}`}
                onClick={() => {
                  setAccountMenuOpen((open) => !open);
                  setNotificationsOpen(false);
                  setFriendRequestsOpen(false);
                }}
                title="Account options"
                aria-label="Account options"
                aria-expanded={accountMenuOpen}
                aria-controls={accountMenuOpen ? 'account-menu' : undefined}
              >
                <UserAvatar
                  src={session.user.avatarUrl}
                  name={session.user.username}
                  size={32}
                  accentColor={session.user.accentColor}
                />
              </button>
              {accountMenuOpen && (
                <div
                  className="account-menu-card"
                  id="account-menu"
                  role="group"
                  aria-label="Account options"
                >
                  <div className="account-menu-heading">
                    <strong>{session.user.username}</strong>
                    <span>Account</span>
                  </div>
                  <div className="account-menu-items">
                    <button
                      type="button"
                      className="account-menu-item"
                      onClick={() => navigateToOwnProfile('view')}
                    >
                      <UserRound size={17} aria-hidden="true" />
                      <span>View profile</span>
                    </button>
                    {!session.isGuest && (
                      <>
                        <button
                          type="button"
                          className="account-menu-item"
                          onClick={() => navigateToOwnProfile('sounds')}
                        >
                          <Volume2 size={17} aria-hidden="true" />
                          <span>Sound preferences</span>
                        </button>
                        <button
                          type="button"
                          className="account-menu-item"
                          onClick={() =>
                            navigateToOwnProfile('chat-preferences')
                          }
                        >
                          <MessageSquare size={17} aria-hidden="true" />
                          <span>Chat preferences</span>
                        </button>
                        <div className="account-menu-divider" />
                        {canSwitchToAdultsRoom ? (
                          <>
                            <button
                              type="button"
                              className="account-menu-item"
                              onClick={() => navigateToOwnProfile('settings')}
                            >
                              <Settings size={17} aria-hidden="true" />
                              <span>Settings</span>
                            </button>
                            <div className="account-default-room-row">
                              <span className="account-default-room-label">
                                Theme
                              </span>
                              <div
                                className="account-pill-switch"
                                role="group"
                                aria-label="Switch color theme"
                              >
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${theme === 'light' ? ' is-active' : ''}`}
                                  onClick={() => setTheme('light')}
                                  aria-label="Light theme"
                                  title="Light theme"
                                  aria-pressed={theme === 'light'}
                                >
                                  <Sun size={16} aria-hidden="true" />
                                </button>
                                <span
                                  className="account-pill-switch-divider"
                                  aria-hidden="true"
                                />
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${theme === 'dark' ? ' is-active' : ''}`}
                                  onClick={() => setTheme('dark')}
                                  aria-label="Dark theme"
                                  title="Dark theme"
                                  aria-pressed={theme === 'dark'}
                                >
                                  <Moon size={16} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                            <div className="account-default-room-row">
                              <span className="account-default-room-label">
                                Default room on login
                              </span>
                              <div
                                className="account-pill-switch"
                                role="group"
                                aria-label="Switch lounge and set login default"
                              >
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${loungePreference === 'main_lounge' ? ' is-active' : ''}`}
                                  onClick={() => selectLounge('main_lounge')}
                                  aria-label="Switch to Main Lounge"
                                  title="Main Lounge"
                                  aria-pressed={
                                    loungePreference === 'main_lounge'
                                  }
                                >
                                  <Users size={17} aria-hidden="true" />
                                </button>
                                <span
                                  className="account-pill-switch-divider"
                                  aria-hidden="true"
                                />
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${loungePreference === 'adults_only' ? ' is-active' : ''}`}
                                  onClick={() => selectLounge('adults_only')}
                                  aria-label="Switch to Adults Only lounge"
                                  title="Adults Only lounge"
                                  aria-pressed={
                                    loungePreference === 'adults_only'
                                  }
                                >
                                  <span className="account-lounge-switch-age">
                                    18+
                                  </span>
                                </button>
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="account-menu-item"
                              onClick={() => navigateToOwnProfile('settings')}
                            >
                              <Settings size={17} aria-hidden="true" />
                              <span>Settings</span>
                            </button>
                            <div className="account-default-room-row">
                              <span className="account-default-room-label">
                                Theme
                              </span>
                              <div
                                className="account-pill-switch"
                                role="group"
                                aria-label="Switch color theme"
                              >
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${theme === 'light' ? ' is-active' : ''}`}
                                  onClick={() => setTheme('light')}
                                  aria-label="Light theme"
                                  title="Light theme"
                                  aria-pressed={theme === 'light'}
                                >
                                  <Sun size={16} aria-hidden="true" />
                                </button>
                                <span
                                  className="account-pill-switch-divider"
                                  aria-hidden="true"
                                />
                                <button
                                  type="button"
                                  className={`account-pill-switch-btn${theme === 'dark' ? ' is-active' : ''}`}
                                  onClick={() => setTheme('dark')}
                                  aria-label="Dark theme"
                                  title="Dark theme"
                                  aria-pressed={theme === 'dark'}
                                >
                                  <Moon size={16} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </>
                    )}
                    <div className="account-menu-divider" />
                    <button
                      type="button"
                      className="account-menu-item account-menu-item-danger"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        handleLogout();
                      }}
                    >
                      <LogOut size={17} aria-hidden="true" />
                      <span>Log out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {isStaff && session && (
            <StaffConsoleActionMenu
              session={session}
              selectedTab={staffConsoleTab}
              showApplicationsUnreadDot={
                staffApplicationsUnread && !staffApplicationsNew
              }
              onSelect={openStaffConsoleAction}
            />
          )}
        </header>

        <Suspense
          fallback={
            <div className="site-status-loading" aria-live="polite">
              <LoadingIndicator label="Loading view…" />
            </div>
          }
        >
          <GameChallengePrompt
            session={session}
            socket={socket}
            onNotify={notifyGameRoom}
            onGoldChange={updateGameGold}
            onOpenGame={() => setPage('games')}
          />
          {page === 'rooms' && (
            <CommunitiesView
              mode="room"
              selectedRoom={selectedCommunityRoom}
              targetConfessionId={notificationConfessionTargetId}
              onConfessionTargetHandled={clearNotificationConfessionTarget}
              onBack={() => {
                selectLounge('main_lounge');
                openNavigationDrawerPage('rooms');
              }}
              session={session}
              socket={socket}
              token={session?.token ?? null}
              allUsers={allUsers}
              siteSettings={siteSettings}
              stickers={stickers}
              onAdultsOnlyRoomRegistered={handleAdultsOnlyRoomRegistered}
              showOnlineUsers={onlineUsersOpen}
              onCloseOnlineUsers={() => setOnlineUsersOpen(false)}
              onToggleOnlineUsers={toggleOnlineUsersSheet}
              onOpenProfile={(uid) => {
                setProfileTargetId(uid);
                setPage('profile');
              }}
              onOpenPm={(uid) => {
                setPmInitialPeerId(uid);
                setPage('pm');
              }}
              onOpenFm={openFmRadio}
              onNotify={notify}
            />
          )}
          {page === 'chat' && (
            <PublicChatView
              session={session}
              onOpenFm={openFmRadio}
              socket={socket}
              messages={messages}
              joinNotices={publicJoinNotices}
              onlineUsers={onlineUsers}
              allUsers={allUsers}
              siteSettings={siteSettings}
              stickers={stickers}
              showOnlineUsers={onlineUsersOpen}
              onCloseOnlineUsers={() => setOnlineUsersOpen(false)}
              minimizedPmPeer={minimizedPmPeer}
              minimizedPmHasUnread={minimizedPmHasUnread}
              onResumeMinimizedPmChat={resumeMinimizedPmChat}
              onToggleOnlineUsers={toggleOnlineUsersSheet}
              onOpenProfile={(uid) => {
                setProfileTargetId(uid);
                setPage('profile');
              }}
              onOpenPm={(uid) => {
                setPmInitialPeerId(uid);
                setPage('pm');
              }}
              onMessageDelivered={(msg) =>
                setMessages((prev) =>
                  prev.some((m) => m.id === msg.id)
                    ? prev
                    : [...prev.slice(-499), msg],
                )
              }
              onReportMessage={(msg) => setReportTargetMsg(msg)}
              onNotify={notify}
            />
          )}

          {page === 'staff-room' && (
            <StaffLoungeView
              session={session}
              socket={socket}
              onLeave={() => setPage('chat')}
              leaveLabel="Main Lounge"
              onDisableMaintenance={
                session.user.role === 'OWNER' && siteSettings.maintenanceMode
                  ? () => void disableMaintenanceMode()
                  : undefined
              }
            />
          )}

          {page === 'pm' && renderPrivateMessagesView(false)}

          {page === 'leaderboards' && (
            <LeaderboardsView
              session={session}
              onClose={() => setPage('chat')}
              onOpenProfile={(uid) => {
                setProfileTargetId(uid);
                setPage('profile');
              }}
            />
          )}

          {page === 'games' && (
            <GameRoomPage
              session={session}
              socket={socket}
              onNotify={notifyGameRoom}
              onGoldChange={updateGameGold}
              onOpenProfile={(userId) => {
                setProfileTargetId(userId);
                setPage('profile');
              }}
            />
          )}

          {page === 'queries' && (
            <QueryCenterView
              mode="sender"
              session={session}
              onNotify={notify}
              onSenderQueriesRead={handleSenderQueriesRead}
              socket={socket}
            />
          )}

          {(page === 'profile' || profileQuickAction !== null) && (
            <ProfileView
              session={session}
              targetUserId={
                profileQuickAction
                  ? session.user.id
                  : profileTargetId || session.user.id
              }
              quickActionOnly={
                profileQuickAction !== null &&
                (page !== 'profile' ||
                  (profileTargetId !== '' &&
                    profileTargetId !== session.user.id))
              }
              onlineUsers={onlineUsers}
              onCloseProfile={() => {
                setProfileTargetId(session.user.id);
                setPage('chat');
              }}
              onOpenProfile={(uid) => {
                setProfileTargetId(uid);
                setPage('profile');
              }}
              onOpenPm={(uid) => {
                setPmInitialPeerId(uid);
                setPage('pm');
              }}
              onUserUpdated={(user, prefs) => handleUserUpdated(user, prefs)}
              onSwitchAccount={handleLogout}
              onNotify={notify}
              quickAction={profileQuickAction}
              onQuickActionDismissed={handleProfileQuickActionDismissed}
            />
          )}

          {page === 'staff' && (
            <StaffConsoleView
              session={session}
              socket={socket}
              selectedTab={staffConsoleTab}
              hideOverview={staffActionSelected}
              onNotify={notify}
              onOpenReports={openReportsSheet}
              onOpenProfile={(userId) => {
                setProfileTargetId(userId);
                setPage('profile');
              }}
              onApplicationsViewed={markStaffApplicationsViewed}
            />
          )}
        </Suspense>
      </main>

      {pmInboxOpen &&
        createPortal(
          <>
            <div
              className="drawer-backdrop topbar-sheet-backdrop pm-inbox-sheet-backdrop"
              onClick={() => setPmInboxOpen(false)}
            />
            <Suspense
              fallback={
                <aside
                  className="pm-inbox-loading-sheet"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Direct Inbox"
                  aria-live="polite"
                >
                  <header>Direct Inbox</header>
                  <div className="pm-inbox-loading-content">
                    <LoadingIndicator label="Loading your inbox…" />
                  </div>
                </aside>
              }
            >
              {renderPrivateMessagesView(true)}
            </Suspense>
          </>,
          document.body,
        )}

      {welcomeRulesMode &&
        createPortal(
          <div className="welcome-rules-backdrop">
            <section
              ref={welcomeRulesPanelRef}
              className="welcome-rules-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="welcome-rules-title"
              aria-describedby="welcome-rules-description"
              tabIndex={-1}
            >
              <div className="welcome-rules-topline">
                <span className="welcome-rules-kicker">
                  {welcomeRulesMode === 'login'
                    ? 'A QUICK HELLO'
                    : 'COMMUNITY GUIDE'}
                </span>
                {welcomeRulesMode === 'login' && (
                  <div
                    className="welcome-countdown-ring"
                    role="timer"
                    aria-live="off"
                    aria-label={`Welcome panel closes in ${welcomeSecondsLeft} seconds`}
                  >
                    <svg viewBox="0 0 44 44" aria-hidden="true">
                      <circle
                        className="welcome-countdown-track"
                        cx="22"
                        cy="22"
                        r="18"
                      />
                      <circle
                        className="welcome-countdown-progress"
                        cx="22"
                        cy="22"
                        r="18"
                        style={{
                          strokeDashoffset:
                            113.1 *
                            (1 - welcomeSecondsLeft / WELCOME_RULES_SECONDS),
                        }}
                      />
                    </svg>
                    <span>{welcomeSecondsLeft}</span>
                  </div>
                )}
              </div>
              <button
                ref={welcomeRulesCloseRef}
                type="button"
                className="mini-action-btn welcome-rules-close"
                onClick={closeWelcomeRules}
                disabled={
                  welcomeRulesMode === 'login' &&
                  !ALLOW_EARLY_WELCOME_RULES_DISMISSAL
                }
                aria-label="Close welcome and rules panel"
                title="Close welcome"
              >
                <X size={17} />
              </button>
              <header className="welcome-rules-header">
                <h2 id="welcome-rules-title">
                  {welcomeRulesMode === 'login'
                    ? 'Welcome to YazhiChat'
                    : 'YazhiChat Community Rules'}
                </h2>
                <p id="welcome-rules-description">
                  {welcomeRulesMode === 'login'
                    ? 'Chat, share, and make yourself at home.'
                    : 'Four simple ways to keep the community welcoming.'}
                </p>
              </header>
              <div className="welcome-rules-illustration-viewport">
                <img
                  src="/illustration/oho_welcomes.png"
                  alt="YazhiChat welcome illustration"
                  className="welcome-rules-illustration-img"
                  decoding="async"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                  }}
                />
              </div>
              {welcomeRulesMode === 'login' && (
                <p className="welcome-rules-greeting">
                  Glad you’re here, <strong>{session.user.username}</strong>!
                </p>
              )}
              <ol className="welcome-rules-list">
                {COMMUNITY_RULES.map((rule) => (
                  <li key={rule.title}>
                    <strong>{rule.title}</strong>
                    <span>{rule.detail}</span>
                  </li>
                ))}
              </ol>
              {welcomeRulesMode === 'info' && (
                <footer className="welcome-rules-footer">
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={closeWelcomeRules}
                  >
                    Close rules
                  </button>
                </footer>
              )}
            </section>
          </div>,
          document.body,
        )}

      {reportsOpen &&
        createPortal(
          <>
            <div
              className="drawer-backdrop topbar-sheet-backdrop"
              onClick={() => setReportsOpen(false)}
            />
            <aside
              className="topbar-notification-popover topbar-side-sheet reports-side-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reports-inbox-title"
            >
              <Suspense
                fallback={
                  <div className="site-status-loading" aria-live="polite">
                    <LoadingIndicator label="Loading reports…" />
                  </div>
                }
              >
                <ReportsInboxView
                  session={session}
                  socket={socket}
                  onNotify={notify}
                  onClose={() => setReportsOpen(false)}
                  onOpenProfile={(userId) => {
                    setReportsOpen(false);
                    setProfileTargetId(userId);
                    setPage('profile');
                  }}
                />
              </Suspense>
            </aside>
          </>,
          document.body,
        )}

      {notificationsOpen &&
        createPortal(
          <>
            <div
              className="drawer-backdrop topbar-sheet-backdrop"
              onClick={() => setNotificationsOpen(false)}
            />
            <section
              ref={notificationsPopoverRef}
              className="topbar-notification-popover topbar-side-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
              aria-live="polite"
            >
              <header className="topbar-notification-header">
                <strong>Notifications</strong>
                <div className="topbar-notification-header-actions">
                  {session.user.role === 'OWNER' && (
                    <button
                      type="button"
                      className={`icon-btn owner-message-compose-toggle ${ownerMessageComposerOpen ? 'active' : ''}`}
                      onClick={() => {
                        setOwnerMessageComposerOpen((open) => !open);
                        setOwnerMessageError('');
                      }}
                      aria-label={
                        ownerMessageComposerOpen
                          ? 'Close owner message composer'
                          : 'Compose message from Owner'
                      }
                      title="Message everyone"
                      aria-expanded={ownerMessageComposerOpen}
                    >
                      <Plus size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={() => setNotificationsOpen(false)}
                    aria-label="Close notifications"
                    title="Close notifications"
                  >
                    <X size={14} />
                  </button>
                </div>
              </header>
              {ownerMessageComposerOpen && session.user.role === 'OWNER' && (
                <form
                  className="owner-message-composer"
                  onSubmit={sendOwnerMessage}
                >
                  <label htmlFor="owner-message-draft">Message everyone</label>
                  <textarea
                    id="owner-message-draft"
                    value={ownerMessageDraft}
                    onChange={(event) =>
                      setOwnerMessageDraft(event.target.value)
                    }
                    placeholder="Write a short message or emoji..."
                    maxLength={280}
                    rows={3}
                    autoFocus
                    disabled={ownerMessageSending}
                  />
                  <div className="owner-message-composer-footer">
                    <span>{ownerMessageDraft.length}/280</span>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setOwnerMessageComposerOpen(false);
                        setOwnerMessageDraft('');
                        setOwnerMessageError('');
                      }}
                      disabled={ownerMessageSending}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={
                        ownerMessageSending || !ownerMessageDraft.trim()
                      }
                    >
                      {ownerMessageSending ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                  {ownerMessageError && (
                    <p className="owner-message-error" role="alert">
                      {ownerMessageError}
                    </p>
                  )}
                </form>
              )}
              {notificationCenterItems.length === 0 && (
                <p className="topbar-notification-empty">
                  You’re all caught up.
                </p>
              )}
              {notificationCenterItems.length > 0 && (
                <div className="topbar-notification-list">
                  {notificationCenterItems.map((notification) => (
                    <article
                      key={notification.id}
                      className={`topbar-notification-item ${notification.kind} notification-${notification.category} ${notification.read ? '' : 'unread'}`}
                    >
                      {notification.category === 'role_change' && (
                        <span className="notification-category-icon role-change">
                          <Shield size={15} aria-hidden="true" />
                        </span>
                      )}
                      {notification.category === 'profile_like' &&
                        !notification.profiles?.length && (
                          <span className="notification-category-icon profile-like">
                            <Heart size={15} aria-hidden="true" />
                          </span>
                        )}
                      {notification.category === 'gift' &&
                        !notification.profiles?.length && (
                          <span className="notification-category-icon gift">
                            <Gift size={15} aria-hidden="true" />
                          </span>
                        )}
                      {notification.category === 'gold_received' &&
                        !notification.profiles?.length && (
                          <span className="notification-category-icon gold">
                            <Coins size={15} aria-hidden="true" />
                          </span>
                        )}
                      {notification.category === 'confession' && (
                        <span className="notification-category-icon confession">
                          <MessageSquare size={15} aria-hidden="true" />
                        </span>
                      )}
                      {notification.category === 'mute' &&
                        !notification.profiles?.length && (
                          <span className="notification-category-icon moderation">
                            <Volume2 size={15} aria-hidden="true" />
                          </span>
                        )}
                      {notification.category === 'warning' &&
                        !notification.profiles?.length && (
                          <span className="notification-category-icon moderation">
                            <Flag size={15} aria-hidden="true" />
                          </span>
                        )}
                      {notification.profiles &&
                        notification.profiles.length > 0 && (
                          <div className="notification-profiles">
                            {notification.profiles.map((profile, index) => (
                              <ProfileAvatarLink
                                key={`${profile.userId}-${index}`}
                                profile={profile}
                                onOpenProfile={(userId) =>
                                  openProfileFromNotification(
                                    userId,
                                    notification.id,
                                  )
                                }
                                size={30}
                              />
                            ))}
                          </div>
                        )}
                      {notification.brandLogo && (
                        <span
                          className="notification-brand-avatar"
                          aria-hidden="true"
                        >
                          <img src={yazhiChatLogo} alt="" />
                        </span>
                      )}
                      <button
                        type="button"
                        className="notification-content-button"
                        onClick={() => openNotification(notification)}
                      >
                        {notification.text}
                      </button>
                      <time
                        dateTime={notification.createdAt}
                        title={new Date(
                          notification.createdAt,
                        ).toLocaleString()}
                      >
                        {new Date(notification.createdAt).toLocaleTimeString(
                          [],
                          {
                            hour: '2-digit',
                            minute: '2-digit',
                          },
                        )}
                      </time>
                      {!notification.opened && (
                        <span
                          className={`notification-unopened-dot ${notification.category}`}
                          aria-label="Not opened"
                          title="Not opened"
                        />
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>,
          document.body,
        )}

      {dailyStreakPreviewOpen &&
        session &&
        !session.isGuest &&
        !welcomeRulesMode && (
          <DailyStreakPreviewDialog
            currentStreakDays={
              dailyStreakData?.streakDays ?? session.user.streakDays
            }
            goldBalance={dailyStreakData?.gold ?? session.user.gold}
            dailyReward={dailyStreakData?.reward ?? 25}
            isInterrupted={dailyStreakData?.isInterrupted ?? false}
            canRestore={dailyStreakData?.canRestore ?? false}
            claiming={dailyStreakClaiming}
            error={dailyStreakError}
            onClaim={handleDailyStreakClaim}
          />
        )}

      {giftNotification?.gift &&
        createPortal(
          <div
            className="gift-notification-backdrop"
            role="presentation"
            onClick={() => setGiftNotification(null)}
          >
            <section
              className="gift-notification-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="gift-notification-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="gift-notification-dialog-header">
                <span id="gift-notification-title">
                  <Gift size={17} aria-hidden="true" />A gift for you
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setGiftNotification(null)}
                  aria-label="Close gift"
                >
                  <X size={16} />
                </button>
              </header>
              <div className="gift-reveal-stage" aria-live="polite">
                <Sparkles
                  className="gift-reveal-sparkle sparkle-one"
                  aria-hidden="true"
                />
                <Sparkles
                  className="gift-reveal-sparkle sparkle-two"
                  aria-hidden="true"
                />
                <Sparkles
                  className="gift-reveal-sparkle sparkle-three"
                  aria-hidden="true"
                />
                <div className="gift-popper-burst" aria-hidden="true">
                  {Array.from({ length: 10 }, (_, index) => (
                    <span
                      key={index}
                      className={`gift-popper-particle particle-${index + 1}`}
                    />
                  ))}
                </div>
                <div className="gift-reveal-orbit" aria-hidden="true" />
                <div
                  className="gift-reveal-emoji"
                  aria-label={giftNotification.gift.giftName}
                >
                  {giftNotification.gift.giftEmoji}
                </div>
              </div>
              <strong className="gift-reveal-name">
                {giftNotification.gift.giftName}
              </strong>
              <p className="gift-reveal-from">
                From {giftNotification.gift.senderUsername}
              </p>
              {giftNotification.profiles?.[0] && (
                <ProfileAvatarLink
                  profile={giftNotification.profiles[0]}
                  onOpenProfile={(userId) =>
                    openProfileFromNotification(userId, giftNotification.id)
                  }
                  size={42}
                />
              )}
            </section>
          </div>,
          document.body,
        )}

      {friendRequestsOpen &&
        !session.isGuest &&
        createPortal(
          <>
            <div
              className="drawer-backdrop topbar-sheet-backdrop"
              onClick={() => setFriendRequestsOpen(false)}
            />
            <section
              ref={friendRequestsPopoverRef}
              className="topbar-notification-popover topbar-side-sheet topbar-friend-requests-popover"
              role="dialog"
              aria-modal="true"
              aria-label="Friend requests"
            >
              <header className="topbar-notification-header">
                <strong>Friend requests</strong>
                <button
                  type="button"
                  className="mini-action-btn"
                  onClick={() => setFriendRequestsOpen(false)}
                  aria-label="Close friend requests"
                  title="Close"
                >
                  <X size={14} />
                </button>
              </header>
              <div className="topbar-friend-request-list">
                {friendRequests.incomingRequests.length > 0 && (
                  <section>
                    <h3>Received</h3>
                    {friendRequests.incomingRequests.map((user) => (
                      <article
                        key={user.id}
                        className="topbar-friend-request-item"
                      >
                        <button
                          type="button"
                          className="topbar-friend-request-profile"
                          onClick={() => {
                            setProfileTargetId(user.id);
                            setFriendRequestsOpen(false);
                            setPage('profile');
                          }}
                        >
                          <UserAvatar
                            src={user.avatarUrl}
                            name={user.username}
                            size={34}
                            role={user.role}
                            gender={user.gender}
                          />
                          <span className="topbar-friend-request-identity">
                            <strong>{user.username}</strong>
                          </span>
                          <RoleBadge role={user.role} />
                        </button>
                        <div className="topbar-friend-request-actions">
                          <button
                            type="button"
                            className="mini-action-btn accept"
                            onClick={() =>
                              void handleFriendRequestAction(user.id, 'accept')
                            }
                            disabled={friendRequestBusyId === user.id}
                            aria-label={`Accept friend request from ${user.username}`}
                            title="Accept"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            className="mini-action-btn"
                            onClick={() =>
                              void handleFriendRequestAction(user.id, 'remove')
                            }
                            disabled={friendRequestBusyId === user.id}
                            aria-label={`Decline friend request from ${user.username}`}
                            title="Decline"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </section>
                )}
                {friendRequests.outgoingRequests.length > 0 && (
                  <section>
                    <h3>Sent</h3>
                    {friendRequests.outgoingRequests.map((user) => (
                      <article
                        key={user.id}
                        className="topbar-friend-request-item"
                      >
                        <button
                          type="button"
                          className="topbar-friend-request-profile"
                          onClick={() => {
                            setProfileTargetId(user.id);
                            setFriendRequestsOpen(false);
                            setPage('profile');
                          }}
                        >
                          <UserAvatar
                            src={user.avatarUrl}
                            name={user.username}
                            size={34}
                            role={user.role}
                            gender={user.gender}
                          />
                          <span className="topbar-friend-request-identity">
                            <strong>{user.username}</strong>
                          </span>
                          <RoleBadge role={user.role} />
                        </button>
                        <div className="topbar-friend-request-actions">
                          <button
                            type="button"
                            className="mini-action-btn"
                            onClick={() =>
                              void handleFriendRequestAction(user.id, 'remove')
                            }
                            disabled={friendRequestBusyId === user.id}
                            aria-label={`Cancel friend request to ${user.username}`}
                            title="Cancel request"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </section>
                )}
                {pendingFriendRequests === 0 && (
                  <p className="topbar-notification-empty">
                    No pending friend requests.
                  </p>
                )}
              </div>
            </section>
          </>,
          document.body,
        )}

      <Suspense fallback={null}>
        <ChatMediaPlaybackControls />
        {fmRadioMounted && (
          <FmRadioPanel
            session={session}
            open={fmRadioOpen}
            onClose={closeFmRadio}
            onNotify={notify}
          />
        )}
        {reportTargetMsg ? (
          <ReportModal
            session={session}
            message={reportTargetMsg}
            onClose={() => {
              setReportTargetMsg(null);
              setReportTargetUser(null);
            }}
            onSubmitted={(msg) => notify(msg)}
          />
        ) : reportTargetUser ? (
          <ReportModal
            session={session}
            targetUser={reportTargetUser}
            onClose={() => {
              setReportTargetMsg(null);
              setReportTargetUser(null);
            }}
            onSubmitted={(msg) => notify(msg)}
          />
        ) : null}
      </Suspense>
    </div>
  );
}

export default App;
