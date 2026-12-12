import {
  AUTHORITY_LEVEL,
  type PermissionKey,
  type PermissionMatrixEntry,
  type Role,
  type UserRecord,
} from './types.js';

export const DEFAULT_PERMISSION_MATRIX: PermissionMatrixEntry[] = [
  {
    key: 'public_chat:send',
    label: 'Send public messages',
    description:
      'Post messages, emoji, and allowed media in the public lounge.',
    allowedRoles: [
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
  {
    key: 'public_chat:delete_own',
    label: 'Delete own messages',
    description: 'Remove messages authored by the current session.',
    allowedRoles: [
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
  {
    key: 'public_chat:delete_any',
    label: 'Delete lower-rank messages',
    description: 'Remove public messages posted by lower-authority accounts.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR'],
  },
  {
    key: 'pm:access',
    label: 'Private messaging',
    description:
      'Send and receive persistent 1-to-1 conversations (100-msg cap).',
    allowedRoles: [
      'OWNER',
      'ADMIN',
      'MODERATOR',
      'PATROL',
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
      'RANKED',
      'REGISTERED',
    ],
  },
  {
    key: 'profile:edit',
    label: 'Profile customization',
    description: 'Edit bio, tagline, avatar, and personal preferences.',
    allowedRoles: [
      'OWNER',
      'ADMIN',
      'MODERATOR',
      'PATROL',
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
      'RANKED',
      'REGISTERED',
    ],
  },
  {
    key: 'privacy:last_seen',
    label: 'Last seen privacy',
    description:
      'Use last-seen visibility settings (Owner and staff only by default).',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR', 'PATROL', 'RJ', 'DJ'],
  },
  {
    key: 'bgm:manage',
    label: 'Profile BGM track',
    description:
      'Attach and manage a 3 MB profile BGM track within the 10 GB pool.',
    allowedRoles: [
      'OWNER',
      'ADMIN',
      'MODERATOR',
      'PATROL',
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
      'RANKED',
    ],
  },
  {
    key: 'fm:control',
    label: 'FM control',
    description: 'Control the FM / Radio Jacky lounge feature.',
    allowedRoles: ['RJ', 'DJ'],
  },
  {
    key: 'moderation:reports',
    label: 'Reports queue',
    description: 'Review and resolve user and message safety reports.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR', 'PATROL'],
  },
  {
    key: 'moderation:warn',
    label: 'Warn users',
    description:
      'Send a documented warning for profile or community violations.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR'],
  },
  {
    key: 'moderation:mute',
    label: 'Mute users',
    description: 'Temporarily mute lower-authority accounts in public chat.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR', 'PATROL'],
  },
  {
    key: 'moderation:kick',
    label: 'Kick users from chat',
    description:
      'Temporarily block lower-authority users from accessing the chat.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR'],
  },
  {
    key: 'moderation:restrict',
    label: 'Restrict accounts',
    description: 'Apply temporary link/media or messaging restrictions.',
    allowedRoles: ['OWNER', 'ADMIN', 'MODERATOR'],
  },
  {
    key: 'moderation:ban',
    label: 'Ban accounts',
    description:
      'Suspend lower-authority accounts from accessing the platform.',
    allowedRoles: ['OWNER', 'ADMIN'],
  },
  {
    key: 'staff:manage_moderators',
    label: 'Manage moderators',
    description: 'Promote or demote Moderator and Ranked accounts.',
    allowedRoles: ['OWNER', 'ADMIN'],
  },
  {
    key: 'staff:manage_admins',
    label: 'Manage administrators',
    description: 'Promote or demote Admin accounts (Owner-only).',
    allowedRoles: ['OWNER'],
    ownerOnly: true,
  },
  {
    key: 'rewards:configure',
    label: 'Configure rewards & tiers',
    description: 'Adjust Gold caps, bounded tier allowances, and milestones.',
    allowedRoles: ['OWNER', 'ADMIN'],
  },
  {
    key: 'site:settings',
    label: 'Core site settings',
    description: 'Update guest policy, slow-mode, and room configuration.',
    allowedRoles: ['OWNER'],
    ownerOnly: true,
  },
  {
    key: 'site:security',
    label: 'Security & permission matrix',
    description:
      'Modify security policies, permission matrix, and critical controls.',
    allowedRoles: ['OWNER'],
    ownerOnly: true,
  },
  {
    key: 'media:manage_pool',
    label: 'Media & BGM pool control',
    description: 'Inspect and clean R2 media metadata and BGM pool quotas.',
    allowedRoles: ['OWNER'],
    ownerOnly: true,
  },
];

