import type { MediaMetadataItem, StaffApplicationSubmission } from './types.js';

export interface R2ObjectRecord {
  objectKey: string;
  sizeBytes: number;
}

export interface MediaPoolBreakdown {
  scannedAt: string;
  totalBytes: number;
  objectCount: number;
  untrackedBytes: number;
  untrackedObjectCount: number;
  byType: Array<{ category: string; bytes: number; objectCount: number }>;
  byUser: Array<{
    userId: string;
    username: string;
    bytes: number;
    objectCount: number;
  }>;
}

const categories = [
  'BGM / profile music',
  'Profile pictures',
  'Profile backgrounds',
  'Chat images',
  'Chat audio',
  'Chat video',
  'Chat media (other)',
  'Community feed images',
  'GIFs',
  'Stickers',
  'Staff application audio (private)',
  'Other images',
  'Other audio',
  'Other video',
  'Other / unclassified',
] as const;
type MediaPoolCategory = (typeof categories)[number];

function getContentKind(mimeType: string | undefined, objectKey: string) {
  const mime = mimeType?.toLowerCase();
  if (mime?.startsWith('image/')) return 'images';
  if (mime?.startsWith('audio/')) return 'audio';
  if (mime?.startsWith('video/')) return 'video';

  const extension = objectKey.split('.').at(-1)?.toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp'].includes(extension ?? '')) {
    return 'images';
  }
  if (extension === 'gif') return 'images';
  if (['mp3', 'm4a', 'aac', 'ogg', 'wav', 'flac'].includes(extension ?? '')) {
    return 'audio';
  }
  if (['mp4', 'mov', 'm4v', '3gp', 'avi', 'mkv'].includes(extension ?? '')) {
    return 'video';
  }
  return null;
}

function getCategory(
  objectKey: string,
  metadata: MediaMetadataItem | undefined,
  isStaffApplicationAudio: boolean,
): MediaPoolCategory {
  if (metadata?.mediaType === 'bgm' || objectKey.startsWith('profile-bgm/')) {
    return 'BGM / profile music';
  }
  if (
    metadata?.mediaType === 'avatar' ||
    objectKey.startsWith('profile-avatars/') ||
    objectKey.startsWith('avatars/')
  ) {
    return 'Profile pictures';
  }
  if (
    metadata?.mediaType === 'profile_background' ||
    objectKey.startsWith('profile-backgrounds/')
  ) {
    return 'Profile backgrounds';
  }
  if (metadata?.mediaType === 'gif') return 'GIFs';
  if (metadata?.mediaType === 'sticker') return 'Stickers';
  if (
    isStaffApplicationAudio ||
    objectKey.startsWith('private/staff-applications/')
  ) {
    return 'Staff application audio (private)';
  }
  if (metadata?.mediaType === 'community_feed') return 'Community feed images';

  const contentKind = getContentKind(metadata?.mimeType, objectKey);
  if (
    metadata?.mediaType === 'public_chat' ||
    objectKey.startsWith('public-chat/')
  ) {
    if (contentKind === 'images') return 'Chat images';
    if (contentKind === 'audio') return 'Chat audio';
    if (contentKind === 'video') return 'Chat video';
    return 'Chat media (other)';
  }
  if (contentKind === 'images') return 'Other images';
  if (contentKind === 'audio') return 'Other audio';
  if (contentKind === 'video') return 'Other video';
  return 'Other / unclassified';
}

export function buildMediaPoolBreakdown(
  objects: R2ObjectRecord[],
  mediaItems: MediaMetadataItem[],
  staffApplications: StaffApplicationSubmission[],
  scannedAt: string,
): MediaPoolBreakdown {
  const mediaByKey = new Map(
    mediaItems.map((item) => [item.objectKey, item] as const),
  );
  const staffAudioByKey = new Map<
    string,
    Pick<StaffApplicationSubmission, 'userId' | 'username'>
  >();
  for (const application of staffApplications) {
    if (!staffAudioByKey.has(application.audioKey)) {
      staffAudioByKey.set(application.audioKey, application);
    }
  }

  const typeTotals = new Map(
    categories.map((category) => [
      category,
      { category, bytes: 0, objectCount: 0 },
    ]),
  );
  const userTotals = new Map<
    string,
    { userId: string; username: string; bytes: number; objectCount: number }
  >();
  let totalBytes = 0;
  let untrackedBytes = 0;
  let untrackedObjectCount = 0;

  for (const object of objects) {
    totalBytes += object.sizeBytes;
    const metadata = mediaByKey.get(object.objectKey);
    const staffAudio = staffAudioByKey.get(object.objectKey);
    const category = getCategory(
      object.objectKey,
      metadata,
      Boolean(staffAudio),
    );
    const typeTotal = typeTotals.get(category);
    if (!typeTotal) {
      throw new Error(`Unknown media pool category: ${category}`);
    }
    typeTotal.bytes += object.sizeBytes;
    typeTotal.objectCount += 1;

    const owner = metadata
      ? { userId: metadata.ownerId, username: metadata.ownerUsername }
      : staffAudio;
    if (!owner) {
      untrackedBytes += object.sizeBytes;
      untrackedObjectCount += 1;
      continue;
    }

    const existingUser = userTotals.get(owner.userId);
    if (existingUser) {
      existingUser.bytes += object.sizeBytes;
      existingUser.objectCount += 1;
    } else {
      userTotals.set(owner.userId, {
        userId: owner.userId,
        username: owner.username,
        bytes: object.sizeBytes,
        objectCount: 1,
      });
    }
  }

  return {
    scannedAt,
    totalBytes,
    objectCount: objects.length,
    untrackedBytes,
    untrackedObjectCount,
    byType: [...typeTotals.values()],
    byUser: [...userTotals.values()].sort(
      (left, right) =>
        right.bytes - left.bytes || left.username.localeCompare(right.username),
    ),
  };
}
