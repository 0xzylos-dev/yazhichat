import type { MessageAttachment } from '../types';

const YOUTUBE_URL_PATTERN =
  /https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/[^\s]+/gi;

export function removeEmbeddedYouTubeUrls(
  text: string,
  attachments: MessageAttachment[],
): string {
  if (!attachments.some((attachment) => attachment.kind === 'youtube')) {
    return text;
  }

  return text
    .replace(YOUTUBE_URL_PATTERN, '')
    .replace(/[ \t]+(?=\n)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
