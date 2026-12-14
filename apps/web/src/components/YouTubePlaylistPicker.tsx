import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  Plus,
  Search,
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
  searchSelectionScope: YouTubePlaylistScope;
  canManageMainLounge: boolean;
  onSelect: (video: YouTubePlaylistItem) => void;
  onClose: () => void;
}

export function YouTubePlaylistPicker({
  token,
  disabled,
  initialScope,
  searchSelectionScope,
  canManageMainLounge,
  onSelect,
  onClose,
}: YouTubePlaylistPickerProps) {
  const [items, setItems] = useState<YouTubePlaylistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [url, setUrl] = useState('');
  const [displayName, setDisplayName] = useState('');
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
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editName, setEditName] = useState('');
  const urlInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
    else if (addOpen) urlInputRef.current?.focus();
  }, [searchOpen, addOpen]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiRequest<{ items: YouTubePlaylistItem[]; limit: number }>(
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
      if (targetScope === playlistScope) {
        setUrl('');
        setDisplayName('');
      }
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
    const saved = await addVideo(videoUrl, searchSelectionScope, video.title);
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

  const playlistIds = new Set(items.map((item) => item.videoId));
  const canManagePlaylist =
    playlistScope === 'personal-favorites' || canManageMainLounge;

  return (
    <div
      className="floating-popover youtube-playlist-popover"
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
                d="M22 7.2a2.8 2.8 0 0 0-2-2C18.2 4.7 12 4.7 12 4.7s-6.2 0-8 .5a2.8 2.8 0 0 0-2 2A29 29 0 0 0 1.5 12 29 29 0 0 0 2 16.8a2.8 2.8 0 0 0 2 2c1.8.5 8 .5 8 .5s6.2 0 8-.5a2.8 2.8 0 0 0 2-2 29 29 0 0 0 .5-4.8 29 29 0 0 0-.5-4.8Z"
                fill="currentColor"
              />
              <path d="m10 15.5 5-3.5-5-3.5v7Z" fill="white" />
            </svg>
          </span>
          <span>
            <strong>
              {searchOpen
                ? 'Search YouTube'
                : addOpen
                  ? 'Add a video'
                  : playlistScope === 'main-lounge'
                    ? 'Main Lounge'
                    : 'Personal Favorites'}
            </strong>
            <small>
              {searchOpen
                ? 'Select a result to add it to Main Lounge and the composer'
                : addOpen
                  ? 'Paste a link and choose its playlist'
                  : playlistScope === 'main-lounge'
                    ? 'Shared playlist · manual play'
                    : 'Your private collection'}
            </small>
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

      <label className="youtube-playlist-scope-row">
        <span>
          {searchOpen ? 'Add button saves to' : addOpen ? 'Add to' : 'Playlist'}
        </span>
        <select
          className="input youtube-playlist-scope-select"
          value={playlistScope}
          onChange={(event) =>
            setPlaylistScope(event.target.value as YouTubePlaylistScope)
          }
          aria-label={
            searchOpen
              ? 'Add search results to'
              : addOpen
                ? 'Add to playlist'
                : 'Choose playlist'
          }
        >
          <option value="main-lounge">Main Lounge</option>
          <option value="personal-favorites">Personal Favorites</option>
        </select>
      </label>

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
            <h3 className="youtube-playlist-section-title">Search results</h3>
            {searchResults.length === 0 ? (
              <p className="youtube-playlist-search-empty">
                {searching
                  ? 'Searching YouTube…'
                  : query.trim()
                    ? 'No videos found. Try another search.'
                    : 'Search for a video to see results here.'}
              </p>
            ) : (
              searchResults.map((video) => {
                const alreadySaved = playlistIds.has(video.videoId);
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
                      aria-label={`Add ${video.title} to ${searchSelectionScope === 'main-lounge' ? 'Main Lounge' : 'Personal Favorites'} and the composer`}
                      title={`Add to ${searchSelectionScope === 'main-lounge' ? 'Main Lounge' : 'Personal Favorites'} and composer`}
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
                      className="btn-primary youtube-playlist-result-add"
                      onClick={() =>
                        void addVideo(
                          `https://www.youtube.com/watch?v=${video.videoId}`,
                          playlistScope,
                          video.title,
                        )
                      }
                      disabled={disabled || saving || alreadySaved}
                      aria-label={
                        alreadySaved
                          ? `${video.title} is already saved`
                          : `Add ${video.title} to playlist`
                      }
                      title={alreadySaved ? 'Already saved' : 'Add to playlist'}
                    >
                      <Plus size={15} />
                      Add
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
              void addVideo(url, playlistScope, displayName).then((added) => {
                if (added) setAddOpen(false);
              });
            }}
          >
            <input
              ref={urlInputRef}
              className="input"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="Paste a YouTube video link..."
              aria-label="YouTube video URL"
              maxLength={2048}
              required
              disabled={disabled || saving || items.length >= 50}
            />
            <input
              className="input"
              type="text"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Custom title (optional)"
              aria-label="Playlist display name"
              maxLength={200}
              disabled={disabled || saving || items.length >= 50}
            />
            <button
              type="submit"
              className="btn-primary youtube-playlist-add-button"
              disabled={
                disabled ||
                saving ||
                items.length >= 50 ||
                url.trim().length === 0
              }
            >
              <Plus size={14} />
              Add
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="youtube-playlist-count">
            <strong>Saved videos</strong>
            <span>{items.length} / 50</span>
          </div>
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
                  <article className="youtube-playlist-card" key={item.videoId}>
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
                          <strong>{item.displayName}</strong>
                          <small>{item.channelTitle}</small>
                        </span>
                      </button>
                    )}
                    {canManagePlaylist && editingVideoId !== item.videoId && (
                      <div className="youtube-playlist-menu-wrap">
                        <button
                          type="button"
                          className="mini-action-btn youtube-playlist-menu-trigger"
                          onClick={() =>
                            setOpenMenuId((openId) =>
                              openId === item.videoId ? null : item.videoId,
                            )
                          }
                          aria-label={`Actions for ${item.displayName}`}
                          aria-expanded={openMenuId === item.videoId}
                          disabled={saving}
                        >
                          <MoreVertical size={15} />
                        </button>
                        {openMenuId === item.videoId && (
                          <div className="youtube-playlist-menu">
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
                          </div>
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

      <p className="youtube-playlist-status" role="status" aria-live="polite">
        {searching
          ? 'Searching YouTube…'
          : saving
            ? 'Saving…'
            : error || status}
      </p>
    </div>
  );
}
