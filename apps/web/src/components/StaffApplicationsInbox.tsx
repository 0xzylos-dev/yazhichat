import { useCallback, useEffect, useState } from 'react';
import { Check, Clock3, Filter, RefreshCw, Trash2, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiDownload, apiRequest } from '../lib/api';
import type {
  PublicUserSummary,
  SessionState,
  StaffApplicationRole,
} from '../types';
import { UserAvatar } from './RoleBadge';
import { LoadingIndicator } from './LoadingIndicator';
import { MediaTransferIndicator } from './MediaTransferIndicator';

interface ApplicationItem {
  id: string;
  userId: string;
  username: string;
  role: StaffApplicationRole;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  status: 'pending' | 'green_zone' | 'waiting_list' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewNote?: string;
  applicant: PublicUserSummary | null;
}

type ApplicationFilter =
  'all' | 'pending' | 'green_zone' | 'waiting_list' | 'rejected';

const APPLICATION_FILTERS: Array<{
  value: ApplicationFilter;
  label: string;
}> = [
  { value: 'all', label: 'All applications' },
  { value: 'pending', label: 'Pending' },
  { value: 'green_zone', label: 'Green Zone' },
  { value: 'waiting_list', label: 'Waiting List' },
  { value: 'rejected', label: 'Rejected' },
];

function applicationStatusLabel(status: ApplicationItem['status']): string {
  switch (status) {
    case 'green_zone':
      return 'Green Zone';
    case 'waiting_list':
      return 'Waiting List';
    case 'approved':
      return 'Approved';
    default:
      return status;
  }
}

const ROLE_LABELS: Record<StaffApplicationRole, string> = {
  ADMIN: 'Admin',
  MODERATOR: 'Moderator',
  PATROL: 'Patrol',
  RJ: 'Radio Jockey',
  DJ: 'DJ',
};

function ApplicationAudio({
  application,
  token,
  onError,
}: {
  application: ApplicationItem;
  token: string;
  onError: (message: string) => void;
}) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl],
  );

  async function loadAudio() {
    setLoading(true);
    try {
      const audio = await apiDownload(
        `/api/staff-applications/${encodeURIComponent(application.id)}/audio`,
        token,
      );
      setAudioUrl(URL.createObjectURL(audio));
    } catch (error) {
      onError(
        error instanceof Error ? error.message : 'Unable to load recording.',
      );
    } finally {
      setLoading(false);
    }
  }

  return audioUrl ? (
    <audio
      controls
      preload="none"
      src={audioUrl}
      aria-label={`${application.username} voice application`}
    />
  ) : (
    <button
      className="btn-secondary"
      type="button"
      disabled={loading}
      aria-label={loading ? 'Loading recording' : undefined}
      onClick={() => void loadAudio()}
    >
      {loading ? <MediaTransferIndicator /> : 'Listen to recording'}
    </button>
  );
}

