import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Image as ImageIcon,
  Eye,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import yazhiChatLogo from '../assets/yazhichat-logo.svg';
import { apiRequest, resolveAssetUrl } from '../lib/api';
import {
  getChatMediaUploadCategory,
  getChatMediaUploadError,
  uploadChatMediaWithPresign,
} from '../lib/chatMediaUpload';
import type {
  CommunityFeedKind,
  CommunityFeedPost,
  CommunityReactionType,
  SessionState,
} from '../types';
import { UserAvatar } from './RoleBadge';

interface CommunityFeedResponse {
  posts: CommunityFeedPost[];
  readThroughAt: string;
}

interface CommunityFeedViewProps {
  feed: CommunityFeedKind;
  session: SessionState;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
  onFeedRead: () => void;
  onOpenProfile: (userId: string) => void;
  socket: Socket | null;
}

const STAFF_ROLES = new Set(['OWNER', 'ADMIN', 'MODERATOR']);
const MAX_FEED_IMAGES = 1;
const MAX_FEED_IMAGE_BYTES = 2.5 * 1024 * 1024;
const FEED_REACTIONS: Array<{
  type: CommunityReactionType;
  emoji: string;
  label: string;
}> = [
  { type: 'like', emoji: '👍', label: 'Likes' },
  { type: 'dislike', emoji: '👎', label: 'Dislikes' },
  { type: 'fire', emoji: '🔥', label: 'Fire' },
  { type: 'heart', emoji: '❤️', label: 'Hearts' },
  { type: 'laugh', emoji: '😂', label: 'Laughs' },
  { type: 'wow', emoji: '😮', label: 'Wows' },
];

function CommunityFeedReactionPanel({
  post,
  selectedReaction,
  onSelectReaction,
  onOpenProfile,
  onClose,
}: {
  post: CommunityFeedPost;
  selectedReaction: CommunityReactionType;
  onSelectReaction: (reaction: CommunityReactionType) => void;
  onOpenProfile: (userId: string) => void;
  onClose: () => void;
}) {
  const reactionCounts =
    post.reactionCounts ??
    Object.fromEntries(
      FEED_REACTIONS.map(({ type }) => [
        type,
        post.reactions.filter((reaction) => reaction.reaction === type).length,
      ]),
    );
  const selectedReactionUsers = [...post.reactions]
    .filter((item) => item.reaction === selectedReaction)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const authorName = post.isOfficial ? 'YazhiChat Team' : post.authorUsername;

  return (
    <section
      className="community-feed-reaction-panel"
      aria-label={`Reactions to ${authorName}'s post`}
    >
      <header className="community-feed-reaction-panel-header">
        <strong>Reactions to {authorName}'s post</strong>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close reaction list"
          title="Close reaction list"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      <div
        className="community-feed-reaction-tabs"
        role="group"
        aria-label="Reaction categories"
      >
        {FEED_REACTIONS.map(({ type, emoji, label }) => (
          <button
            type="button"
            key={type}
            className={`community-feed-reaction-tab${selectedReaction === type ? ' active' : ''}`}
            onClick={() => onSelectReaction(type)}
            aria-pressed={selectedReaction === type}
            aria-label={`${label}: ${reactionCounts[type] ?? 0}`}
            title={`${label} · ${reactionCounts[type] ?? 0}`}
          >
            <span aria-hidden="true">{emoji}</span>
            <span>{reactionCounts[type] ?? 0}</span>
          </button>
        ))}
      </div>
      <section className="community-feed-reaction-category">
        <div className="community-feed-reaction-members">
          {selectedReactionUsers.map((reaction) =>
            reaction.userId ? (
              <button
                type="button"
                className="community-feed-profile-link"
                key={`${reaction.userId}-${reaction.createdAt ?? ''}`}
                onClick={() => onOpenProfile(reaction.userId!)}
                aria-label={`View ${reaction.username || 'member'}'s profile`}
              >
                <UserAvatar
                  src={reaction.avatarUrl}
                  name={reaction.username ?? ''}
                  size={26}
                  role={reaction.role}
                />
                <span>{reaction.username}</span>
              </button>
            ) : (
              <span
                className="community-feed-profile-link"
                key={`${reaction.username}-${reaction.createdAt ?? ''}`}
              >
                <UserAvatar
                  src={reaction.avatarUrl}
                  name={reaction.username ?? ''}
                  size={26}
                  role={reaction.role}
                />
                <span>{reaction.username}</span>
              </span>
            ),
          )}
          {selectedReactionUsers.length === 0 && (
            <span className="community-feed-note">No reactions yet.</span>
          )}
        </div>
      </section>
    </section>
  );
}

