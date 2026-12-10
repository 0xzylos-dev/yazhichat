import { apiRequest, apiUpload, putFileToPresignedR2 } from './api';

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

type PresignResponse =
  | { mode: 'proxy' }
  | {
      mode: 'r2';
      id: string;
      objectKey: string;
      uploadUrl: string;
      publicUrl: string;
      commitToken: string;
    };

export async function uploadChatMediaWithPresign(
  file: File,
  token: string,
  purpose: 'public-chat' | 'community-feed' = 'public-chat',
): Promise<{ attachment: UploadedChatMedia }> {
  const fallbackPath =
    purpose === 'community-feed'
      ? '/api/chat/media?purpose=community-feed'
      : '/api/chat/media';
  const presign = await apiRequest<PresignResponse>('/api/chat/media/presign', {
    method: 'POST',
    token,
    body: {
      mimeType: file.type,
      sizeBytes: file.size,
      purpose,
    },
  });
  if (presign.mode === 'r2') {
    try {
      await putFileToPresignedR2(presign.uploadUrl, file);
    } catch {
      // Mobile browsers can block the cross-origin R2 PUT when bucket CORS is
      // missing or cached incorrectly. Retry through the API proxy so the
      // attachment remains sendable without requiring a client-side R2 CORS
      // preflight to succeed.
      return apiUpload<{ attachment: UploadedChatMedia }>(
        fallbackPath,
        file,
        token,
      );
    }
    return apiRequest<{ attachment: UploadedChatMedia }>(
      '/api/chat/media/commit',
      {
        method: 'POST',
        token,
        body: {
          commitToken: presign.commitToken,
          title: file.name || undefined,
        },
      },
    );
  }
  return apiUpload<{ attachment: UploadedChatMedia }>(
    fallbackPath,
    file,
    token,
  );
}

export async function uploadUserMediaWithPresign<T>(options: {
  mediaType: 'avatar' | 'profile_background' | 'bgm';
  file: File;
  token: string;
  fallbackPath: string;
  fallbackHeaders?: Record<string, string>;
  commitBody?: Record<string, unknown>;
}): Promise<T> {
  const presign = await apiRequest<PresignResponse>(
    '/api/users/me/media/presign',
    {
      method: 'POST',
      token: options.token,
      body: {
        mediaType: options.mediaType,
        mimeType: options.file.type,
        sizeBytes: options.file.size,
      },
    },
  );
  if (presign.mode === 'r2') {
    await putFileToPresignedR2(presign.uploadUrl, options.file);
    return apiRequest<T>('/api/users/me/media/commit', {
      method: 'POST',
      token: options.token,
      body: {
        commitToken: presign.commitToken,
        ...options.commitBody,
      },
    });
  }
  return apiUpload<T>(
    options.fallbackPath,
    options.file,
    options.token,
    options.fallbackHeaders,
  );
}
