import { useState } from 'react';
import {
  Crown,
  Disc3,
  Gem,
  Medal,
  Radio,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  User,
} from 'lucide-react';
import { resolveAssetUrl } from '../lib/api';
import type { AvatarCrop, GenderIdentity, RewardTier, Role } from '../types';

export function RoleBadge({ role }: { role: Role }) {
  const icon = (() => {
    switch (role) {
      case 'OWNER':
        return <Crown size={11} />;
      case 'ADMIN':
        return <ShieldCheck size={11} />;
      case 'MODERATOR':
      case 'PATROL':
        return <Shield size={11} />;
      case 'RJ':
        return <Radio size={11} />;
      case 'DJ':
        return <Disc3 size={11} />;
      case 'PREMIUM':
      case 'YAZHI_SHARKS':
        return <Crown size={11} />;
      case 'YAZHI_QUEENS':
        return <Sparkles size={11} />;
      case 'VIP':
      case 'RANKED':
        return <Star size={11} />;
      default:
        return <User size={11} />;
    }
  })();

  const label =
    role === 'REGISTERED'
      ? 'MEMBER'
      : role === 'YAZHI_SHARKS'
        ? 'YAZHI SHARKS'
        : role === 'YAZHI_QUEENS'
          ? 'YAZHI QUEENS'
          : role === 'RJ'
            ? 'RJ (RADIO JACKY)'
            : role;

  return (
    <span className={`role-badge ${role}`} title={`Authority: ${role}`}>
      {icon}
      {label}
    </span>
  );
}

export function TierBadge({
  tier,
  iconOnly = false,
}: {
  tier: RewardTier;
  iconOnly?: boolean;
}) {
  const icon = (() => {
    switch (tier) {
      case 'BRONZE':
        return <Medal size={iconOnly ? 17 : 10} />;
      case 'SILVER':
        return <ShieldCheck size={iconOnly ? 17 : 10} />;
      case 'GOLD':
        return <Crown size={iconOnly ? 17 : 10} />;
      case 'PLATINUM':
        return <Trophy size={iconOnly ? 17 : 10} />;
      case 'DIAMOND':
        return <Gem size={iconOnly ? 17 : 10} />;
    }
  })();

  return (
    <span
      className={`tier-badge ${tier} ${iconOnly ? 'tier-badge-icon-only' : ''}`}
      title={`Reward Tier: ${tier}`}
      aria-label={iconOnly ? `${tier} reward tier` : undefined}
    >
      {icon}
      {!iconOnly && tier}
    </span>
  );
}

export function roleDisplayName(role: Role): string {
  if (role === 'REGISTERED') return 'MEMBER';
  if (role === 'RJ') return 'RJ (Radio Jacky)';
  if (role === 'DJ') return 'DJ';
  return role.replace(/_/g, ' ');
}

export function UserAvatar({
  src,
  name,
  size = 38,
  accentColor,
  role,
  gender,
  crop,
}: {
  src?: string;
  name: string;
  size?: number;
  accentColor?: string;
  role?: Role;
  gender?: GenderIdentity;
  crop?: AvatarCrop;
}) {
  const initials = name
    .split(' ')
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const resolvedSrc = src ? resolveAssetUrl(src) : '';
  const hasIdentity = role !== undefined || gender !== undefined;
  const ringColor =
    role === 'OWNER'
      ? '#f5b947'
      : gender === 'MAN'
        ? '#4cc2ff'
        : gender === 'WOMAN'
          ? '#f472b6'
          : hasIdentity
            ? '#ffffff'
            : accentColor
              ? `${accentColor}55`
              : undefined;

  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        borderColor: ringColor,
      }}
    >
      {resolvedSrc ? (
        <AvatarImage
          key={resolvedSrc}
          src={resolvedSrc}
          name={name}
          initials={initials}
          size={size}
          crop={crop}
        />
      ) : (
        <AvatarFallback initials={initials} size={size} />
      )}
    </span>
  );
}

function AvatarImage({
  src,
  name,
  initials,
  size,
  crop,
}: {
  src: string;
  name: string;
  initials: string;
  size: number;
  crop?: AvatarCrop;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <AvatarFallback initials={initials} size={size} />;
  return (
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={
        crop
          ? {
              objectPosition: `${50 + crop.x * 50}% ${50 + crop.y * 50}%`,
              transform: `translate(${crop.x * Math.max(crop.zoom - 1, 0) * 50}%, ${crop.y * Math.max(crop.zoom - 1, 0) * 50}%) scale(${crop.zoom})`,
              transformOrigin: 'center',
            }
          : undefined
      }
    />
  );
}

function AvatarFallback({
  initials,
  size,
}: {
  initials: string;
  size: number;
}) {
  return (
    <span
      className="avatar-fallback"
      style={{ fontSize: Math.round(size * 0.36) }}
    >
      {initials || 'YZ'}
    </span>
  );
}
