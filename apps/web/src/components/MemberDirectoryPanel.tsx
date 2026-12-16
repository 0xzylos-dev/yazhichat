import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Check,
  Heart,
  MessageCircle,
  Search,
  Shield,
  ShieldAlert,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  AUTHORITY_LEVEL,
  CHAT_TEXT_FONT_FAMILIES,
  DEFAULT_CHAT_DISPLAY_PREFERENCES,
  getChatTextAppearanceStyle,
  getChatTextColorStyle,
  type FriendDirectoryResponse,
  type OnlineUserPresence,
  type PublicUserSummary,
  type Role,
  type SessionState,
} from '../types';
import { roleDisplayName, UserAvatar } from './RoleBadge';
import {
  getDefaultModerationDuration,
  getModerationDurationMinutes,
  ModerationActionControls,
  type ModerationAction,
  type ModerationDurationState,
} from './ModerationActionControls';
import { StaffBadgeLegend, UserRankBadge } from './UserRankBadge';

type DirectoryTab = 'online' | 'friends' | 'staff' | 'search';
type MemberModerationAction = Exclude<ModerationAction, 'warn'>;

export interface MemberDirectoryUser {
  id: string;
  username: string;
  role: Role;
  rewardTier: PublicUserSummary['rewardTier'];
  avatarUrl: string;
  avatarCrop?: PublicUserSummary['avatarCrop'];
  tagline: string;
  status: PublicUserSummary['status'];
  chatDisplay?: PublicUserSummary['chatDisplay'];
  rankingPoints: number;
  ageRange?: PublicUserSummary['ageRange'];
  gender?: PublicUserSummary['gender'];
  isGuest: boolean;
  isOnline: boolean;
}

interface MemberDirectoryPanelProps {
  session: SessionState;
  users: PublicUserSummary[];
  onlineUsers: OnlineUserPresence[];
  onClose: () => void;
  onSelectUser: (user: MemberDirectoryUser) => void;
  onOpenMember?: (user: MemberDirectoryUser) => void;
  onOpenPm: (userId: string) => void;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
  title?: string;
  hideGuests?: boolean;
}

const STAFF_ROLES = new Set<Role>([
  'OWNER',
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);
const TABS: Array<{
  id: DirectoryTab;
  label: string;
  Icon: typeof Users;
}> = [
  { id: 'online', label: 'Online users', Icon: Users },
  { id: 'friends', label: 'Friends', Icon: Heart },
  { id: 'staff', label: 'Staff', Icon: Shield },
  { id: 'search', label: 'User search', Icon: Search },
];

type MemberRankAndName = Pick<MemberDirectoryUser, 'role' | 'username'>;

function compareMembersByRankThenUsername(
  a: MemberRankAndName,
  b: MemberRankAndName,
) {
  return (
    AUTHORITY_LEVEL[b.role] - AUTHORITY_LEVEL[a.role] ||
    a.username.localeCompare(b.username, undefined, { sensitivity: 'base' })
  );
}

function sortMembersByRankThenUsername<T extends MemberRankAndName>(
  members: readonly T[],
) {
  return [...members].sort(compareMembersByRankThenUsername);
}

export const MEMBER_DIRECTORY_AGE_RANGES = [
  '18-24',
  '25-34',
  '35-44',
  '45-49',
  '50+',
];
export const MEMBER_DIRECTORY_GENDERS: Array<[string, string]> = [
  ['WOMAN', 'Woman'],
  ['MAN', 'Man'],
  ['NON_BINARY', 'Non-binary'],
  ['SELF_DESCRIBED', 'Self-described'],
  ['PREFER_NOT_TO_SAY', 'Prefer not to say'],
];
export const MEMBER_DIRECTORY_ROLES: Role[] = [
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

function toMember(
  user: PublicUserSummary,
  isOnline: boolean,
): MemberDirectoryUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    rewardTier: user.rewardTier,
    avatarUrl: user.avatarUrl,
    avatarCrop: user.avatarCrop,
    tagline: user.tagline,
    status: user.status,
    chatDisplay: user.chatDisplay,
    rankingPoints: user.rankingPoints,
    ageRange: user.ageRange,
    gender: user.gender,
    isGuest: user.role === 'GUEST',
    isOnline,
  };
}