export function StaffApplicationsInbox({
  session,
  socket,
  onNotify,
  onOpenProfile,
  onApplicationsViewed,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  onOpenProfile: (userId: string) => void;
  onApplicationsViewed: (latestAt: string) => void;
}) {
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<ApplicationFilter>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest<{ applications: ApplicationItem[] }>(
        '/api/staff-applications',
        { token: session.token },
      );
      setApplications(result.applications);
      const latestAt = result.applications.reduce(
        (latest, application) =>
          application.submittedAt > latest ? application.submittedAt : latest,
        '',
      );
      onApplicationsViewed(latestAt);
    } catch (loadError) {
      const message =
        loadError instanceof Error
          ? loadError.message
          : 'Unable to load staff applications.';
      setError(message);
      onNotify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onApplicationsViewed, onNotify, session.token]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    if (!socket) return;
    socket.on('staff-application:received', loadApplications);
    return () => {
      socket.off('staff-application:received', loadApplications);
    };
  }, [loadApplications, socket]);

  async function deleteApplication(application: ApplicationItem) {
    if (
      !window.confirm(
        `Permanently delete ${application.username}'s ${ROLE_LABELS[application.role]} application and its voice recording?`,
      )
    ) {
      return;
    }
    setRemovingId(application.id);
    try {
      await apiRequest(
        `/api/staff-applications/${encodeURIComponent(application.id)}`,
        { method: 'DELETE', token: session.token },
      );
      const remainingApplications = applications.filter(
        (item) => item.id !== application.id,
      );
      setApplications(remainingApplications);
      const latestRemainingAt = remainingApplications.reduce(
        (latest, item) =>
          item.submittedAt > latest ? item.submittedAt : latest,
        '',
      );
      onApplicationsViewed(latestRemainingAt || new Date().toISOString());
      onNotify('Application and voice recording permanently deleted.');
    } catch (deleteError) {
      const message =
        deleteError instanceof Error
          ? deleteError.message
          : 'Unable to delete application.';
      onNotify(message, 'error');
    } finally {
      setRemovingId(null);
    }
  }

  async function reviewApplication(
    application: ApplicationItem,
    decision: 'green_zone' | 'waiting_list' | 'rejected',
  ) {
    const action = applicationStatusLabel(decision);
    if (
      !window.confirm(
        `${decision === 'rejected' ? 'Reject' : `Move to ${action}`} ${application.username}'s application?`,
      )
    ) {
      return;
    }
    setRemovingId(application.id);
    try {
      const result = await apiRequest<{
        application: Pick<ApplicationItem, 'id' | 'status' | 'reviewedAt'>;
      }>(
        `/api/staff-applications/${encodeURIComponent(application.id)}/review`,
        {
          method: 'POST',
          token: session.token,
          body: { decision, note: '' },
        },
      );
      setApplications((current) =>
        current.map((item) =>
          item.id === application.id
            ? {
                ...item,
                status: result.application.status,
                reviewedAt: result.application.reviewedAt,
              }
            : item,
        ),
      );
      onNotify(
        `Application moved to ${action}. The applicant's role was not changed.`,
      );
    } catch (reviewError) {
      const message =
        reviewError instanceof Error
          ? reviewError.message
          : 'Unable to save the application decision.';
      onNotify(message, 'error');
    } finally {
      setRemovingId(null);
    }
  }

  const filteredApplications = applications.filter(
    (application) =>
      statusFilter === 'all' || application.status === statusFilter,
  );

  return (
    <section className="staff-applications-inbox">
      <header className="staff-applications-inbox-header">
        <div>
          <h2>Application Receiving Center</h2>
          <p>
            Listen to each application and decide manually. Role changes are not
            automatic.
          </p>
        </div>
        <div className="staff-applications-inbox-tools">
          <button
            className="btn-secondary"
            type="button"
            aria-expanded={filterMenuOpen}
            onClick={() => setFilterMenuOpen((open) => !open)}
          >
            <Filter size={16} />
            Filter:{' '}
            {APPLICATION_FILTERS.find(
              ({ value }) => value === statusFilter,
            )?.label.replace(' applications', '')}
          </button>
          {filterMenuOpen && (
            <div
              className="staff-applications-filter-menu"
              role="group"
              aria-label="Filter applications by status"
            >
              {APPLICATION_FILTERS.map((filter) => (
                <button
                  className="btn-secondary"
                  type="button"
                  key={filter.value}
                  aria-pressed={statusFilter === filter.value}
                  onClick={() => {
                    setStatusFilter(filter.value);
                    setFilterMenuOpen(false);
                  }}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          )}
          <button
            className="btn-secondary"
            type="button"
            disabled={loading}
            onClick={() => void loadApplications()}
            aria-label="Refresh applications"
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <LoadingIndicator
          className="staff-applications-loading"
          ariaLabel="Loading staff applications"
        />
      ) : applications.length === 0 ? (
        <p className="muted-text">No staff applications have been received.</p>
      ) : filteredApplications.length === 0 ? (
        <p className="muted-text">No applications match the selected status.</p>
      ) : (
        <div className="staff-applications-list">
          {filteredApplications.map((application) => (
            <article className="staff-application-card" key={application.id}>
              <button
                type="button"
                className="staff-application-applicant"
                disabled={!application.applicant}
                onClick={() => onOpenProfile(application.userId)}
                aria-label={`Open ${application.username}'s profile`}
              >
                <UserAvatar
                  src={application.applicant?.avatarUrl}
                  name={application.username}
                  size={48}
                  role={application.applicant?.role}
                  gender={application.applicant?.gender}
                  crop={application.applicant?.avatarCrop}
                />
              </button>
              <div className="staff-application-details">
                <h3>{application.username}</h3>
                <p>
                  Applied for <strong>{ROLE_LABELS[application.role]}</strong>
                </p>
                <p className="muted-text">
                  {new Date(application.submittedAt).toLocaleString()} ·{' '}
                  {Math.ceil(application.durationSeconds)} sec ·{' '}
                  {(application.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                </p>
                <span
                  className={`staff-application-status-badge is-${application.status}`}
                >
                  {applicationStatusLabel(application.status)}
                </span>
                <ApplicationAudio
                  application={application}
                  token={session.token}
                  onError={(message) => onNotify(message, 'error')}
                />
              </div>
              {['pending', 'green_zone', 'waiting_list'].includes(
                application.status,
              ) && (
                <div className="staff-application-review-actions">
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={
                      removingId === application.id ||
                      application.status === 'green_zone'
                    }
                    onClick={() =>
                      void reviewApplication(application, 'green_zone')
                    }
                  >
                    <Check size={16} />
                    Green Zone
                  </button>
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={
                      removingId === application.id ||
                      application.status === 'waiting_list'
                    }
                    onClick={() =>
                      void reviewApplication(application, 'waiting_list')
                    }
                  >
                    <Clock3 size={16} />
                    Waiting List
                  </button>
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={removingId === application.id}
                    onClick={() =>
                      void reviewApplication(application, 'rejected')
                    }
                  >
                    <X size={16} />
                    Reject
                  </button>
                </div>
              )}
              <button
                className="btn-secondary staff-application-delete"
                type="button"
                disabled={removingId === application.id}
                onClick={() => void deleteApplication(application)}
              >
                <Trash2 size={16} />
                {removingId === application.id ? 'Deleting…' : 'Delete'}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
