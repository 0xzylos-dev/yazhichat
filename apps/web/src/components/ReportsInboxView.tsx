import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import { AttachmentCard } from './AttachmentCard';
import { ProfileAvatarLink } from './ProfileAvatarLink';
import {
  AUTHORITY_LEVEL,
  type MessageAttachment,
  type OnlineUserPresence,
  type ReportItem,
  type ReportProfile,
  type Role,
  type SessionState,
} from '../types';

interface ReportsResponse {
  reports: ReportItem[];
  nextCursor?: string;
  higherStaffOnline?: boolean;
}

function getTargetProfile(report: ReportItem): ReportProfile {
  return (
    report.targetProfile ?? {
      userId: report.targetUserId,
      username: report.targetUsername,
      role: report.targetRole,
      isProfileAvailable: report.targetRole !== 'GUEST',
    }
  );
}

function getReporterProfile(report: ReportItem): ReportProfile {
  return (
    report.reporterProfile ?? {
      userId: report.reporterId,
      username: report.reporterUsername,
      role: 'REGISTERED',
      isProfileAvailable: true,
    }
  );
}

const CATEGORY_LABELS: Record<ReportItem['category'], string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  unsafe_link: 'Unsafe link',
  impersonation: 'Impersonation',
  other: 'Other',
};

type ModerationAction = 'mute' | 'restrict' | 'kick' | 'ban';
type KickUnit = 'minutes' | 'hours' | 'days';
type DurationChoice =
  '' | '1' | '2' | '5' | '6' | '10' | '12' | '24' | '30' | 'custom';
type KickDurationState = {
  choice: DurationChoice;
  customAmount: string;
  customUnit: KickUnit;
};
type ReportDropdownOption<T extends string> = {
  value: T;
  label: string;
};
type ReportDropdownPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};
type DismissReason =
  | 'duplicate'
  | 'no_violation'
  | 'insufficient_context'
  | 'already_addressed'
  | 'other';

const DISMISS_REASONS: Array<{ value: DismissReason; label: string }> = [
  { value: 'duplicate', label: 'Duplicate report' },
  { value: 'no_violation', label: 'No policy violation found' },
  { value: 'insufficient_context', label: 'Not enough information to verify' },
  { value: 'already_addressed', label: 'Issue already addressed' },
  { value: 'other', label: 'Other' },
];

const MINUTE_DURATION_OPTIONS: Array<ReportDropdownOption<DurationChoice>> = [
  { value: '2', label: '2 min' },
  { value: '5', label: '5 min' },
  { value: '10', label: '10 min' },
  { value: '30', label: '30 min' },
];

const RESTRICT_DURATION_OPTIONS: Array<ReportDropdownOption<DurationChoice>> = [
  { value: '1', label: '1 hr' },
  { value: '2', label: '2 hr' },
  { value: '6', label: '6 hr' },
  { value: '12', label: '12 hr' },
  { value: '24', label: '24 hr' },
];

const KICK_UNITS: Array<{ value: KickUnit; label: string }> = [
  { value: 'minutes', label: 'min' },
  { value: 'hours', label: 'hr' },
  { value: 'days', label: 'day' },
];

const DURATION_UNIT_SHORT_LABEL: Record<KickUnit, string> = {
  minutes: 'min',
  hours: 'hr',
  days: 'day',
};

