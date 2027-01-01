import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Database,
  Flag,
  Lock,
  Palette,
  Pencil,
  Search,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import { ProfileAvatarLink } from './ProfileAvatarLink';
import {
  genderLabel,
  MemberDirectoryFilter,
  MEMBER_DIRECTORY_AGE_RANGES,
  MEMBER_DIRECTORY_GENDERS,
  MEMBER_DIRECTORY_ROLES,
} from './MemberDirectoryPanel';
import {
  AUTHORITY_LEVEL,
  DEFAULT_CHAT_DISPLAY_PREFERENCES,
  getChatTextAppearanceStyle,
  type AuditEventItem,
  type ChatDisplayPreferences,
  type GenderIdentity,
  type MediaMetadataItem,
  type OnlineUserPresence,
  type PermissionMatrixEntry,
  type PublicMessage,
  type PublicUserSummary,
  type ReportItem,
  type ReportProfile,
  type RewardConfigData,
  type Role,
  type SessionState,
  type SiteSettingsData,
  type StaffApplicationRole,
  type UnderageDeviceBlockSummary,
  getChatTextColorStyle,
} from '../types';
import type { StaffTab } from './StaffConsoleActionMenu';
import { roleDisplayName, RoleBadge, TierBadge, UserAvatar } from './RoleBadge';
import { ChatDisplayPreferencesSheet } from './ChatDisplayPreferencesSheet';
import { StaffApplicationsInbox } from './StaffApplicationsInbox';
import { LoadingIndicator } from './LoadingIndicator';
import {
  getDefaultModerationDuration,
  getModerationDurationMinutes,
  ModerationActionControls,
  type ModerationAction,
  type ModerationDurationState,
} from './ModerationActionControls';
import {
  STAFF_USER_REWARD_TIERS,
  StaffBadgeLegend,
  UserRankBadge,
} from './UserRankBadge';

function OwnerIpSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const selected =
    options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`owner-ip-dropdown ${open ? 'open' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="owner-ip-dropdown-trigger"
        aria-label={`${label}: ${selected?.label ?? ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selected?.label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={listboxId}
          className="owner-ip-dropdown-options"
          role="listbox"
          aria-label={label}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`owner-ip-dropdown-option ${option.value === value ? 'selected' : ''}`}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type StaffUserModerationAction = Exclude<ModerationAction, 'warn'>;

