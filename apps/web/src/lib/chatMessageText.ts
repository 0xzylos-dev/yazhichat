import type { MessageAttachment } from '../types';

const URL_PATTERN = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
const TRAILING_URL_PUNCTUATION = /[),.!?;:]+$/;

function normalizeUrl(value: string): string {
  const withoutTrailingPunctuation = value.replace(
    TRAILING_URL_PUNCTUATION,
    '',
  );
  try {
    return new URL(withoutTrailingPunctuation).href.toLowerCase();
  } catch {
    return withoutTrailingPunctuation.toLowerCase();
  }
}

function isYouTubeUrl(value: string): boolean {
  try {
    const hostname = new URL(
      value.replace(TRAILING_URL_PUNCTUATION, ''),
    ).hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '');
    return hostname === 'youtube.com' || hostname === 'youtu.be';
  } catch {
    return false;
  }
}

function getAttachmentUrls(attachments: MessageAttachment[]): Set<string> {
  const urls = new Set<string>();
  for (const attachment of attachments) {
    if (!['gif', 'sticker'].includes(attachment.kind)) continue;
    for (const value of [attachment.url, attachment.previewUrl]) {
      if (value) urls.add(normalizeUrl(value));
    }
    if (attachment.provider === 'giphy' && attachment.providerId) {
      const mediaUrl = `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId)}/giphy.gif`;
      urls.add(normalizeUrl(mediaUrl));
    }
  }
  return urls;
}

export function removeEmbeddedMediaUrls(
  text: string,
  attachments: MessageAttachment[],
): string {
  const hasYouTubeAttachment = attachments.some(
    (attachment) => attachment.kind === 'youtube',
  );
  const attachmentUrls = getAttachmentUrls(attachments);
  if (!hasYouTubeAttachment && attachmentUrls.size === 0) {
    return text;
  }

  return text
    .replace(URL_PATTERN, (rawUrl) => {
      const url = rawUrl.replace(TRAILING_URL_PUNCTUATION, '');
      const isEmbeddedYouTube = hasYouTubeAttachment && isYouTubeUrl(url);
      const isEmbeddedStickerOrGif = attachmentUrls.has(normalizeUrl(url));
      return isEmbeddedYouTube || isEmbeddedStickerOrGif
        ? rawUrl.slice(url.length)
        : rawUrl;
    })
    .replace(/[ \t]+(?=\n)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
