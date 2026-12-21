import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';
import {
  CHAT_TEXT_FONT_FAMILIES,
  CHAT_TEXT_FONT_OPTIONS,
  CHAT_TEXT_APPEARANCE_OPTIONS,
  CHAT_TEXT_GRADIENTS,
  CHAT_TEXT_NEON_COLORS,
  getChatGradientRotationDegrees,
  getChatTextAppearanceStyle,
  getChatTextColorStyle,
  normalizeChatGradientRotationValue,
} from '../types';
import type { ChatDisplayPreferences } from '../types';

type ChatDisplayColorKey = 'usernameColor' | 'messageColor';
type ChatDisplayGradientRotationKey =
  'usernameGradientScale' | 'messageGradientScale';
type ChatDisplayGradientColorSpacingKey =
  | 'usernameGradientColorSpacing'
  | 'messageGradientColorSpacing';
type ChatDisplayFontKey = 'usernameFont' | 'messageFont';
type ChatDisplayAppearanceKey = 'usernameAppearance' | 'messageAppearance';
type ChatDisplayTab = 'username' | 'message';
type ChatDisplayColorCategory = 'solid' | 'neon' | 'gradient';

interface FontMenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function getFontMenuPosition(
  trigger: HTMLButtonElement,
  panel: Element | null,
): FontMenuPosition {
  const triggerRect = trigger.getBoundingClientRect();
  const footer = panel?.querySelector('.sheet-footer');
  const footerTop =
    footer?.getBoundingClientRect().top ?? window.innerHeight - 12;
  const panelTop = panel?.getBoundingClientRect().top ?? 12;
  const width = Math.min(280, window.innerWidth - 24);
  const belowTop = triggerRect.bottom + 5;
  const spaceBelow = footerTop - belowTop - 8;
  const spaceAbove = triggerRect.top - panelTop - 8;
  const openAbove = spaceBelow < 190 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(
    72,
    Math.min(220, openAbove ? spaceAbove : spaceBelow),
  );
  const top = openAbove
    ? Math.max(panelTop + 8, triggerRect.top - maxHeight - 5)
    : belowTop;
  const left = Math.max(
    12,
    Math.min(triggerRect.right - width, window.innerWidth - width - 12),
  );
  return { top, left, width, maxHeight };
}

const CHAT_DISPLAY_COLOR_CATEGORIES: Record<
  ChatDisplayColorCategory,
  Array<{ name: string; value: string }>
