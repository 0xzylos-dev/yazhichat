import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { apiRequest } from '../lib/api';
import type { PublicMessage, SessionState } from '../types';

const REPORT_CATEGORIES = [
  ['spam', 'Spam / Flood'],
  ['harassment', 'Harassment / Abuse'],
  ['unsafe_link', 'Unsafe or Phishing Link'],
  ['impersonation', 'Impersonation'],
  ['other', 'Other'],
] as const;

type ReportCategory = (typeof REPORT_CATEGORIES)[number][0];

export function ReportModal({
  session,
  message,
  onClose,
  onSubmitted,
}: {
  session: SessionState;
  message: PublicMessage;
  onClose: () => void;
  onSubmitted: (msg: string) => void;
}) {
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
          targetUserId: message.senderId,
          messageId: message.id,
          messageExcerpt: message.text.slice(0, 180),
          category,
          reason,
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
      aria-label="Report message"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="sheet-panel report-modal-panel">
        <div className="sheet-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Flag size={16} color="#f87185" /> Report {message.senderUsername}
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
          <div className="field-group">
            <label className="field-label">Details for Moderators</label>
            <textarea
              className="textarea"
              rows={5}
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain what rule was broken..."
            />
          </div>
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
