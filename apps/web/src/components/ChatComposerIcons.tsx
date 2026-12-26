import { Sticker } from 'lucide-react';
import giphyIcon from '../assets/giphy-icon.png';

export function EmojiComposerIcon() {
  return (
    <span className="composer-emoji-mark" aria-hidden="true">
      😊
    </span>
  );
}

export function StickerComposerIcon() {
  return <Sticker size={18} aria-hidden="true" />;
}

export function GiphyComposerIcon() {
  return (
    <img
      className="composer-giphy-mark"
      src={giphyIcon}
      alt=""
      aria-hidden="true"
    />
  );
}

export function YouTubeComposerIcon() {
  return (
    <svg
      className="composer-youtube-mark"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect x="2.5" y="5" width="19" height="14" rx="4" fill="#ff0033" />
      <path d="M10 9v6l5-3z" fill="#fff" />
    </svg>
  );
}
