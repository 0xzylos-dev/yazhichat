import type { GenderIdentity, Role } from './types.js';

const MANAGED_STAFF_ROLES: ReadonlySet<Role> = new Set([
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);

export function isManagedStaffRole(role: Role): boolean {
  return MANAGED_STAFF_ROLES.has(role);
}

export function isRoleEligibleForGender(
  role: Role,
  gender?: GenderIdentity,
): boolean {
  if (role === 'YAZHI_QUEENS') return gender === 'WOMAN';
  if (role === 'YAZHI_SHARKS') return gender === 'MAN';
  return true;
}