> = {
  solid: [
    { name: 'Ink', value: '#111827' },
    { name: 'Deep navy', value: '#182b43' },
    { name: 'Slate', value: '#475569' },
    { name: 'Gray', value: '#6b7280' },
    { name: 'Silver', value: '#cbd5e1' },
    { name: 'White', value: '#f8fafc' },
    { name: 'Brown', value: '#654321' },
    { name: 'Sand', value: '#d6a77a' },
    { name: 'Red', value: '#b91c1c' },
    { name: 'Orange', value: '#c2410c' },
    { name: 'Amber', value: '#b45309' },
    { name: 'Yellow', value: '#a16207' },
    { name: 'Green', value: '#15803d' },
    { name: 'Teal', value: '#0f766e' },
    { name: 'Cyan', value: '#0e7490' },
    { name: 'Blue', value: '#1d4ed8' },
    { name: 'Indigo', value: '#4338ca' },
    { name: 'Violet', value: '#6d28d9' },
    { name: 'Purple', value: '#7e22ce' },
    { name: 'Pink', value: '#be185d' },
    { name: 'Rose', value: '#be123c' },
    { name: 'Coral', value: '#e11d48' },
    { name: 'Mint', value: '#047857' },
    { name: 'Sky', value: '#0369a1' },
    { name: 'Electric red', value: '#ff1744' },
    { name: 'Electric orange', value: '#ff6d00' },
    { name: 'Electric amber', value: '#ffab00' },
    { name: 'Electric yellow', value: '#eaff00' },
    { name: 'Electric lime', value: '#76ff03' },
    { name: 'Electric green', value: '#00e676' },
    { name: 'Electric mint', value: '#00f5d4' },
    { name: 'Electric cyan', value: '#00e5ff' },
    { name: 'Electric sky', value: '#00b0ff' },
    { name: 'Electric blue', value: '#2979ff' },
    { name: 'Electric indigo', value: '#651fff' },
    { name: 'Electric violet', value: '#d500f9' },
    { name: 'Electric purple', value: '#e040fb' },
    { name: 'Electric pink', value: '#ff2d95' },
    { name: 'Electric rose', value: '#ff4081' },
  ],
  neon: [
    { name: 'Neon red', value: 'neon:red' },
    { name: 'Neon orange', value: 'neon:orange' },
    { name: 'Neon amber', value: 'neon:amber' },
    { name: 'Neon yellow', value: 'neon:yellow' },
    { name: 'Neon lime', value: 'neon:lime' },
    { name: 'Neon green', value: 'neon:green' },
    { name: 'Neon mint', value: 'neon:mint' },
    { name: 'Neon cyan', value: 'neon:cyan' },
    { name: 'Neon sky', value: 'neon:sky' },
    { name: 'Neon blue', value: 'neon:blue' },
    { name: 'Neon indigo', value: 'neon:indigo' },
    { name: 'Neon violet', value: 'neon:violet' },
    { name: 'Neon purple', value: 'neon:purple' },
    { name: 'Neon pink', value: 'neon:pink' },
    { name: 'Neon rose', value: 'neon:rose' },
    { name: 'Dark crimson', value: 'neon:crimson' },
    { name: 'Dark magenta', value: 'neon:magenta' },
    { name: 'Dark cobalt', value: 'neon:cobalt' },
    { name: 'Dark emerald', value: 'neon:emerald' },
    { name: 'Dark gold', value: 'neon:gold' },
    { name: 'Dark electric', value: 'neon:electric' },
  ],
  gradient: Object.entries(CHAT_TEXT_GRADIENTS).map(([name]) => ({
    name: `${name.charAt(0).toUpperCase()}${name.slice(1)} gradient`,
    value: `gradient:${name}`,
  })),
};