const PERMISSION_MATRIX_ROLES: Role[] = [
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

const REVERTABLE_STAFF_ROLES: ReadonlySet<Role> = new Set([
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);

const STAFF_APPLICATION_ROLE_LABELS: Record<StaffApplicationRole, string> = {
  ADMIN: 'Admin',
  MODERATOR: 'Moderator',
  PATROL: 'Patrol',
  RJ: 'Radio Jockey',
  DJ: 'DJ',
};

interface StaffUserFilters {
  query: string;
  ageRange: string;
  role: string;
  gender: string;
  rewardTier: string;
  onlineOnly: boolean;
}

interface StaffIdentityDraft {
  username: string;
  chatDisplay: ChatDisplayPreferences;
}

const EMPTY_STAFF_USER_FILTERS: StaffUserFilters = {
  query: '',
  ageRange: '',
  role: '',
  gender: '',
  rewardTier: '',
  onlineOnly: false,
};

function StaffRoleDropdown({
  userId,
  username,
  value,
  gender,
  previousNonStaffRole,
  onChange,
}: {
  userId: string;
  username: string;
  value: Role;
  gender?: GenderIdentity;
  previousNonStaffRole?: Role;
  onChange: (role: Role | 'REVERT') => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const options: Role[] = [
    'REGISTERED',
    'RANKED',
    'VIP',
    'YAZHI_QUEENS',
    'YAZHI_SHARKS',
    'PREMIUM',
    'PATROL',
    'RJ',
    'DJ',
    'MODERATOR',
  ];
  options.push('ADMIN');
  const canRevertToPrevious =
    previousNonStaffRole !== undefined &&
    previousNonStaffRole !== 'OWNER' &&
    !REVERTABLE_STAFF_ROLES.has(previousNonStaffRole) &&
    (previousNonStaffRole !== 'YAZHI_QUEENS' || gender === 'WOMAN') &&
    (previousNonStaffRole !== 'YAZHI_SHARKS' || gender === 'MAN');
  const revertTargetRole: Role =
    canRevertToPrevious && previousNonStaffRole
      ? previousNonStaffRole
      : 'REGISTERED';
  const eligibleOptions: Array<Role | 'REVERT'> = options.filter(
    (role) =>
      (role !== 'YAZHI_QUEENS' || gender === 'WOMAN') &&
      (role !== 'YAZHI_SHARKS' || gender === 'MAN'),
  );
  if (REVERTABLE_STAFF_ROLES.has(value)) {
    eligibleOptions.unshift('REVERT');
  }
  const [openUp, setOpenUp] = useState(false);
  const listboxId = `staff-role-options-${userId}`;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  return (
    <div
      className={`staff-role-dropdown ${open ? 'open' : ''}`}
      ref={rootRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={triggerRef}
        className="staff-role-dropdown-trigger"
        aria-label={`Change role for ${username}`}
        title="Yazhi Queens is available only for women; Yazhi Sharks only for men."
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            setOpenUp(rect.bottom > window.innerHeight / 2);
          }
          setOpen((current) => !current);
        }}
      >
        <span>{roleDisplayName(value)}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={listboxId}
          className="staff-role-dropdown-options"
          role="listbox"
          style={
            openUp
              ? { top: 'auto', bottom: 'calc(100% + 4px)', maxHeight: '260px', overflowY: 'auto' }
              : { maxHeight: '260px', overflowY: 'auto' }
          }
          aria-label={`Role options for ${username}`}
        >
          {eligibleOptions.map((role) => (
            <button
              key={role}
              type="button"
              role="option"
              className={`staff-role-dropdown-option ${role === value ? 'selected' : ''}`}
              aria-selected={role === value}
              onClick={() => {
                onChange(role);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span>
                {role === 'REVERT'
                  ? `Revert to ${roleDisplayName(revertTargetRole)}`
                  : roleDisplayName(role)}
              </span>
              {role === value && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ModerationOverview {
  reports: ReportItem[];
  nextCursor?: string;
  openReportsCount: number;
  auditEvents: AuditEventItem[];
  users: Array<PublicUserSummary & { previousNonStaffRole?: Role }>;
  onlineUsers: OnlineUserPresence[];
  recentPublicMessages: PublicMessage[];
  siteSettings: SiteSettingsData;
  rewardConfig: RewardConfigData | null;
  permissionMatrix: PermissionMatrixEntry[] | null;
  mediaPool: {
    items: MediaMetadataItem[];
    nextCursor?: string;
    bgmPoolUsedBytes: number;
    bgmPoolLimitBytes: number;
  } | null;
}

interface MediaPoolBreakdown {
  scannedAt: string;
  totalBytes: number;
  objectCount: number;
  untrackedBytes: number;
  untrackedObjectCount: number;
  byType: Array<{ category: string; bytes: number; objectCount: number }>;
  byUser: Array<{
    userId: string;
    username: string;
    bytes: number;
    objectCount: number;
  }>;
}

interface OwnerAccountInsights {
  deletionRequests: Array<{
    id: string;
    username: string;
    role: Role;
    requestedAt: string;
    scheduledAt: string;
  }>;
  accounts: Array<{
    id: string;
    username: string;
    role: Role;
    createdAt: string;
    registrationIp?: string;
    registrationLocation?: string;
    accountsCreatedFromRegistrationIp: number;
    currentAccessIp?: string;
    currentAccessLocation?: string;
    lastAccessAt?: string;
    online: boolean;
    accountsOnlineOnCurrentIp: number;
    accessedIps: Array<{
      ip: string;
      firstSeenAt: string;
      lastSeenAt: string;
      accessCount: number;
      location?: string;
    }>;
  }>;
  ipGroups: Array<{
    ip: string;
    registeredAccountCount: number;
    accessedAccountCount: number;
    onlineAccountCount: number;
    accountCount: number;
    accounts: Array<{
      id: string;
      username: string;
      role: Role;
      registered: boolean;
      online: boolean;
      firstSeenAt?: string;
      lastSeenAt?: string;
      accessCount: number;
    }>;
  }>;
}

function formatStorageBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = -1;
  do {
    value /= 1024;
    unitIndex += 1;
  } while (value >= 1024 && unitIndex < units.length - 1);
  return `${value.toFixed(2)} ${units[unitIndex]}`;
}

export function StaffConsoleView({
  session,
  socket,
  selectedTab,
  hideOverview,
  onNotify,
  onOpenProfile,
  onApplicationsViewed,
  onOpenReports,
}: {
  session: SessionState;
  socket: Socket | null;
  selectedTab: StaffTab;
  hideOverview: boolean;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  onOpenProfile: (userId: string) => void;
  onApplicationsViewed: (latestAt: string) => void;
  onOpenReports: () => void;
}) {
  const tab = selectedTab;
  const [renameQuery, setRenameQuery] = useState('');
  const [editingIdentityUserId, setEditingIdentityUserId] = useState<
    string | null
  >(null);
  const [identityDraft, setIdentityDraft] = useState<StaffIdentityDraft | null>(
    null,
  );
  const [chatStyleUserId, setChatStyleUserId] = useState<string | null>(null);
  const [chatStyleInitialDraft, setChatStyleInitialDraft] =
    useState<ChatDisplayPreferences | null>(null);
  const [savingIdentityUserId, setSavingIdentityUserId] = useState<
    string | null
  >(null);
  const [expandedUserActionsId, setExpandedUserActionsId] = useState<
    string | null
  >(null);
  const [selectedStaffUserAction, setSelectedStaffUserAction] = useState<
    StaffUserModerationAction | ''
  >('');
  const [selectedStaffUserDuration, setSelectedStaffUserDuration] =
    useState<ModerationDurationState>(() =>
      getDefaultModerationDuration('mute'),
    );
  const userTableHeadingsRef = useRef<HTMLDivElement>(null);
  const staffPageScrollRef = useRef<HTMLDivElement>(null);
  const userTableScrollRef = useRef<HTMLDivElement>(null);
  const userTableTopScrollRef = useRef<HTMLDivElement>(null);
  const securityMatrixHeaderRolesRef = useRef<HTMLDivElement>(null);
  const mediaPoolHeaderTrackRef = useRef<HTMLDivElement>(null);
  const auditLogHeaderTrackRef = useRef<HTMLDivElement>(null);
  const userFilterPopoverRef = useRef<HTMLDivElement>(null);
  const userFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const [userFiltersOpen, setUserFiltersOpen] = useState(false);
  const [appliedUserFilters, setAppliedUserFilters] =
    useState<StaffUserFilters>(EMPTY_STAFF_USER_FILTERS);
  const [draftUserFilters, setDraftUserFilters] = useState<StaffUserFilters>(
    EMPTY_STAFF_USER_FILTERS,
  );
  const [data, setData] = useState<ModerationOverview | null>(null);
  const [mediaBreakdownOpen, setMediaBreakdownOpen] = useState(false);
  const [mediaBreakdown, setMediaBreakdown] =
    useState<MediaPoolBreakdown | null>(null);
  const [mediaBreakdownLoading, setMediaBreakdownLoading] = useState(false);
  const [mediaBreakdownError, setMediaBreakdownError] = useState<string | null>(
    null,
  );
  const mediaBreakdownRequestRef = useRef(false);
  const [siteDraft, setSiteDraft] = useState<SiteSettingsData | null>(null);
  const [savingSiteSettings, setSavingSiteSettings] = useState(false);
  const [staffRoomSecretDraft, setStaffRoomSecretDraft] = useState('');
  const [staffRoomSecretConfigured, setStaffRoomSecretConfigured] =
    useState(false);
  const [rewardDraft, setRewardDraft] = useState<RewardConfigData | null>(null);
  const [matrixDraft, setMatrixDraft] = useState<
    PermissionMatrixEntry[] | null
  >(null);
  const [underageBlocks, setUnderageBlocks] = useState<
    UnderageDeviceBlockSummary[]
  >([]);
  const [accountInsights, setAccountInsights] =
    useState<OwnerAccountInsights | null>(null);
  const [accountInsightsLoading, setAccountInsightsLoading] = useState(false);
  const [accountInsightsError, setAccountInsightsError] = useState<
    string | null
  >(null);
  const [ipActivityView, setIpActivityView] = useState<'accounts' | 'groups'>(
    'groups',
  );
  const [ipActivityQuery, setIpActivityQuery] = useState('');
  const [ipActivityFilter, setIpActivityFilter] = useState('all');
  const [ipActivitySort, setIpActivitySort] = useState('most-accounts');

  const ipActivityNeedle = ipActivityQuery.trim().toLocaleLowerCase();
  const filteredIpAccounts = [...(accountInsights?.accounts ?? [])]
    .filter((account) => {
      const matchesQuery =
        !ipActivityNeedle ||
        [
          account.username,
          account.registrationIp,
          account.currentAccessIp,
          ...account.accessedIps.map((entry) => entry.ip),
        ]
          .filter(Boolean)
          .some((value) =>
            value!.toLocaleLowerCase().includes(ipActivityNeedle),
          );
      const matchesFilter =
        ipActivityFilter === 'all' ||
        (ipActivityFilter === 'shared-registration' &&
          account.accountsCreatedFromRegistrationIp > 1) ||
        (ipActivityFilter === 'shared-access' &&
          account.accessedIps.some(
            (entry) =>
              (accountInsights?.ipGroups.find((group) => group.ip === entry.ip)
                ?.accessedAccountCount ?? 0) > 1,
          )) ||
        (ipActivityFilter === 'online' && account.online);
      return matchesQuery && matchesFilter;
    })
    .sort((left, right) => {
      if (ipActivitySort === 'username') {
        return left.username.localeCompare(right.username);
      }
      if (ipActivitySort === 'newest') {
        return Date.parse(right.createdAt) - Date.parse(left.createdAt);
      }
      if (ipActivitySort === 'most-registration-matches') {
        return (
          right.accountsCreatedFromRegistrationIp -
            left.accountsCreatedFromRegistrationIp ||
          left.username.localeCompare(right.username)
        );
      }
      return (
        right.accessedIps.length - left.accessedIps.length ||
        left.username.localeCompare(right.username)
      );
    });
  const filteredIpGroups = [...(accountInsights?.ipGroups ?? [])]
    .filter((group) => {
      const matchesQuery =
        !ipActivityNeedle ||
        group.ip.toLocaleLowerCase().includes(ipActivityNeedle) ||
        group.accounts.some((account) =>
          account.username.toLocaleLowerCase().includes(ipActivityNeedle),
        );
      const matchesFilter =
        ipActivityFilter === 'all' ||
        (ipActivityFilter === 'shared-registration' &&
          group.registeredAccountCount > 1) ||
        (ipActivityFilter === 'shared-access' &&
          group.accessedAccountCount > 1) ||
        (ipActivityFilter === 'online' && group.onlineAccountCount > 0);
      return matchesQuery && matchesFilter;
    })
    .sort((left, right) => {
      if (ipActivitySort === 'ip') return left.ip.localeCompare(right.ip);
      if (ipActivitySort === 'most-registration-matches') {
        return (
          right.registeredAccountCount - left.registeredAccountCount ||
          left.ip.localeCompare(right.ip)
        );
      }
      if (ipActivitySort === 'most-accesses') {
        return (
          right.accessedAccountCount - left.accessedAccountCount ||
          left.ip.localeCompare(right.ip)
        );
      }
      return (
        right.accountCount - left.accountCount ||
        left.ip.localeCompare(right.ip)
      );
    });

  function syncUserTableScroll(scrollLeft: number) {
    if (
      userTableScrollRef.current &&
      userTableScrollRef.current.scrollLeft !== scrollLeft
    ) {
      userTableScrollRef.current.scrollLeft = scrollLeft;
    }
    if (
      userTableTopScrollRef.current &&
      userTableTopScrollRef.current.scrollLeft !== scrollLeft
    ) {
      userTableTopScrollRef.current.scrollLeft = scrollLeft;
    }
    if (userTableHeadingsRef.current) {
      userTableHeadingsRef.current.style.transform = `translateX(-${scrollLeft}px)`;
    }
  }

  function syncSecurityMatrixHeader(scrollLeft: number) {
    if (securityMatrixHeaderRolesRef.current) {
      securityMatrixHeaderRolesRef.current.style.transform = `translateX(-${scrollLeft}px)`;
    }
  }

  function syncEdgeTableHeader(
    headerTrack: HTMLDivElement | null,
    scrollLeft: number,
  ) {
    if (headerTrack) {
      headerTrack.style.transform = `translateX(-${scrollLeft}px)`;
    }
  }

  const isOwner = session.user.role === 'OWNER';
  const canEditIdentityTarget = (user: PublicUserSummary) =>
    isOwner ||
    (session.user.role === 'ADMIN' &&
      user.role !== 'OWNER' &&
      (user.role !== 'ADMIN' || user.id === session.user.id));
  const canBan = session.permissions.includes('moderation:ban');
  const activeUserFilterCount = [
    appliedUserFilters.query,
    appliedUserFilters.ageRange,
    appliedUserFilters.role,
    appliedUserFilters.gender,
    appliedUserFilters.rewardTier,
    appliedUserFilters.onlineOnly,
  ].filter(Boolean).length;
  const onlineUserIds = useMemo(
    () => new Set((data?.onlineUsers ?? []).map((user) => user.userId)),
    [data?.onlineUsers],
  );
  const renameUsers = useMemo(() => {
    const query = renameQuery.trim().toLowerCase();
    return [...(data?.users ?? [])]
      .filter((user) => !query || user.username.toLowerCase().includes(query))
      .sort((a, b) => a.username.localeCompare(b.username));
  }, [data?.users, renameQuery]);
  const visibleStaffUsers = useMemo(() => {
    const query = appliedUserFilters.query.trim().toLowerCase();
    return (data?.users ?? [])
      .filter((user) => {
        if (query && !user.username.toLowerCase().includes(query)) {
          return false;
        }
        if (
          appliedUserFilters.ageRange &&
          user.ageRange !== appliedUserFilters.ageRange
        ) {
          return false;
        }
        if (appliedUserFilters.role && user.role !== appliedUserFilters.role) {
          return false;
        }
        if (
          appliedUserFilters.gender &&
          user.gender !== appliedUserFilters.gender
        ) {
          return false;
        }
        if (
          appliedUserFilters.rewardTier &&
          user.rewardTier !== appliedUserFilters.rewardTier
        ) {
          return false;
        }
        if (appliedUserFilters.onlineOnly && !onlineUserIds.has(user.id)) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          AUTHORITY_LEVEL[b.role] - AUTHORITY_LEVEL[a.role] ||
          a.username.localeCompare(b.username, undefined, {
            sensitivity: 'base',
          }),
      );
  }, [appliedUserFilters, data?.users, onlineUserIds]);

  useEffect(() => {
    if (!userFiltersOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !userFilterPopoverRef.current?.contains(event.target) &&
        !userFilterTriggerRef.current?.contains(event.target)
      ) {
        setUserFiltersOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('.member-directory-filter.open')
      ) {
        return;
      }
      setUserFiltersOpen(false);
      userFilterTriggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [userFiltersOpen]);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<ModerationOverview>(
        '/api/moderation/overview',
        {
          token: session.token,
        },
      );
      setData(res);
      setSiteDraft(res.siteSettings);
      setRewardDraft(res.rewardConfig);
      setMatrixDraft(res.permissionMatrix);
      if (session.user.role === 'OWNER') {
        const secret = await apiRequest<{ configured: boolean }>(
          '/api/moderation/config/staff-room-secret',
          { token: session.token },
        );
        setStaffRoomSecretConfigured(secret.configured);
      } else {
        setStaffRoomSecretConfigured(false);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to load staff console',
        'error',
      );
    }
  }, [onNotify, session.token, session.user.role]);

  const loadUnderageBlocks = useCallback(async () => {
    try {
      const response = await apiRequest<{
        blocks: UnderageDeviceBlockSummary[];
      }>('/api/moderation/underage-blocks', {
        token: session.token,
      });
      setUnderageBlocks(response.blocks);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to load underage blocks',
        'error',
      );
    }
  }, [onNotify, session.token]);

  const loadAccountInsights = useCallback(async () => {
    if (session.user.role !== 'OWNER') return;
    setAccountInsightsLoading(true);
    setAccountInsightsError(null);
    try {
      const response = await apiRequest<OwnerAccountInsights>(
        '/api/moderation/owner/account-insights',
        { token: session.token },
      );
      setAccountInsights(response);
    } catch (err) {
      setAccountInsightsError(
        err instanceof Error ? err.message : 'Failed to load account insights',
      );
      onNotify(
        err instanceof Error ? err.message : 'Failed to load account insights',
        'error',
      );
    } finally {
      setAccountInsightsLoading(false);
    }
  }, [onNotify, session.token, session.user.role]);

  const loadMoreReportHistory = useCallback(async () => {
    if (!data?.nextCursor) return;
    try {
      const cursor = encodeURIComponent(data.nextCursor);
      const page = await apiRequest<{
        reports: ReportItem[];
        nextCursor?: string;
      }>(`/api/moderation/reports?includeResolved=true&cursor=${cursor}`, {
        token: session.token,
      });
      setData((current) => {
        if (!current) return current;
        const ids = new Set(current.reports.map((report) => report.id));
        return {
          ...current,
          reports: [
            ...current.reports,
            ...page.reports.filter((report) => !ids.has(report.id)),
          ],
          nextCursor: page.nextCursor,
        };
      });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not load older reports',
        'error',
      );
    }
  }, [data?.nextCursor, onNotify, session.token]);

  const loadMoreMediaPool = useCallback(async () => {
    const cursor = data?.mediaPool?.nextCursor;
    if (!cursor) return;
    try {
      const page = await apiRequest<{
        items: MediaMetadataItem[];
        nextCursor?: string;
        bgmPoolUsedBytes: number;
        bgmPoolLimitBytes: number;
      }>(
        `/api/moderation/owner/media-pool?cursor=${encodeURIComponent(cursor)}`,
        {
          token: session.token,
        },
      );
      setData((current) => {
        if (!current?.mediaPool) return current;
        const ids = new Set(current.mediaPool.items.map((item) => item.id));
        return {
          ...current,
          mediaPool: {
            ...current.mediaPool,
            items: [
              ...current.mediaPool.items,
              ...page.items.filter((item) => !ids.has(item.id)),
            ],
            nextCursor: page.nextCursor,
            bgmPoolUsedBytes: page.bgmPoolUsedBytes,
            bgmPoolLimitBytes: page.bgmPoolLimitBytes,
          },
        };
      });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not load older media',
        'error',
      );
    }
  }, [data?.mediaPool?.nextCursor, onNotify, session.token]);

  const loadMediaBreakdown = useCallback(async () => {
    if (mediaBreakdownRequestRef.current) return;
    mediaBreakdownRequestRef.current = true;
    setMediaBreakdownLoading(true);
    setMediaBreakdownError(null);
    setMediaBreakdown(null);
    try {
      const response = await apiRequest<MediaPoolBreakdown>(
        '/api/moderation/owner/media-pool/breakdown',
        { token: session.token },
      );
      setMediaBreakdown(response);
    } catch (err) {
      setMediaBreakdownError(
        err instanceof Error ? err.message : 'Failed to load R2 storage usage',
      );
    } finally {
      mediaBreakdownRequestRef.current = false;
      setMediaBreakdownLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    if (tab === 'media') void loadMediaBreakdown();
    else setMediaBreakdownOpen(false);
  }, [loadMediaBreakdown, tab]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (!socket) return;
    const refreshIdentity = () => void loadOverview();
    socket.on('user:identity_updated', refreshIdentity);
    return () => {
      socket.off('user:identity_updated', refreshIdentity);
    };
  }, [loadOverview, socket]);

  useEffect(() => {
    if (tab === 'underage' && isOwner) void loadUnderageBlocks();
  }, [isOwner, loadUnderageBlocks, tab]);

  useEffect(() => {
    if (isOwner && ['deletion-requests', 'ip-activity'].includes(tab)) {
      void loadAccountInsights();
    }
  }, [isOwner, loadAccountInsights, tab]);

  useEffect(() => {
    staffPageScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [tab]);

  async function restoreUnderageBlock(id: string) {
    try {
      await apiRequest(`/api/moderation/underage-blocks/${id}/restore`, {
        method: 'POST',
        token: session.token,
      });
      onNotify('Underage device block restored');
      void loadUnderageBlocks();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not restore device block',
        'error',
      );
    }
  }

  async function handleMute(userId: string, minutes: number) {
    try {
      await apiRequest(`/api/moderation/users/${userId}/mute`, {
        method: 'POST',
        token: session.token,
        body: {
          minutes,
          reason: `Moderator ${minutes}-minute lounge cooldown`,
        },
      });
      onNotify(`User muted for ${minutes} minutes`);
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not mute user',
        'error',
      );
    }
  }

  async function handleRestoreAction(
    userId: string,
    action: 'mute' | 'restrict' | 'kick' | 'ban',
  ) {
    try {
      await apiRequest(`/api/moderation/users/${userId}/un${action}`, {
        method: 'POST',
        token: session.token,
      });
      onNotify(action === 'ban' ? 'User unbanned' : `User ${action} restored`);
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Could not restore ${action}`,
        'error',
      );
    }
  }

  async function handleRestrict(userId: string, hours: number) {
    try {
      await apiRequest(`/api/moderation/users/${userId}/restrict`, {
        method: 'POST',
        token: session.token,
        body: {
          hours,
          reason: `Temporary ${hours}-hour media & PM restriction`,
        },
      });
      onNotify(`Restriction applied for ${hours} hours`);
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not restrict user',
        'error',
      );
    }
  }

  async function handleKick(userId: string, durationMinutes: number) {
    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes < 1 ||
      durationMinutes > 525_600
    ) {
      onNotify('Kick duration must be between 1 minute and 365 days', 'error');
      return;
    }

    try {
      await apiRequest(
        `/api/moderation/users/${encodeURIComponent(userId)}/kick`,
        {
          method: 'POST',
          token: session.token,
          body: {
            durationMinutes,
            reason: 'Temporary kick from the staff console',
          },
        },
      );
      onNotify(`User kicked for ${durationMinutes} minutes`);
      setSelectedStaffUserAction('');
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not kick user',
        'error',
      );
    }
  }

  async function handleBan(userId: string) {
    try {
      await apiRequest(`/api/moderation/users/${userId}/ban`, {
        method: 'POST',
        token: session.token,
        body: { reason: 'Suspended by staff review' },
      });
      onNotify('User account suspended');
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not ban user',
        'error',
      );
    }
  }

  function startIdentityEdit(user: PublicUserSummary) {
    if (!canEditIdentityTarget(user)) return;
    setChatStyleUserId(null);
    setChatStyleInitialDraft(null);
    setEditingIdentityUserId(user.id);
    setIdentityDraft({
      username: user.username,
      chatDisplay: user.chatDisplay ?? DEFAULT_CHAT_DISPLAY_PREFERENCES,
    });
  }

  function cancelIdentityEdit() {
    setEditingIdentityUserId(null);
    setIdentityDraft(null);
    setChatStyleUserId(null);
    setChatStyleInitialDraft(null);
  }

  function openChatStyleEditor(user: PublicUserSummary) {
    if (!canEditIdentityTarget(user)) return;
    const currentDraft =
      editingIdentityUserId === user.id && identityDraft
        ? identityDraft
        : {
            username: user.username,
            chatDisplay: user.chatDisplay ?? DEFAULT_CHAT_DISPLAY_PREFERENCES,
          };
    if (editingIdentityUserId !== user.id || !identityDraft) {
      setEditingIdentityUserId(user.id);
      setIdentityDraft(currentDraft);
    }
    setChatStyleInitialDraft(currentDraft.chatDisplay);
    setChatStyleUserId(user.id);
  }

  function closeChatStyleEditor() {
    if (chatStyleInitialDraft) {
      setIdentityDraft((current) =>
        current ? { ...current, chatDisplay: chatStyleInitialDraft } : current,
      );
    }
    setChatStyleUserId(null);
    setChatStyleInitialDraft(null);
  }

  async function saveIdentityEdit(userId: string) {
    if (!identityDraft) return;
    setSavingIdentityUserId(userId);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        `/api/moderation/users/${encodeURIComponent(userId)}/identity`,
        {
          method: 'PATCH',
          token: session.token,
          body: {
            username: identityDraft.username,
            chatDisplay: identityDraft.chatDisplay,
          },
        },
      );
      setData((current) =>
        current
          ? {
              ...current,
              users: current.users.map((user) =>
                user.id === response.user.id
                  ? { ...user, ...response.user }
                  : user,
              ),
            }
          : current,
      );
      cancelIdentityEdit();
      onNotify('Username and chat appearance updated');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not update username',
        'error',
      );
    } finally {
      setSavingIdentityUserId(null);
    }
  }

  async function handleRoleChange(userId: string, role: Role | 'REVERT') {
    try {
      const response = await apiRequest<{ user: PublicUserSummary | null }>(
        `/api/moderation/users/${userId}/role`,
        {
          method: 'POST',
          token: session.token,
          body: { role, reason: `Updated via ${session.user.role} Console` },
        },
      );
      onNotify(
        role === 'REVERT'
          ? `Reverted role to ${response.user?.role ?? 'REGISTERED'}`
          : `Updated role to ${role}`,
      );
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Role update forbidden',
        'error',
      );
    }
  }

  async function saveSiteSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!siteDraft || savingSiteSettings) return;
    setSavingSiteSettings(true);
    try {
      const response = await apiRequest<{ siteSettings: SiteSettingsData }>(
        '/api/moderation/config/site',
        {
          method: 'PUT',
          token: session.token,
          body: siteDraft,
        },
      );
      setSiteDraft(response.siteSettings);
      onNotify('Site settings saved');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save settings',
        'error',
      );
    } finally {
      setSavingSiteSettings(false);
    }
  }

  async function saveStaffRoomSecret(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/moderation/config/staff-room-secret', {
        method: 'PUT',
        token: session.token,
        body: { secretPassword: staffRoomSecretDraft },
      });
      setStaffRoomSecretConfigured(true);
      setStaffRoomSecretDraft('');
      onNotify('Staff-room secret saved');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save staff-room secret',
        'error',
      );
    }
  }

  async function saveRewardConfig() {
    if (!rewardDraft) return;
    try {
      await apiRequest('/api/moderation/config/rewards', {
        method: 'PUT',
        token: session.token,
        body: rewardDraft,
      });
      onNotify('Bounded reward allowances updated');
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save reward config',
        'error',
      );
    }
  }

  async function savePermissionMatrix() {
    if (!matrixDraft) return;
    try {
      await apiRequest('/api/moderation/config/permissions', {
        method: 'PUT',
        token: session.token,
        body: {
          entries: matrixDraft.map((e) => ({
            key: e.key,
            allowedRoles: e.allowedRoles,
          })),
        },
      });
      onNotify('Permission matrix saved');
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to update matrix',
        'error',
      );
    }
  }

  if (!session.permissions.includes('moderation:reports')) {
    return (
      <div
        className="page-scroll"
        style={{ display: 'grid', placeItems: 'center' }}
      >
        <div
          className="card-elevated"
          style={{ maxWidth: 440, textAlign: 'center', padding: 32 }}
        >
          <Lock size={28} color="#f87185" style={{ marginBottom: 12 }} />
          <h2 style={{ margin: '0 0 8px', fontFamily: 'var(--font-display)' }}>
            Staff Authorization Required
          </h2>
          <p
            style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}
          >
            The Staff Console is strictly gated by backend authority checks
            (`MODERATOR`, `ADMIN`, or `OWNER`). High leaderboard standing never
            grants moderation authority.
          </p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page-scroll staff-console-loading-page">
        <LoadingIndicator ariaLabel="Loading staff control panel" />
      </div>
    );
  }

  if (mediaBreakdownOpen && tab === 'media') {
    return (
      <div className="page-scroll">
        <div className="page-container media-pool-breakdown-page">
          <section className="card-elevated media-pool-breakdown-heading">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setMediaBreakdownOpen(false)}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              Back to Media / BGM Pool
            </button>
            <div>
              <h2>Actual Cloudflare R2 storage</h2>
              <p>
                Live bucket object sizes
                {mediaBreakdown
                  ? ` · Scanned ${new Date(mediaBreakdown.scannedAt).toLocaleString()}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={mediaBreakdownLoading}
              onClick={() => void loadMediaBreakdown()}
            >
              <RefreshCw
                size={14}
                className={mediaBreakdownLoading ? 'is-spinning' : undefined}
                aria-hidden="true"
              />
              {mediaBreakdownLoading ? 'Refreshing…' : 'Refresh'}
            </button>
          </section>

          {mediaBreakdownLoading && !mediaBreakdown && (
            <div className="card media-pool-breakdown-scan">
              <LoadingIndicator ariaLabel="Scanning Cloudflare R2 storage" />
            </div>
          )}
          {mediaBreakdownError && (
            <div className="card media-pool-breakdown-error" role="alert">
              Could not load actual R2 storage usage: {mediaBreakdownError}
            </div>
          )}
          {mediaBreakdown && (
            <>
              <section className="media-pool-breakdown-summary">
                <div className="card">
                  <span>Actual bucket usage</span>
                  <strong>
                    {formatStorageBytes(mediaBreakdown.totalBytes)}
                  </strong>
                  <small>
                    {mediaBreakdown.objectCount.toLocaleString()} objects
                  </small>
                </div>
                <div className="card">
                  <span>Untracked / unattributed</span>
                  <strong>
                    {formatStorageBytes(mediaBreakdown.untrackedBytes)}
                  </strong>
                  <small>
                    {mediaBreakdown.untrackedObjectCount.toLocaleString()}{' '}
                    objects without an active owner record
                  </small>
                </div>
              </section>

              <section className="card media-pool-breakdown-section">
                <h3>Storage by type</h3>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Category</th>
                        <th scope="col">Objects</th>
                        <th scope="col">Actual size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mediaBreakdown.byType.map((item) => (
                        <tr key={item.category}>
                          <td>{item.category}</td>
                          <td>{item.objectCount.toLocaleString()}</td>
                          <td>{formatStorageBytes(item.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card media-pool-breakdown-section">
                <h3>Storage by user</h3>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">User</th>
                        <th scope="col">User ID</th>
                        <th scope="col">Objects</th>
                        <th scope="col">Actual size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mediaBreakdown.byUser.map((user) => (
                        <tr key={user.userId}>
                          <td>{user.username}</td>
                          <td>{user.userId}</td>
                          <td>{user.objectCount.toLocaleString()}</td>
                          <td>{formatStorageBytes(user.bytes)}</td>
                        </tr>
                      ))}
                      {mediaBreakdown.byUser.length === 0 && (
                        <tr>
                          <td colSpan={4}>No attributable objects found.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    );
  }

  const restrictedUsers = data.users.filter(
    (u) =>
      u.status !== 'active' ||
      Boolean(u.kickedUntil && Date.parse(u.kickedUntil) > Date.now()),
  );
  const higherStaffOnline = data.onlineUsers.some(
    (user) =>
      !user.isGuest &&
      user.status !== 'banned' &&
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
  );

  const renderUserAuthorityActions = (
    user: PublicUserSummary & { previousNonStaffRole?: Role },
    canAct: boolean,
    hasMute: boolean,
    hasRestriction: boolean,
    hasKick: boolean,
    isBanned: boolean,
  ): React.ReactNode => {
    if (!canAct) {
      return (
        <span className="staff-user-actions-protected">
          <Lock size={13} aria-hidden="true" />
          Protected
        </span>
      );
    }

    const canMute =
      session.permissions.includes('moderation:mute') &&
      ['OWNER', 'ADMIN', 'MODERATOR', 'PATROL'].includes(session.user.role) &&
      (session.user.role !== 'PATROL' || !higherStaffOnline);
    const canRestrict =
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(session.user.role) &&
      session.permissions.includes('moderation:restrict');
    const canKick =
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(session.user.role) &&
      session.permissions.includes('moderation:kick');
    const canBanUser = ['OWNER', 'ADMIN'].includes(session.user.role) && canBan;
    const moderationOptions: Array<{
      value: StaffUserModerationAction;
      label: string;
    }> = [];
    if (canMute && !hasMute && !isBanned) {
      moderationOptions.push({ value: 'mute', label: 'Mute' });
    }
    if (canRestrict && !hasRestriction && !isBanned) {
      moderationOptions.push({ value: 'restrict', label: 'Restrict' });
    }
    if (canKick && !isBanned && !hasKick) {
      moderationOptions.push({ value: 'kick', label: 'Kick' });
    }
    if (canBanUser && !isBanned) {
      moderationOptions.push({ value: 'ban', label: 'Ban' });
    }

    const durationMinutes = selectedStaffUserAction
      ? getModerationDurationMinutes(
          selectedStaffUserAction,
          selectedStaffUserDuration,
        )
      : null;

    return (
      <div className="staff-user-action-panel">
        <div className="staff-user-actions-toolbar">
          {isOwner && (
            <StaffRoleDropdown
              userId={user.id}
              username={user.username}
              value={user.role}
              gender={user.gender}
              previousNonStaffRole={user.previousNonStaffRole}
              onChange={(role) => void handleRoleChange(user.id, role)}
            />
          )}
          <div
            className={`staff-user-moderation-actions ${isBanned ? 'is-banned' : ''}`}
            aria-label={`Moderation actions for ${user.username}`}
          >
            {hasMute && canMute && !isBanned && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleRestoreAction(user.id, 'mute')}
              >
                Restore mute
              </button>
            )}
            {hasRestriction && canRestrict && !isBanned && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleRestoreAction(user.id, 'restrict')}
              >
                Restore restriction
              </button>
            )}
            {hasKick && canKick && !isBanned && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleRestoreAction(user.id, 'kick')}
              >
                Restore kick
              </button>
            )}
            {isBanned && canBanUser && (
              <button
                type="button"
                className="btn-secondary staff-user-ban-control is-unban"
                onClick={() => void handleRestoreAction(user.id, 'ban')}
              >
                <UserCheck size={12} /> Unban
              </button>
            )}
            {moderationOptions.length > 0 && (
              <div className="staff-user-moderation-form">
                <ModerationActionControls
                  id={`staff-user-moderation-${user.id}`}
                  actions={moderationOptions}
                  action={selectedStaffUserAction}
                  duration={selectedStaffUserDuration}
                  disabled={false}
                  onActionChange={(action) => {
                    setSelectedStaffUserAction(action);
                    setSelectedStaffUserDuration(
                      getDefaultModerationDuration(action),
                    );
                  }}
                  onDurationChange={(updates) =>
                    setSelectedStaffUserDuration((current) => ({
                      ...current,
                      ...updates,
                    }))
                  }
                />
                <button
                  type="button"
                  className={`staff-user-moderation-apply ${
                    selectedStaffUserAction === 'ban'
                      ? 'btn-danger'
                      : 'btn-secondary'
                  }`}
                  disabled={
                    !selectedStaffUserAction ||
                    (selectedStaffUserAction !== 'ban' &&
                      durationMinutes === null)
                  }
                  onClick={() => {
                    if (selectedStaffUserAction === 'mute') {
                      setSelectedStaffUserAction('');
                      if (durationMinutes !== null) {
                        void handleMute(user.id, durationMinutes);
                      }
                    } else if (selectedStaffUserAction === 'restrict') {
                      setSelectedStaffUserAction('');
                      if (durationMinutes !== null) {
                        void handleRestrict(user.id, durationMinutes / 60);
                      }
                    } else if (selectedStaffUserAction === 'kick') {
                      setSelectedStaffUserAction('');
                      if (durationMinutes !== null) {
                        void handleKick(user.id, durationMinutes);
                      }
                    } else if (selectedStaffUserAction === 'ban') {
                      setSelectedStaffUserAction('');
                      void handleBan(user.id);
                    }
                  }}
                >
                  Apply action
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`page-scroll ${tab === 'ip-activity' ? 'owner-ip-activity-page-scroll' : ''}`}
      ref={staffPageScrollRef}
    >
      <div
        className={`page-container ${tab === 'ip-activity' ? 'owner-ip-activity-page-container' : ''}`}
      >
        {!hideOverview && (
          <div className="card-elevated staff-console-hero">
            <div className="staff-console-hero-copy">
              <div className="staff-console-hero-meta">
                <RoleBadge role={session.user.role} />
                <span className="staff-console-eyebrow">STAFF OVERVIEW</span>
              </div>
              <h2 className="staff-console-title">
                {isOwner
                  ? 'Owner Command Center'
                  : session.user.role === 'ADMIN'
                    ? 'Admin Command Center'
                    : session.user.role === 'PATROL'
                      ? 'Patrol Command Center'
                      : session.user.role === 'RJ'
                        ? 'RJ Command Center'
                        : session.user.role === 'DJ'
                          ? 'DJ Command Center'
                          : 'Moderator Command Center'}
              </h2>
              <p className="staff-console-subtitle">
                Community care, moderation, and live activity
              </p>
            </div>

            <div className="staff-console-metrics">
              <div className="staff-console-stat">
                <span className="staff-console-stat-label">
                  <Flag size={12} aria-hidden="true" />
                  Open reports
                </span>
                <strong>{data.openReportsCount}</strong>
              </div>
              <div className="staff-console-stat">
                <span className="staff-console-stat-label">
                  <Users size={12} aria-hidden="true" />
                  Online now
                </span>
                <strong>{data.onlineUsers.length}</strong>
              </div>
            </div>
          </div>
        )}

        {tab === 'rename' && (
          <div className="card staff-identity-panel">
            <div className="staff-identity-heading">
              <div>
                <h3 className="staff-console-section-title">
                  Username & Chat Style
                </h3>
                <p>
                  Edit account names and the username/message appearance shown
                  in public chat. Mood uses each user’s profile tagline.
                </p>
              </div>
              <label className="staff-identity-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  value={renameQuery}
                  onChange={(event) => setRenameQuery(event.target.value)}
                  placeholder="Find a user"
                  aria-label="Find a user to rename"
                />
              </label>
            </div>
            <div className="staff-identity-list">
              {renameUsers.length === 0 ? (
                <div className="staff-identity-empty">
                  No users match that search.
                </div>
              ) : (
                renameUsers.map((user) => {
                  const isEditing = editingIdentityUserId === user.id;
                  const canEdit = canEditIdentityTarget(user);
                  const draft =
                    isEditing && identityDraft
                      ? identityDraft
                      : {
                          username: user.username,
                          chatDisplay:
                            user.chatDisplay ??
                            DEFAULT_CHAT_DISPLAY_PREFERENCES,
                        };
                  return (
                    <div className="staff-identity-row" key={user.id}>
                      <div className="staff-identity-user">
                        <UserAvatar
                          src={user.avatarUrl}
                          name={user.username}
                          size={38}
                          role={user.role}
                          gender={user.gender}
                          crop={user.avatarCrop}
                        />
                        <div className="staff-identity-user-copy">
                          {isEditing ? (
                            <input
                              className="staff-identity-username-input"
                              type="text"
                              minLength={3}
                              maxLength={20}
                              value={draft.username}
                              style={{
                                ...getChatTextColorStyle(
                                  draft.chatDisplay.usernameColor,
                                  draft.chatDisplay.usernameGradientScale,
                                  draft.chatDisplay
                                    .usernameGradientColorSpacing,
                                ),
                                ...getChatTextAppearanceStyle(
                                  draft.chatDisplay.usernameAppearance,
                                ),
                              }}
                              aria-label={`Username for ${user.username}`}
                              onChange={(event) =>
                                setIdentityDraft((current) =>
                                  current
                                    ? {
                                        ...current,
                                        username: event.target.value,
                                      }
                                    : current,
                                )
                              }
                            />
                          ) : (
                            <strong
                              style={{
                                ...getChatTextColorStyle(
                                  draft.chatDisplay.usernameColor,
                                  draft.chatDisplay.usernameGradientScale,
                                  draft.chatDisplay
                                    .usernameGradientColorSpacing,
                                ),
                                ...getChatTextAppearanceStyle(
                                  draft.chatDisplay.usernameAppearance,
                                ),
                                width: 'max-content',
                                maxWidth: '100%',
                              }}
                            >
                              {user.username}
                            </strong>
                          )}
                          <span>{user.tagline.trim() || 'No mood set'}</span>
                        </div>
                      </div>
                      {canEdit ? (
                        <div className="staff-identity-actions">
                          <button
                            type="button"
                            className="staff-identity-edit"
                            aria-label={
                              isEditing
                                ? `Save ${user.username} username and chat style`
                                : `Edit ${user.username} username`
                            }
                            disabled={
                              savingIdentityUserId === user.id ||
                              (isEditing && draft.username.trim().length < 3)
                            }
                            onClick={() =>
                              isEditing
                                ? void saveIdentityEdit(user.id)
                                : startIdentityEdit(user)
                            }
                          >
                            {isEditing ? (
                              <Check size={15} aria-hidden="true" />
                            ) : (
                              <Pencil size={15} aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            className="staff-identity-edit"
                            aria-label={`Edit ${user.username} chat colors and fonts`}
                            disabled={savingIdentityUserId === user.id}
                            onClick={() => openChatStyleEditor(user)}
                          >
                            <Palette size={15} aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="staff-identity-protected">
                          <Lock size={13} aria-hidden="true" />
                          Protected
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="card" style={{ display: 'grid', gap: 12 }}>
            <h3
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 16,
              }}
            >
              Safety Reports Queue
            </h3>
            {data.reports.map((rep) => {
              const targetProfile: ReportProfile = rep.targetProfile ?? {
                userId: rep.targetUserId,
                username: rep.targetUsername,
                role: rep.targetRole,
                isProfileAvailable: rep.targetRole !== 'GUEST',
              };
              const reporterProfile: ReportProfile = rep.reporterProfile ?? {
                userId: rep.reporterId,
                username: rep.reporterUsername,
                role: 'REGISTERED',
                isProfileAvailable: true,
              };
              return (
                <div
                  key={rep.id}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-canvas)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginBottom: 6,
                      }}
                    >
                      <span
                        className="pill-chip"
                        style={{ height: 22, fontSize: 10 }}
                      >
                        {rep.category.toUpperCase()}
                      </span>
                      <ProfileAvatarLink
                        profile={targetProfile}
                        onOpenProfile={onOpenProfile}
                        size={30}
                      />
                      <strong style={{ fontSize: 13 }}>
                        {rep.targetUsername}
                      </strong>
                      <RoleBadge role={rep.targetRole} />
                      <span className="reports-reporter">
                        <span>reported by</span>
                        <ProfileAvatarLink
                          profile={reporterProfile}
                          onOpenProfile={onOpenProfile}
                          size={24}
                        />
                        <strong>{rep.reporterUsername}</strong>
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>
                      {rep.reason}
                    </div>
                    {rep.messageExcerpt && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: '5px 9px',
                          borderRadius: 7,
                          background: 'var(--bg-surface)',
                          fontSize: 12,
                          color: 'var(--text-muted)',
                        }}
                      >
                        “{rep.messageExcerpt}”
                      </div>
                    )}
                  </div>

                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                  >
                    {rep.status === 'open' ? (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ height: 32, fontSize: 12 }}
                        onClick={onOpenReports}
                      >
                        Review in reports inbox
                      </button>
                    ) : (
                      <span
                        className="pill-chip emerald"
                        style={{ fontSize: 11 }}
                      >
                        {rep.status.toUpperCase()}{' '}
                        {rep.resolvedBy ? `by ${rep.resolvedBy}` : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {data.nextCursor && (
              <button
                type="button"
                className="btn-secondary"
                style={{ justifySelf: 'center' }}
                onClick={() => void loadMoreReportHistory()}
              >
                Load older reports
              </button>
            )}
          </div>
        )}

        {tab === 'chat' && (
          <div className="card staff-chat-buffer">
            <h3 className="staff-console-section-title">
              Recent Public Lounge Buffer (RAM)
            </h3>
            {data.recentPublicMessages.map((msg) => {
              const canDel =
                AUTHORITY_LEVEL[session.user.role] >
                AUTHORITY_LEVEL[msg.senderRole];
              return (
                <div key={msg.id} className="staff-chat-message">
                  <div className="staff-chat-message-content">
                    <div className="staff-chat-message-meta">
                      <strong className="staff-chat-message-username">
                        {msg.senderUsername}
                      </strong>
                      <RoleBadge role={msg.senderRole} />
                      <time className="staff-chat-message-time">
                        {new Date(msg.createdAt).toLocaleTimeString()}
                      </time>
                    </div>
                    <div className="staff-chat-message-text">
                      {msg.text || '[Media Attachment]'}
                    </div>
                  </div>
                  {canDel && (
                    <button
                      type="button"
                      className="btn-danger staff-chat-delete"
                      onClick={() => {
                        socket?.emit(
                          'public:delete',
                          { messageId: msg.id },
                          () => {
                            void loadOverview();
                            onNotify('Public message removed');
                          },
                        );
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'restrictions' && (
          <div className="card staff-restrictions-panel">
            <h3 className="staff-console-section-title">
              Active Mutes, Restrictions & Suspensions ({restrictedUsers.length}
              )
            </h3>
            {restrictedUsers.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No accounts are currently muted, restricted, or banned.
              </div>
            ) : (
              restrictedUsers.map((u) => (
                <div key={u.id} className="staff-restriction-card">
                  <div className="staff-restriction-identity">
                    <UserAvatar
                      src={u.avatarUrl}
                      name={u.username}
                      size={34}
                      role={u.role}
                      gender={u.gender}
                      crop={u.avatarCrop}
                    />
                    <div className="staff-restriction-details">
                      <div className="staff-restriction-meta">
                        <strong className="staff-restriction-username">
                          {u.username}
                        </strong>
                        <RoleBadge role={u.role} />
                        <span className="pill-chip staff-restriction-status">
                          {u.status === 'banned'
                            ? 'BANNED'
                            : [
                                u.status === 'muted' ||
                                Boolean(
                                  u.mutedUntil &&
                                  Date.parse(u.mutedUntil) > Date.now(),
                                )
                                  ? 'MUTED'
                                  : '',
                                u.status === 'restricted' ||
                                Boolean(
                                  u.restrictedUntil &&
                                  Date.parse(u.restrictedUntil) > Date.now(),
                                )
                                  ? 'RESTRICTED'
                                  : '',
                                u.kickedUntil &&
                                Date.parse(u.kickedUntil) > Date.now()
                                  ? 'KICKED'
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' / ') || u.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="staff-restriction-expiry">
                        {u.status === 'banned'
                          ? 'Banned'
                          : [
                              u.mutedUntil &&
                              Date.parse(u.mutedUntil) > Date.now()
                                ? `Muted until ${new Date(u.mutedUntil).toLocaleString()}`
                                : u.status === 'muted'
                                  ? 'Muted'
                                  : '',
                              u.restrictedUntil &&
                              Date.parse(u.restrictedUntil) > Date.now()
                                ? `Restricted until ${new Date(u.restrictedUntil).toLocaleString()}`
                                : u.status === 'restricted'
                                  ? 'Restricted'
                                  : '',
                              u.kickedUntil &&
                              Date.parse(u.kickedUntil) > Date.now()
                                ? `Kicked until ${new Date(u.kickedUntil).toLocaleString()}`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'No active actions'}
                      </div>
                    </div>
                  </div>
                  {session.user.role !== 'PATROL' &&
                    AUTHORITY_LEVEL[session.user.role] >
                      AUTHORITY_LEVEL[u.role] && (
                      <div className="staff-restriction-actions">
                        {u.status === 'banned' ? (
                          session.permissions.includes('moderation:ban') && (
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() =>
                                void handleRestoreAction(u.id, 'ban')
                              }
                            >
                              <UserCheck size={14} /> Unban
                            </button>
                          )
                        ) : (
                          <>
                            {(u.status === 'muted' ||
                              Boolean(
                                u.mutedUntil &&
                                Date.parse(u.mutedUntil) > Date.now(),
                              )) &&
                              session.permissions.includes(
                                'moderation:mute',
                              ) && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() =>
                                    void handleRestoreAction(u.id, 'mute')
                                  }
                                >
                                  <UserCheck size={14} /> Restore mute
                                </button>
                              )}
                            {(u.status === 'restricted' ||
                              Boolean(
                                u.restrictedUntil &&
                                Date.parse(u.restrictedUntil) > Date.now(),
                              )) &&
                              session.permissions.includes(
                                'moderation:restrict',
                              ) && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() =>
                                    void handleRestoreAction(u.id, 'restrict')
                                  }
                                >
                                  <UserCheck size={14} /> Restore restriction
                                </button>
                              )}
                            {u.kickedUntil &&
                              Date.parse(u.kickedUntil) > Date.now() &&
                              session.permissions.includes(
                                'moderation:kick',
                              ) && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() =>
                                    void handleRestoreAction(u.id, 'kick')
                                  }
                                >
                                  <UserCheck size={14} /> Restore kick
                                </button>
                              )}
                          </>
                        )}
                      </div>
                    )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'users' && (
          <div className="staff-users-table-frame">
            <div className="staff-users-sticky-header">
              <div
                ref={userTableTopScrollRef}
                className="staff-users-horizontal-scroll"
                role="region"
                aria-label="Scroll user table horizontally"
                tabIndex={0}
                onScroll={(event) =>
                  syncUserTableScroll(event.currentTarget.scrollLeft)
                }
              >
                <div className="staff-users-horizontal-scroll-spacer" />
              </div>
              <div className="staff-users-sticky-labels">
                <div className="staff-users-sticky-user-heading">
                  <span aria-hidden="true">User</span>
                  <button
                    ref={userFilterTriggerRef}
                    type="button"
                    className="staff-users-filter-toggle"
                    aria-label={
                      activeUserFilterCount > 0
                        ? `Open user filters, ${activeUserFilterCount} active`
                        : 'Open user filters'
                    }
                    aria-haspopup="dialog"
                    aria-expanded={userFiltersOpen}
                    aria-controls={
                      userFiltersOpen ? 'staff-users-filter-popover' : undefined
                    }
                    onClick={() => {
                      setDraftUserFilters(appliedUserFilters);
                      setUserFiltersOpen((open) => !open);
                    }}
                  >
                    <Search size={14} aria-hidden="true" />
                    {activeUserFilterCount > 0 && (
                      <span className="staff-users-filter-count">
                        {activeUserFilterCount}
                      </span>
                    )}
                  </button>
                </div>
                <div
                  ref={userTableHeadingsRef}
                  className="staff-users-sticky-columns"
                >
                  <span className="staff-users-heading-with-info">
                    Role <StaffBadgeLegend kind="role" />
                  </span>
                  <span className="staff-users-heading-with-info">
                    Tier <StaffBadgeLegend kind="tier" />
                  </span>
                  <span>Age</span>
                  <span>Gender</span>
                  <span>Status</span>
                </div>
              </div>
              {userFiltersOpen &&
                createPortal(
                  <div className="staff-users-filter-layer">
                    <div
                      id="staff-users-filter-popover"
                      ref={userFilterPopoverRef}
                      className="staff-users-filter-popover"
                      role="dialog"
                      aria-label="Filter users"
                    >
                      <label className="member-directory-search-input">
                        <Search size={15} aria-hidden="true" />
                        <input
                          type="search"
                          value={draftUserFilters.query}
                          onChange={(event) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              query: event.target.value,
                            }))
                          }
                          placeholder="Search by username"
                          aria-label="Search users by username"
                        />
                      </label>
                      <div className="member-directory-filters">
                        <MemberDirectoryFilter
                          id="staff-users-age-filter"
                          label="Age"
                          value={draftUserFilters.ageRange}
                          onChange={(ageRange) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              ageRange,
                            }))
                          }
                          options={[
                            { value: '', label: 'All ages' },
                            ...MEMBER_DIRECTORY_AGE_RANGES.map((age) => ({
                              value: age,
                              label: age,
                            })),
                          ]}
                        />
                        <MemberDirectoryFilter
                          id="staff-users-role-filter"
                          label="Rank"
                          value={draftUserFilters.role}
                          onChange={(role) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              role,
                            }))
                          }
                          options={[
                            { value: '', label: 'All ranks' },
                            ...MEMBER_DIRECTORY_ROLES.map((role) => ({
                              value: role,
                              label: role,
                            })),
                          ]}
                        />
                        <MemberDirectoryFilter
                          id="staff-users-gender-filter"
                          label="Gender"
                          value={draftUserFilters.gender}
                          onChange={(gender) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              gender,
                            }))
                          }
                          options={[
                            { value: '', label: 'All genders' },
                            ...MEMBER_DIRECTORY_GENDERS.map(
                              ([value, label]) => ({
                                value,
                                label,
                              }),
                            ),
                          ]}
                        />
                        <MemberDirectoryFilter
                          id="staff-users-tier-filter"
                          label="Reward tier"
                          value={draftUserFilters.rewardTier}
                          onChange={(rewardTier) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              rewardTier,
                            }))
                          }
                          options={[
                            { value: '', label: 'All tiers' },
                            ...STAFF_USER_REWARD_TIERS.map((tier) => ({
                              value: tier,
                              label: tier,
                            })),
                          ]}
                        />
                      </div>
                      <label className="member-directory-online-filter">
                        <input
                          type="checkbox"
                          checked={draftUserFilters.onlineOnly}
                          onChange={(event) =>
                            setDraftUserFilters((filters) => ({
                              ...filters,
                              onlineOnly: event.target.checked,
                            }))
                          }
                        />
                        Online only
                      </label>
                      <div className="staff-users-filter-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => {
                            setDraftUserFilters(EMPTY_STAFF_USER_FILTERS);
                            setAppliedUserFilters(EMPTY_STAFF_USER_FILTERS);
                            setExpandedUserActionsId(null);
                            setSelectedStaffUserAction('');
                            setSelectedStaffUserDuration(
                              getDefaultModerationDuration('mute'),
                            );
                            setUserFiltersOpen(false);
                          }}
                        >
                          Clear
                        </button>
                        <div>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setUserFiltersOpen(false)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => {
                              setAppliedUserFilters(draftUserFilters);
                              setExpandedUserActionsId(null);
                              setSelectedStaffUserAction('');
                              setSelectedStaffUserDuration(
                                getDefaultModerationDuration('mute'),
                              );
                              setUserFiltersOpen(false);
                            }}
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>,
                  document.body,
                )}
            </div>
            <div
              ref={userTableScrollRef}
              className="table-scroll staff-users-table-scroll"
              onScroll={(event) =>
                syncUserTableScroll(event.currentTarget.scrollLeft)
              }
            >
              <table className="data-table staff-users-table">
                <colgroup>
                  <col className="staff-users-user-col" />
                  <col className="staff-users-role-col" />
                  <col className="staff-users-tier-col" />
                  <col className="staff-users-age-col" />
                  <col className="staff-users-gender-col" />
                  <col className="staff-users-status-col" />
                </colgroup>
                <thead className="staff-users-semantic-head">
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Tier</th>
                    <th scope="col">Age</th>
                    <th scope="col">Gender</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStaffUsers.length === 0 ? (
                    <tr className="staff-users-empty-row">
                      <td colSpan={6}>
                        {data ? (
                          'No users match these filters.'
                        ) : (
                          <LoadingIndicator ariaLabel="Loading users" />
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleStaffUsers.map((u) => {
                      const canAct =
                        AUTHORITY_LEVEL[session.user.role] >
                        AUTHORITY_LEVEL[u.role];
                      const hasMute = u.mutedUntil
                        ? Date.parse(u.mutedUntil) > Date.now()
                        : u.status === 'muted';
                      const hasRestriction = u.restrictedUntil
                        ? Date.parse(u.restrictedUntil) > Date.now()
                        : u.status === 'restricted';
                      const hasKick = Boolean(
                        u.kickedUntil && Date.parse(u.kickedUntil) > Date.now(),
                      );
                      const isBanned = u.status === 'banned';
                      const isExpanded = expandedUserActionsId === u.id;
                      const actionRowId = `staff-user-actions-${u.id}`;
                      const statusLabels = isBanned
                        ? ['banned']
                        : [
                            hasMute ? 'muted' : '',
                            hasRestriction ? 'restricted' : '',
                            hasKick ? 'kicked' : '',
                          ].filter(Boolean);
                      return (
                        <Fragment key={u.id}>
                          <tr>
                            <td className="staff-users-user-column">
                              <div className="staff-users-identity">
                                <button
                                  type="button"
                                  className={`staff-users-actions-toggle ${isExpanded ? 'is-expanded' : ''}`}
                                  aria-label={`${isExpanded ? 'Hide' : 'Show'} authority-checked actions for ${u.username}`}
                                  aria-expanded={isExpanded}
                                  aria-controls={
                                    isExpanded ? actionRowId : undefined
                                  }
                                  onClick={() => {
                                    setExpandedUserActionsId((current) =>
                                      current === u.id ? null : u.id,
                                    );
                                    setSelectedStaffUserAction('');
                                    setSelectedStaffUserDuration(
                                      getDefaultModerationDuration('mute'),
                                    );
                                  }}
                                >
                                  <ChevronDown size={16} aria-hidden="true" />
                                </button>
                                <UserAvatar
                                  src={u.avatarUrl}
                                  name={u.username}
                                  size={32}
                                  role={u.role}
                                  gender={u.gender}
                                  crop={u.avatarCrop}
                                />
                                <div className="staff-users-user-copy">
                                  <div className="staff-users-name">
                                    {u.username}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <UserRankBadge
                                role={u.role}
                                femaleVerificationStatus={
                                  u.femaleVerificationStatus
                                }
                                size={24}
                                className="staff-users-role-badge"
                              />
                            </td>
                            <td>
                              <TierBadge tier={u.rewardTier} iconOnly />
                            </td>
                            <td>
                              <span className="staff-users-demographic">
                                {u.ageRange ?? '—'}
                              </span>
                            </td>
                            <td>
                              <span className="staff-users-demographic">
                                {genderLabel(u.gender) || '—'}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`staff-users-status ${u.status === 'active' ? 'is-active' : 'is-restricted'}`}
                              >
                                {statusLabels.length > 0
                                  ? statusLabels.join(', ')
                                  : 'active'}
                              </span>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr
                              id={actionRowId}
                              className="staff-users-actions-row"
                            >
                              <td colSpan={6}>
                                {renderUserAuthorityActions(
                                  u,
                                  canAct,
                                  hasMute,
                                  hasRestriction,
                                  hasKick,
                                  isBanned,
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'underage' && isOwner && (
          <div className="card" style={{ display: 'grid', gap: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>
                Under-18 device blocks
              </h3>
              <p style={{ margin: '5px 0 0', color: 'var(--text-muted)' }}>
                Confirmed under-18 access blocks remain active until restored
                here by the owner. Device identifiers are stored as hashes.
              </p>
            </div>
            {underageBlocks.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No active underage blocks.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Submitted through</th>
                      <th>Recorded</th>
                      <th style={{ textAlign: 'right' }}>Owner action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {underageBlocks.map((block) => (
                      <tr key={block.id}>
                        <td>
                          {block.source === 'register'
                            ? 'Account registration'
                            : 'Guest access'}
                        </td>
                        <td>{new Date(block.createdAt).toLocaleString()}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={() => void restoreUnderageBlock(block.id)}
                          >
                            Restore device access
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'deletion-requests' && isOwner && (
          <section className="card" style={{ display: 'grid', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>
                  Account deletion requests
                </h3>
                <p style={{ margin: '5px 0 0', color: 'var(--text-muted)' }}>
                  Accounts scheduled for deletion during their seven-day
                  cancellation period.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                disabled={accountInsightsLoading}
                onClick={() => void loadAccountInsights()}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
            {accountInsightsError ? (
              <p role="alert" style={{ margin: 0, color: 'var(--danger)' }}>
                Could not load deletion requests: {accountInsightsError}
              </p>
            ) : accountInsightsLoading && !accountInsights ? (
              <LoadingIndicator
                className="staff-inline-loading"
                ariaLabel="Loading deletion requests"
              />
            ) : !accountInsights?.deletionRequests.length ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No pending account deletion requests.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="data-table" style={{ minWidth: 680 }}>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>Requested</th>
                      <th>Scheduled deletion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accountInsights.deletionRequests.map((request) => (
                      <tr key={request.id}>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => onOpenProfile(request.id)}
                          >
                            {request.username}
                          </button>
                        </td>
                        <td>{roleDisplayName(request.role)}</td>
                        <td>
                          {new Date(request.requestedAt).toLocaleString()}
                        </td>
                        <td>
                          {new Date(request.scheduledAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === 'ip-activity' && isOwner && (
          <section className="owner-ip-activity-section">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>
                  Account IP activity
                </h3>
                <p style={{ margin: '5px 0 0', color: 'var(--text-muted)' }}>
                  Group exact matches across registrations and distinct IPs
                  observed at login or live chat connection. Shared networks are
                  useful review signals, but can represent households,
                  workplaces, or VPNs.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                disabled={accountInsightsLoading}
                onClick={() => void loadAccountInsights()}
              >
                <RefreshCw size={14} /> Refresh
              </button>
            </div>
            {accountInsightsError ? (
              <p role="alert" style={{ margin: 0, color: 'var(--danger)' }}>
                Could not load account IP activity: {accountInsightsError}
              </p>
            ) : accountInsightsLoading && !accountInsights ? (
              <LoadingIndicator
                className="staff-inline-loading"
                ariaLabel="Loading account IP activity"
              />
            ) : !accountInsights?.accounts.length ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No registered accounts found.
              </p>
            ) : (
              <>
                <div className="owner-ip-controls">
                  <label className="owner-ip-search">
                    <Search size={15} aria-hidden="true" />
                    <input
                      value={ipActivityQuery}
                      onChange={(event) =>
                        setIpActivityQuery(event.target.value)
                      }
                      placeholder="Search IPs or accounts"
                      aria-label="Search IPs or accounts"
                    />
                  </label>
                  <div
                    className="owner-ip-view-toggle"
                    aria-label="IP activity view"
                  >
                    <button
                      type="button"
                      className={ipActivityView === 'groups' ? 'is-active' : ''}
                      onClick={() => {
                        setIpActivityView('groups');
                        setIpActivitySort('most-accounts');
                      }}
                    >
                      IP groups
                    </button>
                    <button
                      type="button"
                      className={
                        ipActivityView === 'accounts' ? 'is-active' : ''
                      }
                      onClick={() => {
                        setIpActivityView('accounts');
                        setIpActivitySort('most-registration-matches');
                      }}
                    >
                      Accounts
                    </button>
                  </div>
                  <div className="owner-ip-select-label">
                    <span>Filter</span>
                    <OwnerIpSelect
                      label="Filter IP activity"
                      value={ipActivityFilter}
                      onChange={setIpActivityFilter}
                      options={[
                        { value: 'all', label: 'All activity' },
                        {
                          value: 'shared-registration',
                          label: 'Shared registration IP',
                        },
                        { value: 'shared-access', label: 'Shared access IP' },
                        { value: 'online', label: 'Currently online' },
                      ]}
                    />
                  </div>
                  <div className="owner-ip-select-label">
                    <span>Sort</span>
                    <OwnerIpSelect
                      label="Sort IP activity"
                      value={ipActivitySort}
                      onChange={setIpActivitySort}
                      options={
                        ipActivityView === 'groups'
                          ? [
                              {
                                value: 'most-accounts',
                                label: 'Most matching accounts',
                              },
                              {
                                value: 'most-registration-matches',
                                label: 'Most same-IP registrations',
                              },
                              {
                                value: 'most-accesses',
                                label: 'Most accounts accessed',
                              },
                              { value: 'ip', label: 'IP address' },
                            ]
                          : [
                              {
                                value: 'most-registration-matches',
                                label: 'Most same-IP registrations',
                              },
                              {
                                value: 'most-accesses',
                                label: 'Most unique IPs used',
                              },
                              { value: 'username', label: 'Username' },
                              { value: 'newest', label: 'Newest account' },
                            ]
                      }
                    />
                  </div>
                </div>
                {ipActivityView === 'groups' ? (
                  <div className="table-scroll owner-ip-activity-scroll">
                    <table className="data-table owner-ip-activity-table owner-ip-groups-table">
                      <thead>
                        <tr>
                          <th scope="col">IP address</th>
                          <th scope="col">Total accounts</th>
                          <th scope="col">Registered here</th>
                          <th scope="col">Accessed from here</th>
                          <th scope="col">Online now</th>
                          <th scope="col">Matching accounts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredIpGroups.map((group) => (
                          <tr key={group.ip}>
                            <td>
                              <span className="owner-ip-address">
                                {group.ip}
                              </span>
                            </td>
                            <td>
                              <span className="owner-ip-count">
                                {group.accountCount}
                              </span>
                            </td>
                            <td>
                              <span className="owner-ip-count">
                                {group.registeredAccountCount}
                              </span>
                            </td>
                            <td>
                              <span className="owner-ip-count">
                                {group.accessedAccountCount}
                              </span>
                            </td>
                            <td>
                              <span className="owner-ip-count">
                                {group.onlineAccountCount}
                              </span>
                            </td>
                            <td>
                              <div className="owner-ip-account-list">
                                {group.accounts.map((account) => (
                                  <button
                                    key={account.id}
                                    type="button"
                                    className="owner-ip-account-chip"
                                    onClick={() => onOpenProfile(account.id)}
                                    title={`${account.registered ? 'Registered' : 'Accessed'}${account.online ? ' · Online' : ''}`}
                                  >
                                    {account.username}
                                    {account.registered && (
                                      <span>registered</span>
                                    )}
                                    {account.online && (
                                      <i aria-label="online" />
                                    )}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {!filteredIpGroups.length && (
                          <tr>
                            <td colSpan={6} className="owner-ip-empty">
                              No IP groups match these filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="table-scroll owner-ip-activity-scroll">
                    <table className="data-table owner-ip-activity-table owner-ip-accounts-table">
                      <thead>
                        <tr>
                          <th scope="col">Account</th>
                          <th scope="col">Registered</th>
                          <th scope="col">Registration IP</th>
                          <th scope="col">Same-IP registrations</th>
                          <th scope="col">Latest access</th>
                          <th scope="col">All IPs accessed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredIpAccounts.map((account) => (
                          <tr key={account.id}>
                            <td>
                              <button
                                type="button"
                                className="owner-ip-user-link"
                                onClick={() => onOpenProfile(account.id)}
                              >
                                {account.username}
                              </button>
                            </td>
                            <td>
                              {new Date(account.createdAt).toLocaleDateString()}
                            </td>
                            <td>
                              <div className="owner-ip-address">
                                {account.registrationIp ?? 'Not recorded'}
                              </div>
                              <small className="owner-ip-location">
                                {account.registrationLocation ??
                                  'Location unavailable'}
                              </small>
                            </td>
                            <td>
                              <span className="owner-ip-count">
                                {account.accountsCreatedFromRegistrationIp ||
                                  '—'}
                              </span>
                            </td>
                            <td>
                              <div className="owner-ip-latest">
                                <span className="owner-ip-address">
                                  {account.currentAccessIp ?? 'Not recorded'}
                                </span>
                                <span
                                  className={`owner-ip-presence ${account.online ? 'is-online' : ''}`}
                                >
                                  {account.online ? 'Online' : 'Offline'}
                                </span>
                              </div>
                              <small className="owner-ip-location">
                                {account.currentAccessLocation ??
                                  'Location unavailable'}
                                {account.lastAccessAt
                                  ? ` · ${new Date(account.lastAccessAt).toLocaleString()}`
                                  : ''}
                              </small>
                            </td>
                            <td>
                              <div className="owner-ip-history-list">
                                {account.accessedIps.map((entry) => (
                                  <div
                                    key={entry.ip}
                                    className="owner-ip-history-item"
                                  >
                                    <span className="owner-ip-address">
                                      {entry.ip}
                                    </span>
                                    <small>
                                      {entry.accessCount} access
                                      {entry.accessCount === 1 ? '' : 'es'} ·
                                      first{' '}
                                      {new Date(
                                        entry.firstSeenAt,
                                      ).toLocaleDateString()}{' '}
                                      · last{' '}
                                      {new Date(
                                        entry.lastSeenAt,
                                      ).toLocaleDateString()}
                                    </small>
                                  </div>
                                ))}
                                {!account.accessedIps.length && (
                                  <span className="owner-ip-location">
                                    No access history recorded yet
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {!filteredIpAccounts.length && (
                          <tr>
                            <td colSpan={6} className="owner-ip-empty">
                              No accounts match these filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'rewards' && rewardDraft && (
          <div className="card" style={{ display: 'grid', gap: 16 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <h3
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-display)',
                    fontSize: 16,
                  }}
                >
                  Bounded Reward Tiers Configuration
                </h3>
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: 12,
                    color: 'var(--text-muted)',
                  }}
                >
                  All tiers remain strictly bounded (max 200 GIFs/day, max 1000
                  daily Gold cap).
                </p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void saveRewardConfig()}
              >
                Save Reward Config
              </button>
            </div>

            <div className="grid-3">
              {rewardDraft.tiers.map((t, idx) => (
                <div
                  key={t.tier}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-canvas)',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  <TierBadge tier={t.tier} />
                  <label className="field-label" style={{ fontSize: 11 }}>
                    GIFs / Day
                    <input
                      type="number"
                      className="input"
                      style={{ width: '100%', height: 32, marginTop: 4 }}
                      value={t.gifsPerDay}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 1;
                        setRewardDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                tiers: prev.tiers.map((item, i) =>
                                  i === idx
                                    ? { ...item, gifsPerDay: val }
                                    : item,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                  </label>
                  <label className="field-label" style={{ fontSize: 11 }}>
                    Sticker Slots
                    <input
                      type="number"
                      className="input"
                      style={{ width: '100%', height: 32, marginTop: 4 }}
                      value={t.stickerSlots}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 1;
                        setRewardDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                tiers: prev.tiers.map((item, i) =>
                                  i === idx
                                    ? { ...item, stickerSlots: val }
                                    : item,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                  </label>
                  <label className="field-label" style={{ fontSize: 11 }}>
                    Daily Gold Cap
                    <input
                      type="number"
                      className="input"
                      style={{ width: '100%', height: 32, marginTop: 4 }}
                      value={t.dailyGoldCap}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 10;
                        setRewardDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                tiers: prev.tiers.map((item, i) =>
                                  i === idx
                                    ? { ...item, dailyGoldCap: val }
                                    : item,
                                ),
                              }
                            : prev,
                        );
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'media' && data.mediaPool && (
          <section className="staff-console-edge-table media-pool-table">
            <div className="staff-console-edge-table-summary">
              <div className="media-pool-summary-heading">
                <div>
                  <h3>Cloudflare R2 Media Metadata & 10 GB BGM Pool</h3>
                  <p>
                    Active BGM Pool Allocation:{' '}
                    <strong>
                      {(
                        data.mediaPool.bgmPoolUsedBytes /
                        (1024 * 1024)
                      ).toFixed(2)}{' '}
                      MB
                    </strong>{' '}
                    /{' '}
                    {(
                      data.mediaPool.bgmPoolLimitBytes /
                      (1024 * 1024 * 1024)
                    ).toFixed(1)}{' '}
                    GB
                    <span className="media-pool-actual-usage">
                      Actual R2 usage:{' '}
                      <strong>
                        {mediaBreakdown
                          ? formatStorageBytes(mediaBreakdown.totalBytes)
                          : mediaBreakdownLoading
                            ? 'Scanning…'
                            : 'Unavailable'}
                      </strong>
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary media-pool-breakdown-button"
                  onClick={() => setMediaBreakdownOpen(true)}
                >
                  <Database size={15} aria-hidden="true" />
                  View breakdown
                </button>
              </div>
              {mediaBreakdownError && (
                <p className="media-pool-usage-error" role="status">
                  Actual R2 usage unavailable: {mediaBreakdownError}
                </p>
              )}
            </div>
            <div
              className="staff-console-edge-table-sticky-header"
              aria-hidden="true"
            >
              <div
                ref={mediaPoolHeaderTrackRef}
                className="staff-console-edge-table-header-track media-pool-header-track"
              >
                <span>Owner</span>
                <span>Type</span>
                <span>Object Key (R2)</span>
                <span>Size</span>
              </div>
            </div>
            <div
              className="table-scroll staff-console-edge-table-scroll"
              role="region"
              aria-label="Media pool; scroll horizontally to view all columns"
              tabIndex={0}
              onScroll={(event) =>
                syncEdgeTableHeader(
                  mediaPoolHeaderTrackRef.current,
                  event.currentTarget.scrollLeft,
                )
              }
            >
              <table className="data-table staff-console-edge-table-grid media-pool-grid-table">
                <colgroup>
                  <col className="media-pool-owner-col" />
                  <col className="media-pool-type-col" />
                  <col className="media-pool-key-col" />
                  <col className="media-pool-size-col" />
                </colgroup>
                <thead className="staff-console-semantic-table-head">
                  <tr>
                    <th scope="col">Owner</th>
                    <th scope="col">Type</th>
                    <th scope="col">Object Key (R2)</th>
                    <th scope="col">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {data.mediaPool.items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.ownerUsername}</td>
                      <td>
                        <span
                          className="pill-chip"
                          style={{ height: 22, fontSize: 10 }}
                        >
                          {item.mediaType.toUpperCase()}
                        </span>
                      </td>
                      <td className="media-pool-object-key">
                        {item.objectKey}
                      </td>
                      <td
                        className="media-pool-size"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {(item.sizeBytes / 1024).toFixed(0)} KB
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.mediaPool.nextCursor && (
              <button
                type="button"
                className="btn-secondary"
                style={{ alignSelf: 'center' }}
                onClick={() => void loadMoreMediaPool()}
              >
                Load older media
              </button>
            )}
          </section>
        )}

        {tab === 'settings' && siteDraft && (
          <>
            {isOwner && (
              <form
                onSubmit={saveStaffRoomSecret}
                className="card"
                style={{ display: 'grid', gap: 12, marginBottom: 12 }}
              >
                <h3
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-display)',
                    fontSize: 16,
                  }}
                >
                  Staff-room access
                </h3>
                <p className="staff-room-secret-help">
                  {staffRoomSecretConfigured
                    ? 'A secret is configured. Enter a new value to replace it.'
                    : 'Set an owner-issued secret before enabling maintenance mode. The secret is stored as a one-way hash.'}
                </p>
                <div className="field-group">
                  <label className="field-label" htmlFor="staff-room-secret">
                    {staffRoomSecretConfigured
                      ? 'New staff-room secret'
                      : 'Staff-room secret'}
                  </label>
                  <input
                    id="staff-room-secret"
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                    value={staffRoomSecretDraft}
                    onChange={(event) =>
                      setStaffRoomSecretDraft(event.target.value)
                    }
                    placeholder="At least 8 characters"
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn-primary">
                    {staffRoomSecretConfigured
                      ? 'Replace staff secret'
                      : 'Save staff secret'}
                  </button>
                </div>
              </form>
            )}
            <form
              onSubmit={saveSiteSettings}
              className="card"
              style={{ display: 'grid', gap: 14 }}
            >
              <h3
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-display)',
                  fontSize: 16,
                }}
              >
                Owner Core Site Settings
              </h3>
              <div className="grid-2">
                <div className="field-group">
                  <label className="field-label">Room Name</label>
                  <input
                    className="input"
                    value={siteDraft.roomName}
                    onChange={(e) =>
                      setSiteDraft({ ...siteDraft, roomName: e.target.value })
                    }
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Slow Mode (Seconds)</label>
                  <input
                    type="number"
                    className="input"
                    value={siteDraft.slowModeSeconds}
                    onChange={(e) =>
                      setSiteDraft({
                        ...siteDraft,
                        slowModeSeconds: Number(e.target.value) || 0,
                      })
                    }
                  />
                </div>
              </div>
              <div className="field-group">
                <label className="field-label">Room Topic</label>
                <input
                  className="input"
                  value={siteDraft.roomTopic}
                  onChange={(e) =>
                    setSiteDraft({ ...siteDraft, roomTopic: e.target.value })
                  }
                />
              </div>
              <div className="grid-2">
                {(
                  [
                    [
                      'guestChatEnabled',
                      'Allow Guest Sessions in Public Lounge',
                    ],
                    ['allowYouTubeEmbeds', 'Allow Safe YouTube Embeds'],
                    [
                      'allowExternalMediaUrls',
                      'Allow Validated External GIF / Image URLs',
                    ],
                    ['maintenanceMode', 'Maintenance Mode (Staff Lounge Only)'],
                  ] as Array<[keyof SiteSettingsData, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: 12,
                    }}
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(siteDraft[key])}
                      disabled={
                        key === 'maintenanceMode' &&
                        !staffRoomSecretConfigured &&
                        !siteDraft.maintenanceMode
                      }
                      onChange={(e) =>
                        setSiteDraft({ ...siteDraft, [key]: e.target.checked })
                      }
                    />
                  </label>
                ))}
              </div>
              {isOwner && (
                <section
                  className="staff-application-settings"
                  aria-labelledby="staff-application-settings-title"
                >
                  <div className="staff-application-settings-heading">
                    <div>
                      <h4 id="staff-application-settings-title">
                        Staff Applications
                      </h4>
                      <p>
                        Choose whether registered users can apply and set how
                        many applications to accept for each role.
                      </p>
                    </div>
                    <label className="staff-application-visibility">
                      <span>Visible to users</span>
                      <input
                        type="checkbox"
                        checked={siteDraft.staffApplicationsEnabled}
                        onChange={(event) =>
                          setSiteDraft({
                            ...siteDraft,
                            staffApplicationsEnabled: event.target.checked,
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="grid-2">
                    {(
                      Object.keys(
                        STAFF_APPLICATION_ROLE_LABELS,
                      ) as StaffApplicationRole[]
                    ).map((role) => (
                      <div className="field-group" key={role}>
                        <label
                          className="field-label"
                          htmlFor={`staff-application-vacancy-${role}`}
                        >
                          {STAFF_APPLICATION_ROLE_LABELS[role]} vacancies
                        </label>
                        <input
                          id={`staff-application-vacancy-${role}`}
                          className="input"
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          value={siteDraft.staffApplicationVacancies[role]}
                          onChange={(event) =>
                            setSiteDraft({
                              ...siteDraft,
                              staffApplicationVacancies: {
                                ...siteDraft.staffApplicationVacancies,
                                [role]: Math.max(
                                  0,
                                  Math.min(
                                    100,
                                    Number(event.target.value) || 0,
                                  ),
                                ),
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <div className="staff-application-settings-save">
                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={savingSiteSettings}
                    >
                      {savingSiteSettings
                        ? 'Saving…'
                        : 'Save Staff Application Settings'}
                    </button>
                  </div>
                </section>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingSiteSettings}
                >
                  {savingSiteSettings ? 'Saving…' : 'Save Core Settings'}
                </button>
              </div>
            </form>
          </>
        )}

        {tab === 'applications' && isOwner && (
          <StaffApplicationsInbox
            session={session}
            socket={socket}
            onNotify={onNotify}
            onOpenProfile={onOpenProfile}
            onApplicationsViewed={onApplicationsViewed}
          />
        )}

        {tab === 'security' && matrixDraft && (
          <section className="security-matrix-frame">
            <div className="security-matrix-heading">
              <div className="security-matrix-heading-copy">
                <h3>
                  <ShieldAlert size={16} aria-hidden="true" />
                  Owner Security & Permission Matrix
                </h3>
                <p>Backend-enforced access for API and Socket.IO actions.</p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void savePermissionMatrix()}
              >
                Save Matrix
              </button>
            </div>
            <div className="security-matrix-sticky-header" aria-hidden="true">
              <div className="security-matrix-sticky-permission">
                Permission
              </div>
              <div className="security-matrix-sticky-roles-viewport">
                <div
                  ref={securityMatrixHeaderRolesRef}
                  className="security-matrix-sticky-roles-track"
                >
                  {PERMISSION_MATRIX_ROLES.map((role) => (
                    <span key={role}>{role}</span>
                  ))}
                </div>
              </div>
            </div>
            <div
              className="table-scroll security-matrix-scroll"
              role="region"
              aria-label="Permission matrix; scroll horizontally to view roles"
              tabIndex={0}
              onScroll={(event) =>
                syncSecurityMatrixHeader(event.currentTarget.scrollLeft)
              }
            >
              <table className="data-table security-matrix-table">
                <colgroup>
                  <col className="security-matrix-permission-col" />
                  {PERMISSION_MATRIX_ROLES.map((role) => (
                    <col className="security-matrix-role-col" key={role} />
                  ))}
                </colgroup>
                <thead className="security-matrix-semantic-head">
                  <tr>
                    <th scope="col">Permission</th>
                    {PERMISSION_MATRIX_ROLES.map((role) => (
                      <th scope="col" key={role}>
                        {role}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrixDraft.map((entry) => (
                    <tr key={entry.key}>
                      <td className="security-matrix-permission">
                        <div style={{ fontWeight: 600 }}>{entry.label}</div>
                        <div
                          style={{ fontSize: 11, color: 'var(--text-muted)' }}
                        >
                          <code>{entry.key}</code>
                          {entry.ownerOnly ? ' · Owner-locked' : ''}
                        </div>
                      </td>
                      {PERMISSION_MATRIX_ROLES.map((r) => (
                        <td className="security-matrix-role" key={r}>
                          <input
                            type="checkbox"
                            disabled={Boolean(entry.ownerOnly)}
                            checked={entry.allowedRoles.includes(r)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setMatrixDraft((prev) =>
                                prev
                                  ? prev.map((item) => {
                                      if (item.key !== entry.key) return item;
                                      const nextRoles = checked
                                        ? Array.from(
                                            new Set([...item.allowedRoles, r]),
                                          )
                                        : item.allowedRoles.filter(
                                            (x) => x !== r,
                                          );
                                      return {
                                        ...item,
                                        allowedRoles: nextRoles,
                                      };
                                    })
                                  : prev,
                              );
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'audit' && (
          <section className="staff-console-edge-table audit-log-table">
            <div
              className="staff-console-edge-table-sticky-header"
              aria-hidden="true"
            >
              <div
                ref={auditLogHeaderTrackRef}
                className="staff-console-edge-table-header-track audit-log-header-track"
              >
                <span>Actor</span>
                <span>Action</span>
                <span>Target</span>
                <span>Details</span>
                <span>Time</span>
              </div>
            </div>
            <div
              className="table-scroll staff-console-edge-table-scroll"
              role="region"
              aria-label="Audit log; scroll horizontally to view all columns"
              tabIndex={0}
              onScroll={(event) =>
                syncEdgeTableHeader(
                  auditLogHeaderTrackRef.current,
                  event.currentTarget.scrollLeft,
                )
              }
            >
              <table className="data-table staff-console-edge-table-grid audit-log-grid-table">
                <colgroup>
                  <col className="audit-log-actor-col" />
                  <col className="audit-log-action-col" />
                  <col className="audit-log-target-col" />
                  <col className="audit-log-details-col" />
                  <col className="audit-log-time-col" />
                </colgroup>
                <thead className="staff-console-semantic-table-head">
                  <tr>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Target</th>
                    <th scope="col">Details</th>
                    <th scope="col">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <strong>{ev.actorUsername}</strong>
                          <RoleBadge role={ev.actorRole} />
                        </div>
                      </td>
                      <td className="audit-log-action">{ev.action}</td>
                      <td>
                        {ev.targetUsername ? `${ev.targetUsername}` : '—'}
                      </td>
                      <td className="audit-log-details">
                        {ev.details}
                        {ev.reason ? ` (${ev.reason})` : ''}
                      </td>
                      <td className="audit-log-time">
                        {new Date(ev.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {chatStyleUserId && identityDraft && (
          <ChatDisplayPreferencesSheet
            username={identityDraft.username}
            value={identityDraft.chatDisplay}
            saving={savingIdentityUserId === chatStyleUserId}
            onChange={(chatDisplay) =>
              setIdentityDraft((current) =>
                current ? { ...current, chatDisplay } : current,
              )
            }
            onClose={closeChatStyleEditor}
            onSave={() => saveIdentityEdit(chatStyleUserId)}
          />
        )}
      </div>
    </div>
  );
}
