import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';

export const UNDERAGE_BLOCK_REASON =
  'Access is unavailable because you indicated that you are under 18. A room for under-18 users is under development; check back later.';

const DEVICE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEVICE_COOKIE_NAME = 'yazhichat_device';
const DEVICE_SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEVICE_HASH_PATTERN = /^[a-f0-9]{64}$/;

export function createSignedDeviceCookie(secret: string): {
  deviceId: string;
  cookieValue: string;
} {
  const deviceId = randomUUID();
  const signature = createHmac('sha256', secret)
    .update(`yazhichat-device:${deviceId}`)
    .digest('base64url');

  return { deviceId, cookieValue: `${deviceId}.${signature}` };
}

export function readSignedDeviceCookie(
  cookieHeader: string | undefined,
  secret: string,
): string | null {
  const cookiePrefix = `${DEVICE_COOKIE_NAME}=`;
  const cookieValue = cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookiePrefix))
    ?.slice(cookiePrefix.length);
  if (!cookieValue) return null;

  const separator = cookieValue.indexOf('.');
  if (separator < 0) return null;
  const deviceId = cookieValue.slice(0, separator);
  const signature = cookieValue.slice(separator + 1);
  if (
    !DEVICE_ID_PATTERN.test(deviceId) ||
    !DEVICE_SIGNATURE_PATTERN.test(signature)
  ) {
    return null;
  }

  const expected = createHmac('sha256', secret)
    .update(`yazhichat-device:${deviceId}`)
    .digest();
  const supplied = Buffer.from(signature, 'base64url');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return null;
  }

  return deviceId;
}

export function hashDeviceIdentifier(
  deviceId: string | undefined,
): string | null {
  if (!deviceId || !DEVICE_ID_PATTERN.test(deviceId)) return null;
  return createHash('sha256').update(deviceId).digest('hex');
}

export function resolveDeviceHash(
  cookieHeader: string | undefined,
  secret: string,
  sessionDeviceHash?: string,
): string | null {
  if (sessionDeviceHash && DEVICE_HASH_PATTERN.test(sessionDeviceHash)) {
    return sessionDeviceHash;
  }
  const deviceId = readSignedDeviceCookie(cookieHeader, secret);
  return hashDeviceIdentifier(deviceId ?? undefined);
}
