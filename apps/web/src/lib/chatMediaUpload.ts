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

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;

export function getChatMediaUploadError(file: File): string | null {
  const { type, size } = file;
  const category = getChatMediaUploadCategory(type);
  if (!category) {
    return 'Choose a JPEG, PNG, GIF, WebP, or AVIF photo; MP3, M4A, OGG, WAV, FLAC, AAC, or WebM audio; or MP4, MOV, or WebM video.';
  }
  if (size <= 0) return 'The selected file is empty.';

  const maxBytes =
    category === 'image'
      ? MAX_IMAGE_BYTES
      : category === 'audio'
        ? MAX_AUDIO_BYTES
        : MAX_VIDEO_BYTES;
  if (size > maxBytes) {
    const maxMegabytes = maxBytes / 1024 / 1024;
    return `${category === 'image' ? 'Photos' : category === 'audio' ? 'Audio' : 'Video'} must be ${maxMegabytes} MB or smaller.`;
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
