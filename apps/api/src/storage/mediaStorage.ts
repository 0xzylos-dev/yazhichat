import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { parseBuffer } from 'music-metadata';
import { config, isR2Configured } from '../config.js';

// The audio ceiling bounds the proxy request; duration is the product limit.
export const MAX_PUBLIC_AUDIO_BYTES = 128 * 1024 * 1024;
export const MAX_PUBLIC_CHAT_MEDIA_BYTES = MAX_PUBLIC_AUDIO_BYTES;
export const MAX_PUBLIC_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_COMMUNITY_FEED_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_PUBLIC_VIDEO_BYTES = 7.5 * 1024 * 1024;
export const MAX_CHAT_AUDIO_SECONDS = 120;

export async function getChatAudioDuration(
  buffer: Buffer,
  mimeType: string,
): Promise<number | null> {
  try {
    const metadata = await parseBuffer(
      buffer,
      { mimeType },
      { duration: true, skipCovers: true },
    );
    const duration = metadata.format.duration;
    return typeof duration === 'number' &&
      Number.isFinite(duration) &&
      duration > 0
      ? duration
      : null;
  } catch {
    return null;
  }
}
export const MAX_PROFILE_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_PROFILE_BACKGROUND_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_PROFILE_BACKGROUND_VIDEO_BYTES = 3 * 1024 * 1024;
export const MAX_PROFILE_BGM_BYTES = 3 * 1024 * 1024;

const imageExtensions = {
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
} as const;

export type PublicImageMimeType = keyof typeof imageExtensions;

const publicChatMediaExtensions = {
  ...imageExtensions,
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
} as const;

export type PublicChatMediaMimeType = keyof typeof publicChatMediaExtensions;

export function isPublicChatMediaMimeType(
  value: string,
): value is PublicChatMediaMimeType {
  return Object.prototype.hasOwnProperty.call(publicChatMediaExtensions, value);
}

export function isPublicImageMimeType(
  value: string,
): value is PublicImageMimeType {
  return Object.prototype.hasOwnProperty.call(imageExtensions, value);
}

const localImageDirectory = join(process.cwd(), 'uploads', 'public-chat');
const localProfileBackgroundDirectory = join(
  process.cwd(),
  'uploads',
  'profile-backgrounds',
);
const localProfileAvatarDirectory = join(
  process.cwd(),
  'uploads',
  'profile-avatars',
);
const profileBgmExtensions = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/webm': 'webm',
} as const;
export type ProfileBgmMimeType = keyof typeof profileBgmExtensions;
const localProfileBgmDirectory = join(process.cwd(), 'uploads', 'profile-bgm');
const localStaffApplicationDirectory = join(
  process.cwd(),
  'uploads',
  'private',
  'staff-applications',
);
const privateAudioHeader = Buffer.from('YSA1');

function getPrivateAudioEncryptionKey(): Buffer {
  return createHash('sha256')
    .update(config.SESSION_SECRET)
    .update('\0staff-application-audio')
    .digest();
}

function encryptPrivateStaffApplicationAudio(buffer: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    'aes-256-gcm',
    getPrivateAudioEncryptionKey(),
    iv,
  );
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([
    privateAudioHeader,
    iv,
    cipher.getAuthTag(),
    encrypted,
  ]);
}

function decryptPrivateStaffApplicationAudio(buffer: Buffer): Buffer {
  if (
    buffer.length < privateAudioHeader.length + 12 + 16 ||
    !buffer.subarray(0, privateAudioHeader.length).equals(privateAudioHeader)
  ) {
    throw new Error(
      'Stored staff application audio is not valid encrypted data',
    );
  }
  const ivStart = privateAudioHeader.length;
  const tagStart = ivStart + 12;
  const encryptedStart = tagStart + 16;
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getPrivateAudioEncryptionKey(),
    buffer.subarray(ivStart, tagStart),
  );
  decipher.setAuthTag(buffer.subarray(tagStart, encryptedStart));
  return Buffer.concat([
    decipher.update(buffer.subarray(encryptedStart)),
    decipher.final(),
  ]);
}

