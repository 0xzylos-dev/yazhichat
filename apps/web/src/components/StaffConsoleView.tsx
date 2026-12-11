import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Ban,
  Check,
  ChevronDown,
  Coins,
  Crown,
  Database,
  Flag,
  Globe2,
  Info,
  Lock,
  MessageSquareWarning,
  Palette,
  Pencil,
  Search,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  VolumeX,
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
  type RewardTier,
  type RewardConfigData,
  type Role,
  type SessionState,
  type SiteSettingsData,
  type UnderageDeviceBlockSummary,
  getChatTextColorStyle,
} from '../types';
import { roleDisplayName, RoleBadge, TierBadge, UserAvatar } from './RoleBadge';
import { ChatDisplayPreferencesSheet } from './ChatDisplayPreferencesSheet';
import { UserRankBadge } from './UserRankBadge';

type StaffTab =
  | 'reports'
  | 'rename'
  | 'chat'
  | 'restrictions'
  | 'users'
  | 'underage'
  | 'deletion-requests'
  | 'ip-activity'
  | 'rewards'
  | 'media'
  | 'settings'
  | 'security'
  | 'audit';

type StaffKickUnit = 'minutes' | 'hours' | 'days';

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

const STAFF_KICK_PRESETS = [
  { minutes: 2, label: '2 min' },
  { minutes: 5, label: '5 min' },
  { minutes: 10, label: '10 min' },
  { minutes: 30, label: '30 min' },
];

