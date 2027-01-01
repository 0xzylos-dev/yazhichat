import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Crown,
  Award,
  Flame,
  Gift,
  Gamepad2,
  Grid2X2,
  Grid3x3,
  Hand,
  Heart,
  HelpCircle,
  Info,
  MessageCircle,
  Sparkles,
  Star,
  Trophy,
  Ticket,
  Type,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  LeaderboardCategory,
  LeaderboardPeriod,
  PublicUserSummary,
  SessionState,
} from '../types';
import { UserAvatar } from './RoleBadge';

const CATEGORIES: Array<{
  id: LeaderboardCategory;
  label: string;
  metricLabel: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'overall',
    label: 'Overall',
    metricLabel: 'Combined Score',
    icon: <Trophy size={14} />,
  },
  {
    id: 'ranked',
    label: 'Top Ranked',
    metricLabel: 'Ranking Points',
    icon: <Star size={14} />,
  },
  {
    id: 'gold',
    label: 'Top Gold',
    metricLabel: 'Current Gold',
    icon: <Coins size={14} />,
  },
  {
    id: 'chatters',
    label: 'Top Chatters',
    metricLabel: 'Valid Messages',
    icon: <MessageCircle size={14} />,
  },
  {
    id: 'xp',
    label: 'Top XP',
    metricLabel: 'Experience Points',
    icon: <Sparkles size={14} />,
  },
  {
    id: 'streak',
    label: 'Top Streak',
    metricLabel: 'Longest Streak',
    icon: <Flame size={14} />,
  },
  {
    id: 'likes',
    label: 'Top Liked',
    metricLabel: 'Likes',
    icon: <Heart size={14} />,
  },
  {
    id: 'gifts',
    label: 'Top Gifts',
    metricLabel: 'Gifts Received',
    icon: <Gift size={14} />,
  },
  {
    id: 'level',
    label: 'Top Level',
    metricLabel: 'Level',
    icon: <Award size={14} />,
  },
];

const CATEGORY_RULES: Record<LeaderboardCategory, string> = {
  overall:
    'Think of each category like a race. If 10 registered, non-banned members are in it, 1st place gets 10 points, 2nd gets 9, 3rd gets 8, and so on. Then multiply those points by 0.4 for weekly, 0.6 for monthly, or 0.8 for all-time, and add the categories together. So 1st place in one weekly category gives 10 × 0.4 = 4 Overall points. Weekly and monthly use Gold, Chatters, XP, Ranked, and Streak. All-time also uses Liked, Gifts, and Level. Guests do not count.',
  ranked:
    'Each day, up to 100 valid messages in the main room earn 0.22 points each. Each active day also adds your current streak days × 0.55 points. Gifts received in a finished week or month add 10% of their catalog value to the next matching period. Previous-period podium finishes in other categories add 100/50/25 points weekly or 500/300/150 monthly for 1st/2nd/3rd. All-time adds up daily points and bonuses already paid.',
  gold: 'You are sorted by the Gold currently in your wallet. Gold earned over your whole account is shown separately; it is not the ranking score. The weekly and monthly tabs still use your current wallet balance.',
  chatters:
    'A valid public-room message is accepted and has at least 6 text characters. An accepted sticker, GIF, image, audio, video, or YouTube share also counts when the text is shorter. Private messages do not count here. Weekly shows your valid-message total × 0.22, monthly × 0.55, rounded; all-time shows the full total.',
  xp: 'Every accepted message you send earns 1 XP, even if it is too short to count as a valid chatter message. Public-room and private messages both count. Weekly shows total XP × 0.22, monthly × 0.55, rounded; all-time shows your full XP.',
  streak:
    'We count consecutive daily check-ins and show your longest streak inside the selected dates. A missed day breaks the run. Weekly is Monday through Sunday; monthly is the calendar month; all-time is your longest recorded run. Your current streak is shown separately.',
  likes:
    'You get 1 point for each like you have received. A like can be taken back, so the count can go down. This category is all-time only.',
  gifts:
    'You get 1 point for each gift you have received. A more expensive gift still counts as one gift here. Gift value is used separately in Top Ranked. This category is all-time only.',
  level:
    'Your level comes from your total XP: Level 0 starts at 0 XP, Level 1 at 10, Level 2 at 45, Level 3 at 115, and Level 4 at 255. Each next level adds the previous level’s starting XP plus 25. This category is all-time only.',
};

const PERIODS: Array<{ id: LeaderboardPeriod; label: string }> = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'all_time', label: 'All-time' },
];

