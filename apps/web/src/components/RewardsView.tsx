import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CalendarDays,
  CheckCircle2,
  Coins,
  Flame,
  Film,
  Gift,
  Heart,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AchievementDef,
  PublicUserSummary,
  RewardConfigData,
  SessionState,
  TierAllowance,
} from '../types';
import { TierBadge } from './RoleBadge';

interface RewardsOverviewResponse {
  isGuest: boolean;
  user?: PublicUserSummary;
  checkedInToday?: boolean;
  rewardConfig: RewardConfigData;
  achievements: AchievementDef[];
  claimedAchievementIds?: string[];
}

const ACHIEVEMENT_CATEGORIES: Array<{
  id: 'all' | AchievementDef['category'];
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'all', label: 'All', icon: <Sparkles size={14} /> },
  { id: 'likes', label: 'Likes', icon: <Heart size={14} /> },
  { id: 'gifs', label: 'GIFs', icon: <Film size={14} /> },
  { id: 'gold', label: 'Gold', icon: <Coins size={14} /> },
  { id: 'messages', label: 'Messages', icon: <MessageCircle size={14} /> },
  { id: 'streak', label: 'Streak', icon: <Flame size={14} /> },
  { id: 'events', label: 'Events', icon: <CalendarDays size={14} /> },
];