export function normalizeProfileBgmMimeType(value: string): string {
  const normalized = value.toLowerCase().split(';', 1)[0]?.trim() ?? '';
  if (normalized === 'audio/mp3') return 'audio/mpeg';
  if (normalized === 'audio/x-wav' || normalized === 'audio/wave') {
    return 'audio/wav';
  }
  if (normalized === 'audio/x-m4a') return 'audio/mp4';
  return normalized;
}

export function isProfileBgmMimeType(
  value: string,
): value is ProfileBgmMimeType {
  return Object.prototype.hasOwnProperty.call(profileBgmExtensions, value);
}

export function detectProfileBgmMimeType(
  buffer: Buffer,
): ProfileBgmMimeType | null {
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(Buffer.from('RIFF')) &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'audio/wav';
  }
  if (
    buffer.length >= 4 &&
    buffer.subarray(0, 4).toString('ascii') === 'OggS'
  ) {
    return 'audio/ogg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  ) {
    return 'audio/mp4';
  }
  if (
    buffer.length >= 4 &&
    buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  ) {
    return 'audio/webm';
  }
  if (
    (buffer.length >= 3 && buffer.subarray(0, 3).toString('ascii') === 'ID3') ||
    (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0)
  ) {
    return 'audio/mpeg';
  }
  return null;
}

export async function storeProfileBgm(
  buffer: Buffer,
  mimeType: ProfileBgmMimeType,
): Promise<{ id: string; objectKey: string; url: string }> {
  const id = randomUUID();
  const objectKey = `profile-bgm/${id}.${profileBgmExtensions[mimeType]}`;

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return {
      id,
      objectKey,
      url: `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`,
    };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Profile music uploads require Cloudflare R2 configuration in production',
    );
  }

  await mkdir(localProfileBgmDirectory, { recursive: true });
  await writeFile(
    join(localProfileBgmDirectory, `${id}.${profileBgmExtensions[mimeType]}`),
    buffer,
    { flag: 'wx' },
  );
  return { id, objectKey, url: `/api/users/bgm/${id}` };
}

export async function readLocalProfileBgm(
  id: string,
  mimeType: ProfileBgmMimeType,
): Promise<Buffer> {
  return readFile(
    join(localProfileBgmDirectory, `${id}.${profileBgmExtensions[mimeType]}`),
  );
}

export async function storePrivateStaffApplicationAudio(
  buffer: Buffer,
  mimeType: ProfileBgmMimeType,
): Promise<{ id: string; objectKey: string }> {
  const id = randomUUID();
  const objectKey = `private/staff-applications/${id}.${profileBgmExtensions[mimeType]}`;
  const encryptedBuffer = encryptPrivateStaffApplicationAudio(buffer);

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: encryptedBuffer,
        ContentType: 'application/octet-stream',
      }),
    );
    return { id, objectKey };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Staff application audio requires private Cloudflare R2 storage in production',
    );
  }

  await mkdir(localStaffApplicationDirectory, { recursive: true });
  await writeFile(
    join(
      localStaffApplicationDirectory,
      `${id}.${profileBgmExtensions[mimeType]}`,
    ),
    encryptedBuffer,
    { flag: 'wx' },
  );
  return { id, objectKey };
}

export async function readPrivateStaffApplicationAudio(
  id: string,
  objectKey: string,
  mimeType: ProfileBgmMimeType,
): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('Invalid staff application audio id');
  }

  if (r2Client && config.R2_BUCKET_NAME) {
    const result = await r2Client.send(
      new GetObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    if (!result.Body) throw new Error('Staff application audio is unavailable');
    return decryptPrivateStaffApplicationAudio(
      Buffer.from(await result.Body.transformToByteArray()),
    );
  }

  return decryptPrivateStaffApplicationAudio(
    await readFile(
      join(
        localStaffApplicationDirectory,
        `${id}.${profileBgmExtensions[mimeType]}`,
      ),
    ),
  );
}