function CommunityFeedPostCard({
  post,
  session,
  onOpenProfile,
  onNotify,
  onUpdated,
  reactionDetailsOpen,
  onToggleReactionDetails,
}: {
  post: CommunityFeedPost;
  session: SessionState;
  onOpenProfile: (userId: string) => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
  onUpdated: (post: CommunityFeedPost) => void;
  reactionDetailsOpen: boolean;
  onToggleReactionDetails: (firstActiveReaction: CommunityReactionType) => void;
}) {
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [editTitle, setEditTitle] = useState(post.title ?? '');
  const [editContent, setEditContent] = useState(post.content);
  const [savingEdit, setSavingEdit] = useState(false);
  const [selectedImage, setSelectedImage] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [selectedImageFailed, setSelectedImageFailed] = useState(false);
  const dialogCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const feedPath = post.feed === 'news' ? 'news' : 'friends-wall';
  const canEditPost =
    post.feed === 'news'
      ? STAFF_ROLES.has(session.user.role)
      : post.authorId === session.user.id;

  const rememberFocus = () => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  };

  const closeDialogs = () => {
    setSelectedImage(null);
    setCommentsOpen(false);
    setEditOpen(false);
  };

  useEffect(() => {
    if (!selectedImage && !commentsOpen && !editOpen) return;
    dialogCloseButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedImage(null);
        setCommentsOpen(false);
        setEditOpen(false);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      returnFocusRef.current?.focus();
    };
  }, [selectedImage, commentsOpen, editOpen]);

  const updateReaction = async (reaction: CommunityReactionType) => {
    try {
      const response = await apiRequest<{ post: CommunityFeedPost }>(
        `/api/community/${feedPath}/${encodeURIComponent(post.id)}/reactions`,
        {
          method: 'POST',
          token: session.token,
          body: { reaction },
        },
      );
      onUpdated(response.post);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not react to this post',
        'error',
      );
    }
  };

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!comment.trim() || sendingComment) return;
    setSendingComment(true);
    try {
      const response = await apiRequest<{ post: CommunityFeedPost }>(
        `/api/community/${feedPath}/${encodeURIComponent(post.id)}/comments`,
        {
          method: 'POST',
          token: session.token,
          body: { content: comment },
        },
      );
      onUpdated(response.post);
      setComment('');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not add your comment',
        'error',
      );
    } finally {
      setSendingComment(false);
    }
  };

  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const response = await apiRequest<{ post: CommunityFeedPost }>(
        `/api/community/${feedPath}/${encodeURIComponent(post.id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: {
            ...(post.feed === 'news' ? { title: editTitle } : {}),
            content: editContent,
          },
        },
      );
      onUpdated(response.post);
      setEditOpen(false);
      onNotify('Post updated');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not update this post',
        'error',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const reactionCounts =
    post.reactionCounts ??
    Object.fromEntries(
      FEED_REACTIONS.map(({ type }) => [
        type,
        post.reactions.filter((reaction) => reaction.reaction === type).length,
      ]),
    );
  const firstActiveReaction =
    FEED_REACTIONS.find(({ type }) => (reactionCounts[type] ?? 0) > 0)?.type ??
    'like';
  const authorIdentity = (
    <>
      {post.isOfficial ? (
        <img
          className="community-feed-team-avatar"
          src={yazhiChatLogo}
          alt=""
          aria-hidden="true"
        />
      ) : (
        <UserAvatar
          src={post.authorAvatarUrl}
          name={post.authorUsername}
          size={38}
          role={post.authorRole}
          gender={post.authorGender}
        />
      )}
      <span className="community-feed-post-author-info">
        <span className="community-feed-post-author-name">
          <strong>
            {post.isOfficial ? 'YazhiChat Team' : post.authorUsername}
          </strong>
        </span>
        <time dateTime={post.createdAt}>
          {new Date(post.createdAt).toLocaleString()}
        </time>
      </span>
    </>
  );

  return (
    <>
      <article className="community-feed-post">
        <header className="community-feed-post-meta">
          {post.isOfficial ? (
            <div
              className="community-feed-post-author community-feed-post-author-brand"
              aria-label="Published by YazhiChat Team"
            >
              {authorIdentity}
            </div>
          ) : (
            <button
              type="button"
              className="community-feed-post-author"
              onClick={() => onOpenProfile(post.authorId)}
              aria-label={`View ${post.authorUsername}'s profile`}
            >
              {authorIdentity}
            </button>
          )}
          {post.showReactionDetails && (
            <div className="community-feed-reaction-view">
              <button
                type="button"
                className={`icon-btn${reactionDetailsOpen ? ' active' : ''}`}
                onClick={() => onToggleReactionDetails(firstActiveReaction)}
                aria-label={`${reactionDetailsOpen ? 'Hide' : 'View'} reactions`}
                aria-expanded={reactionDetailsOpen}
                title="Who reacted"
              >
                <Eye size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </header>
        <div className="community-feed-post-body">
          {post.title && <h3>{post.title}</h3>}
          <p>{post.content}</p>
          {post.images.length > 0 && (
            <div className="community-feed-images">
              {post.images.map((image) => (
                <button
                  key={image.id}
                  type="button"
                  className="community-feed-image-button"
                  onClick={() => {
                    rememberFocus();
                    setSelectedImageFailed(false);
                    setSelectedImage({
                      url: resolveAssetUrl(image.url),
                      title: image.title,
                    });
                  }}
                  aria-label={`View ${image.title || 'post image'} full screen`}
                >
                  <img
                    src={resolveAssetUrl(image.url)}
                    alt={image.title}
                    loading="lazy"
                  />
                </button>
              ))}
            </div>
          )}
          <div className="community-feed-interactions">
            <div className="community-feed-reaction-buttons">
              {FEED_REACTIONS.map(({ type, emoji }) => (
                <button
                  key={type}
                  type="button"
                  className={`community-feed-reaction${post.viewerReaction === type ? ' active' : ''}`}
                  onClick={() => void updateReaction(type)}
                  aria-label={`${type} reaction, ${reactionCounts[type] ?? 0}`}
                  aria-pressed={post.viewerReaction === type}
                  title={`${type} · ${reactionCounts[type] ?? 0}`}
                >
                  <span aria-hidden="true">{emoji}</span>
                  {(reactionCounts[type] ?? 0) > 0 && (
                    <span>{reactionCounts[type]}</span>
                  )}
                </button>
              ))}
              {post.allowComments && (
                <button
                  type="button"
                  className={`community-feed-comment-toggle${commentsOpen ? ' active' : ''}`}
                  onClick={() => {
                    rememberFocus();
                    setCommentsOpen(true);
                  }}
                  aria-label={`${commentsOpen ? 'Hide' : 'Show'} ${post.comments.length} comments`}
                  aria-expanded={commentsOpen}
                  aria-haspopup="dialog"
                >
                  <MessageCircle size={16} aria-hidden="true" />
                  {post.comments.length > 0 && (
                    <span>{post.comments.length}</span>
                  )}
                </button>
              )}
              {canEditPost && (
                <button
                  type="button"
                  className="community-feed-edit-toggle"
                  onClick={() => {
                    rememberFocus();
                    setEditTitle(post.title ?? '');
                    setEditContent(post.content);
                    setEditOpen(true);
                  }}
                  aria-label="Edit post"
                  title="Edit post"
                  aria-haspopup="dialog"
                >
                  <Pencil size={14} aria-hidden="true" />
                  <span>Edit</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </article>
      {(selectedImage || commentsOpen || editOpen) &&
        createPortal(
          selectedImage ? (
            <div
              className="chat-image-viewer-backdrop"
              data-preserve-nav-drawer
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) {
                  setSelectedImage(null);
                }
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <section
                className="chat-image-viewer"
                role="dialog"
                aria-modal="true"
                aria-label={`Full-screen image: ${selectedImage.title || 'Post image'}`}
              >
                <button
                  ref={dialogCloseButtonRef}
                  type="button"
                  className="chat-image-viewer-close"
                  onClick={() => setSelectedImage(null)}
                  aria-label="Close image"
                >
                  <X size={20} aria-hidden="true" />
                </button>
                {selectedImageFailed ? (
                  <p className="chat-image-viewer-error" role="alert">
                    This image could not be loaded.
                  </p>
                ) : (
                  <img
                    className="chat-image-viewer-image"
                    src={selectedImage.url}
                    alt={selectedImage.title}
                    onError={() => setSelectedImageFailed(true)}
                  />
                )}
              </section>
            </div>
          ) : (
            <div
              className="community-feed-modal-backdrop"
              data-preserve-nav-drawer
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) closeDialogs();
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <section
                className="community-feed-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`community-feed-dialog-title-${post.id}`}
              >
                <header className="community-feed-modal-header">
                  <h2 id={`community-feed-dialog-title-${post.id}`}>
                    {commentsOpen ? 'Comments' : 'Edit post'}
                  </h2>
                  <button
                    ref={dialogCloseButtonRef}
                    type="button"
                    className="community-feed-modal-close"
                    onClick={closeDialogs}
                    aria-label="Close dialog"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>
                {commentsOpen ? (
                  <div className="community-feed-modal-body">
                    <div
                      className="community-feed-comment-list"
                      aria-live="polite"
                    >
                      {post.comments.length === 0 ? (
                        <span className="community-feed-note">
                          No comments yet.
                        </span>
                      ) : (
                        [...post.comments]
                          .sort((a, b) =>
                            b.createdAt.localeCompare(a.createdAt),
                          )
                          .map((item) => (
                            <article
                              className="community-feed-comment"
                              key={item.id}
                            >
                              <div className="community-feed-comment-meta">
                                <button
                                  type="button"
                                  className="community-feed-profile-link"
                                  onClick={() => onOpenProfile(item.userId)}
                                  aria-label={`View ${item.username}'s profile`}
                                >
                                  <UserAvatar
                                    src={item.avatarUrl}
                                    name={item.username}
                                    size={26}
                                    role={item.role}
                                  />
                                  <span>{item.username}</span>
                                </button>
                                <time dateTime={item.createdAt}>
                                  {new Date(item.createdAt).toLocaleString()}
                                </time>
                              </div>
                              <p>{item.content}</p>
                            </article>
                          ))
                      )}
                    </div>
                    <form
                      className="community-feed-comment-form"
                      onSubmit={(event) => void submitComment(event)}
                    >
                      <input
                        className="input"
                        value={comment}
                        onChange={(event) => setComment(event.target.value)}
                        maxLength={1000}
                        placeholder="Write a comment…"
                        aria-label="Write a comment"
                      />
                      <button
                        type="submit"
                        className="icon-btn"
                        disabled={!comment.trim() || sendingComment}
                        aria-label="Send comment"
                        title="Send comment"
                      >
                        <Send size={15} aria-hidden="true" />
                      </button>
                    </form>
                  </div>
                ) : (
                  <form
                    className="community-feed-modal-body community-feed-edit-form"
                    onSubmit={(event) => void submitEdit(event)}
                  >
                    {post.feed === 'news' && (
                      <input
                        className="input"
                        value={editTitle}
                        onChange={(event) => setEditTitle(event.target.value)}
                        placeholder="Announcement title"
                        maxLength={120}
                        minLength={3}
                        required
                        aria-label="Announcement title"
                      />
                    )}
                    <textarea
                      className="input"
                      value={editContent}
                      onChange={(event) => setEditContent(event.target.value)}
                      maxLength={2000}
                      rows={5}
                      required
                      aria-label={
                        post.feed === 'news' ? 'News content' : 'Wall post'
                      }
                    />
                    <div className="community-feed-modal-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={savingEdit}
                        onClick={closeDialogs}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={
                          savingEdit ||
                          !editContent.trim() ||
                          (post.feed === 'news' && editTitle.trim().length < 3)
                        }
                      >
                        {savingEdit ? 'Saving…' : 'Save changes'}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          ),
          document.body,
        )}
    </>
  );
}

export function CommunityFeedView({
  feed,
  session,
  onNotify,
  onFeedRead,
  onOpenProfile,
  socket,
}: CommunityFeedViewProps) {
  const [posts, setPosts] = useState<CommunityFeedPost[]>([]);
  const [reactionView, setReactionView] = useState<{
    postId: string;
    reaction: CommunityReactionType;
  } | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [allowComments, setAllowComments] = useState(true);
  const [showReactionDetails, setShowReactionDetails] = useState(true);
  const [isOfficial, setIsOfficial] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const feedViewRef = useRef<HTMLElement | null>(null);
  const composerCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const composerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const isNews = feed === 'news';
  const canPublishNews = STAFF_ROLES.has(session.user.role);
  const canPost =
    !session.isGuest &&
    session.user.status === 'active' &&
    (!isNews || canPublishNews);
  const reactionViewPost = posts.find(
    (post) => post.id === reactionView?.postId,
  );
  const reactionViewPostId = reactionView?.postId ?? null;

  useEffect(() => {
    if (reactionViewPostId) {
      feedViewRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [reactionViewPostId]);

  useEffect(() => {
    if (!composerOpen) return;
    composerCloseButtonRef.current?.focus();
    const composerTrigger = composerTriggerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setComposerOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      composerTrigger?.focus();
    };
  }, [composerOpen]);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiRequest<CommunityFeedResponse>(
        `/api/community/${isNews ? 'news' : 'friends-wall'}`,
        { token: session.token },
      );
      setPosts(response.posts);
      await apiRequest(
        `/api/community/${isNews ? 'news' : 'friends-wall'}/read`,
        {
          method: 'POST',
          token: session.token,
          body: { readThroughAt: response.readThroughAt },
        },
      );
      onFeedRead();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load this feed';
      setError(message);
      onNotify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [isNews, onFeedRead, onNotify, session.token]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadFeed();
    const events = isNews
      ? ['community:news_published', 'community:news_updated']
      : ['community:wall_published', 'community:wall_updated'];
    events.forEach((event) => socket.on(event, refresh));
    return () => {
      events.forEach((event) => socket.off(event, refresh));
    };
  }, [isNews, loadFeed, socket]);

  const handleImageSelection = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (imageFiles.length + selected.length > MAX_FEED_IMAGES) {
      onNotify('Attach only one image per post.', 'error');
      return;
    }
    for (const file of selected) {
      const error = getChatMediaUploadError(file, MAX_FEED_IMAGE_BYTES);
      if (error || getChatMediaUploadCategory(file.type) !== 'image') {
        onNotify(
          error ?? 'Choose a supported JPEG, PNG, GIF, WebP, or AVIF image.',
          'error',
        );
        return;
      }
    }
    setImageFiles((current) => [...current, ...selected]);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPosting(true);
    const uploadedImageIds: string[] = [];
    let postCreated = false;
    try {
      for (const file of imageFiles) {
        const uploaded = await uploadChatMediaWithPresign(
          file,
          session.token,
          'community-feed',
        );
        uploadedImageIds.push(uploaded.attachment.id);
      }
      const response = await apiRequest<{ post: CommunityFeedPost }>(
        `/api/community/${isNews ? 'news' : 'friends-wall'}`,
        {
          method: 'POST',
          token: session.token,
          body: {
            ...(isNews ? { title, isOfficial } : {}),
            content,
            imageIds: uploadedImageIds,
            allowComments,
            showReactionDetails,
          },
        },
      );
      postCreated = true;
      setPosts((current) => [response.post, ...current].slice(0, 100));
      setTitle('');
      setContent('');
      setImageFiles([]);
      setAllowComments(true);
      setShowReactionDetails(true);
      setIsOfficial(true);
      setComposerOpen(false);
      onFeedRead();
      onNotify(isNews ? 'News broadcast published' : 'Wall post published');
    } catch (err) {
      if (!postCreated && uploadedImageIds.length > 0) {
        const cleanupResults = await Promise.allSettled(
          uploadedImageIds.map((id) =>
            apiRequest(`/api/chat/media/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              token: session.token,
            }),
          ),
        );
        if (cleanupResults.some((result) => result.status === 'rejected')) {
          onNotify('Some uploaded images could not be cleaned up.', 'error');
        }
      }
      onNotify(
        err instanceof Error ? err.message : 'Unable to publish this post',
        'error',
      );
    } finally {
      setPosting(false);
    }
  };

  return (
    <section
      ref={feedViewRef}
      className={`community-feed-view${reactionViewPost && reactionView ? ' reaction-view-open' : ''}`}
      aria-labelledby="community-feed-title"
    >
      {reactionViewPost && reactionView && (
        <CommunityFeedReactionPanel
          post={reactionViewPost}
          selectedReaction={reactionView.reaction}
          onSelectReaction={(reaction) =>
            setReactionView((current) =>
              current ? { ...current, reaction } : current,
            )
          }
          onOpenProfile={onOpenProfile}
          onClose={() => setReactionView(null)}
        />
      )}
      <header className="community-feed-header">
        <div className="community-feed-heading">
          <span className="community-feed-icon" aria-hidden="true">
            {isNews ? <Megaphone size={18} /> : <Users size={18} />}
          </span>
          <div>
            <h2 id="community-feed-title">
              {isNews ? 'News Broadcast' : 'Friends Wall'}
            </h2>
          </div>
        </div>
        <div className="community-feed-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => void loadFeed()}
            disabled={loading}
            aria-label="Refresh feed"
            title="Refresh feed"
          >
            <RefreshCw size={15} />
          </button>
          {canPost && (
            <button
              ref={composerTriggerRef}
              type="button"
              className="icon-btn"
              onClick={() => setComposerOpen(true)}
              aria-label={isNews ? 'Create news post' : 'Create wall post'}
              title={isNews ? 'Create news post' : 'Create wall post'}
              aria-expanded={composerOpen}
            >
              <Plus size={16} />
            </button>
          )}
        </div>
      </header>

      {canPost &&
        composerOpen &&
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
            onClick={(event) => event.stopPropagation()}
          >
            <section
              className="community-feed-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="community-feed-composer-title"
            >
              <header className="community-feed-modal-header">
                <h2 id="community-feed-composer-title">
                  {isNews ? 'Create news post' : 'Create wall post'}
                </h2>
                <button
                  ref={composerCloseButtonRef}
                  type="button"
                  className="community-feed-modal-close"
                  onClick={() => setComposerOpen(false)}
                  aria-label="Close post composer"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </header>
              <form
                className="community-feed-composer community-feed-modal-body"
                onSubmit={handleSubmit}
              >
                {isNews && (
                  <input
                    className="input"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="Announcement title"
                    maxLength={120}
                    minLength={3}
                    required
                    aria-label="Announcement title"
                  />
                )}
                <textarea
                  className="input"
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  placeholder={
                    isNews
                      ? 'Write an official update…'
                      : 'Share something with the community…'
                  }
                  maxLength={isNews ? 2000 : 500}
                  rows={3}
                  required
                  aria-label={isNews ? 'News content' : 'Wall post'}
                />
                <>
                  <div className="community-news-compose-options">
                    <label className="community-news-image-picker">
                      <ImageIcon size={15} aria-hidden="true" />
                      <span>Add image</span>
                      <input
                        type="file"
                        accept="image/avif,image/gif,image/jpeg,image/png,image/webp"
                        disabled={
                          posting || imageFiles.length >= MAX_FEED_IMAGES
                        }
                        onChange={handleImageSelection}
                        aria-label="Attach one image to post"
                      />
                    </label>
                    {isNews && (
                      <button
                        type="button"
                        className={`community-news-setting-toggle community-news-brand-toggle${isOfficial ? ' is-on' : ''}`}
                        role="switch"
                        aria-checked={isOfficial}
                        aria-label="Publish as YazhiChat Team"
                        title={`Publish as YazhiChat Team: ${isOfficial ? 'on' : 'off'}`}
                        onClick={() => setIsOfficial((value) => !value)}
                        disabled={posting}
                      >
                        <img src={yazhiChatLogo} alt="" aria-hidden="true" />
                        <span>YazhiChat</span>
                        <span
                          className="community-feed-toggle-track"
                          aria-hidden="true"
                        >
                          <span />
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={`community-news-setting-toggle${allowComments ? ' is-on' : ''}`}
                      role="switch"
                      aria-checked={allowComments}
                      aria-label="Allow comments"
                      title={`Allow comments: ${allowComments ? 'on' : 'off'}`}
                      onClick={() => setAllowComments((value) => !value)}
                      disabled={posting}
                    >
                      <MessageCircle size={16} aria-hidden="true" />
                      <span
                        className="community-feed-toggle-track"
                        aria-hidden="true"
                      >
                        <span />
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`community-news-setting-toggle${showReactionDetails ? ' is-on' : ''}`}
                      role="switch"
                      aria-checked={showReactionDetails}
                      aria-label="Show who reacted"
                      title={`Show who reacted: ${showReactionDetails ? 'on' : 'off'}`}
                      onClick={() => setShowReactionDetails((value) => !value)}
                      disabled={posting}
                    >
                      <Eye size={16} aria-hidden="true" />
                      <span
                        className="community-feed-toggle-track"
                        aria-hidden="true"
                      >
                        <span />
                      </span>
                    </button>
                  </div>
                  {imageFiles.length > 0 && (
                    <div className="community-news-image-drafts">
                      {imageFiles.map((file, index) => (
                        <div
                          className="community-news-image-draft"
                          key={`${file.name}-${index}`}
                        >
                          <ImageIcon size={14} aria-hidden="true" />
                          <span title={file.name}>{file.name}</span>
                          <button
                            type="button"
                            className="mini-action-btn"
                            onClick={() =>
                              setImageFiles((current) =>
                                current.filter(
                                  (_, fileIndex) => fileIndex !== index,
                                ),
                              )
                            }
                            disabled={posting}
                            aria-label={`Remove ${file.name}`}
                          >
                            <X size={13} aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
                <div className="community-feed-compose-footer">
                  <div className="community-feed-compose-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={posting}
                      onClick={() => {
                        setTitle('');
                        setContent('');
                        setImageFiles([]);
                        setAllowComments(true);
                        setShowReactionDetails(true);
                        setIsOfficial(true);
                        setComposerOpen(false);
                      }}
                    >
                      Discard
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={
                        posting ||
                        !content.trim() ||
                        (isNews && title.trim().length < 3)
                      }
                    >
                      <Send size={14} />
                      {posting
                        ? 'Publishing…'
                        : isNews
                          ? 'Publish news'
                          : 'Post'}
                    </button>
                  </div>
                </div>
              </form>
            </section>
          </div>,
          document.body,
        )}

      {!canPost && !isNews && (
        <p className="community-feed-note">
          Create a member account to post on the community wall.
        </p>
      )}
      {error && (
        <div className="community-feed-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => void loadFeed()}
          >
            Try again
          </button>
        </div>
      )}

      <div className="community-feed-posts" aria-live="polite">
        {loading && posts.length === 0 ? (
          <div className="card">Loading feed…</div>
        ) : posts.length === 0 ? (
          <div className="community-feed-empty">
            <span className="community-feed-empty-icon" aria-hidden="true">
              {isNews ? <Megaphone size={20} /> : <Users size={20} />}
            </span>
            <strong>
              {isNews ? 'No announcements yet' : 'Start the conversation'}
            </strong>
            <span>
              {isNews
                ? 'Official updates will appear here.'
                : 'Your community posts will appear here.'}
            </span>
          </div>
        ) : (
          posts.map((post) => (
            <CommunityFeedPostCard
              key={post.id}
              post={post}
              session={session}
              onOpenProfile={onOpenProfile}
              onNotify={onNotify}
              reactionDetailsOpen={reactionView?.postId === post.id}
              onToggleReactionDetails={(reaction) =>
                setReactionView((current) =>
                  current?.postId === post.id
                    ? null
                    : { postId: post.id, reaction },
                )
              }
              onUpdated={(updatedPost) =>
                setPosts((current) =>
                  current.map((item) =>
                    item.id === updatedPost.id ? updatedPost : item,
                  ),
                )
              }
            />
          ))
        )}
      </div>
    </section>
  );
}
