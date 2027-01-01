import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import giphyPoweredBy from '../assets/giphy-powered-by.png';

export interface GiphySelection {
  id: string;
  title: string;
  previewUrl?: string;
  attribution?: string;
  attributionUrl?: string;
}

interface GiphyApiGif {
  id: string;
  title?: string;
  alt_text?: string;
  username?: string;
  user?: {
    username?: string;
    profile_url?: string;
  };
  images?: {
    fixed_width_small?: { url?: string; webp?: string };
    fixed_width?: { url?: string; webp?: string };
    original?: { url?: string; webp?: string };
  };
}

interface GiphyApiResponse {
  data: GiphyApiGif[];
  meta?: { msg?: string };
}

function getAttribution(gif: GiphyApiGif): string | undefined {
  const attribution = gif.user?.username ?? gif.username;
  return attribution?.trim().slice(0, 120) || undefined;
}

function getAttributionUrl(gif: GiphyApiGif): string | undefined {
  const profileUrl = gif.user?.profile_url;
  if (!profileUrl) return undefined;

  try {
    return new URL(profileUrl).protocol === 'https:' ? profileUrl : undefined;
  } catch {
    return undefined;
  }
}

function getPreviewUrl(
  gif: GiphyApiGif,
  mediaType: 'gifs' | 'stickers',
): string | undefined {
  if (mediaType === 'stickers') {
    return (
      gif.images?.fixed_width_small?.url ??
      gif.images?.fixed_width?.url ??
      gif.images?.original?.url ??
      gif.images?.fixed_width_small?.webp ??
      gif.images?.fixed_width?.webp ??
      gif.images?.original?.webp
    );
  }

  return (
    gif.images?.fixed_width?.url ??
    gif.images?.fixed_width_small?.url ??
    gif.images?.original?.url
  );
}

export function GiphyPicker({
  onSelect,
  disabled = false,
  apiKey,
  envVarName,
  mediaType = 'gifs',
  className = '',
}: {
  onSelect: (selection: GiphySelection) => void;
  disabled?: boolean;
  apiKey: string;
  envVarName: string;
  mediaType?: 'gifs' | 'stickers';
  className?: string;
}) {
  const pickerRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GiphyApiGif[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const picker = pickerRef.current;
    const panel = picker?.closest<HTMLElement>('.giphy-popover');
    const composer = picker?.closest<HTMLElement>('.composer-box');
    const header = document.querySelector<HTMLElement>('.workspace-topbar');
    if (!panel || !composer || !header) return;

    const fitBetweenHeaderAndComposer = () => {
      const availableHeight =
        composer.getBoundingClientRect().top -
        header.getBoundingClientRect().bottom -
        14;
      panel.style.setProperty(
        '--giphy-panel-height',
        `${Math.max(120, availableHeight)}px`,
      );
    };

    const resizeObserver = new ResizeObserver(fitBetweenHeaderAndComposer);
    resizeObserver.observe(composer);
    resizeObserver.observe(header);
    window.addEventListener('resize', fitBetweenHeaderAndComposer);
    fitBetweenHeaderAndComposer();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', fitBetweenHeaderAndComposer);
      panel.style.removeProperty('--giphy-panel-height');
    };
  }, []);

  useEffect(() => {
    if (!apiKey) return;

    const controller = new AbortController();
    const searchTerm = query.trim() ? query : '';
    const endpoint = searchTerm
      ? `https://api.giphy.com/v1/${mediaType}/search`
      : `https://api.giphy.com/v1/${mediaType}/trending`;
    const params = new URLSearchParams({
      api_key: apiKey,
      limit: '25',
      rating: 'g',
      bundle: 'messaging_non_clips',
    });
    if (searchTerm) params.set('q', searchTerm);

    setResults([]);
    setError('');
    setLoading(true);

    const timeout = window.setTimeout(
      () => {
        void fetch(`${endpoint}?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
          .then(async (response) => {
            const payload = (await response.json()) as GiphyApiResponse;
            if (!response.ok) {
              throw new Error(
                payload.meta?.msg ||
                  `GIPHY request failed (${response.status})`,
              );
            }
            setResults(payload.data);
          })
          .catch((fetchError: unknown) => {
            if (controller.signal.aborted) return;
            setError(
              fetchError instanceof Error
                ? fetchError.message
                : `Could not load ${mediaType} from GIPHY`,
            );
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      searchTerm ? 300 : 0,
    );

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [apiKey, mediaType, query]);

  const contentLabel = mediaType === 'stickers' ? 'stickers' : 'GIFs';

  return (
    <div className={`giphy-picker ${className}`.trim()} ref={pickerRef}>
      {!apiKey ? (
        <p className="giphy-picker-status" role="alert">
          Add {envVarName} to apps/web/.env, then restart the web app.
        </p>
      ) : (
        <>
          <div className="giphy-picker-search-wrap">
            <input
              className="input giphy-picker-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.blur();
              }}
              placeholder={`Search GIPHY ${contentLabel}`}
              aria-label={`Search GIPHY ${contentLabel}`}
              maxLength={50}
            />
            {mediaType === 'stickers' && (
              <a
                className="giphy-powered-by giphy-powered-by-search"
                href="https://giphy.com"
                target="_blank"
                rel="noreferrer"
                aria-label="Powered by GIPHY"
              >
                <img src={giphyPoweredBy} alt="Powered by GIPHY" />
              </a>
            )}
          </div>
          <div className="giphy-picker-results">
            {loading && (
              <p className="giphy-picker-status" role="status">
                Loading {contentLabel}…
              </p>
            )}
            {error && (
              <p className="giphy-picker-status" role="alert">
                {error}
              </p>
            )}
            {!loading && !error && results.length === 0 && (
              <p className="giphy-picker-status" role="status">
                No {contentLabel} found.
              </p>
            )}
            <div className="gif-grid">
              {results.map((gif) => {
                const title =
                  gif.alt_text ||
                  gif.title ||
                  (mediaType === 'stickers' ? 'Sticker' : 'GIF');
                const attribution = getAttribution(gif);
                const previewUrl = getPreviewUrl(gif, mediaType);
                const action = mediaType === 'stickers' ? 'Add' : 'Send';
                return (
                  <button
                    key={gif.id}
                    type="button"
                    className="gif-choice"
                    disabled={disabled}
                    aria-label={`${action} ${title}${attribution ? ` by ${attribution}` : ''}`}
                    onClick={() =>
                      onSelect({
                        id: gif.id,
                        title: title.slice(0, 120),
                        previewUrl,
                        attribution,
                        attributionUrl: getAttributionUrl(gif),
                      })
                    }
                  >
                    <span className="giphy-picker-preview">
                      {previewUrl ? (
                        <img src={previewUrl} alt={title} loading="lazy" />
                      ) : (
                        <span className="giphy-picker-no-preview">{title}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
      {mediaType !== 'stickers' && (
        <a
          className="giphy-powered-by"
          href="https://giphy.com"
          target="_blank"
          rel="noreferrer"
          aria-label="Powered by GIPHY"
        >
          <img src={giphyPoweredBy} alt="Powered by GIPHY" />
        </a>
      )}
    </div>
  );
}