export function genderLabel(gender?: MemberDirectoryUser['gender']): string {
  return (
    MEMBER_DIRECTORY_GENDERS.find(([value]) => value === gender)?.[1] ??
    (gender === 'SELF_DESCRIBED' ? 'Self-described' : '')
  );
}

interface MemberDirectoryFilterOption {
  value: string;
  label: string;
}

export function MemberDirectoryFilter({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: MemberDirectoryFilterOption[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectedOption = options.find((option) => option.value === value);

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
      className={`member-directory-filter ${open ? 'open' : ''}`}
      ref={rootRef}
    >
      <button
        type="button"
        id={id}
        ref={triggerRef}
        className="member-directory-filter-trigger"
        aria-label={`${label}: ${selectedOption?.label ?? value}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      >
        <span className="member-directory-filter-copy">
          <small>{label}</small>
          <strong>{selectedOption?.label ?? value}</strong>
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          className="member-directory-filter-options"
          role="listbox"
          aria-label={`${label} options`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false);
              triggerRef.current?.focus();
            }
          }}
        >
          {options.map((option) => (
            <button
              type="button"
              role="option"
              key={option.value}
              className={
                option.value === value
                  ? 'member-directory-filter-option selected'
                  : 'member-directory-filter-option'
              }
              aria-selected={option.value === value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MemberDirectoryPanel({
  session,
  users,
  onlineUsers,
  onClose,
  onSelectUser,
  onOpenMember,
  onOpenPm,
  onNotify,
  title = 'Members',
  hideGuests = false,
}: MemberDirectoryPanelProps) {
  const [activeTab, setActiveTab] = useState<DirectoryTab>('online');
  const [friendData, setFriendData] = useState<FriendDirectoryResponse>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
  });
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsError, setFriendsError] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searchUsers, setSearchUsers] = useState<PublicUserSummary[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [ageFilter, setAgeFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [tierFilter, setTierFilter] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [staffActionUserId, setStaffActionUserId] = useState<string | null>(
    null,
  );
  const [staffActionMenuPlacement, setStaffActionMenuPlacement] = useState<
    'above' | 'below'
  >('below');
  const [staffActionSelection, setStaffActionSelection] = useState<
    MemberModerationAction | ''
  >('');
  const [staffActionDuration, setStaffActionDuration] =
    useState<ModerationDurationState>(() =>
      getDefaultModerationDuration('mute'),
    );
  const staffActionContainerRef = useRef<HTMLDivElement>(null);
  const staffActionTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const normalizedQuery = query.trim();
    if (activeTab !== 'search' || normalizedQuery.length < 2) {
      setSearchUsers([]);
      setSearchLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      void apiRequest<{ users: PublicUserSummary[] }>(
        `/api/users?q=${encodeURIComponent(normalizedQuery)}&limit=100`,
        { token: session.token },
      )
        .then((response) => {
          if (active) setSearchUsers(response.users);
        })
        .catch(() => {
          if (active) setSearchUsers([]);
        })
        .finally(() => {
          if (active) setSearchLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activeTab, query, session.token]);

  const onlineIds = useMemo(
    () => new Set(onlineUsers.map((presence) => presence.userId)),
    [onlineUsers],
  );
  const membersById = useMemo(
    () => new Map(users.map((user) => [user.id, user])),
    [users],
  );
  const onlineMembers = useMemo(
    () =>
      onlineUsers
        .filter((presence) => !(hideGuests && presence.isGuest))
        .map((presence) => {
          const fullProfile = membersById.get(presence.userId);
          if (fullProfile) {
            return {
              ...toMember(fullProfile, true),
              chatDisplay: presence.chatDisplay ?? fullProfile.chatDisplay,
            };
          }
          return {
            id: presence.userId,
            username: presence.username,
            role: presence.role,
            gender: presence.gender,
            rewardTier: presence.rewardTier,
            avatarUrl: presence.avatarUrl,
            avatarCrop: presence.avatarCrop,
            tagline: presence.tagline,
            status: presence.status,
            chatDisplay: presence.chatDisplay,
            rankingPoints: 0,
            isGuest: presence.isGuest,
            isOnline: true,
          };
        }),
    [hideGuests, membersById, onlineUsers],
  );
  const sortedOnlineMembers = useMemo(
    () => sortMembersByRankThenUsername(onlineMembers),
    [onlineMembers],
  );
  const filteredUsers = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const sourceUsers = normalizedQuery.length >= 2 ? searchUsers : users;
    return sourceUsers
      .filter((user) => user.id !== session.user.id && user.status !== 'banned')
      .filter((user) => {
        if (
          normalizedQuery &&
          !user.username.toLowerCase().includes(normalizedQuery)
        ) {
          return false;
        }
        if (ageFilter && user.ageRange !== ageFilter) return false;
        if (genderFilter && user.gender !== genderFilter) return false;
        if (roleFilter && user.role !== roleFilter) return false;
        if (tierFilter && user.rewardTier !== tierFilter) return false;
        if (onlineOnly && !onlineIds.has(user.id)) return false;
        return true;
      })
      .map((user) => toMember(user, onlineIds.has(user.id)));
  }, [
    ageFilter,
    genderFilter,
    onlineIds,
    onlineOnly,
    query,
    roleFilter,
    searchUsers,
    session.user.id,
    tierFilter,
    users,
  ]);
  const staffMembers = useMemo(
    () =>
      users
        .filter(
          (user) => STAFF_ROLES.has(user.role) && user.status !== 'banned',
        )
        .map((user) => toMember(user, onlineIds.has(user.id)))
        .sort(compareMembersByRankThenUsername),
    [onlineIds, users],
  );

  async function loadFriends() {
    if (session.isGuest) return;
    setFriendsLoading(true);
    setFriendsError('');
    try {
      const response = await apiRequest<FriendDirectoryResponse>(
        '/api/users/friends',
        { token: session.token },
      );
      setFriendData(response);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not load friends';
      setFriendsError(message);
      onNotify(message, 'error');
    } finally {
      setFriendsLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === 'friends' || activeTab === 'search') void loadFriends();
    // Load relationship data for tabs that show friend actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, session.token]);

  useEffect(() => {
    if (!staffActionUserId) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !staffActionContainerRef.current?.contains(event.target)
      ) {
        setStaffActionUserId(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setStaffActionUserId(null);
        staffActionTriggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [staffActionUserId]);

  async function runFriendAction(
    userId: string,
    action: 'accept' | 'remove-request' | 'remove-friend',
  ) {
    const path =
      action === 'accept'
        ? `/api/users/friends/requests/${encodeURIComponent(userId)}/accept`
        : action === 'remove-friend'
          ? `/api/users/friends/${encodeURIComponent(userId)}`
          : `/api/users/friends/requests/${encodeURIComponent(userId)}`;
    setBusyUserId(userId);
    try {
      await apiRequest(path, {
        method:
          action === 'remove-friend' || action === 'remove-request'
            ? 'DELETE'
            : 'POST',
        token: session.token,
      });
      await loadFriends();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Friend action failed',
        'error',
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function runStaffAction(
    member: MemberDirectoryUser,
    action: 'mute' | 'restore' | 'restrict' | 'kick' | 'ban',
    durationMinutes?: number,
  ) {
    const canActOnTarget =
      !session.isGuest &&
      !member.isGuest &&
      member.id !== session.user.id &&
      AUTHORITY_LEVEL[session.user.role] > AUTHORITY_LEVEL[member.role];
    const permissionByAction = {
      mute: 'moderation:mute',
      restore:
        member.status === 'restricted'
          ? 'moderation:restrict'
          : 'moderation:mute',
      restrict: 'moderation:restrict',
      kick: 'moderation:kick',
      ban: 'moderation:ban',
    } as const;
    if (
      !canActOnTarget ||
      !session.permissions.includes(permissionByAction[action])
    ) {
      onNotify('You do not have permission to take that action', 'error');
      setStaffActionUserId(null);
      return;
    }

    if (
      action === 'ban' &&
      !window.confirm(`Ban ${member.username}'s account?`)
    ) {
      return;
    }

    const path = `/api/moderation/users/${encodeURIComponent(member.id)}`;
    let endpoint: string;
    let body: Record<string, number | string> | undefined;
    let successMessage: string;
    switch (action) {
      case 'mute':
        if (!durationMinutes) {
          onNotify('Choose a valid mute duration', 'error');
          return;
        }
        endpoint = `${path}/mute`;
        body = {
          minutes: durationMinutes,
          reason: `Temporary ${durationMinutes}-minute lounge cooldown`,
        };
        successMessage = `User muted for ${durationMinutes} minutes`;
        break;
      case 'restore':
        endpoint = `${path}/un${member.status === 'restricted' ? 'restrict' : 'mute'}`;
        successMessage = 'User restored to active status';
        break;
      case 'restrict':
        if (!durationMinutes || durationMinutes % 60 !== 0) {
          onNotify('Choose a valid restriction duration', 'error');
          return;
        }
        endpoint = `${path}/restrict`;
        body = {
          hours: durationMinutes / 60,
          reason: `Temporary ${durationMinutes / 60}-hour media & PM restriction`,
        };
        successMessage = `Restriction applied for ${durationMinutes / 60} hours`;
        break;
      case 'kick':
        if (!durationMinutes) {
          onNotify('Choose a valid kick duration', 'error');
          return;
        }
        endpoint = `${path}/kick`;
        body = {
          durationMinutes,
          reason: 'Temporary kick from the online member list',
        };
        successMessage = `User kicked for ${durationMinutes} minutes`;
        break;
      case 'ban':
        endpoint = `${path}/ban`;
        body = { reason: 'Suspended by staff review' };
        successMessage = 'User account suspended';
        break;
    }

    setBusyUserId(member.id);
    try {
      await apiRequest(endpoint, {
        method: 'POST',
        token: session.token,
        ...(body ? { body } : {}),
      });
      onNotify(successMessage);
      setStaffActionUserId(null);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Staff action failed',
        'error',
      );
    } finally {
      setBusyUserId(null);
    }
  }

  function renderMemberModerationControl(member: MemberDirectoryUser) {
    const canActOnTarget =
      !session.isGuest &&
      !member.isGuest &&
      member.id !== session.user.id &&
      AUTHORITY_LEVEL[session.user.role] > AUTHORITY_LEVEL[member.role];
    const canMute =
      canActOnTarget && session.permissions.includes('moderation:mute');
    const canRestrict =
      canActOnTarget && session.permissions.includes('moderation:restrict');
    const canKick =
      canActOnTarget && session.permissions.includes('moderation:kick');
    const canBan =
      canActOnTarget && session.permissions.includes('moderation:ban');
    const actionOptions: Array<{
      value: MemberModerationAction;
      label: string;
    }> = [];
    if (member.status === 'active' && canMute) {
      actionOptions.push({ value: 'mute', label: 'Mute' });
    }
    if (member.status === 'active' && canRestrict) {
      actionOptions.push({ value: 'restrict', label: 'Restrict' });
    }
    if (member.status === 'active' && canKick) {
      actionOptions.push({ value: 'kick', label: 'Kick' });
    }
    if (member.status === 'active' && canBan) {
      actionOptions.push({ value: 'ban', label: 'Ban account' });
    }
    const canRestore =
      (member.status === 'muted' && canMute) ||
      (member.status === 'restricted' && canRestrict);
    if (!canRestore && actionOptions.length === 0) return null;

    const isMenuOpen = staffActionUserId === member.id;
    return (
      <div
        className="member-directory-staff-actions"
        ref={isMenuOpen ? staffActionContainerRef : null}
      >
        <button
          type="button"
          className="member-directory-action"
          ref={isMenuOpen ? staffActionTriggerRef : null}
          onClick={(event) => {
            if (isMenuOpen) {
              setStaffActionUserId(null);
              setStaffActionSelection('');
              return;
            }
            const triggerBounds = event.currentTarget.getBoundingClientRect();
            setStaffActionMenuPlacement(
              window.innerHeight - triggerBounds.bottom < 300
                ? 'above'
                : 'below',
            );
            setStaffActionSelection('');
            setStaffActionDuration(getDefaultModerationDuration('mute'));
            setStaffActionUserId(member.id);
          }}
          aria-label={`Moderation actions for ${member.username}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          title={`Moderation actions for ${member.username}`}
        >
          <ShieldAlert size={16} />
        </button>
        {isMenuOpen && (
          <div
            className="member-directory-staff-menu"
            data-placement={staffActionMenuPlacement}
            role="group"
            aria-label={`Moderation actions for ${member.username}`}
          >
            {canRestore && (
              <button
                type="button"
                onClick={() => void runStaffAction(member, 'restore')}
                disabled={busyUserId === member.id}
              >
                Restore account
              </button>
            )}
            {actionOptions.length > 0 && (
              <ModerationActionControls
                id={`member-moderation-${member.id}`}
                actions={actionOptions}
                action={staffActionSelection}
                duration={staffActionDuration}
                disabled={busyUserId === member.id}
                onActionChange={(action) => {
                  setStaffActionSelection(action);
                  setStaffActionDuration(getDefaultModerationDuration(action));
                }}
                onDurationChange={(updates) =>
                  setStaffActionDuration((current) => ({
                    ...current,
                    ...updates,
                  }))
                }
              />
            )}
            {staffActionSelection && (
              <button
                type="button"
                className={`member-directory-moderation-apply ${
                  staffActionSelection === 'ban' ? 'danger' : undefined
                }`}
                onClick={() =>
                  void runStaffAction(
                    member,
                    staffActionSelection,
                    getModerationDurationMinutes(
                      staffActionSelection,
                      staffActionDuration,
                    ) ?? undefined,
                  )
                }
                disabled={
                  busyUserId === member.id ||
                  (staffActionSelection !== 'ban' &&
                    getModerationDurationMinutes(
                      staffActionSelection,
                      staffActionDuration,
                    ) === null)
                }
              >
                Apply {staffActionSelection}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderOnlineMember(member: MemberDirectoryUser) {
    const isMenuOpen = staffActionUserId === member.id;

    return (
      <div
        className={`member-directory-row member-directory-online-row ${isMenuOpen ? 'is-actions-open' : ''}`}
        key={member.id}
      >
        <button
          type="button"
          className="member-directory-main member-directory-online-main"
          aria-label={member.username}
          onClick={() =>
            onOpenMember ? onOpenMember(member) : onSelectUser(member)
          }
          title={member.username}
        >
          <UserAvatar
            src={member.avatarUrl}
            name={member.username}
            size={36}
            role={member.role}
            gender={member.gender}
            crop={member.avatarCrop}
          />
          <span className="member-directory-meta">
            <strong
              style={{
                ...getChatTextColorStyle(
                  member.chatDisplay?.usernameColor ??
                    DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
                  member.chatDisplay?.usernameGradientScale ??
                    DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientScale,
                  member.chatDisplay?.usernameGradientColorSpacing ??
                    DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientColorSpacing,
                ),
                ...getChatTextAppearanceStyle(
                  member.chatDisplay?.usernameAppearance ??
                    DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameAppearance,
                ),
                fontFamily:
                  CHAT_TEXT_FONT_FAMILIES[
                    member.chatDisplay?.usernameFont ??
                      DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameFont
                  ],
                width: 'max-content',
                maxWidth: '100%',
              }}
            >
              {member.username}
            </strong>
            {member.tagline && <small>{member.tagline}</small>}
          </span>
        </button>
        {renderMemberModerationControl(member)}
        <UserRankBadge
          role={member.role}
          className="member-directory-lottie-badge"
        />
      </div>
    );
  }

  function renderMember(
    member: MemberDirectoryUser,
    friendActions?: Array<{
      label: string;
      icon: 'accept' | 'remove' | 'decline';
      action: 'accept' | 'remove-request' | 'remove-friend';
    }>,
  ) {
    return (
      <div className="member-directory-row" key={member.id}>
        <button
          type="button"
          className="member-directory-main"
          aria-label={member.username}
          onClick={() =>
            onOpenMember ? onOpenMember(member) : onSelectUser(member)
          }
          title={member.username}
        >
          <UserAvatar
            src={member.avatarUrl}
            name={member.username}
            size={32}
            role={member.role}
            gender={member.gender}
            crop={member.avatarCrop}
          />
          <span className="member-directory-meta">
            <strong>{member.username}</strong>
          </span>
        </button>
        <div className="member-directory-actions">
          {!member.isGuest &&
            member.id !== session.user.id &&
            session.permissions.includes('pm:access') && (
              <button
                type="button"
                className="member-directory-action"
                onClick={() => onOpenPm(member.id)}
                title={`Message ${member.username}`}
                aria-label={`Message ${member.username}`}
              >
                <MessageCircle size={14} />
              </button>
            )}
          {friendActions?.map((friendAction) =>
            !session.isGuest ? (
              <button
                type="button"
                key={friendAction.action}
                className={`member-directory-action ${friendAction.icon === 'remove' || friendAction.icon === 'decline' ? 'danger' : ''}`}
                onClick={() =>
                  void runFriendAction(member.id, friendAction.action)
                }
                disabled={busyUserId === member.id}
                title={friendAction.label}
                aria-label={friendAction.label}
              >
                {friendAction.icon === 'accept' ? (
                  <Check size={14} />
                ) : friendAction.icon === 'remove' ? (
                  <UserMinus size={14} />
                ) : friendAction.icon === 'decline' ? (
                  <X size={14} />
                ) : null}
              </button>
            ) : null,
          )}
          {renderMemberModerationControl(member)}
        </div>
        <UserRankBadge
          role={member.role}
          className="member-directory-lottie-badge"
        />
      </div>
    );
  }

  const incomingIds = new Set(
    friendData.incomingRequests.map((user) => user.id),
  );
  const outgoingIds = new Set(
    friendData.outgoingRequests.map((user) => user.id),
  );

  return (
    <section className="member-directory" aria-label="Member directory">
      <header className="member-directory-header">
        <h3>
          {activeTab === 'online'
            ? `Online (${onlineMembers.length})`
            : activeTab === 'friends'
              ? 'Friends'
              : activeTab === 'staff'
                ? 'Staff'
                : 'User search'}
        </h3>
        <div className="member-directory-header-actions">
          {activeTab === 'online' && !onOpenMember && (
            <span className="member-directory-hint">
              {title === 'Members' ? 'Tap to select' : title}
            </span>
          )}
          <StaffBadgeLegend kind="role" />
          <button
            type="button"
            className="mini-action-btn mobile-only-btn"
            onClick={onClose}
            aria-label="Close member list"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <nav
        className="member-directory-tabs"
        role="tablist"
        aria-label="Member views"
      >
        {TABS.map(({ id, label, Icon }) => (
          <button
            type="button"
            role="tab"
            key={id}
            className={`member-directory-tab ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
            aria-label={label}
            aria-selected={activeTab === id}
            title={label}
          >
            <Icon size={17} />
          </button>
        ))}
      </nav>

      <div className="member-directory-content">
        {activeTab === 'online' && (
          <div className="member-directory-list">
            {sortedOnlineMembers.length ? (
              sortedOnlineMembers.map(renderOnlineMember)
            ) : (
              <p className="member-directory-empty">No users online.</p>
            )}
          </div>
        )}

        {activeTab === 'friends' && (
          <div className="member-directory-list">
            {session.isGuest ? (
              <p className="member-directory-empty">
                Sign in to manage friends.
              </p>
            ) : friendsLoading ? (
              <p className="member-directory-empty">Loading friends…</p>
            ) : friendsError ? (
              <p className="member-directory-empty">{friendsError}</p>
            ) : (
              <>
                {friendData.incomingRequests.length > 0 && (
                  <section className="member-directory-group">
                    <h4>Incoming requests</h4>
                    {sortMembersByRankThenUsername(
                      friendData.incomingRequests,
                    ).map((user) =>
                      renderMember(toMember(user, onlineIds.has(user.id)), [
                        {
                          label: 'Accept friend request',
                          icon: 'accept',
                          action: 'accept',
                        },
                        {
                          label: 'Decline friend request',
                          icon: 'decline',
                          action: 'remove-request',
                        },
                      ]),
                    )}
                  </section>
                )}
                {friendData.friends.length > 0 && (
                  <section className="member-directory-group">
                    <h4>Friends</h4>
                    {sortMembersByRankThenUsername(friendData.friends).map(
                      (user) =>
                        renderMember(toMember(user, onlineIds.has(user.id)), [
                          {
                            label: 'Remove friend',
                            icon: 'remove',
                            action: 'remove-friend',
                          },
                        ]),
                    )}
                  </section>
                )}
                {friendData.outgoingRequests.length > 0 && (
                  <section className="member-directory-group">
                    <h4>Sent requests</h4>
                    {sortMembersByRankThenUsername(
                      friendData.outgoingRequests,
                    ).map((user) =>
                      renderMember(toMember(user, onlineIds.has(user.id)), [
                        {
                          label: 'Cancel friend request',
                          icon: 'remove',
                          action: 'remove-request',
                        },
                      ]),
                    )}
                  </section>
                )}
                {friendData.friends.length === 0 &&
                  friendData.incomingRequests.length === 0 &&
                  friendData.outgoingRequests.length === 0 && (
                    <p className="member-directory-empty">
                      No friends yet. Find someone in User Search.
                    </p>
                  )}
              </>
            )}
          </div>
        )}

        {activeTab === 'staff' && (
          <div className="member-directory-list">
            {staffMembers.length ? (
              staffMembers.map((member) => renderMember(member))
            ) : (
              <p className="member-directory-empty">No staff members found.</p>
            )}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="member-directory-search">
            <label className="member-directory-search-input">
              <Search size={15} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by username"
                aria-label="Search users by username"
              />
            </label>
            <div className="member-directory-filters">
              <MemberDirectoryFilter
                id="member-directory-age-filter"
                label="Age"
                value={ageFilter}
                onChange={setAgeFilter}
                options={[
                  { value: '', label: 'All ages' },
                  ...MEMBER_DIRECTORY_AGE_RANGES.map((age) => ({
                    value: age,
                    label: age,
                  })),
                ]}
              />
              <MemberDirectoryFilter
                id="member-directory-role-filter"
                label="Rank"
                value={roleFilter}
                onChange={setRoleFilter}
                options={[
                  { value: '', label: 'All ranks' },
                  ...MEMBER_DIRECTORY_ROLES.map((role) => ({
                    value: role,
                    label: roleDisplayName(role),
                  })),
                ]}
              />
              <MemberDirectoryFilter
                id="member-directory-gender-filter"
                label="Gender"
                value={genderFilter}
                onChange={setGenderFilter}
                options={[
                  { value: '', label: 'All genders' },
                  ...MEMBER_DIRECTORY_GENDERS.map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
              />
              <MemberDirectoryFilter
                id="member-directory-tier-filter"
                label="Reward tier"
                value={tierFilter}
                onChange={setTierFilter}
                options={[
                  { value: '', label: 'All tiers' },
                  ...['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND'].map(
                    (tier) => ({ value: tier, label: tier }),
                  ),
                ]}
              />
            </div>
            <label className="member-directory-online-filter">
              <input
                type="checkbox"
                checked={onlineOnly}
                onChange={(event) => setOnlineOnly(event.target.checked)}
              />
              Online only
            </label>
            <div className="member-directory-list">
              {searchLoading ? (
                <p className="member-directory-empty">Searching members…</p>
              ) : filteredUsers.length ? (
                filteredUsers.map((member) => {
                  const friend = friendData.friends.some(
                    (user) => user.id === member.id,
                  );
                  const incoming = incomingIds.has(member.id);
                  const outgoing = outgoingIds.has(member.id);
                  if (friend) return renderMember(member);
                  if (incoming)
                    return renderMember(member, [
                      {
                        label: 'Accept friend request',
                        icon: 'accept',
                        action: 'accept',
                      },
                      {
                        label: 'Decline friend request',
                        icon: 'decline',
                        action: 'remove-request',
                      },
                    ]);
                  if (outgoing)
                    return renderMember(member, [
                      {
                        label: 'Cancel friend request',
                        icon: 'remove',
                        action: 'remove-request',
                      },
                    ]);
                  return renderMember(member);
                })
              ) : (
                <p className="member-directory-empty">
                  No users match those filters.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
