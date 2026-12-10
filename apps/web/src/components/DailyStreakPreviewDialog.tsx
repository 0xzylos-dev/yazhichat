import { createPortal } from 'react-dom';
import { Coins, Flame, Sparkles } from 'lucide-react';

const DAILY_CHECK_IN_REWARD = 25;

export function DailyStreakPreviewDialog({
  onClaim,
  currentStreakDays,
  goldBalance,
  dailyReward = DAILY_CHECK_IN_REWARD,
  isInterrupted = false,
  canRestore = false,
  claiming = false,
  error = '',
}: {
  onClaim: (action: 'claim' | 'restore' | 'reset') => void | Promise<void>;
  currentStreakDays: number;
  goldBalance: number;
  dailyReward?: number;
  isInterrupted?: boolean;
  canRestore?: boolean;
  claiming?: boolean;
  error?: string;
}) {
  const completedDaysInCycle = currentStreakDays % 7;
  const missedCycleDay = completedDaysInCycle;
  const todayCycleDay = (missedCycleDay + Number(isInterrupted)) % 7;

  return createPortal(
    <div className="gift-notification-backdrop daily-streak-backdrop">
      <section
        className="gift-notification-dialog daily-streak-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-streak-title"
        aria-describedby="daily-streak-description"
      >
        <header className="gift-notification-dialog-header">
          <span>
            <Flame size={17} aria-hidden="true" /> Daily streak check-in
          </span>
        </header>
        <div className="gift-reveal-stage daily-streak-stage" aria-hidden="true">
          <Sparkles className="gift-reveal-sparkle sparkle-one" />
          <Sparkles className="gift-reveal-sparkle sparkle-two" />
          <Sparkles className="gift-reveal-sparkle sparkle-three" />
          <div className="gift-reveal-orbit" />
          <div className="daily-streak-flame">
            <Flame size={82} strokeWidth={1.5} />
          </div>
        </div>
        <strong id="daily-streak-title" className="gift-reveal-name">
          {isInterrupted
            ? `Your ${currentStreakDays}-day streak was interrupted`
            : `Check in for Day ${currentStreakDays + 1}`}
        </strong>
        <p id="daily-streak-description" className="gift-reveal-from">
          {isInterrupted
            ? canRestore
              ? `You missed Day ${currentStreakDays + 1}. Restore it before checking in for Day ${currentStreakDays + 2}, or start again.`
              : `Your ${currentStreakDays}-day streak ended. Start again today from Day 1.`
            : 'Claim today’s check-in to keep your streak going.'}
        </p>
        <div className="daily-streak-summary">
          <Flame size={16} aria-hidden="true" />
          <strong>{currentStreakDays} days</strong>
          <span>{isInterrupted ? 'last streak' : 'current streak'}</span>
          <span className="daily-streak-gold-balance">
            {goldBalance.toLocaleString()} Gold
          </span>
        </div>
        <div className="daily-streak-week" aria-label="Seven-day reward cycle">
          {Array.from({ length: 7 }, (_, index) => (
            <span
              key={index}
              className={
                index < completedDaysInCycle
                  ? 'is-complete'
                  : isInterrupted && index === missedCycleDay
                    ? 'is-missed'
                    : index === todayCycleDay
                    ? 'is-today'
                    : ''
              }
              aria-label={`Cycle day ${index + 1}${index < completedDaysInCycle ? ', completed' : isInterrupted && index === missedCycleDay ? ', missed' : index === todayCycleDay ? ', today' : ''}`}
            >
              {index < completedDaysInCycle
                ? '✓'
                : isInterrupted && index === missedCycleDay
                  ? '×'
                : index + 1}
            </span>
          ))}
        </div>
        <button
          type="button"
          className="btn-primary daily-streak-claim"
          disabled={claiming}
          onClick={() => onClaim(isInterrupted ? (canRestore ? 'restore' : 'reset') : 'claim')}
        >
          <Coins size={17} aria-hidden="true" />
          {claiming
            ? 'Claiming…'
            : isInterrupted && canRestore
              ? `Restore · −2,500 / +${dailyReward} Gold`
              : isInterrupted
                ? `Claim today · Start from Day 1 · +${dailyReward} Gold`
                : `Claim Day ${currentStreakDays + 1} · +${dailyReward} Gold`}
        </button>
        {isInterrupted && canRestore && (
          <button
            type="button"
            className="btn-secondary daily-streak-reset"
            disabled={claiming}
            onClick={() => onClaim('reset')}
          >
            Start over · Claim +{dailyReward} Gold
          </button>
        )}
        {error && <p className="daily-streak-error" role="alert">{error}</p>}
      </section>
    </div>,
    document.body,
  );
}