export function ChatDisplayPreferencesSheet({
  username,
  value,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  username: string;
  value: ChatDisplayPreferences;
  saving: boolean;
  onChange: (value: ChatDisplayPreferences) => void;
  onClose: () => void;
  onSave: () => void | Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<ChatDisplayTab>('username');
  const [fontOpen, setFontOpen] = useState(false);
  const [fontMenuPosition, setFontMenuPosition] =
    useState<FontMenuPosition | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearanceMenuPosition, setAppearanceMenuPosition] =
    useState<FontMenuPosition | null>(null);
  const [colorCategory, setColorCategory] = useState<ChatDisplayColorCategory>(
    value.usernameColor.startsWith('gradient:')
      ? 'gradient'
      : value.usernameColor.startsWith('neon:')
        ? 'neon'
        : 'solid',
  );
  const fontRootRef = useRef<HTMLDivElement>(null);
  const fontMenuRef = useRef<HTMLDivElement>(null);
  const fontTriggerRef = useRef<HTMLButtonElement>(null);
  const appearanceRootRef = useRef<HTMLDivElement>(null);
  const appearanceMenuRef = useRef<HTMLDivElement>(null);
  const appearanceTriggerRef = useRef<HTMLButtonElement>(null);
  const idPrefix = useId().replace(/:/g, '');
  const fontListboxId = `${idPrefix}-chat-display-font-options`;
  const appearanceListboxId = `${idPrefix}-chat-display-appearance-options`;
  const activeColor =
    activeTab === 'username' ? value.usernameColor : value.messageColor;

  useEffect(() => {
    setColorCategory(
      activeColor.startsWith('gradient:')
        ? 'gradient'
        : activeColor.startsWith('neon:')
          ? 'neon'
          : 'solid',
    );
  }, [activeColor]);

  useEffect(() => {
    if (!fontOpen) return;
    const positionMenu = () => {
      const trigger = fontTriggerRef.current;
      if (!trigger) return;
      const panel =
        fontRootRef.current?.closest('.profile-chat-display-panel') ?? null;
      setFontMenuPosition(getFontMenuPosition(trigger, panel));
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        !fontRootRef.current?.contains(event.target) &&
        !fontMenuRef.current?.contains(event.target)
      ) {
        setFontOpen(false);
      }
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      document.removeEventListener('pointerdown', closeOnOutsideClick);
    };
  }, [fontOpen]);

  useEffect(() => {
    if (!appearanceOpen) return;
    const positionMenu = () => {
      const trigger = appearanceTriggerRef.current;
      if (!trigger) return;
      const panel =
        appearanceRootRef.current?.closest('.profile-chat-display-panel') ??
        null;
      setAppearanceMenuPosition(getFontMenuPosition(trigger, panel));
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (
        !appearanceRootRef.current?.contains(event.target) &&
        !appearanceMenuRef.current?.contains(event.target)
      ) {
        setAppearanceOpen(false);
      }
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      document.removeEventListener('pointerdown', closeOnOutsideClick);
    };
  }, [appearanceOpen]);

  function renderColorControl(key: ChatDisplayColorKey, label: string) {
    const color = value[key].toLowerCase();
    const hasGradient = color.startsWith('gradient:');
    const gradientRotationKey: ChatDisplayGradientRotationKey =
      key === 'usernameColor'
        ? 'usernameGradientScale'
        : 'messageGradientScale';
    const colorSpacingKey: ChatDisplayGradientColorSpacingKey =
      key === 'usernameColor'
        ? 'usernameGradientColorSpacing'
        : 'messageGradientColorSpacing';
    const rotationValue = normalizeChatGradientRotationValue(
      value[gradientRotationKey],
    );
    const rotationDegrees = getChatGradientRotationDegrees(rotationValue);

    return (
      <div className="profile-chat-display-control">
        <div className="profile-chat-display-color-heading">
          <div
            className="profile-chat-display-category-tabs"
            role="tablist"
            aria-label={`${label} category`}
          >
            {(
              [
                ['solid', 'Solid'],
                ['neon', 'Neon'],
                ['gradient', 'Gradient'],
              ] as const
            ).map(([category, categoryLabel]) => (
              <button
                key={category}
                id={`${idPrefix}-chat-display-category-${category}`}
                type="button"
                role="tab"
                aria-selected={colorCategory === category}
                className={colorCategory === category ? 'is-active' : ''}
                onClick={() => setColorCategory(category)}
              >
                {categoryLabel}
              </button>
            ))}
          </div>
        </div>
        <div
          className="profile-chat-color-grid"
          role="group"
          aria-label={`${label} ${colorCategory} colors`}
        >
          {CHAT_DISPLAY_COLOR_CATEGORIES[colorCategory].map((swatch) => (
            <button
              key={swatch.value}
              type="button"
              className="profile-chat-color-swatch"
              style={{
                background:
                  CHAT_TEXT_GRADIENTS[
                    swatch.value.startsWith('gradient:')
                      ? swatch.value.slice('gradient:'.length)
                      : ''
                  ] ??
                  CHAT_TEXT_NEON_COLORS[
                    swatch.value.startsWith('neon:')
                      ? swatch.value.slice('neon:'.length)
                      : ''
                  ] ??
                  swatch.value,
              }}
              aria-label={swatch.name}
              title={swatch.name}
              aria-pressed={color === swatch.value}
              onClick={() => onChange({ ...value, [key]: swatch.value })}
            />
          ))}
        </div>
        {colorCategory === 'gradient' && (
          <>
            <label className="profile-chat-gradient-scale">
              <span>
                Color spacing
                <output>{value[colorSpacingKey]}%</output>
              </span>
              <input
                type="range"
                min={100}
                max={250}
                step={1}
                value={value[colorSpacingKey]}
                disabled={!hasGradient}
                aria-label={`${label} gradient color spacing`}
                onChange={(event) =>
                  onChange({
                    ...value,
                    [colorSpacingKey]: Number(event.currentTarget.value),
                  })
                }
              />
              <span className="profile-chat-gradient-scale-labels">
                <span>Normal</span>
                <span>Very narrow</span>
              </span>
            </label>
            <label className="profile-chat-gradient-scale">
              <span>
                Gradient rotation
                <output>
                  {rotationDegrees > 0
                    ? `Left ${rotationDegrees}°`
                    : rotationDegrees < 0
                      ? `Right ${Math.abs(rotationDegrees)}°`
                      : 'Original'}
                </output>
              </span>
              <input
                type="range"
                min={50}
                max={150}
                step={1}
                value={rotationValue}
                disabled={!hasGradient}
                aria-label={`${label} gradient rotation`}
                onChange={(event) =>
                  onChange({
                    ...value,
                    [gradientRotationKey]: Number(event.currentTarget.value),
                  })
                }
              />
              <span className="profile-chat-gradient-scale-labels">
                <span>Rotate right</span>
                <span>Original</span>
                <span>Rotate left</span>
              </span>
            </label>
            {!hasGradient && (
              <span className="profile-chat-display-control-title">
                Select a gradient swatch to enable these controls.
              </span>
            )}
          </>
        )}
      </div>
    );
  }

  function renderFontControl(
    key: ChatDisplayFontKey,
    label: string,
    ariaLabel: string,
  ) {
    const selectedFont = value[key];
    const selectedLabel =
      CHAT_TEXT_FONT_OPTIONS.find(([font]) => font === selectedFont)?.[1] ??
      'App default';
    const appearanceKey: ChatDisplayAppearanceKey =
      key === 'usernameFont' ? 'usernameAppearance' : 'messageAppearance';
    const selectedAppearanceLabel =
      CHAT_TEXT_APPEARANCE_OPTIONS.find(
        ([appearance]) => appearance === value[appearanceKey],
      )?.[1] ?? 'Regular';

    return (
      <>
        <div className="profile-chat-display-font-control">
          <span className="profile-chat-display-control-title">{label}</span>
          <div
            className={`profile-chat-display-font-dropdown${fontOpen ? ' open' : ''}`}
            ref={fontRootRef}
          >
            <button
              ref={fontTriggerRef}
              type="button"
              className="profile-chat-display-font-select"
              aria-label={ariaLabel}
              aria-haspopup="listbox"
              aria-expanded={fontOpen}
              aria-controls={fontListboxId}
              onClick={() => {
                setAppearanceOpen(false);
                if (!fontOpen) setFontOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && !fontOpen) {
                  event.preventDefault();
                  setAppearanceOpen(false);
                  setFontOpen(true);
                }
              }}
            >
              <span style={{ fontFamily: CHAT_TEXT_FONT_FAMILIES[selectedFont] }}>
                {selectedLabel}
              </span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="profile-chat-display-font-control">
          <span className="profile-chat-display-control-title">Appearance</span>
          <div
            className={`profile-chat-display-font-dropdown${appearanceOpen ? ' open' : ''}`}
            ref={appearanceRootRef}
          >
            <button
              ref={appearanceTriggerRef}
              type="button"
              className="profile-chat-display-font-select"
              aria-label={`${label} appearance`}
              aria-haspopup="listbox"
              aria-expanded={appearanceOpen}
              aria-controls={appearanceListboxId}
              onClick={() => {
                setFontOpen(false);
                setAppearanceOpen((open) => !open);
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && !appearanceOpen) {
                  event.preventDefault();
                  setFontOpen(false);
                  setAppearanceOpen(true);
                }
              }}
            >
              <span style={getChatTextAppearanceStyle(value[appearanceKey])}>
                {selectedAppearanceLabel}
              </span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        {fontOpen &&
          fontMenuPosition &&
          createPortal(
            <div
              ref={fontMenuRef}
              id={fontListboxId}
              className="profile-chat-display-font-options"
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: 'fixed',
                top: fontMenuPosition.top,
                left: fontMenuPosition.left,
                width: fontMenuPosition.width,
                maxHeight: fontMenuPosition.maxHeight,
              }}
            >
              {CHAT_TEXT_FONT_OPTIONS.map(([font, optionLabel]) => (
                <button
                  key={font}
                  type="button"
                  role="option"
                  aria-selected={selectedFont === font}
                  className={
                    selectedFont === font
                      ? 'profile-chat-display-font-option selected'
                      : 'profile-chat-display-font-option'
                  }
                  style={{ fontFamily: CHAT_TEXT_FONT_FAMILIES[font] }}
                  onClick={() => onChange({ ...value, [key]: font })}
                >
                  {optionLabel}
                </button>
              ))}
            </div>,
            document.body,
          )}
        {appearanceOpen &&
          appearanceMenuPosition &&
          createPortal(
            <div
              ref={appearanceMenuRef}
              id={appearanceListboxId}
              className="profile-chat-display-font-options"
              role="listbox"
              aria-label={`${label} appearance`}
              style={{
                position: 'fixed',
                top: appearanceMenuPosition.top,
                left: appearanceMenuPosition.left,
                width: appearanceMenuPosition.width,
                maxHeight: appearanceMenuPosition.maxHeight,
              }}
            >
              {CHAT_TEXT_APPEARANCE_OPTIONS.map(([appearance, optionLabel]) => (
                <button
                  key={appearance}
                  type="button"
                  role="option"
                  aria-selected={value[appearanceKey] === appearance}
                  className={
                    value[appearanceKey] === appearance
                      ? 'profile-chat-display-font-option selected'
                      : 'profile-chat-display-font-option'
                  }
                  style={getChatTextAppearanceStyle(appearance)}
                  onClick={() =>
                    onChange({ ...value, [appearanceKey]: appearance })
                  }
                >
                  {optionLabel}
                </button>
              ))}
            </div>,
            document.body,
          )}
      </>
    );
  }

  return createPortal(
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${idPrefix}-chat-display-title`}
    >
      <div className="sheet-panel profile-chat-display-panel">
        <div className="sheet-header">
          <div>
            <h3 id={`${idPrefix}-chat-display-title`}>
              Chat display preferences
            </h3>
          </div>
          <button
            type="button"
            className="mini-action-btn"
            onClick={onClose}
            aria-label="Close chat display preferences"
            title="Close"
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>
        <section
          className="profile-chat-display-preview"
          aria-label="Chat display preview"
        >
          <strong
            className="profile-chat-display-preview-username"
            style={{
              ...getChatTextColorStyle(
                value.usernameColor,
                value.usernameGradientScale,
                value.usernameGradientColorSpacing,
              ),
              fontFamily: CHAT_TEXT_FONT_FAMILIES[value.usernameFont],
              ...getChatTextAppearanceStyle(value.usernameAppearance),
              width: 'max-content',
              maxWidth: '100%',
            }}
          >
            {username}
          </strong>
          <p
            className="profile-chat-display-preview-message"
            style={{
              ...getChatTextColorStyle(
                value.messageColor,
                value.messageGradientScale,
                value.messageGradientColorSpacing,
              ),
              fontFamily: CHAT_TEXT_FONT_FAMILIES[value.messageFont],
              ...getChatTextAppearanceStyle(value.messageAppearance),
              width: 'max-content',
              maxWidth: '100%',
            }}
          >
            Lorem ipsum dolor sit amet, consectetur adipiscing elit.
          </p>
        </section>
        <div className="sheet-body profile-chat-display-body">
          <div
            className="profile-chat-display-tabs"
            role="tablist"
            aria-label="Chat display settings"
          >
            <button
              id={`${idPrefix}-chat-display-tab-username`}
              type="button"
              role="tab"
              aria-selected={activeTab === 'username'}
              aria-controls={`${idPrefix}-chat-display-tabpanel`}
              className={activeTab === 'username' ? 'is-active' : ''}
              onClick={() => setActiveTab('username')}
            >
              Username
            </button>
            <button
              id={`${idPrefix}-chat-display-tab-message`}
              type="button"
              role="tab"
              aria-selected={activeTab === 'message'}
              aria-controls={`${idPrefix}-chat-display-tabpanel`}
              className={activeTab === 'message' ? 'is-active' : ''}
              onClick={() => setActiveTab('message')}
            >
              Messages
            </button>
          </div>
          <div
            id={`${idPrefix}-chat-display-tabpanel`}
            className="profile-chat-display-tabpanel"
            role="tabpanel"
            aria-labelledby={`${idPrefix}-chat-display-tab-${activeTab}`}
            style={{ overflowY: 'auto', overscrollBehavior: 'contain' }}
          >
            {activeTab === 'username' ? (
              <>
                {renderColorControl('usernameColor', 'Username color')}
                {renderFontControl(
                  'usernameFont',
                  'Font',
                  'Lounge username font',
                )}
              </>
            ) : (
              <>
                {renderColorControl('messageColor', 'Message color')}
                {renderFontControl(
                  'messageFont',
                  'Font',
                  'Main lounge message font',
                )}
              </>
            )}
          </div>
        </div>
        <div className="sheet-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void onSave()}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