function formatDuration(minutes: number): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hr`;
  }
  return `${minutes} min`;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function ReportAttachmentPreview({
  attachment,
}: {
  attachment: MessageAttachment;
}) {
  if (attachment.kind === 'image') {
    return (
      <img
        className="reports-media-preview"
        src={attachment.url}
        alt={attachment.title ?? 'Reported image'}
        loading="lazy"
      />
    );
  }
  if (attachment.kind === 'audio') {
    return (
      <audio
        className="reports-media-preview"
        controls
        preload="metadata"
        src={attachment.url}
        aria-label={attachment.title ?? 'Reported audio'}
      />
    );
  }
  if (attachment.kind === 'video') {
    return (
      <video
        className="reports-media-preview"
        controls
        preload="metadata"
        src={attachment.url}
        aria-label={attachment.title ?? 'Reported video'}
      />
    );
  }
  return <AttachmentCard attachment={attachment} />;
}

function getDurationOptions(
  action: ModerationAction,
): Array<ReportDropdownOption<DurationChoice>> {
  if (action === 'restrict') {
    return [
      ...RESTRICT_DURATION_OPTIONS,
      { value: 'custom', label: 'Custom duration…' },
    ];
  }
  if (action === 'mute' || action === 'kick') {
    return [
      ...MINUTE_DURATION_OPTIONS,
      { value: 'custom', label: 'Custom duration…' },
    ];
  }
  return [{ value: '', label: 'Permanent' }];
}

function getReportDropdownPosition(
  bounds: DOMRect,
  optionCount: number,
): ReportDropdownPosition {
  const viewport = window.visualViewport;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportHeight = viewport?.height ?? window.innerHeight;
  const viewportWidth = viewport?.width ?? window.innerWidth;
  const gap = 6;
  const margin = 8;
  const desiredHeight = Math.min(
    optionCount * 42 + 10,
    260,
    Math.max(48, viewportHeight - 16),
  );
  const visibleBottom = viewportTop + viewportHeight;
  const spaceAbove = Math.max(0, bounds.top - gap - margin - viewportTop);
  const spaceBelow = Math.max(0, visibleBottom - bounds.bottom - gap - margin);
  const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
  const maxHeight = Math.min(desiredHeight, Math.max(48, viewportHeight - 16));
  const width = Math.max(
    0,
    Math.min(Math.max(bounds.width, 150), viewportWidth - 24),
  );
  const left = Math.min(
    Math.max(bounds.left, viewportLeft + 12),
    Math.max(viewportLeft + 12, viewportLeft + viewportWidth - width - 12),
  );
  const preferredTop = openAbove
    ? bounds.top - maxHeight - gap
    : bounds.bottom + gap;

  return {
    top: Math.min(
      Math.max(preferredTop, viewportTop + margin),
      Math.max(viewportTop + margin, visibleBottom - maxHeight - margin),
    ),
    left,
    width,
    maxHeight,
  };
}

function getDefaultDuration(action: ModerationAction): KickDurationState {
  if (action === 'restrict') {
    return { choice: '1', customAmount: '1', customUnit: 'hours' };
  }
  if (action === 'kick') {
    return { choice: '2', customAmount: '2', customUnit: 'minutes' };
  }
  if (action === 'mute') {
    return { choice: '30', customAmount: '2', customUnit: 'minutes' };
  }
  return { choice: '', customAmount: '', customUnit: 'minutes' };
}

function ReportDropdown<T extends string>({
  id,
  label,
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: T | '';
  options: Array<ReportDropdownOption<T>>;
  placeholder: string;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const listboxId = `${id}-options`;
  const selectedLabel =
    options.find((option) => option.value === value)?.label ?? placeholder;

  const positionMenu = useCallback(() => {
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setMenuPosition(getReportDropdownPosition(bounds, options.length));
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const reposition = () => positionMenu();
    document.addEventListener('pointerdown', closeOnOutsideClick);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
    };
  }, [open, positionMenu]);

  function showOptions(index = selectedIndex >= 0 ? selectedIndex : 0) {
    positionMenu();
    setActiveIndex(Math.max(0, Math.min(options.length - 1, index)));
    setOpen(true);
  }

  function chooseOption(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveActiveOption(direction: -1 | 1) {
    setActiveIndex((current) =>
      Math.max(0, Math.min(options.length - 1, current + direction)),
    );
  }

  return (
    <div
      className={`reports-dropdown-wrap ${open ? 'open' : ''}`}
      ref={containerRef}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        className="reports-select-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : showOptions())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) showOptions();
            else moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            if (!open)
              showOptions(event.key === 'Home' ? 0 : options.length - 1);
            else setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
          } else if (!open && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            showOptions();
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === 'Tab' && open) {
            setOpen(false);
          }
        }}
      >
        <span>{selectedLabel}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            className="reports-select-options reports-dropdown-menu"
            role="listbox"
            aria-label={label}
            style={menuPosition ?? undefined}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                setActiveIndex(0);
              } else if (event.key === 'End') {
                event.preventDefault();
                setActiveIndex(options.length - 1);
              } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                chooseOption(activeIndex);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                triggerRef.current?.focus();
              } else if (event.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            {options.map((option, index) => (
              <button
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                id={`${listboxId}-${index}`}
                key={option.value}
                type="button"
                role="option"
                className={`reports-select-option ${value === option.value ? 'selected' : ''}`}
                aria-selected={value === option.value}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => chooseOption(index)}
              >
                <span>{option.label}</span>
                {value === option.value && (
                  <Check size={14} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

function CustomDurationPopup({
  action,
  initialDuration,
  onCancel,
  onSave,
}: {
  action: Exclude<ModerationAction, 'ban'>;
  initialDuration: KickDurationState;
  onCancel: () => void;
  onSave: (amount: string, unit: KickUnit) => void;
}) {
  const [amount, setAmount] = useState(
    initialDuration.customAmount ||
      (action === 'restrict' ? '1' : action === 'mute' ? '2' : '2'),
  );
  const [unit, setUnit] = useState<KickUnit>(
    action === 'restrict'
      ? initialDuration.customUnit === 'days'
        ? 'days'
        : 'hours'
      : initialDuration.customUnit,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const allowedUnits =
    action === 'restrict'
      ? KICK_UNITS.filter(({ value }) => value !== 'minutes')
      : KICK_UNITS;
  const minimum = action === 'restrict' || unit !== 'minutes' ? 1 : 2;
  const maximum =
    action === 'restrict'
      ? unit === 'days'
        ? 30
        : 720
      : action === 'mute'
        ? unit === 'days'
          ? 7
          : unit === 'hours'
            ? 168
            : 10_080
        : unit === 'days'
          ? 365
          : unit === 'hours'
            ? 8_760
            : 525_600;
  const numericAmount = Number(amount);
  const valid =
    Number.isInteger(numericAmount) &&
    numericAmount >= minimum &&
    numericAmount <= maximum;

  useEffect(() => {
    inputRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onCancel]);

  return createPortal(
    <div
      className="reports-custom-duration-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        className="reports-custom-duration-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reports-custom-duration-title"
      >
        <div className="reports-custom-duration-heading">
          <strong id="reports-custom-duration-title">Custom duration</strong>
          <button
            type="button"
            className="reports-custom-duration-close"
            aria-label="Close custom duration"
            onClick={onCancel}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="reports-custom-duration-fields">
          <label htmlFor="reports-custom-duration-amount">Duration</label>
          <input
            ref={inputRef}
            id="reports-custom-duration-amount"
            type="number"
            min={minimum}
            max={maximum}
            step="1"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
          <select
            aria-label="Custom duration unit"
            value={unit}
            onChange={(event) => {
              const nextUnit = allowedUnits.find(
                (option) => option.value === event.target.value,
              );
              if (nextUnit) setUnit(nextUnit.value);
            }}
          >
            {allowedUnits.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <span className="reports-custom-duration-hint">
          Minimum {minimum} {DURATION_UNIT_SHORT_LABEL[unit]}
        </span>
        <div className="reports-custom-duration-actions">
          <button
            type="button"
            className="reports-action-btn muted"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="reports-action-btn"
            disabled={!valid}
            onClick={() => onSave(amount, unit)}
          >
            Apply
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

function DismissReasonSelect({
  reportId,
  value,
  disabled,
  onChange,
}: {
  reportId: string;
  value: DismissReason | '';
  disabled: boolean;
  onChange: (value: DismissReason) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [menuPosition, setMenuPosition] =
    useState<ReportDropdownPosition | null>(null);
  const selectedIndex = DISMISS_REASONS.findIndex(
    (reason) => reason.value === value,
  );
  const listboxId = `dismiss-reasons-${reportId}`;

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target) &&
        !menuRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const reposition = () => {
      const bounds = triggerRef.current?.getBoundingClientRect();
      if (bounds) {
        setMenuPosition(
          getReportDropdownPosition(bounds, DISMISS_REASONS.length),
        );
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

  function showOptions(index = selectedIndex >= 0 ? selectedIndex : 0) {
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (bounds) {
      setMenuPosition(
        getReportDropdownPosition(bounds, DISMISS_REASONS.length),
      );
    }
    setActiveIndex(index);
    setOpen(true);
  }

  function moveActiveOption(direction: -1 | 1) {
    setActiveIndex((current) =>
      Math.max(0, Math.min(DISMISS_REASONS.length - 1, current + direction)),
    );
  }

  return (
    <div className={`reports-select-wrap ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="reports-select-trigger"
        aria-label="Dismissal reason"
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : showOptions())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
              showOptions();
            } else {
              moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
            }
          } else if (!open && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            showOptions();
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
          }
        }}
      >
        <span>
          {DISMISS_REASONS.find((reason) => reason.value === value)?.label ??
            'Choose a reason'}
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            className="reports-select-options reports-dropdown-menu"
            role="listbox"
            aria-label="Dismissal reasons"
            style={menuPosition ?? undefined}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                moveActiveOption(event.key === 'ArrowDown' ? 1 : -1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                setActiveIndex(0);
              } else if (event.key === 'End') {
                event.preventDefault();
                setActiveIndex(DISMISS_REASONS.length - 1);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                triggerRef.current?.focus();
              }
            }}
          >
            {DISMISS_REASONS.map((reason, index) => (
              <button
                ref={(element) => {
                  optionRefs.current[index] = element;
                }}
                type="button"
                role="option"
                key={reason.value}
                className={`reports-select-option ${value === reason.value ? 'selected' : ''}`}
                aria-selected={value === reason.value}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => {
                  onChange(reason.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <span>{reason.label}</span>
                {value === reason.value && (
                  <Check size={14} aria-hidden="true" />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function ReportsInboxView({
  session,
  socket,
  onNotify,
  onClose,
  onOpenProfile,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
  onClose: () => void;
  onOpenProfile: (userId: string) => void;
}) {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [higherStaffOnline, setHigherStaffOnline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [selectedActions, setSelectedActions] = useState<
    Record<string, ModerationAction | undefined>
  >({});
  const [kickDurations, setKickDurations] = useState<
    Record<string, KickDurationState | undefined>
  >({});
  const [customDurationReportId, setCustomDurationReportId] = useState<
    string | null
  >(null);
  const [dismissFormReportId, setDismissFormReportId] = useState<string | null>(
    null,
  );
  const [dismissReasons, setDismissReasons] = useState<
    Record<string, DismissReason | '' | undefined>
  >({});
  const [dismissNotes, setDismissNotes] = useState<
    Record<string, string | undefined>
  >({});
  const [loadError, setLoadError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const response = await apiRequest<ReportsResponse>(
        '/api/moderation/reports',
        { token: session.token },
      );
      setReports(
        response.reports.filter(
          (report) => report.status === 'open' && !report.actionHistory?.length,
        ),
      );
      setNextCursor(response.nextCursor);
      setHigherStaffOnline(response.higherStaffOnline ?? false);
      setLoadError('');
    } catch (error) {
      const message = getErrorMessage(error, 'Could not load reports');
      setLoadError(message);
      onNotify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify, session.token]);

  const loadMoreReports = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const response = await apiRequest<ReportsResponse>(
        `/api/moderation/reports?cursor=${encodeURIComponent(nextCursor)}`,
        { token: session.token },
      );
      const nextReports = response.reports.filter(
        (report) => report.status === 'open' && !report.actionHistory?.length,
      );
      setReports((current) => {
        const ids = new Set(current.map((report) => report.id));
        return [
          ...current,
          ...nextReports.filter((report) => !ids.has(report.id)),
        ];
      });
      setNextCursor(response.nextCursor);
      setHigherStaffOnline(response.higherStaffOnline ?? false);
    } catch (error) {
      const message = getErrorMessage(error, 'Could not load older reports');
      setLoadError(message);
      onNotify(message, 'error');
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, nextCursor, onNotify, session.token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!socket) return;
    const handleUpdate = () => void refresh();
    const handlePresenceUpdate = (users: OnlineUserPresence[]) => {
      setHigherStaffOnline(
        users.some(
          (user) =>
            !user.isGuest &&
            user.status !== 'banned' &&
            ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
        ),
      );
    };
    socket.on('moderation:reports_updated', handleUpdate);
    socket.on('presence:update', handlePresenceUpdate);
    return () => {
      socket.off('moderation:reports_updated', handleUpdate);
      socket.off('presence:update', handlePresenceUpdate);
    };
  }, [refresh, socket]);

  async function dismissReport(report: ReportItem) {
    const dismissReason = dismissReasons[report.id];
    if (!dismissReason) return;
    setBusyReportId(report.id);
    try {
      await apiRequest(
        `/api/moderation/reports/${encodeURIComponent(report.id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: {
            status: 'dismissed',
            dismissReason,
            customNote: dismissNotes[report.id] ?? '',
          },
        },
      );
      onNotify('Report dismissed');
      setReports((current) => current.filter((item) => item.id !== report.id));
      setDismissFormReportId(null);
      await refresh();
    } catch (error) {
      onNotify(getErrorMessage(error, 'Could not dismiss report'), 'error');
    } finally {
      setBusyReportId(null);
    }
  }

  function getActionDurationMinutes(
    reportId: string,
    action: Exclude<ModerationAction, 'ban'>,
  ): number | null {
    const duration = kickDurations[reportId];
    if (!duration?.choice) return null;
    const isCustom = duration.choice === 'custom';
    const amount = isCustom
      ? Number(duration.customAmount)
      : Number(duration.choice);
    if (!Number.isInteger(amount)) return null;
    const unit = isCustom
      ? duration.customUnit
      : action === 'restrict'
        ? 'hours'
        : 'minutes';
    if (action === 'restrict' && unit === 'minutes') return null;
    const multiplier = unit === 'days' ? 1_440 : unit === 'hours' ? 60 : 1;
    const minutes = amount * multiplier;
    const minimum = action === 'restrict' ? 60 : 2;
    const maximum =
      action === 'restrict' ? 43_200 : action === 'mute' ? 10_080 : 525_600;
    return minutes >= minimum && minutes <= maximum ? minutes : null;
  }

  async function confirmSelectedAction(
    report: ReportItem,
    resolveAfterAction: boolean,
  ) {
    const action = selectedActions[report.id];
    if (!action) return;
    const durationMinutes =
      action === 'ban' ? null : getActionDurationMinutes(report.id, action);
    if (action !== 'ban' && durationMinutes === null) return;

    setBusyReportId(report.id);
    const reason = report.reason.slice(0, action === 'ban' ? 240 : 200);
    const targetPath = report.targetRole === 'GUEST' ? 'guests' : 'users';
    const path = `/api/moderation/${targetPath}/${encodeURIComponent(report.targetUserId)}/${action}`;
    const body =
      action === 'mute'
        ? {
            minutes: durationMinutes,
            reason,
            reportId: report.id,
            resolveReport: resolveAfterAction,
          }
        : action === 'restrict'
          ? {
              hours: durationMinutes! / 60,
              reason,
              reportId: report.id,
              resolveReport: resolveAfterAction,
            }
          : action === 'kick'
            ? {
                durationMinutes,
                reason,
                reportId: report.id,
                resolveReport: resolveAfterAction,
              }
            : {
                reason,
                reportId: report.id,
                resolveReport: resolveAfterAction,
              };
    try {
      await apiRequest(path, {
        method: 'POST',
        token: session.token,
        body,
      });
      onNotify(
        action === 'mute'
          ? `${resolveAfterAction ? 'Muted and resolved report for' : 'Muted'} ${report.targetUsername} for ${formatDuration(durationMinutes!)}`
          : action === 'restrict'
            ? `${resolveAfterAction ? 'Restricted and resolved report for' : 'Restricted'} ${report.targetUsername} for ${formatDuration(durationMinutes!)}`
            : action === 'kick'
              ? `${resolveAfterAction ? 'Kicked and resolved report for' : 'Kicked'} ${report.targetUsername} for ${formatDuration(durationMinutes!)}`
              : `${resolveAfterAction ? 'Banned and resolved report for' : 'Banned'} ${report.targetUsername}`,
      );
      setSelectedActions((current) => ({ ...current, [report.id]: undefined }));
      setReports((current) => current.filter((item) => item.id !== report.id));
      await refresh();
    } catch (error) {
      onNotify(getErrorMessage(error, 'Moderation action failed'), 'error');
    } finally {
      setBusyReportId(null);
    }
  }

  function selectAction(reportId: string, action: ModerationAction) {
    setDismissFormReportId(null);
    setCustomDurationReportId(null);
    if (selectedActions[reportId] === action) return;
    setSelectedActions((current) => ({ ...current, [reportId]: action }));
    setKickDurations((current) => ({
      ...current,
      [reportId]: getDefaultDuration(action),
    }));
  }

  function updateKickDuration(
    reportId: string,
    updates: Partial<KickDurationState>,
  ) {
    setKickDurations((current) => ({
      ...current,
      [reportId]: {
        choice: '',
        customAmount: '',
        customUnit: 'minutes',
        ...current[reportId],
        ...updates,
      },
    }));
  }

  const role = session.user.role;

  return (
    <section
      className="reports-inbox-view"
      aria-labelledby="reports-inbox-title"
    >
      <header className="reports-inbox-header">
        <h1 id="reports-inbox-title">Reports</h1>
        <div className="reports-inbox-header-actions">
          <button
            type="button"
            className="reports-refresh-btn"
            onClick={() => void refresh()}
            disabled={loading}
            aria-label="Refresh reports"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          <button
            type="button"
            className="mini-action-btn"
            onClick={onClose}
            aria-label="Close reports"
            title="Close reports"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      {role === 'PATROL' && (
        <div
          className={`reports-patrol-notice ${higherStaffOnline ? 'inactive' : ''}`}
        >
          <ShieldAlert size={17} />
          {higherStaffOnline
            ? 'Mute authority is inactive while an Owner, Admin, or Moderator is online.'
            : 'No higher-level staff are online. Patrol mute authority is active.'}
        </div>
      )}

      {loadError && (
        <div className="reports-load-error" role="alert">
          {loadError}
          <button
            type="button"
            className="text-btn"
            onClick={() => void refresh()}
          >
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <div className="reports-empty-state" role="status">
          Loading reports…
        </div>
      ) : reports.length === 0 ? (
        <div className="reports-empty-state">
          <Check size={24} />
          <strong>No reports to review</strong>
          <span>New reports will appear here.</span>
        </div>
      ) : (
        <div className="reports-list">
          {reports.map((report) => {
            const isOpen = report.status === 'open';
            const isBusy = busyReportId === report.id;
            const targetProfile = getTargetProfile(report);
            const reporterProfile = getReporterProfile(report);
            const canActOnTarget =
              (AUTHORITY_LEVEL[role] ?? 0) >
              (AUTHORITY_LEVEL[report.targetRole as Role] ?? 0);
            const canMute =
              (['OWNER', 'ADMIN', 'MODERATOR'].includes(role) &&
                canActOnTarget) ||
              (role === 'PATROL' && canActOnTarget && !higherStaffOnline);
            const canRestrict =
              canActOnTarget && ['OWNER', 'ADMIN', 'MODERATOR'].includes(role);
            const canKick =
              canActOnTarget && ['OWNER', 'ADMIN', 'MODERATOR'].includes(role);
            const canBan = canActOnTarget && ['OWNER', 'ADMIN'].includes(role);
            const expanded = expandedReportId === report.id;
            const detailsId = `report-details-${report.id}`;
            const selectedAction = selectedActions[report.id];
            const durationMinutes =
              selectedAction && selectedAction !== 'ban'
                ? getActionDurationMinutes(report.id, selectedAction)
                : null;
            const actionOptions: Array<ReportDropdownOption<ModerationAction>> =
              [];
            if (canMute) actionOptions.push({ value: 'mute', label: 'Mute' });
            if (canRestrict)
              actionOptions.push({ value: 'restrict', label: 'Restrict' });
            if (canKick) actionOptions.push({ value: 'kick', label: 'Kick' });
            if (canBan) actionOptions.push({ value: 'ban', label: 'Ban' });
            const durationChoice =
              selectedAction === 'ban'
                ? ''
                : (kickDurations[report.id]?.choice ?? '');
            const durationOptions = selectedAction
              ? getDurationOptions(selectedAction).map((option) =>
                  option.value === 'custom' &&
                  kickDurations[report.id]?.choice === 'custom' &&
                  durationMinutes !== null
                    ? {
                        ...option,
                        label: formatDuration(durationMinutes),
                      }
                    : option,
                )
              : [];
            const canConfirmAction =
              Boolean(selectedAction) &&
              (selectedAction === 'ban' || durationMinutes !== null);

            return (
              <article
                className={`reports-item ${isOpen ? 'is-open' : 'is-closed'}`}
                key={report.id}
              >
                <div className="reports-list-row">
                  <div className="reports-list-target">
                    <ProfileAvatarLink
                      profile={targetProfile}
                      onOpenProfile={onOpenProfile}
                      size={30}
                      className="reports-list-avatar"
                    />
                    {targetProfile.isProfileAvailable ? (
                      <button
                        type="button"
                        className="reports-profile-link reports-list-target-name"
                        onClick={() => onOpenProfile(targetProfile.userId)}
                      >
                        {report.targetUsername}
                      </button>
                    ) : (
                      <strong className="reports-list-target-name">
                        {report.targetUsername}
                      </strong>
                    )}
                  </div>
                  <span className="reports-list-category">
                    {CATEGORY_LABELS[report.category]}
                  </span>
                  <button
                    type="button"
                    className={`query-list-expand${expanded ? ' is-expanded' : ''}`}
                    onClick={() =>
                      setExpandedReportId(expanded ? null : report.id)
                    }
                    aria-label={`${expanded ? 'Hide' : 'Show'} details for the report about ${report.targetUsername}`}
                    aria-expanded={expanded}
                    aria-controls={detailsId}
                  >
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                </div>
                <div
                  id={detailsId}
                  className="reports-expanded-details"
                  hidden={!expanded}
                >
                  <div className="reports-reason-row">
                    <div className="reports-reporter">
                      <span>Reported by</span>
                      <ProfileAvatarLink
                        profile={reporterProfile}
                        onOpenProfile={onOpenProfile}
                        size={28}
                        className="reports-reporter-avatar"
                      />
                      {reporterProfile.isProfileAvailable ? (
                        <button
                          type="button"
                          className="reports-profile-link"
                          onClick={() => onOpenProfile(reporterProfile.userId)}
                        >
                          {report.reporterUsername}
                        </button>
                      ) : (
                        <strong>{report.reporterUsername}</strong>
                      )}
                    </div>
                    <time
                      className="reports-created-at"
                      dateTime={report.createdAt}
                      title={new Date(report.createdAt).toLocaleString()}
                    >
                      {new Date(report.createdAt).toLocaleString()}
                    </time>
                  </div>
                  <p className="reports-reason">{report.reason}</p>
                  {report.messageExcerpt && (
                    <blockquote className="reports-message-excerpt">
                      {report.messageExcerpt}
                    </blockquote>
                  )}
                  {report.attachments && report.attachments.length > 0 && (
                    <div
                      className="reports-message-attachments"
                      role="group"
                      aria-label="Media from reported message"
                    >
                      {report.attachments.map((attachment, index) => (
                        <ReportAttachmentPreview
                          key={`${report.id}-attachment-${index}`}
                          attachment={attachment}
                        />
                      ))}
                    </div>
                  )}

                  {isOpen && (
                    <>
                      <div className="reports-actions">
                        <div className="reports-action-grid">
                          <div className="reports-action-column">
                            <span className="reports-control-label">
                              Action
                            </span>
                            <ReportDropdown
                              id={`report-action-${report.id}`}
                              label="Action"
                              value={selectedAction ?? ''}
                              options={actionOptions}
                              placeholder="Select"
                              disabled={isBusy}
                              onChange={(action) =>
                                selectAction(report.id, action)
                              }
                            />
                          </div>
                          <div className="reports-duration-column">
                            <span className="reports-control-label">
                              Duration
                            </span>
                            <ReportDropdown
                              id={`report-duration-${report.id}`}
                              label="Duration"
                              value={durationChoice}
                              options={durationOptions}
                              placeholder={
                                selectedAction ? 'Select duration' : '—'
                              }
                              disabled={
                                isBusy ||
                                !selectedAction ||
                                selectedAction === 'ban'
                              }
                              onChange={(choice) => {
                                if (choice === 'custom') {
                                  setCustomDurationReportId(report.id);
                                  return;
                                }
                                updateKickDuration(report.id, { choice });
                              }}
                            />
                          </div>
                        </div>
                        {customDurationReportId === report.id &&
                          selectedAction &&
                          selectedAction !== 'ban' && (
                            <CustomDurationPopup
                              action={selectedAction}
                              initialDuration={
                                kickDurations[report.id] ??
                                getDefaultDuration(selectedAction)
                              }
                              onCancel={() => setCustomDurationReportId(null)}
                              onSave={(amount, unit) => {
                                updateKickDuration(report.id, {
                                  choice: 'custom',
                                  customAmount: amount,
                                  customUnit: unit,
                                });
                                setCustomDurationReportId(null);
                              }}
                            />
                          )}
                        {role !== 'PATROL' && (
                          <div className="reports-review-actions">
                            <button
                              type="button"
                              className="reports-action-btn"
                              onClick={() =>
                                void confirmSelectedAction(report, true)
                              }
                              disabled={isBusy || !canConfirmAction}
                            >
                              <Check size={14} />
                              Resolve
                            </button>
                            <button
                              type="button"
                              className="reports-action-btn muted"
                              onClick={() => {
                                setSelectedActions((current) => ({
                                  ...current,
                                  [report.id]: undefined,
                                }));
                                setDismissFormReportId(
                                  dismissFormReportId === report.id
                                    ? null
                                    : report.id,
                                );
                              }}
                              disabled={isBusy}
                            >
                              <X size={14} />
                              Dismiss
                            </button>
                          </div>
                        )}
                        {role === 'PATROL' && (
                          <div className="reports-review-actions">
                            <button
                              type="button"
                              className="reports-action-btn"
                              onClick={() =>
                                void confirmSelectedAction(report, false)
                              }
                              disabled={
                                isBusy ||
                                !canConfirmAction ||
                                selectedAction !== 'mute'
                              }
                            >
                              <Check size={14} />
                              Apply mute
                            </button>
                          </div>
                        )}
                      </div>
                      {dismissFormReportId === report.id && (
                        <div className="reports-dismiss-form">
                          <label>
                            Dismissal reason
                            <DismissReasonSelect
                              reportId={report.id}
                              value={dismissReasons[report.id] ?? ''}
                              disabled={isBusy}
                              onChange={(value) =>
                                setDismissReasons((current) => ({
                                  ...current,
                                  [report.id]: value,
                                }))
                              }
                            />
                          </label>
                          <label>
                            Optional note
                            <textarea
                              value={dismissNotes[report.id] ?? ''}
                              maxLength={300}
                              rows={2}
                              onChange={(event) =>
                                setDismissNotes((current) => ({
                                  ...current,
                                  [report.id]: event.target.value,
                                }))
                              }
                              placeholder="Add brief context for the reporter"
                              disabled={isBusy}
                            />
                          </label>
                          <div className="reports-dismiss-controls">
                            <button
                              type="button"
                              className="reports-action-btn muted"
                              onClick={() => setDismissFormReportId(null)}
                              disabled={isBusy}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="reports-action-btn danger"
                              onClick={() => void dismissReport(report)}
                              disabled={isBusy || !dismissReasons[report.id]}
                            >
                              Confirm dismissal
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && nextCursor && (
        <button
          type="button"
          className="reports-action-btn"
          onClick={() => void loadMoreReports()}
          disabled={loadingMore}
        >
          {loadingMore ? 'Loading older reports…' : 'Load older reports'}
        </button>
      )}
    </section>
  );
}
