import { useState } from 'react';
import { apiRequest } from '../lib/api';
import type { SessionState } from '../types';
import yazhiChatLogo from '../assets/yazhichat-logo.svg';
import { MediaTransferIndicator } from './MediaTransferIndicator';

export function MaintenanceScreen({
  onAuthenticated,
}: {
  onAuthenticated: (session: SessionState) => void;
}) {
  const [username, setUsername] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [secretPassword, setSecretPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function enterStaffRoom(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await apiRequest<SessionState>(
        '/api/auth/staff-room-login',
        {
          method: 'POST',
          body: { username, accountPassword, secretPassword },
        },
      );
      onAuthenticated(session);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Staff sign-in could not be completed',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="maintenance-gate">
      <section className="maintenance-card" aria-labelledby="maintenance-title">
        <header className="maintenance-brand">
          <img src={yazhiChatLogo} alt="" aria-hidden="true" />
          <div className="maintenance-brand-copy">
            <strong>YazhiChat</strong>
            <span className="maintenance-status">
              <span aria-hidden="true" />
              Maintenance in progress
            </span>
          </div>
        </header>
        <div className="maintenance-message">
          <p className="maintenance-eyebrow">Service update</p>
          <h1 id="maintenance-title">We’ll be back soon</h1>
          <p>
            YazhiChat is temporarily under maintenance. The public lounge will
            reopen when work is complete.
          </p>
        </div>
        <aside
          className="maintenance-staff-note"
          aria-labelledby="maintenance-staff-title"
        >
          <strong id="maintenance-staff-title">Staff Lounge</strong>
          <p>
            Authorized staff can continue the discussion here. Sign in with your
            username, account password, and the secret from the owner.
          </p>
        </aside>
        <form className="maintenance-login" onSubmit={enterStaffRoom}>
          <label>
            <span>Username</span>
            <input
              autoComplete="username"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          <label>
            <span>Account password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={accountPassword}
              onChange={(event) => setAccountPassword(event.target.value)}
            />
          </label>
          <label>
            <span>Owner’s staff secret</span>
            <input
              type="password"
              autoComplete="off"
              required
              value={secretPassword}
              onChange={(event) => setSecretPassword(event.target.value)}
            />
          </label>
          {error && (
            <p className="maintenance-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="btn-primary"
            disabled={loading}
            aria-label={loading ? 'Checking staff access' : undefined}
          >
            {loading ? <MediaTransferIndicator /> : 'Enter Staff Lounge'}
          </button>
        </form>
      </section>
    </main>
  );
}