const RANKED_EQUIVALENT_ROLES: Role[] = [
  'PREMIUM',
  'YAZHI_SHARKS',
  'YAZHI_QUEENS',
  'VIP',
];

function migrateLegacyRole(
  role: Role | 'YAZHI_KINGS' | 'YAZHI_WOLFS',
): Role {
  return role === 'YAZHI_KINGS' || role === 'YAZHI_WOLFS'
    ? 'YAZHI_SHARKS'
    : role;
}

function includeRankedEquivalentRoles(allowedRoles: Role[]): Role[] {
  const expanded = Array.from(new Set(allowedRoles.map(migrateLegacyRole)));
  if (expanded.includes('RJ') && !expanded.includes('DJ')) {
    expanded.push('DJ');
  }
  if (expanded.includes('DJ') && !expanded.includes('RJ')) {
    expanded.push('RJ');
  }
  if (expanded.includes('RANKED')) {
    for (const role of RANKED_EQUIVALENT_ROLES) {
      if (!expanded.includes(role)) expanded.push(role);
    }
  }
  return expanded;
}

export function mergePermissionMatrixWithDefaults(
  savedEntries: PermissionMatrixEntry[],
): PermissionMatrixEntry[] {
  const defaultKeys = new Set(DEFAULT_PERMISSION_MATRIX.map(({ key }) => key));
  const savedByKey = new Map(savedEntries.map((entry) => [entry.key, entry]));
  const legacyPatrolMatrix = !savedEntries.some((entry) =>
    entry.allowedRoles.includes('PATROL'),
  );

  const mergedDefaults = DEFAULT_PERMISSION_MATRIX.map((defaultEntry) => {
    const savedEntry = savedByKey.get(defaultEntry.key);
    if (!savedEntry) return structuredClone(defaultEntry);

    const allowedRoles = includeRankedEquivalentRoles(savedEntry.allowedRoles);
    if (
      legacyPatrolMatrix &&
      ['moderation:reports', 'moderation:mute'].includes(defaultEntry.key) &&
      !allowedRoles.includes('PATROL')
    ) {
      allowedRoles.push('PATROL');
    }

    return {
      ...defaultEntry,
      ...savedEntry,
      ownerOnly: defaultEntry.ownerOnly,
      allowedRoles,
    };
  });

  return [
    ...mergedDefaults,
    ...savedEntries
      .filter((entry) => !defaultKeys.has(entry.key))
      .map((entry) => ({
        ...entry,
        allowedRoles: includeRankedEquivalentRoles(entry.allowedRoles),
      })),
  ];
}

export function hasPermission(
  role: Role,
  permission: PermissionKey,
  matrix: PermissionMatrixEntry[] = DEFAULT_PERMISSION_MATRIX,
): boolean {
  if (role === 'OWNER') {
    return true;
  }
  const entry = matrix.find((item) => item.key === permission);
  if (!entry) {
    return false;
  }
  if (entry.ownerOnly) {
    return false;
  }
  return entry.allowedRoles.includes(role);
}

export function canActOnTarget(actorRole: Role, targetRole: Role): boolean {
  return AUTHORITY_LEVEL[actorRole] > AUTHORITY_LEVEL[targetRole];
}

export function getPermissionsForRole(
  role: Role,
  matrix: PermissionMatrixEntry[] = DEFAULT_PERMISSION_MATRIX,
): PermissionKey[] {
  return matrix
    .filter((entry) => hasPermission(role, entry.key, matrix))
    .map((entry) => entry.key);
}

export function isUserMuted(
  user: Pick<UserRecord, 'status' | 'mutedUntil'>,
): boolean {
  if (user.mutedUntil) {
    return Date.parse(user.mutedUntil) > Date.now();
  }
  return user.status === 'muted';
}

export function isUserRestricted(
  user: Pick<UserRecord, 'status' | 'restrictedUntil'>,
): boolean {
  if (user.restrictedUntil) {
    return Date.parse(user.restrictedUntil) > Date.now();
  }
  return user.status === 'restricted';
}

export function isUserKicked(user: Pick<UserRecord, 'kickedUntil'>): boolean {
  return Boolean(user.kickedUntil && Date.parse(user.kickedUntil) > Date.now());
}
