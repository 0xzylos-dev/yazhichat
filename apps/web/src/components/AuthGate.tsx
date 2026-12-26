import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gamepad2,
  Gift,
  Image,
  KeyRound,
  MessageCircle,
  MessageSquareHeart,
  Music,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserRound,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { MediaTransferIndicator } from './MediaTransferIndicator';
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
    title: 'Real-time public lounge',
    description:
      'Drop into the shared lounge and join conversations as they happen.',
  },
  {
    icon: <MessageCircle size={19} color="#0fa98c" />,
    tone: 'mint',
    title: 'Private chats & friends',
    description:
      'Continue one-to-one conversations and keep up with friend requests.',
  },
  {
    icon: <Users size={19} color="#4776b5" />,
    tone: 'iris',
    title: 'Communities & rooms',
    description: 'Find shared spaces and take part in community conversations.',
  },
  {
    icon: <UserRound size={19} color="#0fa98c" />,
    tone: 'mint',
    title: 'Friends Wall & news',
    description:
      'Share with friends and catch announcements from the YazhiChat team.',
  },
  {
    icon: <Image size={19} color="#4776b5" />,
    tone: 'iris',
    title: 'Express more in chat',
    description:
      'Share images, voice notes, GIFs, stickers, and supported video clips.',
  },
  {
    icon: <Radio size={19} color="#db2777" />,
    tone: 'coral',
    title: 'Music & playlists',
    description:
      'Tune in to FM radio, add profile music, and save YouTube videos.',
  },
  {
    icon: <Gamepad2 size={19} color="#d97706" />,
    tone: 'solar',
    title: 'Games & challenges',
    description: 'Challenge other members in the games available in the app.',
  },
  {
    icon: <Trophy size={19} color="#d97706" />,
    tone: 'solar',
    title: 'Leaderboards & rewards',
    description:
      'Follow rankings and see your account progress through rewards.',
  },
  {
    icon: <Sparkles size={19} color="#db2777" />,
    tone: 'coral',
    title: 'Profiles & badges',
    description:
      'Personalize your profile and show the badges you have earned.',
  },
  {
    icon: <ShieldCheck size={19} color="#0fa98c" />,
    tone: 'mint',
    title: 'Community care',
    description:
      'Review community rules and use reporting tools when something needs attention.',
  },
];

type LandingPreviewKind = 'lounge' | 'messages' | 'communities';

interface LandingPreviewSlide {
  kind: LandingPreviewKind;
  title: string;
  description: string;
  label: string;
}