const STAFF_KICK_UNITS: Array<{ value: StaffKickUnit; label: string }> = [
  { value: 'minutes', label: 'Min' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];

const REVERTABLE_STAFF_ROLES: ReadonlySet<Role> = new Set([
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);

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

const STAFF_USER_REWARD_TIERS: RewardTier[] = [
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'DIAMOND',
];

const STAFF_USER_ROLE_BADGE_ORDER: Role[] = [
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
  'REGISTERED',
  'GUEST',
];

function getRoleBadgeLegendLabel(role: Role): string {
  switch (role) {
    case 'REGISTERED':
      return 'Verified User';
    case 'RJ':
      return 'RJ (Radio Jacky)';
    case 'DJ':
      return 'DJ (Disc Jockey)';
    case 'YAZHI_SHARKS':
      return 'Yazhi Sharks';
    case 'YAZHI_QUEENS':
      return 'Yazhi Queens';
    default:
      return role.charAt(0) + role.slice(1).toLowerCase();
  }
}

function StaffBadgeLegend({ kind }: { kind: 'role' | 'tier' }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !triggerRef.current?.contains(event.target) &&
        !dialogRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const title = kind === 'role' ? 'Role badge key' : 'Reward tier key';
  const items =
    kind === 'role' ? STAFF_USER_ROLE_BADGE_ORDER : STAFF_USER_REWARD_TIERS;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="staff-badge-legend-trigger"
        aria-label={`Show ${title.toLowerCase()}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={dialogRef}
            className={`staff-badge-legend ${kind === 'role' ? 'staff-badge-legend-roles' : ''}`}
            role="dialog"
            aria-label={title}
          >
            <div className="staff-badge-legend-heading">{title}</div>
            <div className="staff-badge-legend-items">
              {items.map((item) => {
                if (kind === 'role') {
                  const role = item as Role;
                  const label = getRoleBadgeLegendLabel(role);
                  return (
                    <div className="staff-badge-legend-item" key={role}>
                      <UserRankBadge
                        role={role}
                        size={24}
                        className="staff-badge-legend-rank"
                      />
                      <span>{label}</span>
                    </div>
                  );
                }
                const tier = item as RewardTier;
                return (
                  <div className="staff-badge-legend-item" key={tier}>
                    <TierBadge tier={tier} iconOnly />
                    <span>{tier} tier</span>
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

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
        onClick={() => setOpen((current) => !current)}
      >
        <span>{roleDisplayName(value)}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={listboxId}
          className="staff-role-dropdown-options"
          role="listbox"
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
  auditEvents: AuditEventItem[];
  users: Array<PublicUserSummary & { previousNonStaffRole?: Role }>;
  onlineUsers: OnlineUserPresence[];
  recentPublicMessages: PublicMessage[];
  siteSettings: SiteSettingsData;
  rewardConfig: RewardConfigData | null;
  permissionMatrix: PermissionMatrixEntry[] | null;
  mediaPool: {
    items: MediaMetadataItem[];
    bgmPoolUsedBytes: number;
    bgmPoolLimitBytes: number;
  } | null;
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
  }>;
}

export function StaffConsoleView({
  session,
  socket,
  onNotify,
  onOpenProfile,
  onOpenReports,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  onOpenProfile: (userId: string) => void;
  onOpenReports: () => void;
}) {
  const [tab, setTab] = useState<StaffTab>('reports');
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
  const userTableHeadingsRef = useRef<HTMLDivElement>(null);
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
  const [kickOptionsUserId, setKickOptionsUserId] = useState<string | null>(
    null,
  );
  const [kickCustomUserId, setKickCustomUserId] = useState<string | null>(null);
  const [kickCustomAmount, setKickCustomAmount] = useState('');
  const [kickCustomUnit, setKickCustomUnit] =
    useState<StaffKickUnit>('minutes');
  const [data, setData] = useState<ModerationOverview | null>(null);
  const [siteDraft, setSiteDraft] = useState<SiteSettingsData | null>(null);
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
  const [accountInsightsError, setAccountInsightsError] = useState<string | null>(
    null,
  );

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
  const canEditIdentity = isOwner || session.user.role === 'ADMIN';
  const canEditIdentityTarget = (user: PublicUserSummary) =>
    isOwner ||
    (session.user.role === 'ADMIN' &&
      user.role !== 'OWNER' &&
      (user.role !== 'ADMIN' || user.id === session.user.id));
  const canBan = session.permissions.includes('moderation:ban');
  const canManageMods = session.permissions.includes('staff:manage_moderators');
  const canConfigRewards = session.permissions.includes('rewards:configure');
  const canSiteSettings = session.permissions.includes('site:settings');
  const canSecurity = session.permissions.includes('site:security');
  const canMediaPool = session.permissions.includes('media:manage_pool');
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
        body: { minutes, reason: `Moderator ${minutes}m lounge cooldown` },
      });
      onNotify(`User muted for ${minutes}m`);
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

  async function handleRestrict(userId: string) {
    try {
      await apiRequest(`/api/moderation/users/${userId}/restrict`, {
        method: 'POST',
        token: session.token,
        body: { hours: 24, reason: 'Temporary 24h media & PM restriction' },
      });
      onNotify('24h restriction applied');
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
      setKickOptionsUserId(null);
      setKickCustomUserId(null);
      setKickCustomAmount('');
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
    if (!siteDraft) return;
    try {
      await apiRequest('/api/moderation/config/site', {
        method: 'PUT',
        token: session.token,
        body: siteDraft,
      });
      onNotify('Core site settings saved');
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to save settings',
        'error',
      );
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
      <div className="page-scroll">
        <div className="page-container">
          <div className="card">
            Loading {session.user.role} control panel...
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{
    id: StaffTab;
    label: string;
    icon: React.ReactNode;
    show: boolean;
  }> = [
    {
      id: 'reports',
      label: `Reports (${data.reports.filter((r) => r.status === 'open').length})`,
      icon: <Flag size={14} />,
      show: true,
    },
    {
      id: 'chat',
      label: 'Chat Moderation',
      icon: <MessageSquareWarning size={14} />,
      show: true,
    },
    {
      id: 'restrictions',
      label: 'Mutes & Restrictions',
      icon: <VolumeX size={14} />,
      show: true,
    },
    {
      id: 'users',
      label: canManageMods ? 'Users & Staff' : 'Active Users',
      icon: <Users size={14} />,
      show: true,
    },
    {
      id: 'rename',
      label: 'Rename',
      icon: <Pencil size={14} />,
      show: canEditIdentity,
    },
    {
      id: 'underage',
      label: `Underage Blocks (${underageBlocks.length})`,
      icon: <ShieldAlert size={14} />,
      show: isOwner,
    },
    {
      id: 'deletion-requests',
      label: `Delete Requests (${accountInsights?.deletionRequests.length ?? '…'})`,
      icon: <Trash2 size={14} />,
      show: isOwner,
    },
    {
      id: 'ip-activity',
      label: 'IP Activity',
      icon: <Globe2 size={14} />,
      show: isOwner,
    },
    {
      id: 'rewards',
      label: 'Rewards Config',
      icon: <Coins size={14} />,
      show: canConfigRewards,
    },
    {
      id: 'media',
      label: 'Media / BGM Pool',
      icon: <Database size={14} />,
      show: canMediaPool,
    },
    {
      id: 'settings',
      label: 'Site Settings',
      icon: <Settings size={14} />,
      show: canSiteSettings,
    },
    {
      id: 'security',
      label: 'Security & Matrix',
      icon: <Crown size={14} />,
      show: canSecurity,
    },
    {
      id: 'audit',
      label: 'Audit Log',
      icon: <Activity size={14} />,
      show: true,
    },
  ];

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

  const getStaffKickDurationMinutes = (): number | null => {
    const amount = Number(kickCustomAmount);
    if (!Number.isInteger(amount) || amount < 1) return null;
    const multiplier =
      kickCustomUnit === 'days' ? 1_440 : kickCustomUnit === 'hours' ? 60 : 1;
    const minutes = amount * multiplier;
    return minutes <= 525_600 ? minutes : null;
  };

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
    const kickDuration = getStaffKickDurationMinutes();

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
            {canMute && (
              <button
                type="button"
                className="btn-secondary staff-user-kick-control"
                disabled={isBanned}
                title={hasMute ? 'Restore the temporary mute' : undefined}
                onClick={() =>
                  void (hasMute
                    ? handleRestoreAction(user.id, 'mute')
                    : handleMute(user.id, 30))
                }
              >
                {hasMute ? 'Unmute' : 'Mute 30m'}
              </button>
            )}
            {canRestrict && (
              <button
                type="button"
                className="btn-secondary"
                disabled={isBanned}
                title={
                  hasRestriction
                    ? 'Restore the temporary restriction'
                    : undefined
                }
                onClick={() =>
                  void (hasRestriction
                    ? handleRestoreAction(user.id, 'restrict')
                    : handleRestrict(user.id))
                }
              >
                {hasRestriction ? 'Restore restriction' : 'Restrict'}
              </button>
            )}
            {canKick && (
              <button
                type="button"
                className="btn-secondary"
                disabled={isBanned}
                aria-expanded={kickOptionsUserId === user.id}
                onClick={() => {
                  if (hasKick) {
                    void handleRestoreAction(user.id, 'kick');
                    return;
                  }
                  setKickCustomUserId(null);
                  setKickCustomAmount('');
                  setKickOptionsUserId((current) =>
                    current === user.id ? null : user.id,
                  );
                }}
              >
                {hasKick ? 'Restore kick' : 'Kick'}
              </button>
            )}
            {canBanUser && (
              <button
                type="button"
                className={`staff-user-ban-control ${isBanned ? 'btn-secondary is-unban' : 'btn-danger'}`}
                onClick={() =>
                  void (isBanned
                    ? handleRestoreAction(user.id, 'ban')
                    : handleBan(user.id))
                }
              >
                {isBanned ? (
                  <>
                    <UserCheck size={12} /> Unban
                  </>
                ) : (
                  <>
                    <Ban size={12} /> Ban
                  </>
                )}
              </button>
            )}
          </div>
        </div>
        {!isBanned && canKick && !hasKick && kickOptionsUserId === user.id && (
          <div className="staff-user-kick-config">
            <div
              className="staff-user-kick-options"
              role="group"
              aria-label={`Kick duration for ${user.username}`}
            >
              {STAFF_KICK_PRESETS.map(({ minutes, label }) => (
                <button
                  key={minutes}
                  type="button"
                  className="reports-duration-option"
                  onClick={() => void handleKick(user.id, minutes)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className={`reports-duration-option ${kickCustomUserId === user.id ? 'selected' : ''}`}
                aria-pressed={kickCustomUserId === user.id}
                onClick={() =>
                  setKickCustomUserId((current) =>
                    current === user.id ? null : user.id,
                  )
                }
              >
                Custom
              </button>
            </div>
            {kickCustomUserId === user.id && (
              <div className="staff-user-kick-custom">
                <input
                  type="number"
                  className="input"
                  aria-label="Custom kick duration"
                  placeholder="Duration"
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
                  onChange={(event) => setKickCustomAmount(event.target.value)}
                />
                <div
                  className="reports-kick-units"
                  role="group"
                  aria-label="Custom kick duration unit"
                >
                  {STAFF_KICK_UNITS.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      className={`reports-duration-option ${kickCustomUnit === value ? 'selected' : ''}`}
                      aria-pressed={kickCustomUnit === value}
                      onClick={() => setKickCustomUnit(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn-secondary staff-user-kick-apply"
                  disabled={kickDuration === null}
                  onClick={() => {
                    if (kickDuration !== null) {
                      void handleKick(user.id, kickDuration);
                    }
                  }}
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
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
              <strong>
                {data.reports.filter((r) => r.status === 'open').length}
              </strong>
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

        <nav className="staff-console-tabs" aria-label="Staff console sections">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                className={`staff-console-tab ${tab === t.id ? 'active' : ''}`}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => setTab(t.id)}
              >
                <span className="staff-console-tab-icon">{t.icon}</span>
                <span className="staff-console-tab-copy">
                  <span className="staff-console-tab-label">{t.label}</span>
                </span>
              </button>
            ))}
        </nav>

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
                        />
                        <div className="staff-identity-user-copy">
                          {isEditing ? (
                            <input
                              className="staff-identity-username-input"
                              type="text"
                              minLength={3}
                              maxLength={20}
                              value={draft.username}
                              style={getChatTextColorStyle(
                                draft.chatDisplay.usernameColor,
                              )}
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
                              style={getChatTextColorStyle(
                                draft.chatDisplay.usernameColor,
                              )}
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
                            setKickOptionsUserId(null);
                            setKickCustomUserId(null);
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
                              setKickOptionsUserId(null);
                              setKickCustomUserId(null);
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
                        {data
                          ? 'No users match these filters.'
                          : 'Loading users…'}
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
                                    setKickOptionsUserId(null);
                                    setKickCustomUserId(null);
                                    setKickCustomAmount('');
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
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Loading deletion requests…
              </p>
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
                        <td>{new Date(request.requestedAt).toLocaleString()}</td>
                        <td>{new Date(request.scheduledAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === 'ip-activity' && isOwner && (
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
                  Account IP activity
                </h3>
                <p style={{ margin: '5px 0 0', color: 'var(--text-muted)' }}>
                  Registration and latest access IPs. Locations come from
                  trusted hosting proxy metadata when available. Shared IPs can
                  represent households, workplaces, or VPNs.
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
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Loading account IP activity…
              </p>
            ) : !accountInsights?.accounts.length ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                No registered accounts found.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="data-table" style={{ minWidth: 1180 }}>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Registered</th>
                      <th>Registration IP / location</th>
                      <th>Accounts created on IP</th>
                      <th>Current / last access</th>
                      <th>Accounts online on IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accountInsights.accounts.map((account) => (
                      <tr key={account.id}>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => onOpenProfile(account.id)}
                          >
                            {account.username}
                          </button>
                        </td>
                        <td>{new Date(account.createdAt).toLocaleDateString()}</td>
                        <td>
                          <div>{account.registrationIp ?? 'Not recorded'}</div>
                          <small>{account.registrationLocation ?? 'Location unavailable'}</small>
                        </td>
                        <td>{account.accountsCreatedFromRegistrationIp || '—'}</td>
                        <td>
                          <div>
                            {account.currentAccessIp ?? 'Not recorded'}{' '}
                            {account.online ? '(online)' : '(offline)'}
                          </div>
                          <small>
                            {account.currentAccessLocation ?? 'Location unavailable'}
                            {account.lastAccessAt
                              ? ` · ${new Date(account.lastAccessAt).toLocaleString()}`
                              : ''}
                          </small>
                        </td>
                        <td>{account.accountsOnlineOnCurrentIp || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
              <h3>Cloudflare R2 Media Metadata & 10 GB BGM Pool</h3>
              <p>
                Active BGM Pool Allocation:{' '}
                <strong>
                  {(data.mediaPool.bgmPoolUsedBytes / (1024 * 1024)).toFixed(2)}{' '}
                  MB
                </strong>{' '}
                /{' '}
                {(
                  data.mediaPool.bgmPoolLimitBytes /
                  (1024 * 1024 * 1024)
                ).toFixed(1)}{' '}
                GB
              </p>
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
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn-primary">
                  Save Core Settings
                </button>
              </div>
            </form>
          </>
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