export function RewardsView({
  session,
  onUserUpdated,
  onRewardsViewed,
  onNotify,
}: {
  session: SessionState;
  onUserUpdated: (user: PublicUserSummary, tier: TierAllowance) => void;
  onRewardsViewed: () => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [data, setData] = useState<RewardsOverviewResponse | null>(null);
  const [achCategory, setAchCategory] = useState<string>('all');
  const [showUnclaimedOnly, setShowUnclaimedOnly] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [claimingAchievementId, setClaimingAchievementId] = useState<
    string | null
  >(null);
  const overviewLoadErrorShown = useRef(false);

  async function loadOverview() {
    try {
      const res = await apiRequest<RewardsOverviewResponse>(
        '/api/rewards/overview',
        {
          token: session.token,
        },
      );
      setData(res);
      overviewLoadErrorShown.current = false;
      onRewardsViewed();
    } catch (err) {
      if (!overviewLoadErrorShown.current) {
        onNotify(
          err instanceof Error ? err.message : 'Failed to load rewards',
          'error',
        );
        overviewLoadErrorShown.current = true;
      }
    }
  }

  useEffect(() => {
    void loadOverview();
    const intervalId = window.setInterval(() => void loadOverview(), 30_000);
    return () => window.clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.token]);

  async function handleCheckin() {
    setClaiming(true);
    try {
      const res = await apiRequest<{
        awardedGold: number;
        capped: boolean;
        streakDays: number;
        user: PublicUserSummary;
        tierAllowance: TierAllowance;
      }>('/api/rewards/daily-checkin', {
        method: 'POST',
        token: session.token,
      });
      onUserUpdated(res.user, res.tierAllowance);
      onNotify(
        `Claimed +${res.awardedGold} Gold! Streak is now ${res.streakDays} days.`,
      );
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Daily check-in unavailable',
        'error',
      );
    } finally {
      setClaiming(false);
    }
  }

  async function handleClaimAchievement(achievement: AchievementDef) {
    setClaimingAchievementId(achievement.id);
    try {
      const res = await apiRequest<{
        awardedGold: number;
        user: PublicUserSummary;
        tierAllowance: TierAllowance;
        claimedAchievementIds: string[];
      }>(
        `/api/rewards/achievements/${encodeURIComponent(achievement.id)}/claim`,
        {
          method: 'POST',
          token: session.token,
        },
      );
      onUserUpdated(res.user, res.tierAllowance);
      setData((current) =>
        current
          ? {
              ...current,
              user: res.user,
              claimedAchievementIds: res.claimedAchievementIds,
            }
          : current,
      );
      onNotify(`Claimed ${achievement.title}: +${res.awardedGold} Gold.`);
      void loadOverview();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to claim reward',
        'error',
      );
    } finally {
      setClaimingAchievementId(null);
    }
  }

  if (!data) {
    return (
      <div className="page-scroll">
        <div className="page-container">
          <div className="card">Loading rewards...</div>
        </div>
      </div>
    );
  }

  const user = data.user ?? session.user;
  const claimedAchievementIds = data.claimedAchievementIds ?? [];
  const unclaimedAchievements = data.achievements.filter(
    (achievement) =>
      user.unlockedAchievements.includes(achievement.id) &&
      !claimedAchievementIds.includes(achievement.id),
  );
  const hasUnclaimedInCategory = (categoryId: string) =>
    unclaimedAchievements.some(
      (achievement) =>
        categoryId === 'all' ||
        achievement.category === categoryId ||
        (categoryId === 'likes' && achievement.category === 'profileLikes'),
    );

  const filteredAchievements = showUnclaimedOnly
    ? unclaimedAchievements
    : data.achievements.filter(
        (achievement) =>
          achCategory === 'all' ||
          achievement.category === achCategory ||
          (achCategory === 'likes' && achievement.category === 'profileLikes'),
      );

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div
          className="card-elevated"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 20,
            background:
              'radial-gradient(circle at top right, rgb(245 185 71 / 16%), transparent 55%), var(--bg-surface)',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                marginBottom: 8,
              }}
            >
              <span className="pill-chip gold">
                <Coins size={13} /> Bounded Gold Economy
              </span>
              <TierBadge tier={user.rewardTier} />
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                margin: '0 0 6px',
                fontSize: 26,
              }}
            >
              {user.gold.toLocaleString()} Gold Balance
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              Start with 50 Gold. Earn more from daily check-ins, eligible public
              lounge messages, and likes on public messages. Private chats,
              profile likes, sent gifts, and XP earn no Gold.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              className="card"
              style={{ padding: '12px 16px', textAlign: 'center' }}
            >
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Active Streak
              </div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>
                <Flame
                  size={16}
                  color="#f59e0b"
                  style={{ verticalAlign: 'middle' }}
                />{' '}
                {user.streakDays}d
              </div>
            </div>

            {!session.isGuest && (
              <button
                type="button"
                className="btn-primary"
                disabled={Boolean(data.checkedInToday) || claiming}
                onClick={() => void handleCheckin()}
                style={{ height: 44, padding: '0 18px' }}
              >
                {data.checkedInToday ? (
                  <>
                    <CheckCircle2 size={16} /> Checked In Today
                  </>
                ) : (
                  <>
                    <Gift size={16} /> Claim +{data.rewardConfig.goldPerCheckin}{' '}
                    Gold
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <section className="rewards-achievements-section">
          <div className="rewards-achievements-header">
            <div className="rewards-achievements-heading-group">
              <div className="rewards-achievements-title-row">
                <h3 className="rewards-achievements-title">
                  <Award size={17} aria-hidden="true" />
                  {showUnclaimedOnly
                    ? `Unclaimed Rewards (${unclaimedAchievements.length})`
                    : `Achievements (${user.unlockedAchievements.length}/${data.achievements.length})`}
                </h3>
                {showUnclaimedOnly ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowUnclaimedOnly(false)}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                    Back
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary rewards-unclaimed-button"
                    disabled={unclaimedAchievements.length === 0}
                    onClick={() => setShowUnclaimedOnly(true)}
                  >
                    <Gift size={14} aria-hidden="true" />
                    Unclaimed
                    <span className="rewards-unclaimed-count">
                      {unclaimedAchievements.length}
                    </span>
                  </button>
                )}
              </div>
              <p className="reward-claim-note">
                {showUnclaimedOnly
                  ? 'All your unlocked rewards that are waiting to be claimed.'
                  : 'Achievement Gold is a one-time bonus and does not use your daily Gold cap.'}
              </p>
            </div>
            {!showUnclaimedOnly && (
              <div
                className="rewards-category-pill"
                role="group"
                aria-label="Filter achievements by category"
              >
                {ACHIEVEMENT_CATEGORIES.map((cat) => {
                  const hasUnclaimed = hasUnclaimedInCategory(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className={`rewards-category-button${achCategory === cat.id ? ' active' : ''}`}
                      onClick={() => setAchCategory(cat.id)}
                      aria-label={`${cat.label}${hasUnclaimed ? ', unclaimed rewards available' : ''}`}
                      aria-pressed={achCategory === cat.id}
                      title={`${cat.label}${hasUnclaimed ? ' — unclaimed rewards available' : ''}`}
                    >
                      {cat.icon}
                      {hasUnclaimed && (
                        <span
                          className="rewards-category-dot"
                          aria-hidden="true"
                        />
                      )}
                      {achCategory === cat.id && <span>{cat.label}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid-3 rewards-achievement-grid">
            {showUnclaimedOnly && filteredAchievements.length === 0 ? (
              <div className="card rewards-unclaimed-empty">
                You have no unclaimed rewards right now.
              </div>
            ) : (
              filteredAchievements.map((ach) => {
                const unlocked = user.unlockedAchievements.includes(ach.id);
                const claimed = claimedAchievementIds.includes(ach.id);
                const currentMetric =
                  ach.metric === 'event'
                    ? unlocked
                      ? 1
                      : 0
                    : ((user as unknown as Record<string, number>)[
                        ach.metric
                      ] ?? 0);
                const pct = Math.min(
                  100,
                  Math.round((currentMetric / ach.target) * 100),
                );

                return (
                  <div
                    key={ach.id}
                    className={`card reward-achievement-card${unlocked ? ' unlocked' : ''}${claimed ? ' claimed' : ''}`}
                  >
                    <div className="reward-achievement-card-header">
                      <span className="reward-achievement-title">
                        {ach.title}
                      </span>
                      <span
                        className={`pill-chip ${claimed ? 'emerald' : unlocked ? 'gold' : ''}`}
                      >
                        {claimed ? (
                          <>
                            <CheckCircle2 size={11} /> Claimed
                          </>
                        ) : unlocked ? (
                          <>
                            <Gift size={11} /> Ready
                          </>
                        ) : (
                          `+${ach.goldBonus} Gold`
                        )}
                      </span>
                    </div>
                    <p className="reward-achievement-description">
                      {ach.description}
                    </p>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="reward-achievement-progress-label">
                      <span>
                        {Math.min(currentMetric, ach.target).toLocaleString()} /{' '}
                        {ach.target.toLocaleString()}
                      </span>
                      <span>{pct}%</span>
                    </div>
                    {unlocked && !claimed && (
                      <button
                        type="button"
                        className="btn-primary reward-claim-button"
                        disabled={claimingAchievementId !== null}
                        onClick={() => void handleClaimAchievement(ach)}
                      >
                        <Gift size={14} />
                        {claimingAchievementId === ach.id
                          ? 'Claiming...'
                          : `Claim +${ach.goldBonus} Gold`}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
