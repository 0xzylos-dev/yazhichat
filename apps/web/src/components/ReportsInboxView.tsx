import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import { ProfileAvatarLink } from './ProfileAvatarLink';
import {
  AUTHORITY_LEVEL,
  type OnlineUserPresence,
  type ReportItem,
  type ReportProfile,
  type Role,
  type SessionState,
} from '../types';
import { RoleBadge } from './RoleBadge';

interface ReportsResponse {
  reports: ReportItem[];
  higherStaffOnline?: boolean;
}

function getTargetProfile(report: ReportItem): ReportProfile {
  return (
    report.targetProfile ?? {
      userId: report.targetUserId,
      username: report.targetUsername,
      displayName: report.targetUsername,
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
      displayName: report.reporterUsername,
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
type KickDurationState = {
  choice: '' | '2' | '5' | '10' | '30' | 'custom';
  customAmount: string;
  customUnit: KickUnit;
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

const KICK_DURATION_OPTIONS = [
  { choice: '2', label: '2 min' },
  { choice: '5', label: '5 min' },
  { choice: '10', label: '10 min' },
  { choice: '30', label: '30 min' },
] as const;

const KICK_UNITS: Array<{ value: KickUnit; label: string }> = [
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];

function formatKickDuration(minutes: number): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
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
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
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
        !rootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  function showOptions(index = selectedIndex >= 0 ? selectedIndex : 0) {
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
      {open && (
        <div
          id={listboxId}
          className="reports-select-options"
          role="listbox"
          aria-label="Dismissal reasons"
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
              {value === reason.value && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReportsInboxView({
  session,
  socket,
  onNotify,
  onOpenProfile,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
  onOpenProfile: (userId: string) => void;
}) {
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [higherStaffOnline, setHigherStaffOnline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [selectedActions, setSelectedActions] = useState<
    Record<string, ModerationAction | undefined>
  >({});
  const [kickDurations, setKickDurations] = useState<
    Record<string, KickDurationState | undefined>
  >({});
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
      setReports(response.reports);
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
      setDismissFormReportId(null);
      await refresh();
    } catch (error) {
      onNotify(getErrorMessage(error, 'Could not dismiss report'), 'error');
    } finally {
      setBusyReportId(null);
    }
  }

  function getKickDurationMinutes(reportId: string): number | null {
    const duration = kickDurations[reportId];
    if (!duration?.choice) return null;
    if (duration.choice !== 'custom') return Number(duration.choice);
    const amount = Number(duration.customAmount);
    if (!Number.isInteger(amount) || amount < 1) return null;
    const multiplier =
      duration.customUnit === 'days'
        ? 1_440
        : duration.customUnit === 'hours'
          ? 60
          : 1;
    const minutes = amount * multiplier;
    return minutes <= 525_600 ? minutes : null;
  }

  async function confirmSelectedAction(
    report: ReportItem,
    resolveAfterAction: boolean,
  ) {
    const action = selectedActions[report.id];
    if (!action) return;
    const kickDurationMinutes =
      action === 'kick' ? getKickDurationMinutes(report.id) : null;
    if (action === 'kick' && kickDurationMinutes === null) return;

    setBusyReportId(report.id);
    const reason = report.reason.slice(0, action === 'ban' ? 240 : 200);
    const path = `/api/moderation/users/${encodeURIComponent(report.targetUserId)}/${action}`;
    const body =
      action === 'mute'
        ? {
            minutes: 30,
            reason,
            reportId: report.id,
            resolveReport: resolveAfterAction,
          }
        : action === 'restrict'
          ? {
              hours: 24,
              reason,
              reportId: report.id,
              resolveReport: resolveAfterAction,
            }
          : action === 'kick'
            ? {
                durationMinutes: kickDurationMinutes,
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
          ? `${resolveAfterAction ? 'Muted and resolved report for' : 'Muted'} ${report.targetUsername} for 30 minutes`
          : action === 'restrict'
            ? `${resolveAfterAction ? 'Restricted and resolved report for' : 'Restricted'} ${report.targetUsername} for 24 hours`
            : action === 'kick'
              ? `${resolveAfterAction ? 'Kicked and resolved report for' : 'Kicked'} ${report.targetUsername} for ${formatKickDuration(kickDurationMinutes!)}`
              : `${resolveAfterAction ? 'Banned and resolved report for' : 'Banned'} ${report.targetUsername}`,
      );
      setSelectedActions((current) => ({ ...current, [report.id]: undefined }));
      await refresh();
    } catch (error) {
      onNotify(getErrorMessage(error, 'Moderation action failed'), 'error');
    } finally {
      setBusyReportId(null);
    }
  }

  function selectAction(reportId: string, action: ModerationAction) {
    setDismissFormReportId(null);
    setSelectedActions((current) => ({ ...current, [reportId]: action }));
    if (action === 'kick') {
      setKickDurations((current) => ({
        ...current,
        [reportId]: current[reportId] ?? {
          choice: '',
          customAmount: '',
          customUnit: 'minutes',
        },
      }));
    }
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

  const openCount = reports.filter((report) => report.status === 'open').length;
  const role = session.user.role;

  return (
    <section
      className="reports-inbox-view"
      aria-labelledby="reports-inbox-title"
    >
      <header className="reports-inbox-header">
        <div>
          <div className="eyebrow-label">Moderation</div>
          <h1 id="reports-inbox-title">Reports inbox</h1>
          <p>Review reports and take actions permitted for your staff role.</p>
        </div>
        <div className="reports-inbox-header-actions">
          <span className="reports-inbox-count">
            {openCount} open {openCount === 1 ? 'report' : 'reports'}
          </span>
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
              report.targetRole !== 'GUEST' &&
              ((['OWNER', 'ADMIN', 'MODERATOR'].includes(role) &&
                canActOnTarget) ||
                (role === 'PATROL' && canActOnTarget && !higherStaffOnline));
            const canRestrict =
              report.targetRole !== 'GUEST' &&
              canActOnTarget &&
              ['OWNER', 'ADMIN', 'MODERATOR'].includes(role);
            const canKick =
              report.targetRole !== 'GUEST' &&
              canActOnTarget &&
              ['OWNER', 'ADMIN', 'MODERATOR'].includes(role);
            const canBan =
              report.targetRole !== 'GUEST' &&
              canActOnTarget &&
              ['OWNER', 'ADMIN'].includes(role);
            const expanded = expandedReportId === report.id;
            const selectedAction = selectedActions[report.id];
            const kickDurationMinutes = getKickDurationMinutes(report.id);
            const canConfirmAction =
              Boolean(selectedAction) &&
              (selectedAction !== 'kick' || kickDurationMinutes !== null);

            return (
              <article
                className={`reports-item ${isOpen ? 'is-open' : 'is-closed'}`}
                key={report.id}
              >
                <div className="reports-item-heading">
                  <div className="reports-target">
                    <ProfileAvatarLink
                      profile={targetProfile}
                      onOpenProfile={onOpenProfile}
                      size={38}
                      className="reports-target-avatar"
                    />
                    <div className="reports-target-details">
                      {!targetProfile.isProfileAvailable ? (
                        <strong>{report.targetUsername}</strong>
                      ) : (
                        <button
                          type="button"
                          className="reports-profile-link"
                          onClick={() => onOpenProfile(targetProfile.userId)}
                        >
                          {report.targetUsername}
                        </button>
                      )}
                      <RoleBadge role={report.targetRole} />
                    </div>
                  </div>
                  <div className="reports-item-meta">
                    <span className={`reports-status ${report.status}`}>
                      {report.status}
                    </span>
                    <span title={new Date(report.createdAt).toLocaleString()}>
                      <Clock3 size={13} />
                      {new Date(report.createdAt).toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="reports-reason-row">
                  <span className="reports-category">
                    {CATEGORY_LABELS[report.category]}
                  </span>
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
                </div>
                <p className="reports-reason">{report.reason}</p>
                {report.messageExcerpt && (
                  <blockquote className="reports-message-excerpt">
                    {report.messageExcerpt}
                  </blockquote>
                )}

                {report.actionHistory && report.actionHistory.length > 0 && (
                  <div className="reports-history">
                    <button
                      type="button"
                      className="reports-history-toggle"
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedReportId(expanded ? null : report.id)
                      }
                    >
                      {expanded ? (
                        <ChevronUp size={15} />
                      ) : (
                        <ChevronDown size={15} />
                      )}
                      {report.actionHistory.length} action
                      {report.actionHistory.length === 1 ? '' : 's'} recorded
                    </button>
                    {expanded && (
                      <ol>
                        {[...report.actionHistory]
                          .reverse()
                          .map((entry, index) => (
                            <li
                              key={`${report.id}-${entry.createdAt}-${index}`}
                            >
                              <div className="reports-history-profiles">
                                {entry.actorProfile && (
                                  <ProfileAvatarLink
                                    profile={entry.actorProfile}
                                    onOpenProfile={onOpenProfile}
                                    size={28}
                                  />
                                )}
                                {entry.targetProfile && (
                                  <ProfileAvatarLink
                                    profile={entry.targetProfile}
                                    onOpenProfile={onOpenProfile}
                                    size={28}
                                  />
                                )}
                                <span>
                                  <strong>{entry.action}</strong>
                                  {' — '}
                                  {entry.details}
                                </span>
                              </div>
                              <small>
                                by {entry.actorUsername} ·{' '}
                                {new Date(entry.createdAt).toLocaleString()}
                              </small>
                            </li>
                          ))}
                      </ol>
                    )}
                  </div>
                )}

                {isOpen && (
                  <>
                    <div className="reports-actions">
                      <div className="reports-action-selection">
                        <div className="reports-moderation-actions">
                          {canMute && (
                            <button
                              type="button"
                              className={`reports-action-btn ${selectedAction === 'mute' ? 'selected' : ''}`}
                              aria-pressed={selectedAction === 'mute'}
                              onClick={() => selectAction(report.id, 'mute')}
                              disabled={isBusy}
                            >
                              Mute 30m
                            </button>
                          )}
                          {canRestrict && (
                            <button
                              type="button"
                              className={`reports-action-btn ${selectedAction === 'restrict' ? 'selected' : ''}`}
                              aria-pressed={selectedAction === 'restrict'}
                              onClick={() =>
                                selectAction(report.id, 'restrict')
                              }
                              disabled={isBusy}
                            >
                              Restrict 24h
                            </button>
                          )}
                          {canKick && (
                            <button
                              type="button"
                              className={`reports-action-btn ${selectedAction === 'kick' ? 'selected' : ''}`}
                              aria-pressed={selectedAction === 'kick'}
                              onClick={() => selectAction(report.id, 'kick')}
                              disabled={isBusy}
                            >
                              Kick
                            </button>
                          )}
                          {canBan && (
                            <button
                              type="button"
                              className={`reports-action-btn danger ${selectedAction === 'ban' ? 'selected' : ''}`}
                              aria-pressed={selectedAction === 'ban'}
                              onClick={() => selectAction(report.id, 'ban')}
                              disabled={isBusy}
                            >
                              Ban
                            </button>
                          )}
                        </div>
                        {selectedAction === 'kick' && (
                          <div className="reports-kick-config">
                            <span className="reports-kick-label">
                              Kick duration
                            </span>
                            <div
                              className="reports-kick-options"
                              role="group"
                              aria-label="Kick duration"
                            >
                              {KICK_DURATION_OPTIONS.map(
                                ({ choice, label }) => (
                                  <button
                                    key={choice}
                                    type="button"
                                    className={`reports-duration-option ${kickDurations[report.id]?.choice === choice ? 'selected' : ''}`}
                                    aria-pressed={
                                      kickDurations[report.id]?.choice ===
                                      choice
                                    }
                                    onClick={() =>
                                      updateKickDuration(report.id, { choice })
                                    }
                                    disabled={isBusy}
                                  >
                                    {label}
                                  </button>
                                ),
                              )}
                              <button
                                type="button"
                                className={`reports-duration-option ${kickDurations[report.id]?.choice === 'custom' ? 'selected' : ''}`}
                                aria-pressed={
                                  kickDurations[report.id]?.choice === 'custom'
                                }
                                onClick={() =>
                                  updateKickDuration(report.id, {
                                    choice: 'custom',
                                  })
                                }
                                disabled={isBusy}
                              >
                                Custom
                              </button>
                            </div>
                            {kickDurations[report.id]?.choice === 'custom' && (
                              <div className="reports-kick-custom">
                                <input
                                  type="number"
                                  aria-label="Custom kick duration"
                                  placeholder="Up to 365 days"
                                  min="1"
                                  max={
                                    kickDurations[report.id]?.customUnit ===
                                    'days'
                                      ? '365'
                                      : kickDurations[report.id]?.customUnit ===
                                          'hours'
                                        ? '8760'
                                        : '525600'
                                  }
                                  step="1"
                                  value={
                                    kickDurations[report.id]?.customAmount ?? ''
                                  }
                                  onChange={(event) =>
                                    updateKickDuration(report.id, {
                                      customAmount: event.target.value,
                                    })
                                  }
                                  disabled={isBusy}
                                />
                                <div
                                  className="reports-kick-units"
                                  role="group"
                                  aria-label="Custom kick duration unit"
                                >
                                  {KICK_UNITS.map(({ value, label }) => (
                                    <button
                                      key={value}
                                      type="button"
                                      className={`reports-duration-option ${kickDurations[report.id]?.customUnit === value ? 'selected' : ''}`}
                                      aria-pressed={
                                        kickDurations[report.id]?.customUnit ===
                                        value
                                      }
                                      onClick={() =>
                                        updateKickDuration(report.id, {
                                          customUnit: value,
                                        })
                                      }
                                      disabled={isBusy}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      {role !== 'PATROL' && (
                        <div className="reports-review-actions">
                          {selectedAction && (
                            <span className="reports-selected-action">
                              Selected: {selectedAction}
                            </span>
                          )}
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
                          {selectedAction && (
                            <span className="reports-selected-action">
                              Selected: {selectedAction}
                            </span>
                          )}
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
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
