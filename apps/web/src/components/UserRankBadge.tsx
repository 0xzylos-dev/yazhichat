import { memo } from 'react';
import { LottieLight } from 'lottie-react';
import { User } from 'lucide-react';
import adminUserBadgeAnimation from '../assets/admin-user-badge.json';
import djUserBadgeAnimation from '../assets/dj-user-badge.json';
import moderatorUserBadgeAnimation from '../assets/moderator-user-badge.json';
import onlineUserBadgeAnimation from '../assets/online-user-badge.json';
import ownerUserBadgeAnimation from '../assets/owner-user-badge.json';
import patrolUserBadgeAnimation from '../assets/patrol-user-badge.json';
import premiumUserBadgeAnimation from '../assets/premium-user-badge.json';
import queensUserBadgeAnimation from '../assets/queens-user-badge.json';
import rjUserBadgeAnimation from '../assets/rj-user-badge.json';
import sharksUserBadgeAnimation from '../assets/sharks-user-badge.json';
import vipUserBadgeAnimation from '../assets/vip-user-badge.json';
import type { Role } from '../types';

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
    case 'PREMIUM':
      return premiumUserBadgeAnimation;
    case 'YAZHI_SHARKS':
      return sharksUserBadgeAnimation;
    case 'RJ':
      return rjUserBadgeAnimation;
    case 'DJ':
      return djUserBadgeAnimation;
    case 'YAZHI_QUEENS':
      return queensUserBadgeAnimation;
    case 'VIP':
      return vipUserBadgeAnimation;
    default:
      return onlineUserBadgeAnimation;
  }
}

export const UserRankBadge = memo(function UserRankBadge({
  role,
  size = 30,
  className = '',
}: {
  role: Role;
  size?: number;
  className?: string;
}) {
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

  if (role === 'REGISTERED') {
    return (
      <img
        className={classes}
        style={{ ...style, objectFit: 'contain' }}
        src="/background/verified_badge.png"
        alt=""
        aria-hidden="true"
        draggable={false}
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
});
