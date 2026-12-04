import { LottieLight } from 'lottie-react';
import { User } from 'lucide-react';
import adminUserBadgeAnimation from '../assets/admin-user-badge.json';
import moderatorUserBadgeAnimation from '../assets/moderator-user-badge.json';
import onlineUserBadgeAnimation from '../assets/online-user-badge.json';
import ownerUserBadgeAnimation from '../assets/owner-user-badge.json';
import patrolUserBadgeAnimation from '../assets/patrol-user-badge.json';
import type { Role } from '../types';
import { roleDisplayName } from './RoleBadge';

const LOTTIE_HOST_BADGES: Partial<Record<Role, string>> = {
  PREMIUM:
    'https://lottie.host/embed/3f20ef95-da5a-4b1c-aec0-89ee675894e7/f1dWaC1n0p.lottie',
  YAZHI_SHARKS:
    'https://lottie.host/embed/c27dcd5e-52e9-48fe-bdf2-bba4d9a5c813/HgAjYUNYMc.lottie',
  RJ: 'https://lottie.host/embed/247b2d07-6241-4b08-bea4-d020112a53ec/PvmhSKbepq.lottie',
  DJ: 'https://lottie.host/embed/c2edbaed-ed1b-42c7-ad22-519d98673a9b/RrG1bHmIxX.lottie',
  YAZHI_QUEENS:
    'https://lottie.host/embed/ce9c79d8-427c-4e0f-a2a7-068a0c70ab4c/WuI7P9Gyv9.lottie',
  VIP: 'https://lottie.host/embed/d89e413d-fce4-4995-8809-9911949dde73/UT2m7cfiAS.lottie',
};

function getRoleBadgeAnimation(role: Role) {
  switch (role) {
    case 'OWNER':
      return ownerUserBadgeAnimation;
    case 'ADMIN':
      return adminUserBadgeAnimation;
    case 'MODERATOR':
      return moderatorUserBadgeAnimation;
    case 'PATROL':
      return patrolUserBadgeAnimation;
    default:
      return onlineUserBadgeAnimation;
  }
}

export function UserRankBadge({
  role,
  size = 30,
  className = '',
}: {
  role: Role;
  size?: number;
  className?: string;
}) {
  const hostedBadge = LOTTIE_HOST_BADGES[role];
  const classes = [
    'user-rank-badge',
    className,
    role === 'PATROL' && className.includes('member-directory-lottie-badge')
      ? 'member-directory-lottie-badge-patrol'
      : '',
    role === 'PATROL' && className.includes('message-rank-badge')
      ? 'message-rank-badge-patrol'
      : '',
    role === 'PATROL' &&
    (className.includes('staff-users-role-badge') ||
      className.includes('staff-badge-legend-rank'))
      ? 'staff-rank-badge-patrol'
      : '',
    role === 'VIP' && className.includes('message-rank-badge')
      ? 'message-rank-badge-vip'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = {
    width: size,
    height: size,
    flex: `0 0 ${size}px`,
  };

  if (role === 'GUEST') {
    return (
      <span
        className={classes}
        style={{
          ...style,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        aria-hidden="true"
      >
        <User size={Math.round(size * 0.62)} strokeWidth={1.5} />
      </span>
    );
  }

  if (hostedBadge) {
    return (
      <iframe
        className={`${classes} user-rank-badge-frame`}
        style={style}
        src={hostedBadge}
        title={`${roleDisplayName(role)} badge animation`}
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
        tabIndex={-1}
      />
    );
  }

  return (
    <LottieLight
      className={classes}
      style={style}
      src={getRoleBadgeAnimation(role)}
      loop
      autoplay
      aria-hidden="true"
    />
  );
}
