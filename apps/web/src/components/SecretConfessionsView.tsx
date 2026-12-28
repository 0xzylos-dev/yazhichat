import { useCallback, useEffect, useRef, useState } from 'react';
import { Reply, Send, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { CommunityReactionType } from '../types';
import { CommunityPostInteractions } from './CommunityPostInteractions';
import {
  COMMUNITY_FEED_REACTIONS,
  type CommunityReactionOption,
} from './communityReactions';

type ConfessionReactionType = CommunityReactionType | 'sad';

const CONFESSION_REACTIONS: readonly CommunityReactionOption<ConfessionReactionType>[] =
  [
    ...COMMUNITY_FEED_REACTIONS,
    { type: 'sad', emoji: '😢', label: 'Sad' },
  ];

interface ConfessionAuthor {
  id: string | null;
  username: string;
  avatarUrl: string | null;
  role: string | null;
  isAnonymous: boolean;
}

interface ConfessionItem {
  id: string;
  isAnonymous: boolean;
  author: ConfessionAuthor;
  content: string;
  reactionCounts: Record<string, number>;
  myReactions: ConfessionReactionType[];
  commentsCount: number;
  canDelete: boolean;
  createdAt: string;
}

interface ConfessionCommentItem {
  id: string;
  confessionId: string;
  parentCommentId: string | null;
  author: ConfessionAuthor;
  content: string;
  createdAt: string;
}

interface SecretConfessionsViewProps {
  token: string | null;
  onBack: () => void;
  targetConfessionId?: string | null;
  onTargetHandled?: () => void;
}

export function SecretConfessionsView({
  token,
  onBack,
  targetConfessionId,
  onTargetHandled,
}: SecretConfessionsViewProps) {
  const [confessions, setConfessions] = useState<ConfessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [content, setContent] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true); // ON by default
  const [expandedComments, setExpandedComments] = useState<
    Record<string, ConfessionCommentItem[]>
  >({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [replyTarget, setReplyTarget] = useState<Record<string, string | null>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const commentsCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const commentsReturnFocusRef = useRef<HTMLElement | null>(null);
  const openCommentsId = Object.keys(expandedComments).find(
    (id) => expandedComments[id] !== undefined,
  );

  const loadConfessions = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiRequest<{ confessions: ConfessionItem[] }>(
        '/api/communities/confessions',
        { token },
      );
      setConfessions(data.confessions);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load confessions.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadConfessions();
  }, [loadConfessions]);

  useEffect(() => {
    if (!targetConfessionId || loading) return;
    const target = document.getElementById(
      `confession-${targetConfessionId}`,
    );
    if (!target) {
      let cancelled = false;
      void apiRequest<{ confession: ConfessionItem }>(
        `/api/communities/confessions/${targetConfessionId}`,
        { token },
      )
        .then(({ confession }) => {
          if (cancelled) return;
          setConfessions((current) =>
            current.some((item) => item.id === confession.id)
              ? current
              : [confession, ...current],
          );
        })
        .catch((err) => {
          if (cancelled) return;
          setError(
            err instanceof Error
              ? err.message
              : 'Could not open the requested confession.',
          );
          onTargetHandled?.();
        });
      return () => {
        cancelled = true;
      };
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.focus({ preventScroll: true });
    target.classList.add('is-notification-target');
    const timeout = window.setTimeout(() => {
      target.classList.remove('is-notification-target');
      onTargetHandled?.();
    }, 2800);
    return () => {
      window.clearTimeout(timeout);
      target.classList.remove('is-notification-target');
    };
  }, [confessions.length, loading, onTargetHandled, targetConfessionId, token]);

  useEffect(() => {
    if (!openCommentsId) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    commentsCloseButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpandedComments({});
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      commentsReturnFocusRef.current?.focus();
      commentsReturnFocusRef.current = null;
    };
  }, [openCommentsId]);

  const handlePublish = async () => {
    const trimmed = content.trim();
    if (!trimmed) return;
    try {
      const res = await apiRequest<{ confession: ConfessionItem }>(
        '/api/communities/confessions',
        {
          method: 'POST',
          token,
          body: { content: trimmed, isAnonymous },
        },
      );
      setConfessions((prev) => [res.confession, ...prev]);
      setContent('');
      setIsAnonymous(true);
      setComposerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post.');
    }
  };

  const handleReact = async (
    id: string,
    reaction: ConfessionReactionType,
  ) => {
    try {
      const res = await apiRequest<{
        reactionCounts: Record<string, number>;
        myReactions: ConfessionReactionType[];
      }>(`/api/communities/confessions/${id}/react`, {
        method: 'POST',
        token,
        body: { reaction },
      });
      setConfessions((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                reactionCounts: res.reactionCounts,
                myReactions: res.myReactions,
              }
            : c,
        ),
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not react to this confession.',
      );
    }
  };

  const toggleComments = async (id: string) => {
    if (expandedComments[id] !== undefined) {
      setExpandedComments((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    try {
      commentsReturnFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setCommentError(null);
      const res = await apiRequest<{ comments: ConfessionCommentItem[] }>(
        `/api/communities/confessions/${id}/comments`,
        { token },
      );
      setExpandedComments((prev) => ({ ...prev, [id]: res.comments }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load comments.',
      );
    }
  };

  const handleAddComment = async (id: string) => {
    const text = (commentDrafts[id] ?? '').trim();
    if (!text) return;
    const parentCommentId = replyTarget[id] ?? undefined;
    try {
      setCommentError(null);
      const res = await apiRequest<{ comment: ConfessionCommentItem }>(
        `/api/communities/confessions/${id}/comments`,
        {
          method: 'POST',
          token,
          body: { content: text, parentCommentId },
        },
      );
      setExpandedComments((prev) => ({
        ...prev,
        [id]: [...(prev[id] ?? []), res.comment],
      }));
      setConfessions((prev) =>
        prev.map((c) =>
          c.id === id ? { ...c, commentsCount: c.commentsCount + 1 } : c,
        ),
      );
      setCommentDrafts((prev) => ({ ...prev, [id]: '' }));
      setReplyTarget((prev) => ({ ...prev, [id]: null }));
    } catch (err) {
      setCommentError(
        err instanceof Error ? err.message : 'Could not post your comment.',
      );
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/communities/confessions/${id}`, {
        method: 'DELETE',
        token,
      });
      setConfessions((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not delete confession.',
      );
    }
  };

  return (
    <div className="secret-confessions-room">
      <header className="secret-confessions-header">
        <h1 className="secret-confessions-title">🤫 Secret Confessions</h1>
        <div className="secret-confessions-toolbar">
          <button type="button" className="btn-secondary" onClick={onBack}>
            ← Back
          </button>
          <button
            type="button"
            className="btn-primary"
            aria-expanded={composerOpen}
            onClick={() => setComposerOpen((open) => !open)}
          >
            {composerOpen ? 'Close' : '+ Confess'}
          </button>
        </div>
      </header>

      {composerOpen && (
        <div
          id="secret-confessions-composer"
          className="secret-confessions-composer"
        >
          <h2 className="secret-confessions-composer-title">
            Share a Confession
          </h2>
          <textarea
            className="secret-confessions-composer-input"
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Say what you can't say elsewhere..."
            aria-label="Write your confession"
          />
          <label className="secret-confessions-anonymous-toggle">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
            />
            <span>Post anonymously</span>
          </label>
          <div className="secret-confessions-composer-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={handlePublish}
            >
              Publish
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setComposerOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="community-feed-error" role="alert">
          {error}
        </div>
      )}
      {loading && <p>Loading confessions...</p>}

      <div className="secret-confessions-feed">
        {confessions.map((c) => {
          const confessionComments = expandedComments[c.id] ?? [];
          const commentsOpen = expandedComments[c.id] !== undefined;
          return (
            <article
              id={`confession-${c.id}`}
              key={c.id}
              className="community-feed-post"
              tabIndex={-1}
            >
              <header className="community-feed-post-meta secret-confession-meta">
                <div className="secret-confession-author-date">
                  <strong>
                    {c.author.isAnonymous
                      ? 'Anonymous Confession'
                      : c.author.username}
                  </strong>
                  <time dateTime={c.createdAt}>
                    {new Date(c.createdAt).toLocaleDateString()}
                  </time>
                </div>
                {c.canDelete && (
                  <button
                    type="button"
                    className="icon-btn secret-confession-delete"
                    onClick={() => void handleDelete(c.id)}
                    aria-label="Delete confession"
                    title="Delete confession"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                )}
              </header>

              <p className="secret-confession-content">{c.content}</p>

              <CommunityPostInteractions
                reactionOptions={CONFESSION_REACTIONS}
                reactionCounts={c.reactionCounts}
                activeReactions={c.myReactions}
                onReact={(reaction) => void handleReact(c.id, reaction)}
                showComments
                commentsCount={c.commentsCount}
                commentsOpen={commentsOpen}
                commentsDialog
                onToggleComments={() => void toggleComments(c.id)}
              />

              {commentsOpen && (
                <div
                  className="community-feed-modal-backdrop"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) {
                      void toggleComments(c.id);
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <section
                    className="community-feed-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={`secret-confession-comments-title-${c.id}`}
                  >
                    <header className="community-feed-modal-header">
                      <h2 id={`secret-confession-comments-title-${c.id}`}>
                        Anonymous comments
                      </h2>
                      <button
                        ref={commentsCloseButtonRef}
                        type="button"
                        className="community-feed-modal-close"
                        onClick={() => void toggleComments(c.id)}
                        aria-label="Close comments"
                      >
                        <X size={18} aria-hidden="true" />
                      </button>
                    </header>
                    <div className="community-feed-modal-body">
                      <div
                        className="community-feed-comment-list"
                        aria-live="polite"
                      >
                        {confessionComments.length ? (
                          confessionComments.map((cmt) => (
                            <article
                              key={cmt.id}
                              className={`community-feed-comment secret-confession-comment${cmt.parentCommentId ? ' is-reply' : ''}`}
                            >
                              <div className="community-feed-comment-meta">
                                <span className="community-feed-profile-link">
                                  {cmt.author.isAnonymous
                                    ? 'Anonymous'
                                    : cmt.author.username}
                                </span>
                                <time dateTime={cmt.createdAt}>
                                  {new Date(cmt.createdAt).toLocaleString()}
                                </time>
                              </div>
                              <p>{cmt.content}</p>
                              <button
                                type="button"
                                className="secret-confessions-reply"
                                onClick={() =>
                                  setReplyTarget((prev) => ({
                                    ...prev,
                                    [c.id]: cmt.id,
                                  }))
                                }
                              >
                                <Reply size={13} aria-hidden="true" />
                                Reply
                              </button>
                            </article>
                          ))
                        ) : (
                          <span className="community-feed-note">
                            No comments yet.
                          </span>
                        )}
                      </div>
                      {commentError && (
                        <div className="community-feed-error" role="alert">
                          {commentError}
                        </div>
                      )}
                      <form
                        className="community-feed-comment-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleAddComment(c.id);
                        }}
                      >
                        <input
                          className="input"
                          value={commentDrafts[c.id] ?? ''}
                          onChange={(event) =>
                            setCommentDrafts((prev) => ({
                              ...prev,
                              [c.id]: event.target.value,
                            }))
                          }
                          maxLength={1000}
                          placeholder={
                            replyTarget[c.id]
                              ? 'Write an anonymous reply…'
                              : 'Write an anonymous comment…'
                          }
                          aria-label="Write an anonymous comment"
                        />
                        <button
                          type="submit"
                          className="icon-btn"
                          disabled={!(commentDrafts[c.id] ?? '').trim()}
                          aria-label="Post comment"
                          title="Post comment"
                        >
                          <Send size={15} aria-hidden="true" />
                        </button>
                      </form>
                    </div>
                  </section>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