export async function deletePrivateStaffApplicationAudio(
  id: string,
  objectKey: string,
  mimeType: ProfileBgmMimeType,
): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error('Invalid staff application audio id');
  }

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }

  await unlink(
    join(
      localStaffApplicationDirectory,
      `${id}.${profileBgmExtensions[mimeType]}`,
    ),
  );
}

export async function deleteStoredProfileBgm(
  id: string,
  objectKey: string,
  mimeType: ProfileBgmMimeType,
): Promise<void> {
  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }
  await unlink(
    join(localProfileBgmDirectory, `${id}.${profileBgmExtensions[mimeType]}`),
  );
}

const profileBackgroundExtensions = {
  ...imageExtensions,
  'video/mp4': 'mp4',
  'video/webm': 'webm',
} as const;

export type ProfileBackgroundMimeType =
  keyof typeof profileBackgroundExtensions;

export function isProfileBackgroundMimeType(
  value: string,
): value is ProfileBackgroundMimeType {
  return Object.prototype.hasOwnProperty.call(
    profileBackgroundExtensions,
    value,
  );
}

function createR2Client(): S3Client | null {
  if (
    !isR2Configured ||
    !config.R2_ACCOUNT_ID ||
    !config.R2_ACCESS_KEY_ID ||
    !config.R2_SECRET_ACCESS_KEY
  ) {
    return null;
  }

  return new S3Client({
    region: 'auto',
    endpoint: `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.R2_ACCESS_KEY_ID,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY,
    },
  });
}

const r2Client = createR2Client();

export interface R2StoredObject {
  objectKey: string;
  sizeBytes: number;
}

export async function listR2BucketObjects(): Promise<R2StoredObject[]> {
  if (!r2Client || !config.R2_BUCKET_NAME) {
    throw new Error('Cloudflare R2 storage is not configured.');
  }

  const objects: R2StoredObject[] = [];
  let continuationToken: string | undefined;

  do {
    const response = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: config.R2_BUCKET_NAME,
        ContinuationToken: continuationToken,
      }),
    );

    for (const object of response.Contents ?? []) {
      if (
        !object.Key ||
        typeof object.Size !== 'number' ||
        !Number.isSafeInteger(object.Size) ||
        object.Size < 0
      ) {
        throw new Error(
          'Cloudflare R2 returned an object without a key or size.',
        );
      }
      objects.push({ objectKey: object.Key, sizeBytes: object.Size });
    }

    if (response.IsTruncated && !response.NextContinuationToken) {
      throw new Error(
        'Cloudflare R2 returned an incomplete listing without a continuation token.',
      );
    }
    continuationToken = response.IsTruncated
      ? response.NextContinuationToken
      : undefined;
  } while (continuationToken);

  return objects;
}

export function detectPublicImageMimeType(
  buffer: Buffer,
): PublicImageMimeType | null {
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(Buffer.from('RIFF')) &&
    buffer.subarray(8, 12).equals(Buffer.from('WEBP'))
  ) {
    return 'image/webp';
  }

  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).equals(Buffer.from('ftyp')) &&
    (buffer.subarray(8, 12).toString('ascii') === 'avif' ||
      buffer.subarray(8, 12).toString('ascii') === 'avis')
  ) {
    return 'image/avif';
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 6).toString('ascii').startsWith('GIF8')
  ) {
    return 'image/gif';
  }

  if (
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }

  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  return null;
}

export function normalizePublicChatMediaMimeType(value: string): string {
  const normalized = value.toLowerCase().split(';', 1)[0]?.trim() ?? '';
  if (normalized === 'audio/mp3') return 'audio/mpeg';
  if (normalized === 'audio/x-wav' || normalized === 'audio/wave') {
    return 'audio/wav';
  }
  if (normalized === 'audio/x-m4a') return 'audio/mp4';
  if (normalized === 'audio/x-flac') return 'audio/flac';
  if (normalized === 'video/x-m4v') return 'video/mp4';
  return normalized;
}

export function detectPublicChatMediaMimeType(
  buffer: Buffer,
  declaredMimeType: string,
): PublicChatMediaMimeType | null {
  const declared = normalizePublicChatMediaMimeType(declaredMimeType);
  if (!isPublicChatMediaMimeType(declared)) return null;

  const imageMimeType = detectPublicImageMimeType(buffer);
  if (imageMimeType) return declared === imageMimeType ? imageMimeType : null;

  if (declared.startsWith('audio/')) {
    let detectedAudio: string | null = detectProfileBgmMimeType(buffer);
    if (
      !detectedAudio &&
      buffer.length >= 4 &&
      buffer.subarray(0, 4).toString('ascii') === 'fLaC'
    ) {
      detectedAudio = 'audio/flac';
    }
    if (
      !detectedAudio &&
      buffer.length >= 2 &&
      buffer[0] === 0xff &&
      (buffer[1]! & 0xf6) === 0xf0
    ) {
      detectedAudio = 'audio/aac';
    }
    return detectedAudio === declared ? declared : null;
  }

  if (
    declared === 'video/webm' &&
    buffer.length >= 4 &&
    buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  ) {
    return declared;
  }

  if (
    (declared === 'video/mp4' || declared === 'video/quicktime') &&
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  ) {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (declared === 'video/quicktime' && brand === 'qt  ') return declared;
    if (
      declared === 'video/mp4' &&
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V '].includes(brand)
    ) {
      return declared;
    }
  }

  return null;
}

export async function storeProfileAvatar(
  buffer: Buffer,
  mimeType: PublicImageMimeType,
): Promise<{ id: string; objectKey: string; url: string }> {
  const id = randomUUID();
  const objectKey = `profile-avatars/${id}.${imageExtensions[mimeType]}`;

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return {
      id,
      objectKey,
      url: `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`,
    };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Profile avatar uploads require Cloudflare R2 configuration in production',
    );
  }

  await mkdir(localProfileAvatarDirectory, { recursive: true });
  await writeFile(
    join(localProfileAvatarDirectory, `${id}.${imageExtensions[mimeType]}`),
    buffer,
    { flag: 'wx' },
  );
  return { id, objectKey, url: `/api/users/avatar/${id}` };
}

export async function readLocalProfileAvatar(
  id: string,
  mimeType: PublicImageMimeType,
): Promise<Buffer> {
  return readFile(
    join(localProfileAvatarDirectory, `${id}.${imageExtensions[mimeType]}`),
  );
}

export async function deleteStoredProfileAvatar(
  id: string,
  objectKey: string,
  mimeType: PublicImageMimeType,
): Promise<void> {
  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }
  await unlink(
    join(localProfileAvatarDirectory, `${id}.${imageExtensions[mimeType]}`),
  );
}

export function detectProfileBackgroundMimeType(
  buffer: Buffer,
): ProfileBackgroundMimeType | null {
  const imageMimeType = detectPublicImageMimeType(buffer);
  if (imageMimeType) return imageMimeType;
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString('ascii') === 'ftyp' &&
    ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V '].includes(
      buffer.subarray(8, 12).toString('ascii'),
    )
  ) {
    return 'video/mp4';
  }
  if (
    buffer.length >= 4 &&
    buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  ) {
    return 'video/webm';
  }
  return null;
}

export async function storeProfileBackground(
  buffer: Buffer,
  mimeType: ProfileBackgroundMimeType,
): Promise<{ id: string; objectKey: string; url: string }> {
  const id = randomUUID();
  const objectKey = `profile-backgrounds/${id}.${profileBackgroundExtensions[mimeType]}`;

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return {
      id,
      objectKey,
      url: `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`,
    };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Profile background uploads require Cloudflare R2 configuration in production',
    );
  }

  await mkdir(localProfileBackgroundDirectory, { recursive: true });
  await writeFile(
    join(
      localProfileBackgroundDirectory,
      `${id}.${profileBackgroundExtensions[mimeType]}`,
    ),
    buffer,
    { flag: 'wx' },
  );
  return { id, objectKey, url: `/api/users/background/${id}` };
}

export async function readLocalProfileBackground(
  id: string,
  mimeType: ProfileBackgroundMimeType,
): Promise<Buffer> {
  return readFile(
    join(
      localProfileBackgroundDirectory,
      `${id}.${profileBackgroundExtensions[mimeType]}`,
    ),
  );
}

export async function deleteStoredProfileBackground(
  id: string,
  objectKey: string,
  mimeType: ProfileBackgroundMimeType,
): Promise<void> {
  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }
  await unlink(
    join(
      localProfileBackgroundDirectory,
      `${id}.${profileBackgroundExtensions[mimeType]}`,
    ),
  );
}

export async function storePublicImage(
  buffer: Buffer,
  mimeType: PublicImageMimeType,
): Promise<{ id: string; objectKey: string; url: string }> {
  const id = randomUUID();
  const objectKey = `public-chat/${id}.${imageExtensions[mimeType]}`;

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return {
      id,
      objectKey,
      url: `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`,
    };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Public media uploads require Cloudflare R2 configuration in production',
    );
  }

  await mkdir(localImageDirectory, { recursive: true });
  await writeFile(
    join(localImageDirectory, `${id}.${imageExtensions[mimeType]}`),
    buffer,
    {
      flag: 'wx',
    },
  );

  return {
    id,
    objectKey,
    url: `/api/chat/media/${id}`,
  };
}

export async function storePublicChatMedia(
  buffer: Buffer,
  mimeType: PublicChatMediaMimeType,
): Promise<{ id: string; objectKey: string; url: string }> {
  const id = randomUUID();
  const objectKey = `public-chat/${id}.${publicChatMediaExtensions[mimeType]}`;

  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
        Body: buffer,
        ContentType: mimeType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    return {
      id,
      objectKey,
      url: `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`,
    };
  }

  if (config.NODE_ENV === 'production') {
    throw new Error(
      'Public media uploads require Cloudflare R2 configuration in production',
    );
  }

  await mkdir(localImageDirectory, { recursive: true });
  await writeFile(
    join(localImageDirectory, `${id}.${publicChatMediaExtensions[mimeType]}`),
    buffer,
    { flag: 'wx' },
  );
  return {
    id,
    objectKey,
    url: `/api/chat/media/${id}`,
  };
}

export async function readLocalPublicChatMedia(
  id: string,
  mimeType: PublicChatMediaMimeType,
): Promise<Buffer> {
  return readFile(
    join(localImageDirectory, `${id}.${publicChatMediaExtensions[mimeType]}`),
  );
}

export async function deleteStoredPublicChatMedia(
  id: string,
  objectKey: string,
  mimeType: PublicChatMediaMimeType,
): Promise<void> {
  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }
  await unlink(
    join(localImageDirectory, `${id}.${publicChatMediaExtensions[mimeType]}`),
  );
}

export async function readLocalPublicImage(
  id: string,
  mimeType: PublicImageMimeType,
): Promise<Buffer> {
  return readFile(
    join(localImageDirectory, `${id}.${imageExtensions[mimeType]}`),
  );
}

export async function deleteStoredPublicImage(
  id: string,
  objectKey: string,
  mimeType: PublicImageMimeType,
): Promise<void> {
  if (r2Client && config.R2_BUCKET_NAME) {
    await r2Client.send(
      new DeleteObjectCommand({
        Bucket: config.R2_BUCKET_NAME,
        Key: objectKey,
      }),
    );
    return;
  }

  await unlink(join(localImageDirectory, `${id}.${imageExtensions[mimeType]}`));
}

export type PresignedUploadScope =
  'public_chat' | 'community_feed' | 'avatar' | 'profile_background' | 'bgm';

export interface PresignedUploadTokenPayload {
  id: string;
  ownerId: string;
  scope: PresignedUploadScope;
  objectKey: string;
  publicUrl: string;
  mimeType: string;
  sizeBytes: number;
  exp: number;
}

const PRESIGN_TTL_SECONDS = 300;
const COMMIT_TOKEN_TTL_MS = 10 * 60 * 1000;

function resolveObjectKeyForScope(
  scope: PresignedUploadScope,
  id: string,
  mimeType: string,
): string | null {
  switch (scope) {
    case 'public_chat':
    case 'community_feed': {
      if (!isPublicChatMediaMimeType(mimeType)) return null;
      return `public-chat/${id}.${publicChatMediaExtensions[mimeType]}`;
    }
    case 'avatar': {
      if (!isPublicImageMimeType(mimeType)) return null;
      return `profile-avatars/${id}.${imageExtensions[mimeType]}`;
    }
    case 'profile_background': {
      if (!isProfileBackgroundMimeType(mimeType)) return null;
      return `profile-backgrounds/${id}.${profileBackgroundExtensions[mimeType]}`;
    }
    case 'bgm': {
      if (!isProfileBgmMimeType(mimeType)) return null;
      return `profile-bgm/${id}.${profileBgmExtensions[mimeType]}`;
    }
  }
}

export function signUploadCommitToken(
  payload: Omit<PresignedUploadTokenPayload, 'exp'>,
): string {
  const fullPayload: PresignedUploadTokenPayload = {
    ...payload,
    exp: Date.now() + COMMIT_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', config.SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyUploadCommitToken(
  token: string,
): PresignedUploadTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = createHmac('sha256', config.SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as PresignedUploadTokenPayload;
    if (
      !parsed ||
      typeof parsed.id !== 'string' ||
      typeof parsed.ownerId !== 'string' ||
      typeof parsed.objectKey !== 'string' ||
      typeof parsed.publicUrl !== 'string' ||
      typeof parsed.mimeType !== 'string' ||
      typeof parsed.sizeBytes !== 'number' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function createPresignedR2Upload(options: {
  ownerId: string;
  scope: PresignedUploadScope;
  mimeType: string;
  sizeBytes: number;
}): Promise<{
  id: string;
  objectKey: string;
  uploadUrl: string;
  publicUrl: string;
  commitToken: string;
} | null> {
  if (!r2Client || !config.R2_BUCKET_NAME) {
    return null;
  }
  const id = randomUUID();
  const objectKey = resolveObjectKeyForScope(
    options.scope,
    id,
    options.mimeType,
  );
  if (!objectKey) return null;

  const command = new PutObjectCommand({
    Bucket: config.R2_BUCKET_NAME,
    Key: objectKey,
    ContentType: options.mimeType,
    ContentLength: options.sizeBytes,
    CacheControl: 'public, max-age=31536000, immutable',
  });
  const uploadUrl = await getSignedUrl(
    r2Client as unknown as Parameters<typeof getSignedUrl>[0],
    command as unknown as Parameters<typeof getSignedUrl>[1],
    {
      expiresIn: PRESIGN_TTL_SECONDS,
    },
  );
  const publicUrl = `${config.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${objectKey}`;
  const commitToken = signUploadCommitToken({
    id,
    ownerId: options.ownerId,
    scope: options.scope,
    objectKey,
    publicUrl,
    mimeType: options.mimeType,
    sizeBytes: options.sizeBytes,
  });
  return {
    id,
    objectKey,
    uploadUrl,
    publicUrl,
    commitToken,
  };
}
