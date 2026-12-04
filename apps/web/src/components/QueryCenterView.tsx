import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MessageSquare, RefreshCw, Send } from 'lucide-react';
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
}: {
  mode: QueryCenterMode;
  session: SessionState;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
  onSenderQueriesRead?: () => void;
  socket: Socket | null;
}) {
  const [queries, setQueries] = useState<SupportQueryItem[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const isInbox = mode === 'inbox';

  const loadQueries = useCallback(async () => {
    if (!isInbox && session.isGuest) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await apiRequest<{ queries: SupportQueryItem[] }>(
        isInbox ? '/api/queries/inbox' : '/api/queries/mine',
        { token: session.token },
      );
      setQueries(response.queries);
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
      className={`${isInbox ? '' : 'page-scroll '}query-center-view`}
      aria-labelledby="query-center-title"
    >
      <div className={isInbox ? 'query-center-content' : 'page-container'}>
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
        </header>

        {!isInbox && session.isGuest && (
          <div className="card query-center-note">
            Sign in with a registered account to raise and track a query.
          </div>
        )}

        {!isInbox && !session.isGuest && (
          <form className="card query-compose" onSubmit={submitQuery}>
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
            <button type="submit" className="btn-primary" disabled={submitting}>
              <Send size={14} />
              {submitting ? 'Sending…' : 'Send query'}
            </button>
          </form>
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

        <div className="query-list" aria-live="polite">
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
            queries.map((query) => (
              <article className="card query-card" key={query.id}>
                <header className="query-card-header">
                  <div>
                    <h3>{query.subject}</h3>
                    {isInbox && (
                      <span className="query-sender">
                        From {query.senderUsername}
                      </span>
                    )}
                  </div>
                  <span
                    className={`query-status ${query.status === 'answered' ? 'answered' : ''}`}
                  >
                    {query.status === 'answered' ? 'Answered' : 'Open'}
                  </span>
                </header>
                <p className="query-message">{query.message}</p>
                <time className="query-timestamp" dateTime={query.createdAt}>
                  Sent {new Date(query.createdAt).toLocaleString()}
                </time>

                {query.replies.length > 0 && (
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
                      disabled={submitting || !replyDrafts[query.id]?.trim()}
                    >
                      <Send size={14} />
                      Reply
                    </button>
                  </form>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