function getMedalTone(rank: number): 'gold' | 'silver' | 'bronze' {
  return rank === 1 ? 'gold' : rank === 2 ? 'silver' : 'bronze';
}

interface LeaderboardRow {
  rank: number;
  user: PublicUserSummary;
  score: number;
  currentGold?: number;
  goldEarnedTotal?: number;
  currentStreak?: number;
}

type GameLeaderboardCategory =
  | 'overall'
  | 'tic-tac-toe'
  | 'bingo'
  | 'rps'
  | 'connect-four'
  | 'letter-clash'
  | 'emoji-trivia';
type LeaderboardViewCategory =
  LeaderboardCategory | Exclude<GameLeaderboardCategory, 'overall'>;
type GameLeaderboardMetric = 'wins' | 'points';

const GAME_CATEGORIES: Array<{
  id: GameLeaderboardCategory;
  label: string;
  metricLabel: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'overall',
    label: 'Overall Games',
    metricLabel: 'Wins',
    icon: <Gamepad2 size={14} />,
  },
  {
    id: 'tic-tac-toe',
    label: 'Tic-Tac-Toe',
    metricLabel: 'Wins',
    icon: <Grid2X2 size={14} />,
  },
  {
    id: 'bingo',
    label: 'Bingo',
    metricLabel: 'Wins',
    icon: <Ticket size={14} />,
  },
  {
    id: 'rps',
    label: 'Rock Paper Scissors',
    metricLabel: 'Wins',
    icon: <Hand size={14} />,
  },
  {
    id: 'connect-four',
    label: 'Connect 4',
    metricLabel: 'Wins',
    icon: <Grid3x3 size={14} />,
  },
  {
    id: 'letter-clash',
    label: 'Letter Clash',
    metricLabel: 'Wins',
    icon: <Type size={14} />,
  },
  {
    id: 'emoji-trivia',
    label: 'Emoji Trivia',
    metricLabel: 'Wins',
    icon: <HelpCircle size={14} />,
  },
];

