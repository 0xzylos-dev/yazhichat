import type { IncomingHttpHeaders } from 'node:http';
import { isIP } from 'node:net';
import type { ClientIpAccessRecord, UserRecord } from './types.js';

function canonicalizeIpv6(value: string): string {
  let address = value.toLowerCase();
  if (address.includes('.')) {
    const lastColon = address.lastIndexOf(':');
    const octets = address
      .slice(lastColon + 1)
      .split('.')
      .map(Number);
    if (octets.length === 4) {
      const [first = 0, second = 0, third = 0, fourth = 0] = octets;
      address = `${address.slice(lastColon)}${((first << 8) | second).toString(16)}:${((third << 8) | fourth).toString(16)}`;
    }
  }

  const [leftPart, rightPart = ''] = address.split('::');
  const left = leftPart ? leftPart.split(':').filter(Boolean) : [];
  const right = rightPart ? rightPart.split(':').filter(Boolean) : [];
  const words = address.includes('::')
    ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
    : address.split(':');
  if (words.length !== 8) return value.toLowerCase();

  const normalizedWords = words.map((word) => Number.parseInt(word, 16));
  if (
    normalizedWords.slice(0, 5).every((word) => word === 0) &&
    normalizedWords[5] === 0xffff
  ) {
    const high = normalizedWords[6] ?? 0;
    const low = normalizedWords[7] ?? 0;
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }

  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < normalizedWords.length;) {
    if (normalizedWords[index] !== 0) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < normalizedWords.length && normalizedWords[end] === 0) end += 1;
    if (end - index > bestLength) {
      bestStart = index;
      bestLength = end - index;
    }
    index = end;
  }
  const hexWords = normalizedWords.map((word) => word.toString(16));
  if (bestStart < 0) return hexWords.join(':');
  const before = hexWords.slice(0, bestStart).join(':');
  const after = hexWords.slice(bestStart + bestLength).join(':');
  return `${before}::${after}`;
}

export function normalizeClientIp(
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  const cleanedIp = value
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/^::ffff:/i, '');
  const ip =
    isIP(cleanedIp) === 6
      ? canonicalizeIpv6(cleanedIp)
      : cleanedIp.toLowerCase();
  return ip && ip.length <= 64 && !ip.includes(',') ? ip : undefined;
}

export function recordClientIpAccess(
  user: UserRecord,
  ip: string | undefined,
  location: string | undefined,
  at = new Date().toISOString(),
): void {
  const normalizedIp = normalizeClientIp(ip);
  if (!normalizedIp) return;

  const history = user.accessIpHistory ?? [];
  const existing = history.find((entry) => entry.ip === normalizedIp);
  if (existing) {
    existing.lastSeenAt = at;
    existing.accessCount += 1;
    if (location) existing.location = location;
    user.accessIpHistory = [...history].sort(
      (left, right) =>
        Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt),
    );
    return;
  }

  const record: ClientIpAccessRecord = {
    ip: normalizedIp,
    firstSeenAt: at,
    lastSeenAt: at,
    accessCount: 1,
    ...(location ? { location } : {}),
  };
  user.accessIpHistory = [record, ...history];
}

export function getProxyLocation(
  headers: IncomingHttpHeaders,
  trustProxy: boolean,
): string | undefined {
  if (!trustProxy) return undefined;
  const read = (...names: string[]) => {
    for (const name of names) {
      const value = headers[name];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return undefined;
  };
  const decode = (value: string | undefined) => {
    if (!value) return undefined;
    try {
      return decodeURIComponent(value).trim();
    } catch {
      return value.trim();
    }
  };
  const city = decode(
    read('cf-ipcity', 'x-vercel-ip-city', 'x-appengine-city'),
  );
  const region = decode(
    read('cf-region', 'x-vercel-ip-country-region', 'x-appengine-region'),
  );
  const country = read(
    'cf-ipcountry',
    'x-vercel-ip-country',
    'x-appengine-country',
  );
  const parts = [city, region, country]
    .filter((part): part is string => Boolean(part))
    .filter((part, index, all) => all.indexOf(part) === index);
  return parts.length > 0 ? parts.join(', ') : undefined;
}
