import { useCallback, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  MessageSquareHeart,
  Music,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  apiRequest,
  getTemporaryAccessInfo,
  persistTemporaryAccessInfo,
} from '../lib/api';
import { TemporaryAccessScreen } from './TemporaryAccessScreen';
import type {
  AgeRange,
  GenderIdentity,
  SessionState,
  TemporaryAccessInfo,
} from '../types';

interface AuthGateProps {
  onAuthenticated: (session: SessionState) => void;
  apiOnline: boolean;
}

const FEATURES = [
  {
    icon: <MessageSquareHeart size={19} color="#6b46ff" />,
    tone: 'iris',
    title: 'Public Lounge',
    desc: '500 live messages, mentions, stickers, GIFs and YouTube.',
  },
  {
    icon: <MessageCircle size={19} color="#0fa98c" />,
    tone: 'mint',
    title: 'Private Messages',
    desc: 'Private chats with 100-message history, unread status and clear chat.',
  },
  {
    icon: <Trophy size={19} color="#d97706" />,
    tone: 'solar',
    title: 'Leaderboards & Gold',
    desc: 'Weekly, monthly and all-time ranks with capped rewards.',
  },
  {
    icon: <Music size={19} color="#db2777" />,
    tone: 'coral',
    title: 'Ranked BGM & Safety',
    desc: 'Ranked profile music with server-enforced permissions.',
  },
];

type RegistrationAgeRange = AgeRange | 'UNDER_18';

const REGISTRATION_AGE_RANGES: Array<[RegistrationAgeRange, string]> = [
  ['UNDER_18', 'Below 18'],
  ['18-24', '18-24'],
  ['25-34', '25-34'],
  ['35-44', '35-44'],
  ['45-49', '45-49'],
  ['50+', '50+'],
];

const GENDER_OPTIONS: Array<[GenderIdentity, string]> = [
  ['WOMAN', 'Woman'],
  ['MAN', 'Man'],
  ['NON_BINARY', 'Non-binary'],
  ['SELF_DESCRIBED', 'Self-described'],
  ['PREFER_NOT_TO_SAY', 'Prefer not to say'],
];

