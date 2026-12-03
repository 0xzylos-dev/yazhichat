import {
  hasPermission,
  isUserKicked,
  isUserRestricted,
} from './permissions.js';
import type { SessionTokenPayload } from './security.js';
import { dataStore } from '../store/dataStore.js';

export function canAccessStaffRoom(
  session: SessionTokenPayload | undefined,
): boolean {
  if (!session || session.isGuest) return false;
  const user = dataStore.getUserById(session.sub);
  if (
    !user ||
    user.status === 'banned' ||
    isUserKicked(user) ||
    isUserRestricted(user) ||
    (session.authVersion ?? 0) !== (user.authVersion ?? 0) ||
    !hasPermission(
      user.role,
      'moderation:reports',
      dataStore.getPermissionMatrix(),
    )
  ) {
    return false;
  }

  if (!dataStore.getSiteSettings().maintenanceMode) return true;
  const secret = dataStore.getStaffRoomSecretConfig();
  return session.staffRoomAccessVersion === secret?.version;
}
