import { useEffect, useRef, useState } from 'react';
import { Award, ChevronDown, Coins, Flame } from 'lucide-react';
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
}> = [
  { id: 'all', label: 'All rewards' },
  { id: 'likes', label: 'Likes' },
  { id: 'gifs', label: 'GIFs' },
  { id: 'gold', label: 'Gold' },
  { id: 'messages', label: 'Messages' },
  { id: 'streak', label: 'Streak' },
  { id: 'events', label: 'Events' },
];

function RewardsListItem({
  id,
  title,
  goldAmount,
  description,
  progress,
  claimLabel,
  claimDisabled,
  inactive = false,
  onClaim,
  expanded,
  onToggle,
}: {
  id: string;
  title: string;
  goldAmount: number;
  description: string;
  progress?: string;
  claimLabel: string;
  claimDisabled: boolean;
  inactive?: boolean;
  onClaim: () => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const descriptionId = `reward-description-${id}`;

  return (
    <article
      className="rewards-list-item"
      style={inactive ? { opacity: 0.45 } : undefined}
    >
      <div className="rewards-list-row">
        <div className="rewards-list-copy">
          <strong className="rewards-list-title" title={title}>
            {title}
          </strong>
          <span className="rewards-list-amount">
            +{goldAmount.toLocaleString()} Gold
          </span>
        </div>
        <button
          type="button"
          className="rewards-list-claim"
          disabled={claimDisabled}
          onClick={onClaim}
          aria-label={`${claimLabel} ${title} reward`}
        >
          {claimLabel}
        </button>
        <button
          type="button"
          className={`rewards-list-expand${expanded ? ' is-expanded' : ''}`}
          aria-label={`${expanded ? 'Hide' : 'Show'} ${title} description`}
          aria-expanded={expanded}
          aria-controls={descriptionId}
          onClick={onToggle}
        >
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <div
        id={descriptionId}
        className="rewards-list-description"
        hidden={!expanded}
      >
        <p>{description}</p>
        {progress && <span>{progress}</span>}
      </div>
    </article>
  );
}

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
  const [expandedRewardId, setExpandedRewardId] = useState<string | null>(null);
  const overviewLoadErrorShown = useRef(false);

  async function loadOverview() {
    try {
      const res = await apiRequest<RewardsOverviewResponse>(
        `/api/rewards/overview?timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata')}`,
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
        body: {
          action: 'claim',
          timeZone:
            Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
        },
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
      <div className="page-scroll rewards-page-scroll">
        <div className="page-container rewards-page-container">
          <p className="rewards-loading">Loading rewards…</p>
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
  const filteredAchievements = showUnclaimedOnly
    ? unclaimedAchievements
    : data.achievements.filter(
        (achievement) =>
          achCategory === 'all' ||
          achievement.category === achCategory ||
          (achCategory === 'likes' && achievement.category === 'profileLikes'),
      );

  return (
    <div className="page-scroll rewards-page-scroll">
      <div className="page-container rewards-page-container">
        <header className="rewards-view-header">
          <h2>
            <Award size={17} aria-hidden="true" />
            Rewards
          </h2>
          <TierBadge tier={user.rewardTier} />
        </header>

        <div className="rewards-balance-summary">
          <div>
            <span>Gold balance</span>
            <strong>
              <Coins size={13} aria-hidden="true" />
              {user.gold.toLocaleString()}
            </strong>
          </div>
          <div>
            <span>Active streak</span>
            <strong>
              <Flame size={13} aria-hidden="true" />
              {user.streakDays} days
            </strong>
          </div>
        </div>
        {!session.isGuest && (
          <section className="rewards-list-section">
            <div className="rewards-list">
              <RewardsListItem
                id="daily-checkin"
                title="Daily check-in"
                goldAmount={data.rewardConfig.goldPerCheckin}
                description="Claim once each day to earn Gold and maintain your daily streak."
                progress={`${user.streakDays} day${user.streakDays === 1 ? '' : 's'} in your current streak`}
                claimLabel={
                  claiming
                    ? 'Claiming…'
                    : data.checkedInToday
                      ? 'Claimed'
                      : 'Claim'
                }
                claimDisabled={Boolean(data.checkedInToday) || claiming}
                onClaim={() => void handleCheckin()}
                expanded={expandedRewardId === 'daily-checkin'}
                onToggle={() =>
                  setExpandedRewardId((current) =>
                    current === 'daily-checkin' ? null : 'daily-checkin',
                  )
                }
              />
            </div>
          </section>
        )}

        <section className="rewards-list-section">
          <div className="rewards-list-heading">
            <div>
              <h3>Achievement rewards</h3>
              <span>
                {user.unlockedAchievements.length} of {data.achievements.length}{' '}
                unlocked
              </span>
            </div>
          </div>
          <div className="rewards-list-filters">
            {!showUnclaimedOnly && (
              <select
                className="rewards-category-select"
                value={achCategory}
                onChange={(event) => setAchCategory(event.target.value)}
                aria-label="Filter rewards by category"
              >
                {ACHIEVEMENT_CATEGORIES.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className={`rewards-ready-filter${showUnclaimedOnly ? ' active' : ''}`}
              disabled={
                !showUnclaimedOnly && unclaimedAchievements.length === 0
              }
              onClick={() => setShowUnclaimedOnly((current) => !current)}
              aria-pressed={showUnclaimedOnly}
            >
              {showUnclaimedOnly
                ? 'Show all'
                : `Ready ${unclaimedAchievements.length}`}
            </button>
          </div>
          <div className="rewards-list">
            {showUnclaimedOnly && filteredAchievements.length === 0 ? (
              <p className="rewards-list-empty">
                No unclaimed rewards right now.
              </p>
            ) : (
              filteredAchievements.map((achievement) => {
                const unlocked = user.unlockedAchievements.includes(
                  achievement.id,
                );
                const claimed = claimedAchievementIds.includes(achievement.id);
                const currentMetric =
                  achievement.metric === 'event'
                    ? unlocked
                      ? 1
                      : 0
                    : ((user as unknown as Record<string, number>)[
                        achievement.metric
                      ] ?? 0);

                return (
                  <RewardsListItem
                    key={achievement.id}
                    id={achievement.id}
                    title={achievement.title}
                    goldAmount={achievement.goldBonus}
                    description={achievement.description}
                    inactive={
                      achievement.id === 'event_founders' &&
                      !(
                        Date.now() >= Date.UTC(2027, 0, 1, 0, 0, 0) &&
                        Date.now() <= Date.UTC(2027, 0, 10, 23, 59, 59, 999)
                      )
                    }
                    progress={`${Math.min(currentMetric, achievement.target).toLocaleString()} / ${achievement.target.toLocaleString()} progress`}
                    claimLabel={
                      claimingAchievementId === achievement.id
                        ? 'Claiming…'
                        : claimed
                          ? 'Claimed'
                          : 'Claim'
                    }
                    claimDisabled={
                      !unlocked || claimed || claimingAchievementId !== null
                    }
                    onClaim={() => void handleClaimAchievement(achievement)}
                    expanded={expandedRewardId === achievement.id}
                    onToggle={() =>
                      setExpandedRewardId((current) =>
                        current === achievement.id ? null : achievement.id,
                      )
                    }
                  />
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
