import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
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
  X,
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
  onAuthenticated: (
    session: SessionState,
    source: 'login' | 'register' | 'guest',
  ) => void;
  apiOnline: boolean;
}

const FEATURES = [
  {
    icon: <MessageSquareHeart size={19} color="#4776b5" />,
    tone: 'iris',
    title: 'Public Lounge',
  },
  {
    icon: <MessageCircle size={19} color="#0fa98c" />,
    tone: 'mint',
    title: 'Private Chats',
  },
  {
    icon: <Trophy size={19} color="#d97706" />,
    tone: 'solar',
    title: 'Gold & Rankings',
  },
  {
    icon: <Music size={19} color="#db2777" />,
    tone: 'coral',
    title: 'Music & Safety',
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

interface ThemedSelectProps {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}

interface SelectMenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function ThemedSelect({
  id,
  label,
  value,
  placeholder,
  options,
  onChange,
}: ThemedSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] =
    useState<SelectMenuPosition | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuOptions: Array<[string, string]> = [['', placeholder], ...options];
  const selectedIndex = menuOptions.findIndex(
    ([optionValue]) => optionValue === value,
  );
  const selectedLabel =
    menuOptions.find(([optionValue]) => optionValue === value)?.[1] ??
    placeholder;
  const activeOptionId = `${id}-option-${activeIndex}`;

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  function openMenu(index = selectedIndex >= 0 ? selectedIndex : 0) {
    const triggerBounds = triggerRef.current?.getBoundingClientRect();
    if (!triggerBounds) return;

    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const maxHeight = Math.min(
      menuOptions.length * 40 + 12,
      320,
      viewportHeight - 24,
    );
    const roomBelow = viewportHeight - triggerBounds.bottom - 12;
    const roomAbove = triggerBounds.top - 12;
    const openAbove = roomBelow < maxHeight && roomAbove > roomBelow;
    const preferredTop = openAbove
      ? triggerBounds.top - maxHeight - 8
      : triggerBounds.bottom + 8;
    const width = Math.min(triggerBounds.width, viewportWidth - 24);

    setMenuPosition({
      top: Math.min(Math.max(preferredTop, 12), viewportHeight - maxHeight - 12),
      left: Math.min(
        Math.max(triggerBounds.left, 12),
        viewportWidth - width - 12,
      ),
      width,
      maxHeight,
    });
    setActiveIndex(Math.min(Math.max(index, 0), menuOptions.length - 1));
    setIsOpen(true);
  }

  function chooseOption(index: number) {
    const selectedOption = menuOptions[index];
    if (!selectedOption) return;
    onChange(selectedOption[0]);
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (isOpen) {
        setActiveIndex((current) =>
          Math.min(Math.max(current + direction, 0), menuOptions.length - 1),
        );
      } else {
        const start =
          selectedIndex >= 0
            ? selectedIndex + direction
            : direction > 0
              ? 0
              : menuOptions.length - 1;
        openMenu(Math.min(Math.max(start, 0), menuOptions.length - 1));
      }
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const index = event.key === 'Home' ? 0 : menuOptions.length - 1;
      if (isOpen) setActiveIndex(index);
      else openMenu(index);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (isOpen) chooseOption(activeIndex);
      else openMenu();
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setIsOpen(false);
    } else if (event.key === 'Tab' && isOpen) {
      setIsOpen(false);
    }
  }

  return (
    <div className="auth-select-wrap" ref={containerRef}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        className={`input pill-input auth-select ${value ? '' : 'is-placeholder'}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={isOpen ? activeOptionId : undefined}
        aria-required="true"
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span>{selectedLabel}</span>
        <span className="auth-select-chevron" aria-hidden="true" />
      </button>
      {isOpen &&
        createPortal(
          <>
            <div className="auth-select-backdrop" aria-hidden="true" />
            <div
              ref={menuRef}
              id={`${id}-listbox`}
              className="auth-select-menu"
              role="listbox"
              aria-label={label}
              style={menuPosition ?? undefined}
            >
              {menuOptions.map(([optionValue, optionLabel], index) => (
                <div
                  id={`${id}-option-${index}`}
                  key={optionValue}
                  className={`auth-select-option ${activeIndex === index ? 'active' : ''}`}
                  role="option"
                  aria-selected={value === optionValue}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => chooseOption(index)}
                >
                  <span>{optionLabel}</span>
                  {value === optionValue && (
                    <Check size={16} aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

export function AuthGate({ onAuthenticated, apiOnline }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'guest' | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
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
          <ThemedSelect
            id={`${prefix}-age-range`}
            value={ageRange}
            label="Age range"
            placeholder="Select age range"
            options={REGISTRATION_AGE_RANGES}
            onChange={(value) => {
              const selectedRange = REGISTRATION_AGE_RANGES.find(
                ([optionValue]) => optionValue === value,
              )?.[0];
              if (!selectedRange) {
                setAgeRange('');
              } else if (selectedRange === 'UNDER_18') {
                setShowUnderageConfirmation(true);
              } else {
                setAgeRange(selectedRange);
              }
            }}
          />
        </div>
        <div className="field-group">
          <label className="field-label" htmlFor={`${prefix}-gender`}>
            Gender
          </label>
          <ThemedSelect
            id={`${prefix}-gender`}
            value={gender}
            label="Gender"
            placeholder="Select gender"
            options={GENDER_OPTIONS}
            onChange={(value) => {
              const selectedGender = GENDER_OPTIONS.find(
                ([optionValue]) => optionValue === value,
              )?.[0];
              setGender(selectedGender ?? '');
            }}
          />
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
    if (mode !== 'login' && (!ageRange || !gender)) {
      setError('Choose an age range and gender to continue.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        const session = await apiRequest<SessionState>('/api/auth/login', {
          method: 'POST',
          body: { identifier, password },
        });
        onAuthenticated(session, 'login');
      } else if (mode === 'register') {
        const session = await apiRequest<SessionState>('/api/auth/register', {
          method: 'POST',
          body: { username, email, password, ageRange, gender },
        });
        onAuthenticated(session, 'register');
      } else {
        const session = await apiRequest<SessionState>('/api/auth/guest', {
          method: 'POST',
          body: { nickname: guestName, ageRange, gender },
        });
        onAuthenticated(session, 'guest');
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
              <h1 className="alien-chatname">YazhiChat</h1>
              <p className="alien-tagline">
                <Sparkles size={13} /> Signals from a warmer orbit
              </p>
            </div>
          </div>

          <p className="alien-positive-desc">
            Meet friends in real time. Share thoughts, music, stickers, and kind
            moments in a bright, calm cosmic lounge.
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
              className={`segmented-tab ${mode === 'login' ? 'active' : mode === null ? 'primary' : ''}`}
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

          {mode &&
            createPortal(
              <div
                id="auth-inline-panel"
                className="auth-inline-panel"
                aria-labelledby="auth-inline-title"
              >
                <span className="auth-sheet-handle" aria-hidden="true" />
                <div className="auth-inline-heading">
                  <h2 id="auth-inline-title" className="auth-inline-title">
                    {mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : 'Join as Guest'}
                  </h2>
                  <button
                    type="button"
                    className="auth-sheet-close"
                    aria-label="Close account form"
                    onClick={() => setMode(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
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
                          Join the public lounge now. Create an account later
                          for private chats, Gold, and ranked music.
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
                {showUnderageConfirmation &&
                  createPortal(
                    <div
                      className="underage-confirm-backdrop"
                      role="alertdialog"
                      aria-modal="true"
                      aria-labelledby="underage-confirm-title"
                      aria-describedby="underage-confirm-copy"
                    >
                      <section className="underage-confirm-card">
                        <div
                          className="underage-confirm-icon"
                          aria-hidden="true"
                        >
                          <AlertTriangle size={20} />
                        </div>
                        <h3 id="underage-confirm-title">Confirm your age</h3>
                        <p id="underage-confirm-copy">
                          Are you sure that you are under 18? Confirming will
                          permanently block access from this browser until an
                          owner restores the block. The room for under-18 users
                          is under development; check back later.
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
                    </div>,
                    document.body,
                  )}
              </div>,
              document.body,
            )}
        </section>

        {/* 3. A QUICK LOOK AROUND THE LOUNGE */}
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
              </div>
            </article>
          ))}
        </section>

        {/* 4. AT LAST: COPYRIGHT AND WARNINGS */}
        <footer className="alien-footer-pod anim-rise-4">
          <div className="alien-footer-content">
            <div className="alien-warning-row">
              <span className="alien-warning-icon" aria-hidden="true">
                <AlertTriangle size={16} />
              </span>
              <div className="alien-warning-copy">
                <strong>Community &amp; Safety</strong>
                <p>
                  Be kind. Keep personal details private. Help keep the lounge
                  welcoming.
                </p>
              </div>
            </div>
            <div className="alien-copyright-row">
              <span>© 2026 YazhiChat · All rights reserved.</span>
              <span>Realtime Community Platform</span>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
