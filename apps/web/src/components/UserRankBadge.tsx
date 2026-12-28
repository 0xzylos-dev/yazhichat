import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import { createPortal } from 'react-dom';
import { Info, User } from 'lucide-react';
import type { FemaleVerificationStatus, RewardTier, Role } from '../types';
import { TierBadge } from './RoleBadge';

const LottieLight = lazy(() =>
  import('lottie-react').then((module) => ({ default: module.LottieLight })),
);

type BadgeAnimationSource = NonNullable<
  ComponentProps<typeof LottieLight>['src']
>;
type AnimatedRole =
  | 'OWNER'
  | 'ADMIN'
  | 'MODERATOR'
  | 'PATROL'
  | 'RJ'
  | 'DJ'
  | 'PREMIUM'
  | 'YAZHI_SHARKS'
  | 'YAZHI_QUEENS'
  | 'VIP'
  | 'ONLINE';

const ROLE_BADGE_ANIMATION_LOADERS: Record<
  AnimatedRole,
  () => Promise<BadgeAnimationSource>
> = {
  OWNER: () =>
    import('../assets/owner-user-badge.json').then((module) => module.default),
  ADMIN: () =>
    import('../assets/admin-user-badge.json').then((module) => module.default),
  MODERATOR: () =>
    import('../assets/moderator-user-badge.json').then(
      (module) => module.default,
    ),
  PATROL: () =>
    import('../assets/patrol-user-badge.json').then((module) => module.default),
  RJ: () =>
    import('../assets/rj-user-badge.json').then((module) => module.default),
  DJ: () =>
    import('../assets/dj-user-badge.json').then((module) => module.default),
  PREMIUM: () =>
    import('../assets/premium-user-badge.json').then(
      (module) => module.default,
    ),
  YAZHI_SHARKS: () =>
    import('../assets/sharks-user-badge.json').then((module) => module.default),
  YAZHI_QUEENS: () =>
    import('../assets/queens-user-badge.json').then((module) => module.default),
  VIP: () =>
    import('../assets/vip-user-badge.json').then((module) => module.default),
  ONLINE: () =>
    import('../assets/online-user-badge.json').then((module) => module.default),
};

export const STAFF_USER_REWARD_TIERS: RewardTier[] = [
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
    case 'OWNER':
      return 'Owner cum Developer';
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

export function StaffBadgeLegend({ kind }: { kind: 'role' | 'tier' }) {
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
                  return (
                    <div className="staff-badge-legend-item" key={role}>
                      <UserRankBadge
                        role={role}
                        size={24}
                        className="staff-badge-legend-rank"
                      />
                      <span>{getRoleBadgeLegendLabel(role)}</span>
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
              {kind === 'role' && (
                <div
                  className="staff-badge-legend-item"
                  key="female-unverified"
                >
                  <UserRankBadge
                    role="REGISTERED"
                    femaleVerificationStatus="unverified"
                    size={24}
                    className="staff-badge-legend-rank"
                  />
                  <span>Unverified female account</span>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export const UserRankBadge = memo(function UserRankBadge({
  role,
  femaleVerificationStatus,
  size = 30,
  className = '',
}: {
  role: Role;
  femaleVerificationStatus?: FemaleVerificationStatus;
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
    role === 'YAZHI_QUEENS' ? 'user-rank-badge-queens' : '',
    role === 'YAZHI_SHARKS' ? 'user-rank-badge-sharks' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = {
    width: size,
    height: size,
    flex: `0 0 ${size}px`,
  };
  const animatedRole =
    role === 'OWNER' ||
    role === 'ADMIN' ||
    role === 'MODERATOR' ||
    role === 'PATROL' ||
    role === 'RJ' ||
    role === 'DJ' ||
    role === 'PREMIUM' ||
    role === 'YAZHI_SHARKS' ||
    role === 'YAZHI_QUEENS' ||
    role === 'VIP'
      ? role
      : 'ONLINE';
  const shouldLoadAnimation = role !== 'GUEST' && role !== 'REGISTERED';
  const [loadedAnimation, setLoadedAnimation] = useState<{
    role: AnimatedRole;
    source: BadgeAnimationSource;
  } | null>(null);

  useEffect(() => {
    if (!shouldLoadAnimation) return;
    let active = true;
    void ROLE_BADGE_ANIMATION_LOADERS[animatedRole]().then((source) => {
      if (active) setLoadedAnimation({ role: animatedRole, source });
    });
    return () => {
      active = false;
    };
  }, [animatedRole, shouldLoadAnimation]);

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
        src={
          femaleVerificationStatus && femaleVerificationStatus !== 'verified'
            ? '/background/unverified_badge.png'
            : '/background/verified_badge.png'
        }
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    );
  }

  if (!loadedAnimation || loadedAnimation.role !== animatedRole) {
    return <span className={classes} style={style} aria-hidden="true" />;
  }

  return (
    <Suspense
      fallback={<span className={classes} style={style} aria-hidden="true" />}
    >
      <LottieLight
        className={classes}
        style={style}
        src={loadedAnimation.source}
        loop
        autoplay
        aria-hidden="true"
      />
    </Suspense>
  );
});
