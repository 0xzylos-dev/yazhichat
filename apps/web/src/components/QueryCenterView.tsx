import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type { SessionState, SupportQueryItem } from '../types';

type QueryCenterMode = 'sender' | 'inbox';

export function QueryCenterView({
  mode,
  session,
  onNotify,
  onSenderQueriesRead,
  socket,
  inDrawer = false,
}: {
  mode: QueryCenterMode;
  session: SessionState;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
  onSenderQueriesRead?: () => void;
  socket: Socket | null;
  inDrawer?: boolean;
}) {
  const [queries, setQueries] = useState<SupportQueryItem[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [expandedQueryId, setExpandedQueryId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const composeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const composerCloseRef = useRef<HTMLButtonElement | null>(null);
  const composerWasOpenRef = useRef(false);
  const isInbox = mode === 'inbox';

  const loadQueries = useCallback(async () => {
    if (!isInbox && session.isGuest) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    setNextCursor(undefined);
    try {
      const response = await apiRequest<{
        queries: SupportQueryItem[];
        nextCursor?: string;
      }>(isInbox ? '/api/queries/inbox' : '/api/queries/mine', {
        token: session.token,
      });
      setQueries(response.queries);
      setNextCursor(response.nextCursor);
      if (!isInbox) {
        await apiRequest('/api/queries/read-replies', {
          method: 'POST',
          token: session.token,
        });
        onSenderQueriesRead?.();
      }
    } catch (err) {
      const text =
        err instanceof Error ? err.message : 'Unable to load support queries';
      setError(text);
      onNotify(text, 'error');
    } finally {
      setLoading(false);
    }
  }, [isInbox, onNotify, onSenderQueriesRead, session.isGuest, session.token]);

  const loadMoreQueries = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const endpoint = isInbox ? '/api/queries/inbox' : '/api/queries/mine';
      const response = await apiRequest<{
        queries: SupportQueryItem[];
        nextCursor?: string;
      }>(`${endpoint}?cursor=${encodeURIComponent(nextCursor)}`, {
        token: session.token,
      });
      setQueries((current) => {
        const ids = new Set(current.map((query) => query.id));
        return [
          ...current,
          ...response.queries.filter((query) => !ids.has(query.id)),
        ];
      });
      setNextCursor(response.nextCursor);
    } catch (err) {
      const text =
        err instanceof Error ? err.message : 'Unable to load older queries';
      setError(text);
      onNotify(text, 'error');
    } finally {
      setLoadingMore(false);
    }
  }, [isInbox, loadingMore, nextCursor, onNotify, session.token]);

  useEffect(() => {
    void loadQueries();
  }, [loadQueries]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadQueries();
    const event = isInbox
      ? 'support-query:inbox_updated'
      : 'support-query:reply_received';
    socket.on(event, refresh);
    return () => {
      socket.off(event, refresh);
    };
  }, [isInbox, loadQueries, socket]);

  useEffect(() => {
    if (!composerOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    composerCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setComposerOpen(false);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [composerOpen]);

  useEffect(() => {
    if (composerWasOpenRef.current && !composerOpen) {
      composeTriggerRef.current?.focus();
    }
    composerWasOpenRef.current = composerOpen;
  }, [composerOpen]);

  async function submitQuery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const response = await apiRequest<{ query: SupportQueryItem }>(
        '/api/queries',
        {
          method: 'POST',
          token: session.token,
          body: { subject, message },
        },
      );
      setQueries((current) => [response.query, ...current]);
      setSubject('');
      setMessage('');
      setComposerOpen(false);
      onNotify('Your query was sent to the Owner and Admin team');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to send your query',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReply(
    event: FormEvent<HTMLFormElement>,
    queryId: string,
  ) {
    event.preventDefault();
    const content = replyDrafts[queryId]?.trim();
    if (!content) return;
    setSubmitting(true);
    try {
      const response = await apiRequest<{ query: SupportQueryItem }>(
        `/api/queries/${encodeURIComponent(queryId)}/replies`,
        {
          method: 'POST',
          token: session.token,
          body: { content },
        },
      );
      setQueries((current) =>
        current.map((query) => (query.id === queryId ? response.query : query)),
      );
      setReplyDrafts((current) => ({ ...current, [queryId]: '' }));
      onNotify('Reply sent to the query sender');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to send the reply',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className={`${!isInbox && !inDrawer ? 'page-scroll ' : ''}query-center-view`}
      aria-labelledby="query-center-title"
    >
      <div
        className={
          isInbox || inDrawer ? 'query-center-content' : 'page-container'
        }
      >
        <header className="query-center-header">
          <div>
            <h2 id="query-center-title">
              {isInbox ? 'Owner & Admin Query Inbox' : 'Raise a Query'}
            </h2>
            <p>
              {isInbox
                ? 'Review user questions and reply directly to their query page.'
                : 'Send a question to the Owner and Admin team and check replies here.'}
            </p>
          </div>
          <div className="query-center-actions">
            {!isInbox && !session.isGuest && (
              <button
                ref={composeTriggerRef}
                type="button"
                className="icon-btn"
                onClick={() => setComposerOpen(true)}
                aria-label="Create a query"
                title="Create a query"
              >
                <Plus size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => void loadQueries()}
              disabled={loading}
              aria-label="Refresh queries"
              title="Refresh queries"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </header>

        {!isInbox && session.isGuest && (
          <div className="card query-center-note">
            Sign in with a registered account to raise and track a query.
          </div>
        )}

        {error && (
          <div className="community-feed-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => void loadQueries()}
            >
              Try again
            </button>
          </div>
        )}

        <div
          className={`query-list${queries.length > 0 ? ' has-items' : ''}`}
          aria-live="polite"
        >
          {loading && queries.length === 0 ? (
            <div className="card">Loading queries…</div>
          ) : queries.length === 0 ? (
            <div className="card query-center-empty">
              <MessageSquare size={20} aria-hidden="true" />
              <span>
                {isInbox
                  ? 'No queries have been raised.'
                  : 'Your queries and replies will appear here.'}
              </span>
            </div>
          ) : (
            queries.map((query) => {
              const expanded = expandedQueryId === query.id;
              const hasReplies = query.replies.length > 0;
              const indicator = isInbox
                ? query.status === 'answered'
                  ? 'answered'
                  : 'unanswered'
                : hasReplies
                  ? 'reply-received'
                  : 'awaiting';
              const indicatorLabel =
                indicator === 'reply-received'
                  ? 'Reply received'
                  : indicator === 'unanswered'
                    ? 'Unanswered'
                    : indicator === 'answered'
                      ? 'Answered'
                      : 'Awaiting reply';
              const detailsId = `query-details-${query.id}`;

              return (
                <article className="query-list-item" key={query.id}>
                  <div className="query-list-row">
                    <span className="query-list-identity">
                      <span className="query-list-username">
                        {query.senderUsername}
                      </span>
                      <strong className="query-list-subject">
                        {query.subject}
                      </strong>
                    </span>
                    <span
                      className={`query-indicator ${indicator}`}
                      role="img"
                      aria-label={indicatorLabel}
                      title={indicatorLabel}
                    />
                    <button
                      type="button"
                      className={`query-list-expand${expanded ? ' is-expanded' : ''}`}
                      onClick={() =>
                        setExpandedQueryId(expanded ? null : query.id)
                      }
                      aria-label={`${expanded ? 'Hide' : 'Show'} details for ${query.subject}`}
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                    >
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <div
                    id={detailsId}
                    className="query-list-details"
                    hidden={!expanded}
                  >
                    <p className="query-message">{query.message}</p>
                    <time
                      className="query-timestamp"
                      dateTime={query.createdAt}
                    >
                      Sent {new Date(query.createdAt).toLocaleString()}
                    </time>

                    {hasReplies && (
                      <div className="query-replies">
                        {query.replies.map((reply) => (
                          <article className="query-reply" key={reply.id}>
                            <header>
                              <strong>{reply.authorUsername}</strong>
                              <time dateTime={reply.createdAt}>
                                {new Date(reply.createdAt).toLocaleString()}
                              </time>
                            </header>
                            <p>{reply.content}</p>
                          </article>
                        ))}
                      </div>
                    )}

                    {isInbox && (
                      <form
                        className="query-reply-form"
                        onSubmit={(event) => void submitReply(event, query.id)}
                      >
                        <label>
                          <span>Reply to {query.senderUsername}</span>
                          <textarea
                            className="input"
                            value={replyDrafts[query.id] ?? ''}
                            onChange={(event) =>
                              setReplyDrafts((current) => ({
                                ...current,
                                [query.id]: event.target.value,
                              }))
                            }
                            maxLength={2000}
                            rows={3}
                            required
                          />
                        </label>
                        <button
                          type="submit"
                          className="btn-secondary"
                          disabled={
                            submitting || !replyDrafts[query.id]?.trim()
                          }
                        >
                          <Send size={14} />
                          Reply
                        </button>
                      </form>
                    )}
                  </div>
                </article>
              );
            })
          )}
          {nextCursor && (
            <button
              type="button"
              className="btn-secondary query-load-more"
              onClick={() => void loadMoreQueries()}
              disabled={loadingMore}
            >
              {loadingMore ? 'Loading…' : 'Load older queries'}
            </button>
          )}
        </div>
      </div>

      {composerOpen &&
        !isInbox &&
        !session.isGuest &&
        createPortal(
          <div
            className="community-feed-modal-backdrop"
            data-preserve-nav-drawer
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setComposerOpen(false);
              }
            }}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                setComposerOpen(false);
              }
            }}
          >
            <section
              className="community-feed-modal query-compose-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="query-compose-title"
            >
              <header className="community-feed-modal-header">
                <h2 id="query-compose-title">Raise a query</h2>
                <button
                  ref={composerCloseRef}
                  type="button"
                  className="icon-btn"
                  onClick={() => setComposerOpen(false)}
                  aria-label="Close query composer"
                  title="Close"
                >
                  <X size={16} />
                </button>
              </header>
              <form
                className="query-compose query-compose-modal-form"
                onSubmit={submitQuery}
              >
                <label>
                  <span>Subject</span>
                  <input
                    className="input"
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    placeholder="What do you need help with?"
                    maxLength={120}
                    minLength={3}
                    required
                  />
                </label>
                <label>
                  <span>Your question</span>
                  <textarea
                    className="input"
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder="Describe your question or issue."
                    maxLength={2000}
                    minLength={5}
                    rows={4}
                    required
                  />
                </label>
                <div className="query-compose-modal-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setComposerOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={submitting}
                  >
                    <Send size={14} />
                    {submitting ? 'Sending…' : 'Send query'}
                  </button>
                </div>
              </form>
            </section>
          </div>,
          document.body,
        )}
    </section>
  );
}