export function AuthGate({ onAuthenticated, apiOnline }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'guest' | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [ageRange, setAgeRange] = useState<RegistrationAgeRange | ''>('');
  const [gender, setGender] = useState<GenderIdentity | ''>('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showUnderageConfirmation, setShowUnderageConfirmation] =
    useState(false);
  const [temporaryAccess, setTemporaryAccess] =
    useState<TemporaryAccessInfo | null>(null);

  const clearTemporaryAccess = useCallback(() => {
    persistTemporaryAccessInfo(null);
    setTemporaryAccess(null);
  }, []);

  function openAuth(mode: 'login' | 'register' | 'guest') {
    setError('');
    setShowPassword(false);
    setShowUnderageConfirmation(false);
    setAgeRange('');
    setGender('');
    setMode((current) => (current === mode ? null : mode));
  }

  function renderDemographicFields(prefix: string) {
    return (
      <div className="auth-demographic-fields">
        <div className="field-group">
          <label className="field-label" htmlFor={`${prefix}-age-range`}>
            Age range
          </label>
          <select
            id={`${prefix}-age-range`}
            className="input pill-input"
            value={ageRange}
            onChange={(event) => {
              const selectedRange = REGISTRATION_AGE_RANGES.find(
                ([value]) => value === event.target.value,
              )?.[0];
              if (!selectedRange) {
                setAgeRange('');
              } else if (selectedRange === 'UNDER_18') {
                setShowUnderageConfirmation(true);
              } else {
                setAgeRange(selectedRange);
              }
            }}
            required
          >
            <option value="">Select age range</option>
            {REGISTRATION_AGE_RANGES.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field-group">
          <label className="field-label" htmlFor={`${prefix}-gender`}>
            Gender
          </label>
          <select
            id={`${prefix}-gender`}
            className="input pill-input"
            value={gender}
            onChange={(event) => {
              const selectedGender = GENDER_OPTIONS.find(
                ([value]) => value === event.target.value,
              )?.[0];
              setGender(selectedGender ?? '');
            }}
            required
          >
            <option value="">Select gender</option>
            {GENDER_OPTIONS.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  async function confirmUnderage() {
    if (mode !== 'register' && mode !== 'guest') return;
    setError('');
    setLoading(true);
    try {
      await apiRequest('/api/auth/underage-block', {
        method: 'POST',
        body: { source: mode, confirmed: true },
      });
      setError('The under-18 access block could not be confirmed. Try again.');
    } catch (err) {
      const access = getTemporaryAccessInfo(err);
      if (access) {
        persistTemporaryAccessInfo(access);
        setTemporaryAccess(access);
        setShowUnderageConfirmation(false);
      } else {
        setError(err instanceof Error ? err.message : 'Could not confirm age');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mode) return;
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const session = await apiRequest<SessionState>('/api/auth/login', {
          method: 'POST',
          body: { identifier, password },
        });
        onAuthenticated(session);
      } else if (mode === 'register') {
        const session = await apiRequest<SessionState>('/api/auth/register', {
          method: 'POST',
          body: { username, email, displayName, password, ageRange, gender },
        });
        onAuthenticated(session);
      } else {
        const session = await apiRequest<SessionState>('/api/auth/guest', {
          method: 'POST',
          body: { nickname: guestName, ageRange, gender },
        });
        onAuthenticated(session);
      }
    } catch (err) {
      const access = getTemporaryAccessInfo(err);
      if (access) {
        persistTemporaryAccessInfo(access);
        setTemporaryAccess(access);
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed');
      }
    } finally {
      setLoading(false);
    }
  }

  if (temporaryAccess) {
    return (
      <TemporaryAccessScreen
        access={temporaryAccess}
        onReturnToSignIn={clearTemporaryAccess}
      />
    );
  }

  return (
    <div className="alien-landing">
      {/* Ambient Drifting Bioluminescent Nebulas */}
      <div className="nebula-backdrop" aria-hidden="true">
        <span className="nebula-orb orb-a" />
        <span className="nebula-orb orb-b" />
        <span className="nebula-orb orb-c" />
      </div>

      <main className="alien-landing-inner">
        {/* 1. TOP: CHATNAME + TAGLINE + SHORT POSITIVE DESCRIPTION */}
        <header className="alien-hero anim-rise-1">
          <div className="alien-status-pill">
            <span
              className={`status-dot ${apiOnline ? 'online' : 'offline'}`}
            />
            <span>{apiOnline ? 'Signal Active' : 'Tuning Signal...'}</span>
          </div>

          <div className="alien-brand-lockup">
            <div className="alien-orbital-emblem" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="52" height="52">
                <defs>
                  <linearGradient id="yazhiOrb" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#7b5cff" />
                    <stop offset="100%" stopColor="#14c8a8" />
                  </linearGradient>
                </defs>
                <ellipse
                  cx="32"
                  cy="34"
                  rx="26"
                  ry="10"
                  fill="none"
                  stroke="url(#yazhiOrb)"
                  strokeWidth="2.5"
                  strokeOpacity="0.45"
                  className="topbar-brand-orbit"
                  transform="rotate(-18 32 34)"
                />
                <path
                  d="M32 10 C45 10, 52 20, 50 33 C48 46, 38 52, 29 51 C18 50, 12 41, 14 29 C16 17, 23 10, 32 10 Z"
                  fill="url(#yazhiOrb)"
                />
                <circle cx="26" cy="29" r="3.2" fill="#ffffff" />
                <circle cx="38" cy="29" r="3.2" fill="#ffffff" />
                <path
                  d="M27 37 Q32 41 37 37"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              <span className="orbital-satellite" />
            </div>

            <div>
              <h1 className="alien-chatname">yazhichat</h1>
              <p className="alien-tagline">
                <Sparkles size={13} /> Signals from a warmer orbit
              </p>
            </div>
          </div>

          <p className="alien-positive-desc">
            A bright, welcoming space to meet friends in real time — share
            spontaneous thoughts, music, stickers, and kind moments across a
            calm cosmic lounge.
          </p>
        </header>

        {/* 2. LOGIN / REGISTER / GUEST POD */}
        <section
          className="alien-auth-pod anim-rise-2"
          aria-label="Account access"
        >
          <div
            className="segmented-tabs"
            role="group"
            aria-label="Choose how to join"
          >
            <button
              type="button"
              className={`segmented-tab ${mode === 'login' ? 'active' : ''}`}
              aria-expanded={mode === 'login'}
              aria-controls="auth-inline-panel"
              onClick={() => openAuth('login')}
            >
              <KeyRound size={13} /> Sign In
            </button>
            <button
              type="button"
              className={`segmented-tab ${mode === 'register' ? 'active' : ''}`}
              aria-expanded={mode === 'register'}
              aria-controls="auth-inline-panel"
              onClick={() => openAuth('register')}
            >
              <UserPlus size={13} /> Register
            </button>
            <button
              type="button"
              className={`segmented-tab ${mode === 'guest' ? 'active' : ''}`}
              aria-expanded={mode === 'guest'}
              aria-controls="auth-inline-panel"
              onClick={() => openAuth('guest')}
            >
              <Users size={13} /> Guest
            </button>
          </div>

          <div
            id="auth-inline-panel"
            className="auth-inline-panel"
            aria-labelledby="auth-inline-title"
            hidden={!mode}
          >
            {mode && (
              <>
                <h2 id="auth-inline-title" className="auth-inline-title">
                  {mode === 'login'
                    ? 'Sign In'
                    : mode === 'register'
                      ? 'Create Account'
                      : 'Join as Guest'}
                </h2>
                <form onSubmit={handleSubmit} className="auth-form">
                  {mode === 'login' && (
                    <>
                      <div className="field-group">
                        <label
                          className="field-label"
                          htmlFor="auth-identifier"
                        >
                          Email or Username
                        </label>
                        <input
                          id="auth-identifier"
                          className="input pill-input"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="you@gmail.com or username"
                          autoComplete="username"
                          required
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="auth-password">
                          Password
                        </label>
                        <div className="password-input-wrap">
                          <input
                            id="auth-password"
                            type={showPassword ? 'text' : 'password'}
                            className="input pill-input"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter your password"
                            autoComplete="current-password"
                            required
                          />
                          <button
                            type="button"
                            className="password-visibility-btn"
                            aria-label={
                              showPassword ? 'Hide password' : 'Show password'
                            }
                            aria-pressed={showPassword}
                            onClick={() =>
                              setShowPassword((visible) => !visible)
                            }
                          >
                            {showPassword ? (
                              <EyeOff size={17} />
                            ) : (
                              <Eye size={17} />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {mode === 'register' && (
                    <>
                      <div className="field-group">
                        <label
                          className="field-label"
                          htmlFor="reg-displayname"
                        >
                          Display Name
                        </label>
                        <input
                          id="reg-displayname"
                          className="input pill-input"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="How others see you"
                          required
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="reg-username">
                          Username
                        </label>
                        <input
                          id="reg-username"
                          className="input pill-input"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Unique username"
                          autoComplete="username"
                          required
                        />
                      </div>
                      <div className="field-group">
                        <label className="field-label" htmlFor="reg-email">
                          Email
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          className="input pill-input"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@gmail.com"
                          autoComplete="email"
                          required
                        />
                      </div>
                      {renderDemographicFields('reg')}
                      <div className="field-group">
                        <label className="field-label" htmlFor="reg-password">
                          Password
                        </label>
                        <div className="password-input-wrap">
                          <input
                            id="reg-password"
                            type={showPassword ? 'text' : 'password'}
                            className="input pill-input"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            autoComplete="new-password"
                            minLength={6}
                            required
                          />
                          <button
                            type="button"
                            className="password-visibility-btn"
                            aria-label={
                              showPassword ? 'Hide password' : 'Show password'
                            }
                            aria-pressed={showPassword}
                            onClick={() =>
                              setShowPassword((visible) => !visible)
                            }
                          >
                            {showPassword ? (
                              <EyeOff size={17} />
                            ) : (
                              <Eye size={17} />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {mode === 'guest' && (
                    <>
                      <div className="field-group">
                        <label className="field-label" htmlFor="auth-guest">
                          Guest Nickname
                        </label>
                        <input
                          id="auth-guest"
                          className="input pill-input"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Pick a temporary nickname"
                          required
                        />
                        <span className="field-hint">
                          Drop into the public lounge right away. Create an
                          account later for private messages, Gold, and Ranked
                          BGM.
                        </span>
                      </div>
                      {renderDemographicFields('guest')}
                    </>
                  )}

                  {error && <div className="form-error">{error}</div>}

                  <button
                    type="submit"
                    className="btn-primary alien-submit-btn"
                    disabled={loading}
                    style={{ width: '100%' }}
                  >
                    {loading
                      ? 'Connecting...'
                      : mode === 'login'
                        ? 'Beam into YazhiChat'
                        : mode === 'register'
                          ? 'Create Account & Enter'
                          : 'Join Lounge as Guest'}
                    <ArrowRight size={15} />
                  </button>
                </form>
                {showUnderageConfirmation && (
                  <div
                    className="underage-confirm-backdrop"
                    role="alertdialog"
                    aria-modal="true"
                    aria-labelledby="underage-confirm-title"
                    aria-describedby="underage-confirm-copy"
                  >
                    <section className="underage-confirm-card">
                      <div className="underage-confirm-icon" aria-hidden="true">
                        <AlertTriangle size={20} />
                      </div>
                      <h3 id="underage-confirm-title">
                        Confirm your age
                      </h3>
                      <p id="underage-confirm-copy">
                        Are you sure that you are under 18? Confirming will
                        permanently block access from this browser until an
                        owner restores the block. The room for under-18 users is
                        under development; check back later.
                      </p>
                      <p className="underage-confirm-disclosure">
                        This block uses a random browser identifier. It cannot
                        reliably identify the same hardware in other browsers
                        or after site data is cleared.
                      </p>
                      <div className="underage-confirm-actions">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setShowUnderageConfirmation(false)}
                          disabled={loading}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => void confirmUnderage()}
                          disabled={loading}
                        >
                          {loading ? 'Applying block…' : 'Yes, I am under 18'}
                        </button>
                      </div>
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* 3. FEATURES LISTED ONE BELOW ANOTHER IN ORGANIC CAPSULES */}
        <section
          className="alien-features-stack anim-rise-3"
          aria-label="Platform features"
        >
          <div className="alien-section-label">INSIDE THE ORBIT</div>
          {FEATURES.map((feat, idx) => (
            <article
              key={feat.title}
              className="alien-feature-capsule"
              style={{ animationDelay: `${0.12 + idx * 0.08}s` }}
            >
              <div className={`alien-capsule-orb ${feat.tone}`}>
                {feat.icon}
              </div>
              <div className="alien-capsule-copy">
                <h2>{feat.title}</h2>
                <p>{feat.desc}</p>
              </div>
            </article>
          ))}
        </section>

        {/* 4. AT LAST: COPYRIGHT AND WARNINGS */}
        <footer className="alien-footer-pod anim-rise-4">
          <div className="alien-warning-row">
            <AlertTriangle
              size={15}
              color="#d97706"
              style={{ flexShrink: 0, marginTop: 2 }}
            />
            <p>
              <strong>Community & Safety Notice:</strong> Public lounge messages
              are temporary (latest 500 in live memory). Never share passwords
              or sensitive personal details in public chat. Spam, harassment,
              and unsafe links are moderated under active community rules.
            </p>
          </div>
          <div className="alien-copyright-row">
            <span>© 2026 YazhiChat · All rights reserved.</span>
            <span>Realtime Community Platform</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
