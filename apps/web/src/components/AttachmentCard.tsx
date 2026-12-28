import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Images, Play, Video, Volume2, X } from 'lucide-react';
import type { MessageAttachment, StickerPackItem } from '../types';
import { startChatMedia, type ChatMediaKind } from '../lib/chatMediaPlayback';
import { MediaTransferIndicator } from './MediaTransferIndicator';

export function AttachmentCard({
  attachment,
  stickers = [],
  stickersById,
  inline = false,
  onStickerClick,
}: {
  attachment: MessageAttachment;
  stickers?: StickerPackItem[];
  stickersById?: ReadonlyMap<string, StickerPackItem>;
  inline?: boolean;
  onStickerClick?: () => void;
}) {
  const stickerUrl =
    attachment.stickerId && attachment.kind === 'sticker'
      ? ((stickersById
          ? stickersById.get(attachment.stickerId)?.url
          : stickers.find((sticker) => sticker.id === attachment.stickerId)
              ?.url) ?? attachment.url)
      : attachment.url;
  const fileMediaKind =
    attachment.kind === 'audio' || attachment.kind === 'video'
      ? attachment.kind
      : getFileMediaKind(attachment.mimeType, attachment.url);
  const [imageOpen, setImageOpen] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const closeImageButtonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const imageSource =
    attachment.kind === 'gif' &&
    attachment.provider === 'giphy' &&
    attachment.providerId
      ? (attachment.previewUrl ??
        `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId)}/giphy.gif`)
      : attachment.url;

  function openImage() {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setImageFailed(false);
    setImageLoading(true);
    setImageOpen(true);
  }

  function renderImageViewer() {
    return (
      imageOpen &&
      createPortal(
        <div
          className="chat-image-viewer-backdrop"
          data-preserve-nav-drawer
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) setImageOpen(false);
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <section
            className="chat-image-viewer"
            role="dialog"
            aria-modal="true"
            aria-label="Shared image"
          >
            <button
              ref={closeImageButtonRef}
              type="button"
              className="chat-image-viewer-close"
              onClick={() => setImageOpen(false)}
              aria-label="Close image"
            >
              <X size={20} />
            </button>
            {imageFailed ? (
              <p className="chat-image-viewer-error" role="alert">
                This image could not be loaded.
              </p>
            ) : (
              <img
                className="chat-image-viewer-image"
                src={imageSource}
                alt="Shared image"
                onLoad={() => setImageLoading(false)}
                onError={() => {
                  setImageLoading(false);
                  setImageFailed(true);
                }}
              />
            )}
            {imageLoading && !imageFailed && (
              <div
                className="chat-media-loading-overlay"
                role="status"
                aria-label="Loading media"
              >
                <MediaTransferIndicator />
                <span>Loading media…</span>
              </div>
            )}
          </section>
        </div>,
        document.body,
      )
    );
  }

  function makeStickerClickable(content: ReactNode) {
    if (!onStickerClick) return content;

    return (
      <button
        type="button"
        className="sticker-reinsert-button"
        onClick={(event) => {
          event.stopPropagation();
          onStickerClick();
        }}
        aria-label={`Add ${attachment.title ?? 'sticker'} to message`}
        title="Add sticker to message"
      >
        {content}
      </button>
    );
  }

  useEffect(() => {
    if (!imageOpen) return;
    closeImageButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setImageOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.body.style.overflow = previousOverflow;
      returnFocusRef.current?.focus();
    };
  }, [imageOpen]);

  if (
    attachment.kind === 'sticker' &&
    attachment.provider === 'giphy' &&
    attachment.providerId
  ) {
    return (
      <GiphyStickerAttachment
        attachment={attachment}
        inline={inline}
        onStickerClick={onStickerClick}
      />
    );
  }

  if (
    attachment.kind === 'gif' &&
    attachment.provider === 'giphy' &&
    attachment.providerId
  ) {
    return (
      <figure className="gif-attachment giphy-message-attachment">
        <button
          type="button"
          className="chat-gif-open"
          onClick={openImage}
          aria-label="View GIF fullscreen"
        >
          <img src={imageSource} alt="Shared GIF" loading="lazy" />
        </button>
        {renderImageViewer()}
      </figure>
    );
  }

  if (attachment.kind === 'sticker') {
    return makeStickerClickable(
      <img
        className={`sticker-attachment${inline ? ' inline-sticker-attachment' : ''}`}
        src={stickerUrl}
        alt="Sticker"
        loading="lazy"
        decoding="async"
      />,
    );
  }

  if (attachment.kind === 'gif') {
    return (
      <div className="gif-attachment">
        <button
          type="button"
          className="chat-gif-open"
          onClick={openImage}
          aria-label="View GIF fullscreen"
        >
          <img src={imageSource} alt="Shared GIF" loading="lazy" />
        </button>
        {renderImageViewer()}
      </div>
    );
  }

  if (attachment.kind === 'image') {
    return (
      <>
        <button
          type="button"
          className="chat-media-image-mask"
          onClick={openImage}
          aria-label="View shared image"
        >
          <Images
            size={72}
            color="#4776b5"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </button>
        {imageOpen &&
          createPortal(
            <div
              className="chat-image-viewer-backdrop"
              data-preserve-nav-drawer
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) setImageOpen(false);
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <section
                className="chat-image-viewer"
                role="dialog"
                aria-modal="true"
                aria-label="Shared image"
              >
                <button
                  ref={closeImageButtonRef}
                  type="button"
                  className="chat-image-viewer-close"
                  onClick={() => setImageOpen(false)}
                  aria-label="Close image"
                >
                  <X size={20} />
                </button>
                {imageFailed ? (
                  <p className="chat-image-viewer-error" role="alert">
                    This image could not be loaded.
                  </p>
                ) : (
                  <img
                    className="chat-image-viewer-image"
                    src={attachment.url}
                    alt="Shared image"
                    onLoad={() => setImageLoading(false)}
                    onError={() => {
                      setImageLoading(false);
                      setImageFailed(true);
                    }}
                  />
                )}
                {imageLoading && !imageFailed && (
                  <div
                    className="chat-media-loading-overlay"
                    role="status"
                    aria-label="Loading media"
                  >
                    <MediaTransferIndicator />
                    <span>Loading media…</span>
                  </div>
                )}
              </section>
            </div>,
            document.body,
          )}
      </>
    );
  }

  if (attachment.kind === 'youtube' && attachment.youtubeId) {
    const title = 'YouTube video';
    return (
      <div className="youtube-card">
        <button
          type="button"
          className="youtube-thumb-btn"
          onClick={() =>
            startChatMedia({
              id: `youtube:${attachment.youtubeId}`,
              kind: 'video',
              title,
              url: attachment.url,
              provider: 'youtube',
              youtubeId: attachment.youtubeId,
            })
          }
          aria-label={`Play YouTube video: ${title}`}
        >
          <img
            src={
              attachment.previewUrl?.startsWith('https://')
                ? attachment.previewUrl
                : `https://i.ytimg.com/vi/${attachment.youtubeId}/hqdefault.jpg`
            }
            alt={`${title} thumbnail`}
            loading="lazy"
          />
          <span className="youtube-play-badge" aria-hidden="true">
            <span className="youtube-play-circle">
              <Play size={20} fill="currentColor" />
            </span>
          </span>
        </button>
      </div>
    );
  }

  if (fileMediaKind) {
    const title = fileMediaKind === 'audio' ? 'Audio' : 'Video';
    const Icon = fileMediaKind === 'audio' ? Volume2 : Video;

    return (
      <button
        type="button"
        className="chat-media-attachment"
        onClick={() =>
          startChatMedia({
            id: attachment.url,
            kind: fileMediaKind,
            title,
            url: attachment.url,
            provider: 'file',
            expiresAt: attachment.expiresAt,
          })
        }
        aria-label={`Play ${fileMediaKind}: ${title}`}
      >
        <span className="chat-media-attachment-icon">
          <Icon size={18} />
          <Play size={11} fill="currentColor" />
        </span>
      </button>
    );
  }

  return (
    <a
      className="link-preview-pill"
      href={attachment.url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <ExternalLink size={13} />
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {attachment.url}
      </span>
    </a>
  );
}