export function LeaderboardsView({
  session,
  onOpenProfile,
  onClose,
  mode = 'community',
}: {
  session: SessionState;
  onOpenProfile: (userId: string) => void;
  onClose: () => void;
  mode?: 'community' | 'games';
}) {
  const [category, setCategory] = useState<LeaderboardViewCategory>('overall');
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const [gameMetric, setGameMetric] = useState<GameLeaderboardMetric>('wins');
  const [entries, setEntries] = useState<LeaderboardRow[]>([]);
  const [loadError, setLoadError] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (rulesOpen) return;
    setLoadError('');

    let disposed = false;
    const loadEntries = () => {
      const request =
        mode === 'games'
          ? apiRequest<{ entries: LeaderboardRow[] }>(
              `/api/games/leaderboard?game=${category}&metric=${gameMetric}`,
              { token: session.token },
            )
          : apiRequest<{ entries: LeaderboardRow[] }>(
              `/api/leaderboards?category=${category}&period=${period}`,
            );
      request
        .then((res) => {
          if (!disposed) setEntries(res.entries);
        })
        .catch((error: unknown) => {
          if (!disposed) {
            setLoadError(
              error instanceof Error
                ? error.message
                : 'Could not load leaderboard',
            );
          }
        });
    };
    const refreshOnVisible = () => {
      if (document.visibilityState === 'visible') loadEntries();
    };

    loadEntries();
    const interval = window.setInterval(loadEntries, 10_000);
    document.addEventListener('visibilitychange', refreshOnVisible);
    window.addEventListener('focus', loadEntries);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshOnVisible);
      window.removeEventListener('focus', loadEntries);
    };
  }, [category, gameMetric, mode, period, rulesOpen, session.token]);

  const categoryOptions = mode === 'games' ? GAME_CATEGORIES : CATEGORIES;
  const activeCategory = categoryOptions.find((c) => c.id === category)!;
  const activeMetricLabel =
    mode === 'games'
      ? gameMetric === 'wins'
        ? 'Wins'
        : 'Points'
      : activeCategory.metricLabel;
  const podium = entries.slice(0, 3);
  const remainingEntries = entries.slice(3);
  const scoreUnit =
    mode === 'games'
      ? ''
      : category === 'overall' || category === 'ranked'
        ? 'pts'
        : category === 'xp'
          ? 'XP'
          : '';
  const categoryRule =
    mode === 'games'
      ? 'Wins and points are based on completed matches. A win is worth 3 points and each player receives 1 point for a draw.'
      : CATEGORY_RULES[category as LeaderboardCategory];
  const scoreLabel = (score: number) =>
    category === 'level'
      ? score === 0
        ? 'Newbie'
        : `Level ${score}`
      : score.toLocaleString();
  const earnedGoldLabel = (row: LeaderboardRow) =>
    (row.goldEarnedTotal ?? row.user.gold).toLocaleString();
  const currentGoldLabel = (row: LeaderboardRow) =>
    (row.currentGold ?? row.user.gold).toLocaleString();

  return (
    <div className="page-scroll">
      <div className="page-container">
        {rulesOpen && (
          <button
            type="button"
            className="leaderboard-rules-back"
            onClick={() => setRulesOpen(false)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to leaderboard</span>
          </button>
        )}
        <div className="leaderboards-heading">
          <div className="leaderboards-title-row">
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                margin: '0 0 4px',
                fontSize: 20,
              }}
            >
              {rulesOpen
                ? 'Leaderboard Rules'
                : mode === 'games'
                  ? 'Game Leaderboard'
                  : 'Leaderboard'}
            </h2>
            <div className="leaderboards-header-actions">
              {!rulesOpen && mode !== 'games' && (
                <button
                  type="button"
                  className="leaderboard-rules-toggle"
                  aria-label="Open leaderboard rules"
                  onClick={() => setRulesOpen(true)}
                  title="How leaderboard points work"
                >
                  <Info size={17} />
                </button>
              )}
              <button
                type="button"
                className="leaderboard-close"
                onClick={onClose}
                aria-label="Close leaderboard"
                title="Close leaderboard"
              >
                <X size={17} />
              </button>
            </div>
          </div>
        </div>

        <div
          className={`leaderboard-filter-pill${rulesOpen ? ' is-rules-page' : ''}`}
          aria-label={
            rulesOpen ? 'Choose a leaderboard category' : 'Leaderboard filters'
          }
        >
          <div
            className="leaderboard-category-tabs"
            role="group"
            aria-label="Leaderboard category"
          >
            {categoryOptions.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`leaderboard-category-pill ${category === c.id ? 'active' : ''}`}
                onClick={() => {
                  setCategory(c.id);
                  if (
                    c.id === 'gifts' ||
                    c.id === 'likes' ||
                    c.id === 'level'
                  ) {
                    setPeriod('all_time');
                  }
                }}
                aria-label={c.label}
                aria-pressed={category === c.id}
                title={c.label}
              >
                {c.icon}
                {category === c.id && <span>{c.label}</span>}
              </button>
            ))}
          </div>
          {!rulesOpen && mode === 'games' && (
            <div
              className="leaderboard-period-tabs"
              role="group"
              aria-label="Game leaderboard metric"
            >
              {(['wins', 'points'] as const).map((metric) => (
                <button
                  key={metric}
                  type="button"
                  className={`leaderboard-period-pill ${gameMetric === metric ? 'active' : ''}`}
                  onClick={() => setGameMetric(metric)}
                  aria-pressed={gameMetric === metric}
                >
                  {metric === 'wins' ? 'Wins' : 'Points'}
                </button>
              ))}
            </div>
          )}
          {!rulesOpen && mode !== 'games' && (
            <div
              className="leaderboard-period-tabs"
              role="group"
              aria-label="Leaderboard period"
            >
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`leaderboard-period-pill ${period === p.id ? 'active' : ''}`}
                  onClick={() => setPeriod(p.id)}
                  aria-pressed={period === p.id}
                  disabled={
                    (category === 'gifts' ||
                      category === 'likes' ||
                      category === 'level') &&
                    p.id !== 'all_time'
                  }
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {rulesOpen ? (
          <section
            className="leaderboard-rules-page"
            aria-live="polite"
            aria-label={`${activeCategory.label} ranking rules`}
          >
            <div className="leaderboard-rules-heading">
              <Info size={17} aria-hidden="true" />
              <h3>How the points work</h3>
            </div>
            <p className="leaderboard-rules-hint">
              Choose a category above to see how its ranking works.
            </p>
            <h4>{activeCategory.label}</h4>
            <p>{categoryRule}</p>
          </section>
        ) : (
          <>
            {loadError && (
              <p className="leaderboard-load-error" role="alert">
                {loadError}
              </p>
            )}
            <div
              className="leaderboard-top-three"
              aria-label="Top three members"
            >
              {podium.map((row) => {
                const medalTone = getMedalTone(row.rank);
                const isCurrentUser = row.user.id === session.user.id;
                return (
                  <button
                    key={row.user.id}
                    type="button"
                    className={`leaderboard-podium-member leaderboard-podium-member--${medalTone}`}
                    onClick={() => onOpenProfile(row.user.id)}
                    aria-label={
                      category === 'streak'
                        ? `View ${row.user.username}'s profile, rank ${row.rank}, longest streak ${row.score} days, current streak ${row.currentStreak ?? 0} days`
                        : `View ${row.user.username}'s profile, rank ${row.rank}`
                    }
                  >
                    <span className="leaderboard-podium-avatar">
                      <Crown
                        className="leaderboard-podium-crown"
                        size={row.rank === 1 ? 23 : 18}
                        aria-hidden="true"
                      />
                      <UserAvatar
                        src={row.user.avatarUrl}
                        name={row.user.username}
                        size={row.rank === 1 ? 78 : 60}
                        crop={row.user.avatarCrop}
                      />
                      <span className="leaderboard-podium-rank">
                        {row.rank}
                      </span>
                    </span>
                    <span className="leaderboard-podium-place">
                      {row.rank === 1
                        ? 'Champion'
                        : row.rank === 2
                          ? 'Runner-up'
                          : 'Third place'}
                    </span>
                    <span
                      className={`leaderboard-podium-name${isCurrentUser ? ' is-current-user' : ''}`}
                    >
                      {isCurrentUser ? 'You' : row.user.username}
                    </span>
                    <span
                      className={`leaderboard-podium-score${category === 'streak' ? ' is-streak' : ''}${category === 'gold' ? ' is-gold' : ''}`}
                      aria-label={
                        category === 'streak'
                          ? `Longest streak: ${row.score} days. Current streak: ${row.currentStreak ?? 0} days`
                          : category === 'gold'
                            ? `Current Gold balance ${currentGoldLabel(row)}. Overall Gold earned ${earnedGoldLabel(row)}`
                            : `${scoreLabel(row.score)} ${activeMetricLabel}`
                      }
                    >
                      <span>
                        <Sparkles size={12} />
                        {category === 'streak'
                          ? `${row.score}d`
                          : category === 'gold'
                            ? currentGoldLabel(row)
                            : scoreLabel(row.score)}
                        {scoreUnit && ` ${scoreUnit}`}
                      </span>
                      {category === 'gold' && (
                        <span className="leaderboard-podium-earned">
                          Earned overall {earnedGoldLabel(row)}
                        </span>
                      )}
                      {category === 'streak' && (
                        <span className="leaderboard-podium-current-streak">
                          Current {row.currentStreak ?? 0}d
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="table-scroll leaderboard-table-scroll">
              <table className="data-table leaderboard-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Member</th>
                    <th style={{ textAlign: 'right' }}>
                      {category === 'streak'
                        ? 'Streak'
                        : category === 'gold'
                          ? 'Current Gold · Earned Overall'
                          : activeMetricLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {remainingEntries.map((row) => {
                    const isCurrentUser = row.user.id === session.user.id;
                    return (
                      <tr
                        key={row.user.id}
                        className={
                          isCurrentUser
                            ? 'leaderboard-table-row--you'
                            : undefined
                        }
                        onClick={() => onOpenProfile(row.user.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td className="leaderboard-rank-cell">
                          <span className="leaderboard-rank-badge">
                            #{row.rank}
                          </span>
                        </td>
                        <td>
                          <div className="leaderboard-table-member">
                            <UserAvatar
                              src={row.user.avatarUrl}
                              name={row.user.username}
                              size={26}
                              role={row.user.role}
                              gender={row.user.gender}
                              crop={row.user.avatarCrop}
                            />
                            <div className="leaderboard-table-identity">
                              <div className="leaderboard-table-name">
                                {row.user.username}
                              </div>
                              <div className="leaderboard-table-username">
                                {row.user.username}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          style={{
                            textAlign: 'right',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {category === 'streak' ? (
                            <div className="leaderboard-streak-cell">
                              <strong>🔥 {row.score}d</strong>
                              <small>Current {row.currentStreak ?? 0}d</small>
                            </div>
                          ) : category === 'gold' ? (
                            <div className="leaderboard-gold-cell">
                              <strong>{currentGoldLabel(row)}</strong>
                              <small>Earned {earnedGoldLabel(row)}</small>
                            </div>
                          ) : (
                            scoreLabel(row.score)
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
