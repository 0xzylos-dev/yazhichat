import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Image as ImageIcon,
  Eye,
  Megaphone,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Users,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import yazhiChatLogo from '../assets/yazhichat-logo.svg';
import { apiRequest, apiUpload, resolveAssetUrl } from '../lib/api';
import {
  getChatMediaUploadCategory,
  getChatMediaUploadError,
} from '../lib/chatMediaUpload';
import type {
  CommunityFeedKind,
  CommunityFeedPost,
  CommunityReactionType,
  SessionState,
} from '../types';
import { RoleBadge, UserAvatar } from './RoleBadge';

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
const MAX_FEED_IMAGES = 4;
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

function CommunityFeedPostCard({
  post,
  session,
  onOpenProfile,
  onNotify,
  onUpdated,
}: {
  post: CommunityFeedPost;
  session: SessionState;
  onOpenProfile: (userId: string) => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
  onUpdated: (post: CommunityFeedPost) => void;
}) {
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reactionDetailsOpen, setReactionDetailsOpen] = useState(false);
  const [selectedReaction, setSelectedReaction] =
    useState<CommunityReactionType>('like');
  const [comment, setComment] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const feedPath = post.feed === 'news' ? 'news' : 'friends-wall';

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
  const selectedReactionType = selectedReaction;
  const selectedReactionInfo = FEED_REACTIONS.find(
    ({ type }) => type === selectedReactionType,
  )!;
  const selectedReactionUsers = [...post.reactions]
    .filter((item) => item.reaction === selectedReactionType)
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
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
          {!post.isOfficial && <RoleBadge role={post.authorRole} />}
        </span>
        <time dateTime={post.createdAt}>
          {new Date(post.createdAt).toLocaleString()}
        </time>
      </span>
    </>
  );

  return (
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
              onClick={() => {
                if (!reactionDetailsOpen) {
                  setSelectedReaction(firstActiveReaction);
                }
                setReactionDetailsOpen((open) => !open);
              }}
              aria-label={`${reactionDetailsOpen ? 'Hide' : 'View'} reactions`}
              aria-expanded={reactionDetailsOpen}
              title="Who reacted"
            >
              <Eye size={16} aria-hidden="true" />
            </button>
            {reactionDetailsOpen && (
              <div className="community-feed-reaction-popup">
                <div
                  className="community-feed-reaction-tabs"
                  role="group"
                  aria-label="Reaction categories"
                >
                  {FEED_REACTIONS.map(({ type, emoji, label }) => (
                    <button
                      type="button"
                      key={type}
                      className={`community-feed-reaction-tab${selectedReactionType === type ? ' active' : ''}`}
                      onClick={() => setSelectedReaction(type)}
                      aria-pressed={selectedReactionType === type}
                      aria-label={`${label}: ${reactionCounts[type] ?? 0}`}
                      title={`${label} · ${reactionCounts[type] ?? 0}`}
                    >
                      <span aria-hidden="true">{emoji}</span>
                      <span>{reactionCounts[type] ?? 0}</span>
                    </button>
                  ))}
                </div>
                <section
                  className="community-feed-reaction-category"
                  aria-label={`${selectedReactionInfo.label} reactions`}
                >
                  <strong>
                    <span aria-hidden="true">{selectedReactionInfo.emoji}</span>
                    {selectedReactionInfo.label}
                  </strong>
                  <div className="community-feed-reaction-members">
                    {selectedReactionUsers.map((reaction) =>
                      reaction.userId ? (
                        <button
                          type="button"
                          className="community-feed-profile-link"
                          key={`${reaction.userId}-${reaction.createdAt ?? ''}`}
                          onClick={() =>
                            reaction.userId && onOpenProfile(reaction.userId)
                          }
                          aria-label={`View ${reaction.username || 'member'}'s profile`}
                        >
                          <UserAvatar
                            src={reaction.avatarUrl}
                            name={
                              reaction.username ?? ''
                            }
                            size={26}
                            role={reaction.role}
                          />
                          <span>
                            {reaction.username}
                          </span>
                          {reaction.role && <RoleBadge role={reaction.role} />}
                        </button>
                      ) : (
                        <span
                          className="community-feed-profile-link"
                          key={`${reaction.username}-${reaction.createdAt ?? ''}`}
                        >
                          <UserAvatar
                            src={reaction.avatarUrl}
                            name={
                              reaction.username ?? ''
                            }
                            size={26}
                            role={reaction.role}
                          />
                          <span>
                            {reaction.username}
                          </span>
                          {reaction.role && <RoleBadge role={reaction.role} />}
                        </span>
                      ),
                    )}
                    {selectedReactionUsers.length === 0 && (
                      <span className="community-feed-note">
                        No one has reacted with{' '}
                        {selectedReactionInfo.label.toLowerCase()} yet.
                      </span>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
        )}
      </header>
      <div className="community-feed-post-body">
        {post.title && <h3>{post.title}</h3>}
        <p>{post.content}</p>
        {post.images.length > 0 && (
          <div className="community-feed-images">
            {post.images.map((image) => (
              <img
                key={image.id}
                src={resolveAssetUrl(image.url)}
                alt={image.title}
                loading="lazy"
              />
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
                onClick={() => setCommentsOpen((open) => !open)}
                aria-label={`${commentsOpen ? 'Hide' : 'Show'} ${post.comments.length} comments`}
                aria-expanded={commentsOpen}
              >
                <MessageCircle size={16} aria-hidden="true" />
                {post.comments.length > 0 && (
                  <span>{post.comments.length}</span>
                )}
              </button>
            )}
          </div>

          {commentsOpen && post.allowComments && (
            <div className="community-feed-comments">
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
              <div className="community-feed-comment-list" aria-live="polite">
                {post.comments.length === 0 ? (
                  <span className="community-feed-note">No comments yet.</span>
                ) : (
                  [...post.comments]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .map((item) => (
                      <article className="community-feed-comment" key={item.id}>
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
                            <RoleBadge role={item.role} />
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
            </div>
          )}
        </div>
      </div>
    </article>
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
  const isNews = feed === 'news';
  const canPublishNews = STAFF_ROLES.has(session.user.role);
  const canPost =
    !session.isGuest &&
    session.user.status === 'active' &&
    (!isNews || canPublishNews);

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
      onNotify(`Attach up to ${MAX_FEED_IMAGES} images per post.`, 'error');
      return;
    }
    for (const file of selected) {
      const error = getChatMediaUploadError(file);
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
        const uploaded = await apiUpload<{
          attachment: { id: string };
        }>('/api/chat/media', file, session.token);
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
      className="community-feed-view"
      aria-labelledby="community-feed-title"
    >
      <header className="community-feed-header">
        <div className="community-feed-heading">
          <span className="community-feed-icon" aria-hidden="true">
            {isNews ? <Megaphone size={18} /> : <Users size={18} />}
          </span>
          <div>
            <h2 id="community-feed-title">
              {isNews ? 'News Broadcast' : 'Friends Wall'}
            </h2>
            <p>
              {isNews
                ? 'Official updates from YazhiChat staff.'
                : 'Only you and your accepted friends can see these posts.'}
            </p>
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

      {canPost && composerOpen && (
        <form className="community-feed-composer" onSubmit={handleSubmit}>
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
                <span>
                  Add images ({imageFiles.length}/{MAX_FEED_IMAGES})
                </span>
                <input
                  type="file"
                  accept="image/avif,image/gif,image/jpeg,image/png,image/webp"
                  multiple
                  disabled={posting || imageFiles.length >= MAX_FEED_IMAGES}
                  onChange={handleImageSelection}
                  aria-label="Attach images to post"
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
                          current.filter((_, fileIndex) => fileIndex !== index),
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
            <span>
              {isNews
                ? `Owner and staff only · Up to ${MAX_FEED_IMAGES} images, 10 MB each`
                : 'Visible only to you and your friends.'}
            </span>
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
                {posting ? 'Publishing…' : isNews ? 'Publish news' : 'Post'}
              </button>
            </div>
          </div>
        </form>
      )}

      {!canPost && !isNews && (
        <p className="community-feed-note">
          Create a member account to post on the community wall.
        </p>
      )}
      {!canPost && isNews && (
        <p className="community-feed-note">
          Only the Owner and staff can publish News Broadcast posts.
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
