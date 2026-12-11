import type { IncomingHttpHeaders } from 'node:http';

export function normalizeClientIp(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const ip = value.trim().replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '');
  return ip && ip.length <= 64 && !ip.includes(',') ? ip : undefined;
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
  const city = decode(read('cf-ipcity', 'x-vercel-ip-city', 'x-appengine-city'));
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
