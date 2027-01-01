import { UserAvatar } from './RoleBadge';
import type { ReportProfile } from '../types';

export function ProfileAvatarLink({
  profile,
  onOpenProfile,
  size = 34,
  className = '',
}: {
  profile: ReportProfile;
  onOpenProfile: (userId: string) => void;
  size?: number;
  className?: string;
}) {
  const avatar = (
    <UserAvatar
      src={profile.avatarUrl}
      name={profile.username}
      size={size}
      role={profile.role}
      gender={profile.gender}
      crop={profile.avatarCrop}
    />
  );

  if (!profile.isProfileAvailable) {
    return (
      <span
        className={`profile-avatar-static ${className}`.trim()}
        title={`${profile.username} does not have a profile`}
      >
        {avatar}
      </span>
    );
  }

  return (
    <button
      type="button"
      className={`profile-avatar-link ${className}`.trim()}
      onClick={() => onOpenProfile(profile.userId)}
      aria-label={`Open ${profile.username}'s profile`}
      title={`Open ${profile.username}'s profile`}
    >
      {avatar}
    </button>
  );
}