function GiphyStickerAttachment({
  attachment,
  inline,
  onStickerClick,
}: {
  attachment: MessageAttachment;
  inline: boolean;
  onStickerClick?: () => void;
}) {
  const previewUrl = attachment.previewUrl;
  const imageUrl =
    previewUrl && /\.gif(?:[?#]|$)/i.test(previewUrl)
      ? previewUrl
      : `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId ?? '')}/giphy.gif`;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [imageUrl]);

  function activateSticker() {
    onStickerClick?.();
  }

  return (
    <figure
      className={`giphy-sticker-message${inline ? ' inline-sticker-attachment' : ''}${onStickerClick ? ' sticker-reinsert-action' : ''}`}
      role={onStickerClick ? 'button' : undefined}
      tabIndex={onStickerClick ? 0 : undefined}
      aria-label={
        onStickerClick
          ? `Add ${attachment.title ?? 'sticker'} to message`
          : undefined
      }
      onClick={
        onStickerClick
          ? (event) => {
              event.stopPropagation();
              activateSticker();
            }
          : undefined
      }
      onKeyDown={
        onStickerClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                activateSticker();
              }
            }
          : undefined
      }
    >
      {!imageFailed ? (
        <img
          src={imageUrl}
          alt={attachment.title ?? 'Sticker'}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="giphy-sticker-message-status" role="status">
          Sticker unavailable
        </div>
      )}
    </figure>
  );
}

function getFileMediaKind(
  mimeType: string | undefined,
  url: string,
): ChatMediaKind | null {
  if (mimeType?.startsWith('audio/')) return 'audio';
  if (mimeType?.startsWith('video/')) return 'video';

  let pathname: string;
  try {
    pathname = new URL(url, 'https://yazhichat.invalid').pathname.toLowerCase();
  } catch {
    return null;
  }

  if (/\.(?:aac|aiff|flac|m4a|mp3|oga|ogg|opus|wav)$/.test(pathname)) {
    return 'audio';
  }
  if (/\.(?:avi|m4v|mkv|mov|mp4|mpeg|mpg|ogv|webm)$/.test(pathname)) {
    return 'video';
  }
  return null;
}
