import {
  createHmac,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.js';

const scryptAsync = promisify(scrypt);
import type {
  AgeRange,
  GenderIdentity,
  MessageAttachment,
  Role,
} from './types.js';

export interface SessionTokenPayload {
  sub: string;
  username: string;
  role: Role;
  isGuest: boolean;
  ageRange?: AgeRange;
  gender?: GenderIdentity;
  authVersion?: number;
  staffRoomAccessVersion?: number;
  deviceHash?: string;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

/**
 * Non-blocking password hashing on libuv's worker pool so concurrent registrations
 * or password updates never stall the Express/Socket.IO event loop.
 */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

/**
 * Non-blocking password verification on libuv's worker pool.
 */
export async function verifyPasswordAsync(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

export function signSessionToken(
  payload: Omit<SessionTokenPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 30,
): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString(
    'base64url',
  );
  const sig = createHmac('sha256', config.SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = createHmac('sha256', config.SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionTokenPayload;
    if (!decoded.sub || !decoded.username || !decoded.role) return null;
    if (
      decoded.deviceHash !== undefined &&
      (typeof decoded.deviceHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(decoded.deviceHash))
    ) {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
      return null;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const candidate = parsed.pathname.slice(1).split('/')[0] ?? '';
      return YOUTUBE_ID_REGEX.test(candidate) ? candidate : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v') ?? '';
        return YOUTUBE_ID_REGEX.test(v) ? v : null;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        (segments[0] === 'shorts' ||
          segments[0] === 'embed' ||
          segments[0] === 'live') &&
        segments[1] &&
        YOUTUBE_ID_REGEX.test(segments[1])
      ) {
        return segments[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    // Block localhost / private IP literals in external user links
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '0.0.0.0'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).protocol === 'https:' && isSafeHttpUrl(rawUrl);
  } catch {
    return false;
  }
}

export function isSafeGiphyMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      isSafeHttpUrl(rawUrl) &&
      (parsed.hostname === 'giphy.com' ||
        parsed.hostname.endsWith('.giphy.com'))
    );
  } catch {
    return false;
  }
}

const URL_EXTRACT_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

export function parseSafeAttachmentsFromText(
  text: string,
  options: { allowExternalMediaUrls: boolean; allowYouTubeEmbeds: boolean },
): MessageAttachment[] {
  const matches = text.match(URL_EXTRACT_REGEX) ?? [];
  const attachments: MessageAttachment[] = [];
  const seen = new Set<string>();

  for (const raw of matches.slice(0, 3)) {
    const cleaned = raw.replace(/[),.!?;:]+$/, '');
    if (seen.has(cleaned) || !isSafeHttpUrl(cleaned)) continue;
    seen.add(cleaned);

    const ytId = extractYouTubeId(cleaned);
    if (ytId && options.allowYouTubeEmbeds) {
      attachments.push({
        kind: 'youtube',
        url: `https://www.youtube.com/watch?v=${ytId}`,
        youtubeId: ytId,
        previewUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        title: 'YouTube Video',
      });
      continue;
    }

    if (options.allowExternalMediaUrls) {
      const lower = cleaned.split('?')[0]?.toLowerCase() ?? '';
      if (
        lower.endsWith('.gif') ||
        cleaned.includes('giphy.com/') ||
        cleaned.includes('tenor.com/')
      ) {
        attachments.push({
          kind: 'gif',
          url: cleaned,
          title: 'GIF',
        });
        continue;
      }
      if (
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')
      ) {
        attachments.push({
          kind: 'image',
          url: cleaned,
          title: 'Image',
        });
        continue;
      }
    }

    attachments.push({
      kind: 'link',
      url: cleaned,
    });
  }

  return attachments;
}

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();

  clear(): void {
    this.buckets.clear();
  }

  consume(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > cutoff);
    if (timestamps.length >= maxRequests) {
      this.buckets.set(key, timestamps);
      return false;
    }
    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return true;
  }

  remainingMs(key: string, windowMs: number): number {
    const timestamps = this.buckets.get(key);
    if (!timestamps || timestamps.length === 0) return 0;
    const oldest = timestamps[0];
    if (!oldest) return 0;
    return Math.max(0, oldest + windowMs - Date.now());
  }
}
