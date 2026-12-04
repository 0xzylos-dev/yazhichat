import { useEffect, useState } from 'react';
import { Ban } from 'lucide-react';

interface MutedChatNoticeProps {
  mutedUntil?: string;
}

function getRemainingSeconds(mutedUntil?: string): number | null {
  if (!mutedUntil) return null;
  const endTime = Date.parse(mutedUntil);
  if (!Number.isFinite(endTime)) return null;
  return Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
}

function formatRemainingTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export function MutedChatNotice({ mutedUntil }: MutedChatNoticeProps) {
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    getRemainingSeconds(mutedUntil),
  );

  useEffect(() => {
    const updateRemainingTime = () =>
      setRemainingSeconds(getRemainingSeconds(mutedUntil));
    updateRemainingTime();
    const timer = window.setInterval(updateRemainingTime, 1000);
    return () => window.clearInterval(timer);
  }, [mutedUntil]);

  return (
    <div className="chat-muted-notice" role="status" aria-live="polite">
      <Ban size={18} aria-hidden="true" />
      <span>
        <strong>You are muted</strong>
        <small>
          {remainingSeconds === null
            ? 'You cannot send messages right now.'
            : remainingSeconds === 0
              ? 'Your mute has expired. Chat access is being restored.'
              : `You can chat again in ${formatRemainingTime(remainingSeconds)}.`}
        </small>
      </span>
    </div>
  );
}
