import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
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

interface YouTubePlaylistPickerProps {
  token: string;
  disabled: boolean;
  onSelect: (video: YouTubePlaylistItem) => void;
  onClose: () => void;
}

export function YouTubePlaylistPicker({
  token,
  disabled,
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
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    YouTubeVideoSearchResult[]
  >([]);
  const [searching, setSearching] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  useEffect(() => {
    let active = true;
    void apiRequest<{ items: YouTubePlaylistItem[]; limit: number }>(
      '/api/chat/youtube-playlist',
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
  }, [token]);

  async function addVideo(videoUrl: string, name?: string) {
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const result = await apiRequest<{
        items: YouTubePlaylistItem[];
        added?: boolean;
      }>('/api/chat/youtube-playlist', {
        method: 'POST',
        token,
        body: { url: videoUrl, displayName: name?.trim() || undefined },
      });
      setItems(result.items);
      setUrl('');
      setDisplayName('');
      setStatus(
        result.added === false
          ? 'Already in your playlist.'
          : 'Added to your playlist.',
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not add that video.',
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
        '/api/chat/youtube-playlist/order',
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
        `/api/chat/youtube-playlist/${encodeURIComponent(videoId)}`,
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

  const playlistIds = new Set(items.map((item) => item.videoId));

  return (
    <div
      className="floating-popover youtube-playlist-popover"
      role="dialog"
      aria-label="YouTube playlist"
    >
      <div className="youtube-playlist-header">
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
            <strong>Your playlist</strong>
            <small>Keep favorite videos close</small>
          </span>
        </div>
        <div className="youtube-playlist-header-actions">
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
      <form
        className="youtube-playlist-add-form"
        onSubmit={(event) => {
          event.preventDefault();
          void addVideo(url, displayName);
        }}
      >
        <input
          className="input"
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Or paste a video link..."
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
            disabled || saving || items.length >= 50 || url.trim().length === 0
          }
        >
          <Plus size={14} />
          Add
        </button>
      </form>
      <div className="youtube-playlist-count">
        <strong>Saved videos</strong>
        <span>{items.length} / 50</span>
      </div>
      <div className="youtube-playlist-content">
        {searchResults.length > 0 && (
          <section className="youtube-playlist-search-results">
            <h3 className="youtube-playlist-section-title">Search results</h3>
            {searchResults.map((video) => {
              const alreadySaved = playlistIds.has(video.videoId);
              return (
                <article
                  className="youtube-playlist-search-result"
                  key={video.videoId}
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
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={() =>
                      void addVideo(
                        `https://www.youtube.com/watch?v=${video.videoId}`,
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
                  </button>
                </article>
              );
            })}
          </section>
        )}
        {loading ? (
          <p className="youtube-playlist-empty">Loading playlist…</p>
        ) : items.length === 0 ? (
          <p className="youtube-playlist-empty">
            Your playlist is ready for its first video. Search YouTube or paste
            a link above.
          </p>
        ) : (
          <div className="youtube-playlist-grid">
            {items.map((item, index) => (
              <article className="youtube-playlist-card" key={item.videoId}>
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
                        onClick={() => void reorderVideo(item.videoId, -1)}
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
                        onClick={() => void removeVideo(item.videoId)}
                        disabled={saving}
                      >
                        <Trash2 size={14} />
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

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
