import { describe, expect, it } from 'vitest';
import { getNocturneStickerUrl } from './stickerDraft';

describe('Nocturne sticker theme assets', () => {
  const stickerUrl = `data:image/svg+xml;utf8,${encodeURIComponent(
    '<svg><text fill="#29243a">HYPE!</text></svg>',
  )}`;

  it('switches sticker label text to white in dark mode', () => {
    const darkUrl = getNocturneStickerUrl(stickerUrl, true);

    expect(decodeURIComponent(darkUrl.split(',')[1] ?? '')).toContain(
      'fill="#ffffff"',
    );
  });

  it('keeps the original sticker in light mode and leaves other URLs alone', () => {
    expect(getNocturneStickerUrl(stickerUrl, false)).toBe(stickerUrl);
    expect(getNocturneStickerUrl('/stickers/other.webp', true)).toBe(
      '/stickers/other.webp',
    );
  });
});