const LANDING_PREVIEWS: LandingPreviewSlide[] = [
  {
    kind: 'lounge',
    title: 'A live lounge for shared moments',
    description:
      'Join the public conversation, share a thought, and see what the community is talking about.',
    label: 'Public lounge',
  },
  {
    kind: 'messages',
    title: 'Keep up with the people you meet',
    description:
      'Continue one-to-one conversations and manage your private chats in one place.',
    label: 'Private chats',
  },
  {
    kind: 'communities',
    title: 'More ways to take part',
    description:
      'Explore community spaces, games, music, leaderboards, and rewards.',
    label: 'Community & play',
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
  const [menuPosition, setMenuPosition] = useState<SelectMenuPosition | null>(
    null,
  );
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
      top: Math.min(
        Math.max(preferredTop, 12),
        viewportHeight - maxHeight - 12,
      ),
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

function LandingPreviewArtwork({ kind }: { kind: LandingPreviewKind }) {
  return (
    <div
      className={`landing-preview-artwork landing-preview-artwork--${kind}`}
      aria-hidden="true"
    >
      <div className="landing-preview-chrome">
        <span />
        <span />
        <span />
        <div>yazhichat.in</div>
      </div>
      <div className="landing-preview-window">
        <aside className="landing-preview-sidebar">
          <div className="landing-preview-mark">Y</div>
          <div className="landing-preview-nav-item is-active">Lounge</div>
          <div className="landing-preview-nav-item">Messages</div>
          <div className="landing-preview-nav-item">Communities</div>
          <div className="landing-preview-nav-item">Games</div>
        </aside>
        <div className="landing-preview-panel">
          <div className="landing-preview-toolbar">
            <div>
              <span className="landing-preview-eyebrow">
                {kind === 'lounge'
                  ? 'LIVE COMMUNITY'
                  : kind === 'messages'
                    ? 'YOUR CONVERSATIONS'
                    : 'EXPLORE YAZHICHAT'}
              </span>
              <strong>
                {kind === 'lounge'
                  ? 'Main Lounge'
                  : kind === 'messages'
                    ? 'Private Chats'
                    : 'Communities & more'}
              </strong>
            </div>
            <span className="landing-preview-live">
              <span />
              Preview
            </span>
          </div>

          {kind === 'lounge' && (
            <div className="landing-preview-messages">
              <div className="landing-preview-message">
                <span className="landing-preview-avatar">A</span>
                <div>
                  <strong>Community member</strong>
                  <p>A little hello goes a long way.</p>
                </div>
              </div>
              <div className="landing-preview-message is-outgoing">
                <span className="landing-preview-avatar">Y</span>
                <div>
                  <strong>You</strong>
                  <p>Glad to be here. What are you listening to?</p>
                </div>
              </div>
              <div className="landing-preview-composer">
                <span>Write a message…</span>
                <span className="landing-preview-send">
                  <ArrowRight size={14} />
                </span>
              </div>
            </div>
          )}

          {kind === 'messages' && (
            <div className="landing-preview-inbox">
              <div className="landing-preview-contact-list">
                <div className="landing-preview-contact is-selected">
                  <span className="landing-preview-avatar">M</span>
                  <div>
                    <strong>Friend</strong>
                    <small>Say hello and catch up</small>
                  </div>
                </div>
                <div className="landing-preview-contact">
                  <span className="landing-preview-avatar is-mint">R</span>
                  <div>
                    <strong>Community member</strong>
                    <small>Your chats, in one place</small>
                  </div>
                </div>
              </div>
              <div className="landing-preview-conversation">
                <span className="landing-preview-avatar">M</span>
                <strong>A friendly conversation</strong>
                <p>Share a thought, a sticker, or a song.</p>
                <div className="landing-preview-composer">
                  <span>Write a message…</span>
                  <span className="landing-preview-send">
                    <ArrowRight size={14} />
                  </span>
                </div>
              </div>
            </div>
          )}

          {kind === 'communities' && (
            <div className="landing-preview-explore">
              <div className="landing-preview-room-card">
                <span className="landing-preview-room-icon">
                  <Users size={18} />
                </span>
                <div>
                  <strong>Rooms & communities</strong>
                  <small>Find a space to join in</small>
                </div>
                <ArrowRight size={15} />
              </div>
              <div className="landing-preview-explore-grid">
                <div>
                  <Trophy size={17} />
                  <strong>Leaderboards</strong>
                  <small>See community rankings</small>
                </div>
                <div>
                  <Music size={17} />
                  <strong>Music & playlists</strong>
                  <small>Listen and share together</small>
                </div>
                <div>
                  <Gamepad2 size={17} />
                  <strong>Games</strong>
                  <small>Challenge a friend</small>
                </div>
                <div>
                  <Gift size={17} />
                  <strong>Rewards</strong>
                  <small>Explore your progress</small>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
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
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const activePreview =
    LANDING_PREVIEWS[activePreviewIndex] ?? LANDING_PREVIEWS[0]!;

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

  function movePreview(direction: -1 | 1) {
    setActivePreviewIndex(
      (current) =>
        (current + direction + LANDING_PREVIEWS.length) %
        LANDING_PREVIEWS.length,
    );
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
        <div className="landing-topbar">
          <nav className="landing-nav" aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#preview">App preview</a>
            <a href="#faq">FAQ</a>
            <button
              type="button"
              className="landing-nav-signin"
              onClick={() => openAuth('login')}
            >
              Sign in
            </button>
          </nav>
        </div>

        <header id="home" className="alien-hero landing-hero anim-rise-1">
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
                <Sparkles size={13} /> A warmer orbit for real conversations
              </p>
            </div>
          </div>

          <p className="alien-positive-desc">
            Meet people in the public lounge, keep up through private chats,
            explore communities, and share music and moments together.
          </p>
          <div className="landing-hero-actions">
            <div
              className="segmented-tabs landing-auth-tabs"
              role="group"
              aria-label="Choose how to join"
            >
              <button
                type="button"
                className={`segmented-tab ${
                  mode === 'login' ? 'active' : mode === null ? 'primary' : ''
                }`}
                aria-expanded={mode === 'login'}
                aria-controls="auth-inline-panel"
                onClick={() => openAuth('login')}
              >
                <KeyRound size={13} /> Sign In
              </button>
              <button
                type="button"
                className={`segmented-tab ${
                  mode === 'register' ? 'active' : ''
                }`}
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
            <a className="landing-secondary-cta" href="#preview">
              Take a look inside
            </a>
          </div>
        </header>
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
                      <label className="field-label" htmlFor="auth-identifier">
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
                          onClick={() => setShowPassword((visible) => !visible)}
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
                          onClick={() => setShowPassword((visible) => !visible)}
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
                        Join the public lounge now. Create an account later for
                        private chats, Gold, and ranked music.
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
                  {loading ? (
                    <span className="auth-submit-loading">
                      <MediaTransferIndicator />
                      <span>Connecting…</span>
                    </span>
                  ) : (
                    <>
                      {mode === 'login'
                        ? 'Beam into YazhiChat'
                        : mode === 'register'
                          ? 'Create Account & Enter'
                          : 'Join Lounge as Guest'}
                      <ArrowRight size={15} />
                    </>
                  )}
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
                      <div className="underage-confirm-icon" aria-hidden="true">
                        <AlertTriangle size={20} />
                      </div>
                      <h3 id="underage-confirm-title">Confirm your age</h3>
                      <p id="underage-confirm-copy">
                        Are you sure that you are under 18? Confirming will
                        permanently block access from this browser until an
                        owner restores the block. The room for under-18 users is
                        under development; check back later.
                      </p>
                      <p className="underage-confirm-disclosure">
                        This block uses a random browser identifier. It cannot
                        reliably identify the same hardware in other browsers or
                        after site data is cleared.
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

        <section
          id="features"
          className="landing-content-section anim-rise-3"
          aria-label="Platform features"
        >
          <div className="landing-section-heading">
            <span className="landing-kicker">Inside the orbit</span>
            <h2>Conversations, creativity, and community</h2>
            <p>
              YazhiChat brings the spaces and tools people use to stay connected
              into one welcoming place.
            </p>
          </div>
          <div className="alien-features-stack landing-feature-grid">
            {FEATURES.map((feat) => (
              <article key={feat.title} className="alien-feature-capsule">
                <div className={`alien-capsule-orb ${feat.tone}`}>
                  {feat.icon}
                </div>
                <div className="alien-capsule-copy">
                  <h3>{feat.title}</h3>
                  <p>{feat.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section
          id="preview"
          className="landing-preview-section anim-rise-4"
          aria-labelledby="landing-preview-title"
        >
          <div className="landing-section-heading">
            <span className="landing-kicker">A glimpse inside</span>
            <h2 id="landing-preview-title">A little more than a chat window</h2>
            <p>
              Explore a few of the ways to connect. These are illustrative
              previews, not live conversations.
            </p>
          </div>
          <div
            className="landing-preview-carousel"
            role="region"
            aria-roledescription="carousel"
            aria-label="YazhiChat app previews"
          >
            <div className="landing-preview-visual">
              <LandingPreviewArtwork kind={activePreview.kind} />
              <div className="landing-preview-visual-caption">
                <span>{activePreview.label}</span>
                <span>
                  {String(activePreviewIndex + 1).padStart(2, '0')} /{' '}
                  {String(LANDING_PREVIEWS.length).padStart(2, '0')}
                </span>
              </div>
            </div>
            <div className="landing-preview-copy" aria-live="polite">
              <span className="landing-kicker">
                Preview {String(activePreviewIndex + 1).padStart(2, '0')}
              </span>
              <h3>{activePreview.title}</h3>
              <p>{activePreview.description}</p>
              <div className="landing-carousel-controls">
                <button
                  type="button"
                  className="landing-carousel-arrow"
                  aria-label="Previous app preview"
                  onClick={() => movePreview(-1)}
                >
                  <ChevronLeft size={18} />
                </button>
                <div
                  className="landing-carousel-dots"
                  role="group"
                  aria-label="Choose a preview"
                >
                  {LANDING_PREVIEWS.map((preview, index) => (
                    <button
                      key={preview.kind}
                      type="button"
                      className={`landing-carousel-dot ${index === activePreviewIndex ? 'is-active' : ''}`}
                      aria-label={`Show preview: ${preview.label}`}
                      aria-current={
                        index === activePreviewIndex ? 'true' : undefined
                      }
                      onClick={() => setActivePreviewIndex(index)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="landing-carousel-arrow"
                  aria-label="Next app preview"
                  onClick={() => movePreview(1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <button
                type="button"
                className="landing-preview-cta"
                onClick={() => openAuth('register')}
              >
                Join the conversation <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        <section
          className="landing-how-section"
          aria-labelledby="landing-how-title"
        >
          <div className="landing-section-heading">
            <span className="landing-kicker">Easy to get started</span>
            <h2 id="landing-how-title">Find your way into the conversation</h2>
          </div>
          <div className="landing-how-grid">
            <article>
              <span>01</span>
              <h3>Choose your entry</h3>
              <p>
                Sign in, create an account, or try the public lounge as a guest.
              </p>
            </article>
            <article>
              <span>02</span>
              <h3>Explore your space</h3>
              <p>
                Start in the lounge, discover communities, or check out the
                rooms.
              </p>
            </article>
            <article>
              <span>03</span>
              <h3>Make it yours</h3>
              <p>Set up your profile and find the features you enjoy most.</p>
            </article>
          </div>
        </section>

        <section
          id="faq"
          className="landing-faq-section"
          aria-labelledby="landing-faq-title"
        >
          <div className="landing-section-heading">
            <span className="landing-kicker">Good to know</span>
            <h2 id="landing-faq-title">A few quick answers</h2>
          </div>
          <div className="landing-faq-list">
            <details>
              <summary>Can I look around before creating an account?</summary>
              <p>
                Guest access is available for the public lounge. Choose Guest in
                the access panel to get started.
              </p>
            </details>
            <details>
              <summary>What can I do on YazhiChat?</summary>
              <p>
                Join public conversations, send private messages, explore
                communities, share media and music, play games, and follow
                leaderboards and rewards.
              </p>
            </details>
            <details>
              <summary>How do I keep in touch with someone?</summary>
              <p>
                Use private chats and friend requests to continue conversations
                with people you meet.
              </p>
            </details>
          </div>
        </section>

        <footer
          id="community-care"
          className="alien-footer-pod landing-footer anim-rise-4"
        >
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
