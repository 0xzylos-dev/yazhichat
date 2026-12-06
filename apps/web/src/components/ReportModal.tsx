import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../lib/api';
import type { PublicMessage, PublicUserSummary, SessionState } from '../types';

const REPORT_CATEGORIES = [
  ['spam', 'Spam / Flood'],
  ['harassment', 'Harassment / Abuse'],
  ['unsafe_link', 'Unsafe or Phishing Link'],
  ['impersonation', 'Impersonation'],
  ['other', 'Other'],
] as const;

type ReportCategory = (typeof REPORT_CATEGORIES)[number][0];

type ReportModalProps = {
  session: SessionState;
  onClose: () => void;
  onSubmitted: (msg: string) => void;
} & (
  | { message: PublicMessage; targetUser?: never }
  | {
      message?: never;
      targetUser: Pick<PublicUserSummary, 'id' | 'username'>;
    }
);

export function ReportModal({
  session,
  message,
  targetUser,
  onClose,
  onSubmitted,
}: ReportModalProps) {
  const [category, setCategory] = useState<ReportCategory>('spam');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/api/moderation/reports', {
        method: 'POST',
        token: session.token,
        body: {
          targetUserId: message ? message.senderId : targetUser.id,
          ...(message ? { messageId: message.id } : {}),
          category,
          reason: category === 'other' ? reason.trim() : '',
        },
      });
      onSubmitted('Report submitted to moderation queue');
      onClose();
    } catch (err) {
      onSubmitted(
        err instanceof Error ? err.message : 'Could not submit report',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      className="sheet-backdrop report-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={message ? 'Report message' : 'Report user'}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="sheet-panel report-modal-panel">
        <div className="sheet-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Flag size={16} color="#f87185" /> Report{' '}
            {message ? message.senderUsername : targetUser.username}
          </h3>
          <button type="button" className="mini-action-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          <fieldset className="relationship-options profile-report-categories">
            <legend className="field-label">Report category</legend>
            {REPORT_CATEGORIES.map(([value, label]) => (
              <label
                className={`relationship-choice ${category === value ? 'selected' : ''}`}
                key={value}
              >
                <input
                  className="theme-radio"
                  type="radio"
                  name="report-category"
                  value={value}
                  checked={category === value}
                  onChange={() => setCategory(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          {category === 'other' && (
            <div className="field-group">
              <label className="field-label" htmlFor="report-moderator-details">
                Details for Moderators (optional)
              </label>
              <textarea
                id="report-moderator-details"
                className="textarea"
                rows={5}
                maxLength={400}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Add any context that may help moderators..."
              />
            </div>
          )}
        </div>

        <div className="sheet-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-danger" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
