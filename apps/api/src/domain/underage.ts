import { createHash } from 'node:crypto';

export const UNDERAGE_BLOCK_REASON =
  'Access is unavailable because you indicated that you are under 18. A room for under-18 users is under development; check back later.';

const DEVICE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function hashDeviceIdentifier(
  deviceId: string | undefined,
): string | null {
  if (!deviceId || !DEVICE_ID_PATTERN.test(deviceId)) return null;
  return createHash('sha256').update(deviceId).digest('hex');
}
