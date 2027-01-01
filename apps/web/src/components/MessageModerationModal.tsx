import { useMemo, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
  AUTHORITY_LEVEL,
  MODERATION_WARNING_CATEGORIES,
  type ModerationWarningCategory,
  type OnlineUserPresence,
  type PublicMessage,
  type Role,
  type SessionState,
} from '../types';
import { apiRequest } from '../lib/api';
import {
  getDefaultModerationDuration,
  getModerationDurationMinutes,
  ModerationActionControls,
  type ModerationAction,
  type ModerationDurationState,
} from './ModerationActionControls';

const WARNING_CATEGORY_LABELS: Record<ModerationWarningCategory, string> =
  Object.fromEntries(
    MODERATION_WARNING_CATEGORIES.map((category) => [
      category,
      category
        .split('_')
        .map((part) => part[0]?.toUpperCase() + part.slice(1))
        .join(' '),
    ]),
  ) as Record<ModerationWarningCategory, string>;

const MODERATOR_ROLES = new Set<Role>(['OWNER', 'ADMIN', 'MODERATOR']);
const MUTE_ROLES = new Set<Role>([...MODERATOR_ROLES, 'PATROL']);

function getAvailableActions(
  session: SessionState,
  message: PublicMessage,
  onlineUsers: OnlineUserPresence[],
): ModerationAction[] {
  const role = session.user.role;
  if (
    session.isGuest ||
    message.senderId === session.user.id ||
    AUTHORITY_LEVEL[role] <= AUTHORITY_LEVEL[message.senderRole]
  ) {
    return [];
  }

  const permissions = new Set(session.permissions);
  const higherStaffOnline = onlineUsers.some(
    (user) =>
      !user.isGuest &&
      user.status !== 'banned' &&
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
  );
  const actions: ModerationAction[] = [];
  if (MODERATOR_ROLES.has(role) && permissions.has('moderation:warn')) {
    actions.push('warn');
  }
  if (
    MUTE_ROLES.has(role) &&
    permissions.has('moderation:mute') &&
    (role !== 'PATROL' || !higherStaffOnline)
  ) {
    actions.push('mute');
  }
  if (MODERATOR_ROLES.has(role) && permissions.has('moderation:restrict')) {
    actions.push('restrict');
  }
  if (MODERATOR_ROLES.has(role) && permissions.has('moderation:kick')) {
    actions.push('kick');
  }
  if (
    (role === 'OWNER' || role === 'ADMIN') &&
    permissions.has('moderation:ban')
  ) {
    actions.push('ban');
  }
  return actions;
}

export function MessageModerationModal({
  session,
  message,
  onlineUsers,
  onClose,
  onNotify,
}: {
  session: SessionState;
  message: PublicMessage;
  onlineUsers: OnlineUserPresence[];
  onClose: () => void;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
}) {
  const actions = useMemo(
    () => getAvailableActions(session, message, onlineUsers),
    [message, onlineUsers, session],
  );
  const [action, setAction] = useState<ModerationAction | ''>('');
  const [duration, setDuration] = useState<ModerationDurationState>(
    getDefaultModerationDuration('mute'),
  );
  const [category, setCategory] = useState<ModerationWarningCategory>(
    'disruptive_behavior',
  );
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const durationMinutes = action
    ? getModerationDurationMinutes(action, duration)
    : null;

  async function applyAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !actions.includes(action)) return;
    if (action !== 'warn' && action !== 'ban' && durationMinutes === null) {
      return;
    }

    const categoryLabel = WARNING_CATEGORY_LABELS[category];
    const trimmedNote = note.trim();
    const reason = trimmedNote
      ? `${categoryLabel}: ${trimmedNote}`
      : categoryLabel;
    const body =
      action === 'warn'
        ? { category, note: trimmedNote }
        : action === 'mute'
          ? { minutes: durationMinutes!, reason }
          : action === 'restrict'
            ? { hours: durationMinutes! / 60, reason }
            : action === 'kick'
              ? { durationMinutes: durationMinutes!, reason }
              : { reason };

    setBusy(true);
    try {
      const targetPath = message.senderRole === 'GUEST' ? 'guests' : 'users';
      await apiRequest(
        `/api/moderation/${targetPath}/${encodeURIComponent(message.senderId)}/${action}`,
        {
          method: 'POST',
          token: session.token,
          body,
        },
      );
      onNotify(
        action === 'warn'
          ? `Warned ${message.senderUsername} for ${categoryLabel}`
          : `${action.charAt(0).toUpperCase()}${action.slice(1)} applied to ${message.senderUsername}`,
      );
      onClose();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Moderation action failed',
        'error',
      );
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="sheet-backdrop report-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="message-moderation-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        className="sheet-panel report-modal-panel message-moderation-panel"
        onSubmit={(event) => void applyAction(event)}
      >
        <header className="sheet-header">
          <h3 id="message-moderation-title">
            <ShieldAlert size={16} aria-hidden="true" />
            Moderate {message.senderUsername}
          </h3>
          <button
            type="button"
            className="mini-action-btn"
            onClick={onClose}
            aria-label="Close moderation panel"
            disabled={busy}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="sheet-body">
          <div className="field-group">
            <ModerationActionControls
              id={`message-moderation-${message.id}`}
              actions={actions.map((value) => ({
                value,
                label: value.charAt(0).toUpperCase() + value.slice(1),
              }))}
              action={action}
              duration={duration}
              disabled={busy}
              onActionChange={(nextAction) => {
                setAction(nextAction);
                setDuration(getDefaultModerationDuration(nextAction));
              }}
              onDurationChange={(updates) =>
                setDuration((current) => ({ ...current, ...updates }))
              }
            />
          </div>
          <div className="field-group">
            <label
              className="field-label"
              htmlFor="message-moderation-category"
            >
              Reason for action
            </label>
            <select
              id="message-moderation-category"
              className="input"
              value={category}
              onChange={(event) => {
                const nextCategory = MODERATION_WARNING_CATEGORIES.find(
                  (value) => value === event.target.value,
                );
                if (nextCategory) setCategory(nextCategory);
              }}
              disabled={busy}
            >
              {MODERATION_WARNING_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {WARNING_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="message-moderation-note">
              Additional note (optional)
            </label>
            <textarea
              id="message-moderation-note"
              className="textarea"
              value={note}
              maxLength={150}
              rows={2}
              placeholder="Add brief context for the user and audit log"
              onChange={(event) => setNote(event.target.value)}
              disabled={busy}
            />
          </div>
        </div>

        <footer className="sheet-footer">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={
              busy ||
              !action ||
              !actions.includes(action) ||
              (action !== 'warn' &&
                action !== 'ban' &&
                durationMinutes === null)
            }
          >
            <Check size={14} aria-hidden="true" />
            {busy ? 'Applying…' : action ? `Apply ${action}` : 'Choose action'}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  );
}
