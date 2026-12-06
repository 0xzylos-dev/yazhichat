export interface UploadedChatMedia {
  id: string;
  url: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
}

export type ChatMediaUploadCategory = 'image' | 'audio' | 'video';

const IMAGE_TYPES = new Set([
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const AUDIO_TYPES = new Set([
  'audio/aac',
  'audio/flac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/x-flac',
  'audio/x-m4a',
  'audio/x-wav',
  'audio/wave',
  'audio/mp3',
]);

const VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
]);

const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
const MAX_AUDIO_BYTES = 3.5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 5 * 1024 * 1024;

export function getChatMediaUploadError(
  file: File,
  maxImageBytes = MAX_IMAGE_BYTES,
): string | null {
  const { type, size } = file;
  const category = getChatMediaUploadCategory(type);
  if (!category) {
    return 'Choose a JPEG, PNG, GIF, WebP, or AVIF photo; MP3, M4A, OGG, WAV, FLAC, AAC, or WebM audio; or MP4, MOV, or WebM video.';
  }
  if (size <= 0) return 'The selected file is empty.';

  const maxBytes = {
    image: maxImageBytes,
    audio: MAX_AUDIO_BYTES,
    video: MAX_VIDEO_BYTES,
  }[category];
  if (size > maxBytes) {
    const label =
      category === 'image'
        ? 'Photos'
        : category === 'audio'
          ? 'Audio'
          : 'Video';
    const maxMegabytes =
      category === 'image'
        ? String(maxImageBytes / 1024 / 1024)
        : category === 'audio'
          ? '3.5'
          : '5';
    return `${label} must be ${maxMegabytes} MB or smaller.`;
  }
  return null;
}

export function getChatMediaUploadCategory(
  mimeType: string,
): ChatMediaUploadCategory | null {
  const normalizedType = mimeType.toLowerCase().split(';', 1)[0]?.trim() ?? '';
  if (IMAGE_TYPES.has(normalizedType)) return 'image';
  if (AUDIO_TYPES.has(normalizedType)) return 'audio';
  if (VIDEO_TYPES.has(normalizedType)) return 'video';
  return null;
}
