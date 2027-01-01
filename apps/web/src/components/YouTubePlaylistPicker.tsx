import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Music2,
  MoreVertical,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export interface YouTubePlaylistItem {
  videoId: string;
  title: string;
  displayName: string;
  channelTitle: string;
  thumbnailUrl: string;
  url: string;
  addedAt: string;
}

interface YouTubeVideoSearchResult {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
}

export type YouTubePlaylistScope = 'main-lounge' | 'personal-favorites';

interface YouTubePlaylistPickerProps {
  token: string;
  disabled: boolean;
  initialScope: YouTubePlaylistScope;
  canManageMainLounge: boolean;
  onSelect: (video: YouTubePlaylistItem) => void;
  onClose: () => void;
}

export function YouTubePlaylistPicker({
  token,
  disabled,
  initialScope,
  canManageMainLounge,
  onSelect,
  onClose,
}: YouTubePlaylistPickerProps) {
  const [items, setItems] = useState<YouTubePlaylistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [urls, setUrls] = useState<string[]>(['']);
  const [playlistScope, setPlaylistScope] =
    useState<YouTubePlaylistScope>(initialScope);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    YouTubeVideoSearchResult[]
  >([]);
  const [searching, setSearching] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuAboveId, setMenuAboveId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [favoriteItems, setFavoriteItems] = useState<YouTubePlaylistItem[]>([]);
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editName, setEditName] = useState('');
  const urlInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const urlListRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addOpen || urls.length === 0) return;
    window.requestAnimationFrame(() => {
      const list = urlListRef.current;
      const newInput = list?.querySelector<HTMLInputElement>(
        `[aria-label="YouTube video URL ${urls.length}"]`,
      );
      newInput?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }, [addOpen, urls.length]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const composer = document.querySelector<HTMLElement>('.composer-box');
    const header = document.querySelector<HTMLElement>('.workspace-topbar');
    if (!panel || !composer || !header) return;

    const fitBetweenHeaderAndComposer = () => {
      const headerBottom = header.getBoundingClientRect().bottom;
      const composerTop = composer.getBoundingClientRect().top;
      panel.style.setProperty(
        '--youtube-panel-top',
        `${Math.max(0, headerBottom + 6)}px`,
      );
      panel.style.setProperty(
        '--youtube-panel-bottom',
        `${Math.max(6, window.innerHeight - composerTop + 6)}px`,
      );
    };

    fitBetweenHeaderAndComposer();
    const resizeObserver = new ResizeObserver(fitBetweenHeaderAndComposer);
    resizeObserver.observe(composer);
    resizeObserver.observe(header);
    window.addEventListener('resize', fitBetweenHeaderAndComposer);
    window.addEventListener('scroll', fitBetweenHeaderAndComposer, true);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', fitBetweenHeaderAndComposer);
      window.removeEventListener('scroll', fitBetweenHeaderAndComposer, true);
    };
  }, []);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
    else if (addOpen) urlInputRef.current?.focus();
  }, [searchOpen, addOpen]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiRequest<{ items: YouTubePlaylistItem[]; limit: number | null }>(
      `/api/chat/youtube-playlist?scope=${playlistScope}`,
      { token },
    )
      .then((result) => {
        if (active) setItems(result.items);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load your playlist.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, playlistScope]);

  useEffect(() => {
    let active = true;
    void apiRequest<{ items: YouTubePlaylistItem[]; limit: number | null }>(
      '/api/chat/youtube-playlist?scope=personal-favorites',
      { token },
    )
      .then((result) => {
        if (active) setFavoriteItems(result.items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token]);

  async function addVideo(
    videoUrl: string,
    targetScope: YouTubePlaylistScope = playlistScope,
    name?: string,
  ): Promise<boolean> {
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const result = await apiRequest<{
        items: YouTubePlaylistItem[];
        added?: boolean;
      }>(`/api/chat/youtube-playlist?scope=${targetScope}`, {
        method: 'POST',
        token,
        body: { url: videoUrl, displayName: name?.trim() || undefined },
      });
      if (targetScope === playlistScope) setItems(result.items);
      setStatus(
        result.added === false
          ? 'Already in that playlist.'
          : `Added to ${targetScope === 'main-lounge' ? 'Main Lounge' : 'Personal Favorites'}.`,
      );
      return true;
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not add that video.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function selectSearchResult(video: YouTubeVideoSearchResult) {
    const videoUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
    const saved = await addVideo(videoUrl, 'main-lounge', video.title);
    if (!saved) return;
    onSelect({
      videoId: video.videoId,
      title: video.title,
      displayName: video.title,
      channelTitle: video.channelTitle,
      thumbnailUrl:
        video.thumbnailUrl ??
        `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
      url: videoUrl,
      addedAt: new Date().toISOString(),
    });
  }

  async function toggleFavorite(video: YouTubeVideoSearchResult) {
    const videoUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
    const isFavorite = favoriteItems.some(
      (item) => item.videoId === video.videoId,
    );
    setSaving(true);
    setError('');
    try {
      if (isFavorite) {
        const result = await apiRequest<{ items: YouTubePlaylistItem[] }>(
          `/api/chat/youtube-playlist/${encodeURIComponent(video.videoId)}?scope=personal-favorites`,
          { method: 'DELETE', token },
        );
        setFavoriteItems(result.items);
        setStatus('Removed from Personal Favorites.');
      } else {
        const result = await apiRequest<{ items: YouTubePlaylistItem[] }>(
          '/api/chat/youtube-playlist?scope=personal-favorites',
          {
            method: 'POST',
            token,
            body: { url: videoUrl, displayName: video.title },
          },
        );
        setFavoriteItems(result.items);
        setStatus('Added to Personal Favorites.');
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not update Personal Favorites.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function searchYouTube(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const searchQuery = query.trim();
    if (searchQuery.length < 2) {
      setError('Enter at least two characters to search.');
      return;
    }
    setSearching(true);
    setError('');
    setSearchResults([]);
    try {
      const result = await apiRequest<{ items: YouTubeVideoSearchResult[] }>(
        `/api/chat/youtube-search?q=${encodeURIComponent(searchQuery)}`,
        { token },
      );
      setSearchResults(result.items);
      setStatus(result.items.length === 0 ? 'No videos found.' : '');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'YouTube search failed.',
      );
    } finally {
      setSearching(false);
    }
  }

  async function reorderVideo(videoId: string, offset: -1 | 1) {
    const currentIndex = items.findIndex((item) => item.videoId === videoId);
    const targetIndex = currentIndex + offset;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= items.length) {
      return;
    }
    const reordered = [...items];
    [reordered[currentIndex], reordered[targetIndex]] = [
      reordered[targetIndex]!,
      reordered[currentIndex]!,
    ];
    setSaving(true);
    setError('');
    try {
      const result = await apiRequest<{ items: YouTubePlaylistItem[] }>(
        `/api/chat/youtube-playlist/order?scope=${playlistScope}`,
        {
          method: 'PATCH',
          token,
          body: { videoIds: reordered.map((item) => item.videoId) },
        },
      );
      setItems(result.items);
      setOpenMenuId(null);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not rearrange your playlist.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function removeVideo(videoId: string) {
    setSaving(true);
    setError('');
    try {
      const result = await apiRequest<{ items: YouTubePlaylistItem[] }>(
        `/api/chat/youtube-playlist/${encodeURIComponent(videoId)}?scope=${playlistScope}`,
        { method: 'DELETE', token },
      );
      setItems(result.items);
      setOpenMenuId(null);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not remove that video.',
      );
    } finally {
      setSaving(false);
    }
  }

  function beginEdit(item: YouTubePlaylistItem) {
    setEditingVideoId(item.videoId);
    setEditUrl(item.url);
    setEditName(item.displayName);
    setOpenMenuId(null);
  }

  async function saveEdit(videoId: string) {
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const result = await apiRequest<{ items: YouTubePlaylistItem[] }>(
        `/api/chat/youtube-playlist/${encodeURIComponent(videoId)}?scope=${playlistScope}`,
        {
          method: 'PATCH',
          token,
          body: { url: editUrl, displayName: editName },
        },
      );
      setItems(result.items);
      setEditingVideoId(null);
      setStatus('Playlist video updated.');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not update that video.',
      );
    } finally {
      setSaving(false);
    }
  }

  const canManagePlaylist =
    playlistScope === 'personal-favorites' || canManageMainLounge;

  return (
    <div
      ref={panelRef}
      className={`floating-popover youtube-playlist-popover${addOpen ? ' is-add-mode' : ''}`}
      role="dialog"
      aria-label="YouTube playlist"
    >
      <div className="youtube-playlist-header">
        {searchOpen || addOpen ? (
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => {
              setSearchOpen(false);
              setAddOpen(false);
              setStatus('');
              setError('');
            }}
            aria-label="Back to playlist"
          >
            <ArrowLeft size={15} />
          </button>
        ) : null}
        <div className="youtube-playlist-heading">
          <span className="youtube-playlist-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path
                d="M21 7.2a2.8 2.8 0 0 0-2-2C17.2 4.7 12 4.7 12 4.7s-5.2 0-7 .5a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2.5 12 29 29 0 0 0 3 16.8a2.8 2.8 0 0 0 2 2c1.8.5 7 .5 7 .5s5.2 0 7-.5a2.8 2.8 0 0 0 2-2 29 29 0 0 0 .5-4.8A29 29 0 0 0 21 7.2Z"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path d="m10 9 5 3-5 3z" fill="currentColor" />
            </svg>
          </span>
          <span>
            <strong>Music playstation</strong>
          </span>
        </div>
        <div className="youtube-playlist-header-actions">
          {!searchOpen && !addOpen && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => {
                setAddOpen(true);
                setSearchOpen(false);
                setStatus('');
                setError('');
              }}
              aria-label="Add video by URL"
              title="Add video by URL"
              disabled={disabled}
            >
              <Plus size={15} />
            </button>
          )}
          {!searchOpen && !addOpen && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => {
                setSearchOpen(true);
                setAddOpen(false);
                setStatus('');
                setError('');
              }}
              aria-label="Search YouTube"
              title="Search YouTube"
              disabled={disabled}
            >
              <Search size={15} />
            </button>
          )}
          <button
            type="button"
            className="mini-action-btn"
            onClick={onClose}
            aria-label="Close YouTube playlist"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {!searchOpen && !addOpen && (
      <div className="youtube-playlist-tabs" role="tablist" aria-label="Playlist">
        <button
          type="button"
          role="tab"
          aria-selected={playlistScope === 'main-lounge'}
          className={playlistScope === 'main-lounge' ? 'active' : ''}
          onClick={() => setPlaylistScope('main-lounge')}
        >
          <Music2 size={14} />
          Main Lounge
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={playlistScope === 'personal-favorites'}
          className={playlistScope === 'personal-favorites' ? 'active' : ''}
          onClick={() => setPlaylistScope('personal-favorites')}
        >
          <Star size={14} />
          Personal Favorites
        </button>
      </div>
      )}

      {searchOpen ? (
        <>
          <form
            className="youtube-playlist-search-form"
            onSubmit={(event) => void searchYouTube(event)}
          >
            <input
              ref={searchInputRef}
              className="input"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSearchResults([]);
                setStatus('');
                setError('');
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.form?.requestSubmit();
                event.currentTarget.blur();
              }}
              placeholder="Search YouTube videos..."
              maxLength={100}
              aria-label="Search YouTube videos"
              disabled={disabled || searching}
            />
            <button
              type="submit"
              className="btn-primary youtube-playlist-search-button"
              disabled={disabled || searching || query.trim().length < 2}
              aria-label="Search YouTube"
            >
              <Search size={15} />
            </button>
          </form>
          <div className="youtube-playlist-search-results youtube-playlist-search-results-full">
            {searchResults.length === 0 ? (
              searching ? (
                <p className="youtube-playlist-search-empty">
                  Searching YouTube…
                </p>
              ) : null
            ) : (
              searchResults.map((video) => {
                const isFavorite = favoriteItems.some(
                  (item) => item.videoId === video.videoId,
                );
                return (
                  <article
                    className="youtube-playlist-search-result"
                    key={video.videoId}
                  >
                    <button
                      type="button"
                      className="youtube-playlist-search-select"
                      onClick={() => void selectSearchResult(video)}
                      disabled={disabled || saving}
                      aria-label={`Add ${video.title} to Main Lounge and the composer`}
                      title="Add to Main Lounge and composer"
                    >
                      <img
                        src={
                          video.thumbnailUrl ??
                          `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
                        }
                        alt=""
                        loading="lazy"
                      />
                      <span className="youtube-playlist-copy">
                        <strong>{video.title}</strong>
                        <small>{video.channelTitle}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`youtube-playlist-favorite${isFavorite ? ' active' : ''}`}
                      onClick={() => void toggleFavorite(video)}
                      disabled={disabled || saving}
                      aria-label={
                        isFavorite
                          ? `Remove ${video.title} from Personal Favorites`
                          : `Add ${video.title} to Personal Favorites`
                      }
                      title={
                        isFavorite
                          ? 'Remove from Personal Favorites'
                          : 'Add to Personal Favorites'
                      }
                      aria-pressed={isFavorite}
                    >
                      <Star
                        size={17}
                        fill={isFavorite ? 'currentColor' : 'none'}
                      />
                    </button>
                  </article>
                );
              })
            )}
          </div>
        </>
      ) : addOpen ? (
        <>
          <form
            className="youtube-playlist-add-form"
            onSubmit={(event) => {
              event.preventDefault();
              void (async () => {
                let allAdded = true;
                for (const videoUrl of urls.map((value) => value.trim()).filter(Boolean)) {
                  if (!(await addVideo(videoUrl, playlistScope))) {
                    allAdded = false;
                  }
                }
                if (allAdded) {
                  setUrls(['']);
                  setAddOpen(false);
                }
              })();
            }}
          >
            <div className="youtube-playlist-add-category">
              <span className="youtube-playlist-add-category-label">Add to</span>
              <label
                className={`youtube-playlist-category-option${playlistScope === 'main-lounge' ? ' active' : ''}`}
              >
                <input
                  type="radio"
                  name="youtube-add-category"
                  value="main-lounge"
                  checked={playlistScope === 'main-lounge'}
                  onChange={() => setPlaylistScope('main-lounge')}
                  disabled={disabled || saving}
                />
                <Music2 size={16} />
                <span>Main Lounge</span>
              </label>
              <label
                className={`youtube-playlist-category-option${playlistScope === 'personal-favorites' ? ' active' : ''}`}
              >
                <input
                  type="radio"
                  name="youtube-add-category"
                  value="personal-favorites"
                  checked={playlistScope === 'personal-favorites'}
                  onChange={() => setPlaylistScope('personal-favorites')}
                  disabled={disabled || saving}
                />
                <Star size={16} />
                <span>Favorites</span>
              </label>
            </div>
            <div ref={urlListRef} className="youtube-playlist-url-list">
              {urls.map((videoUrl, index) => (
                <div className="youtube-playlist-url-row" key={index}>
                  <input
                    ref={index === 0 ? urlInputRef : undefined}
                    className="input"
                    type="url"
                    value={videoUrl}
                    onChange={(event) =>
                      setUrls((current) =>
                        current.map((value, rowIndex) =>
                          rowIndex === index ? event.target.value : value,
                        ),
                      )
                    }
                    placeholder="Paste a YouTube video link..."
                    aria-label={`YouTube video URL ${index + 1}`}
                    maxLength={2048}
                    required
                    disabled={disabled || saving}
                  />
                  {urls.length > 1 && (
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() =>
                        setUrls((current) =>
                          current.filter((_, rowIndex) => rowIndex !== index),
                        )
                      }
                      aria-label={`Remove URL ${index + 1}`}
                      disabled={disabled || saving}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="youtube-playlist-add-actions">
              <button
                type="button"
                className="youtube-playlist-add-another"
                onClick={() =>
                  setUrls((current) => [...current, ''])
                }
                disabled={disabled || saving}
              >
                <Plus size={15} />
                Add another
              </button>
              <button
                type="submit"
                className="btn-primary youtube-playlist-add-button"
                disabled={
                  disabled ||
                  saving ||
                  urls.every((value) => value.trim().length === 0)
                }
              >
                Save
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="youtube-playlist-content">
            {loading ? (
              <p className="youtube-playlist-empty">Loading playlist…</p>
            ) : items.length === 0 ? (
              <p className="youtube-playlist-empty">
                Your playlist is ready for its first video. Search YouTube or
                paste a link above.
              </p>
            ) : (
              <div className="youtube-playlist-grid">
                {items.map((item, index) => (
                  <article
                    className={`youtube-playlist-card${openMenuId === item.videoId ? ' menu-open' : ''}`}
                    key={item.videoId}
                  >
                    {editingVideoId === item.videoId ? (
                      <form
                        className="youtube-playlist-edit-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveEdit(item.videoId);
                        }}
                      >
                        <input
                          className="input"
                          type="url"
                          value={editUrl}
                          onChange={(event) => setEditUrl(event.target.value)}
                          aria-label={`YouTube URL for ${item.displayName}`}
                          maxLength={2048}
                          required
                          disabled={saving}
                        />
                        <input
                          className="input"
                          type="text"
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          placeholder="Video name"
                          aria-label={`Playlist name for ${item.displayName}`}
                          maxLength={200}
                          disabled={saving}
                        />
                        <div className="youtube-playlist-edit-actions">
                          <button
                            type="submit"
                            className="btn-primary"
                            disabled={saving}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="mini-action-btn"
                            onClick={() => setEditingVideoId(null)}
                            disabled={saving}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="youtube-playlist-select"
                        onClick={() => onSelect(item)}
                        disabled={disabled}
                        aria-label={`Add ${item.displayName} to the message`}
                      >
                        <img
                          src={item.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                        <span className="youtube-playlist-copy">
                          <strong className="youtube-playlist-record-title">
                            {playlistScope === 'main-lounge' ? (
                              <Music2 size={15} />
                            ) : (
                              <Star size={15} />
                            )}
                            <span>{item.displayName}</span>
                          </strong>
                          <small>{item.channelTitle}</small>
                        </span>
                      </button>
                    )}
                    {canManagePlaylist && editingVideoId !== item.videoId && (
                      <div className="youtube-playlist-menu-wrap">
                        <button
                          type="button"
                          className="mini-action-btn youtube-playlist-menu-trigger"
                          onClick={(event) => {
                            const triggerRect =
                              event.currentTarget.getBoundingClientRect();
                            if (openMenuId === item.videoId) {
                              setOpenMenuId(null);
                              setMenuAboveId(null);
                              setMenuPosition(null);
                            } else {
                              const menuWidth = 132;
                              const menuHeight = 128;
                              const openAbove =
                                triggerRect.top > window.innerHeight / 2;
                              setOpenMenuId(item.videoId);
                              setMenuAboveId(openAbove ? item.videoId : null);
                              setMenuPosition({
                                left: Math.max(
                                  8,
                                  Math.min(
                                    triggerRect.right - menuWidth,
                                    window.innerWidth - menuWidth - 8,
                                  ),
                                ),
                                top: openAbove
                                  ? Math.max(8, triggerRect.top - menuHeight - 4)
                                  : Math.min(
                                      window.innerHeight - menuHeight - 8,
                                      triggerRect.bottom + 4,
                                    ),
                              });
                            }
                          }}
                          aria-label={`Actions for ${item.displayName}`}
                          aria-expanded={openMenuId === item.videoId}
                          disabled={saving}
                        >
                          <MoreVertical size={15} />
                        </button>
                        {openMenuId === item.videoId && (
                          createPortal(
                          <div
                            className={`youtube-playlist-menu${menuAboveId === item.videoId ? ' menu-above' : ''}`}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                            style={
                              menuPosition
                                ? {
                                    left: menuPosition.left,
                                    top: menuPosition.top,
                                  }
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              onClick={() =>
                                void reorderVideo(item.videoId, -1)
                              }
                              disabled={index === 0 || saving}
                            >
                              <ChevronUp size={14} />
                              Move up
                            </button>
                            <button
                              type="button"
                              onClick={() => void reorderVideo(item.videoId, 1)}
                              disabled={index === items.length - 1 || saving}
                            >
                              <ChevronDown size={14} />
                              Move down
                            </button>
                            <button
                              type="button"
                              onClick={() => beginEdit(item)}
                              disabled={saving}
                            >
                              Edit URL or name
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeVideo(item.videoId)}
                              disabled={saving}
                            >
                              <Trash2 size={14} />
                              Remove
                            </button>
                          </div>,
                          document.body,
                          )
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {!addOpen && (error || status) && (
        <p className="youtube-playlist-status" role="status" aria-live="polite">
          {searching
            ? 'Searching YouTube…'
            : saving
              ? 'Saving…'
              : error || status}
        </p>
      )}
    </div>
  );
}
