import { useEffect, useState } from 'react';
import { Clock3, ShieldAlert } from 'lucide-react';
import {
  apiRequest,
  getTemporaryAccessInfo,
  persistTemporaryAccessInfo,
} from '../lib/api';
import type { TemporaryAccessInfo } from '../types';

interface TemporaryAccessScreenProps {
  access: TemporaryAccessInfo;
  onReturnToSignIn: () => void;
}

function formatRemaining(milliseconds: number): string {
  const totalSeconds = Math.ceil(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [
    ...(days ? [`${days}d`] : []),
    ...(days || hours ? [`${hours}h`] : []),
    `${minutes}m`,
    `${seconds}s`,
  ].join(' ');
}

export function TemporaryAccessScreen({
  access,
  onReturnToSignIn,
}: TemporaryAccessScreenProps) {
  const [remaining, setRemaining] = useState(() =>
    access.until ? Math.max(0, Date.parse(access.until) - Date.now()) : 0,
  );

  useEffect(() => {
    const until = access.until;
    if (!until) return;
    const updateRemaining = () => {
      const next = Math.max(0, Date.parse(until) - Date.now());
      setRemaining(next);
      if (next === 0) onReturnToSignIn();
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [access.until, onReturnToSignIn]);

  const isKick = access.kind === 'kick';
  const isUnderageBan = access.kind === 'underage_ban';
  const [checkError, setCheckError] = useState('');

  async function checkAccessAgain() {
    setCheckError('');
    if (isUnderageBan) {
      try {
        await apiRequest('/api/auth/access-check');
        persistTemporaryAccessInfo(null);
      } catch (error) {
        const currentAccess = getTemporaryAccessInfo(error);
        if (currentAccess) {
          persistTemporaryAccessInfo(currentAccess);
        }
        setCheckError(
          error instanceof Error ? error.message : 'Could not check access',
        );
        return;
      }
    }
    onReturnToSignIn();
  }

  return (
    <main className="temporary-access-screen">
      <section className="temporary-access-card" aria-live="polite">
        <div className="temporary-access-icon" aria-hidden="true">
          {isKick ? <Clock3 size={25} /> : <ShieldAlert size={25} />}
        </div>
        <p className="temporary-access-eyebrow">YazhiChat account notice</p>
        <h1>
          {isUnderageBan
            ? 'Not allowed'
            : isKick
              ? 'Temporary kick'
              : 'Temporary restriction'}
        </h1>
        <p className="temporary-access-copy">
          {isUnderageBan
            ? 'Access is blocked because you confirmed that you are under 18.'
            : isKick
              ? 'You cannot enter the community until this temporary kick ends.'
              : 'Your account is temporarily restricted from signing in.'}
        </p>
        <div className="temporary-access-reason">
          <strong>Reason</strong>
          <p>{access.reason}</p>
        </div>
        {isUnderageBan ? (
          <p className="temporary-access-until">
            A room for under-18 users is under development. Check back later.
          </p>
        ) : (
          <>
            <div className="temporary-access-countdown">
              <span>Access available in</span>
              <strong>{formatRemaining(remaining)}</strong>
            </div>
            <p className="temporary-access-until">
              You can sign in after {new Date(access.until!).toLocaleString()}.
            </p>
          </>
        )}
        <button
          type="button"
          className="btn-primary temporary-access-retry"
          onClick={() => void checkAccessAgain()}
        >
          {isUnderageBan ? 'Check access status' : 'Check access again'}
        </button>
        {checkError && <p className="form-error">{checkError}</p>}
        {!isUnderageBan && (
          <p className="temporary-access-hint">
            If staff have already lifted this action, return to sign in and try
            again now.
          </p>
        )}
      </section>
    </main>
  );
}
