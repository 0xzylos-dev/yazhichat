import type { TemporaryAccessInfo } from '../types';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

export interface ApiErrorData {
  error?: string;
  status?: string;
  reason?: string;
  permanent?: boolean;
  kickedUntil?: string;
  restrictedUntil?: string;
}

const TEMPORARY_ACCESS_STORAGE_KEY = 'yazhichat_temporary_access_v1';
const DEVICE_ID_STORAGE_KEY = 'yazhichat_device_id_v1';

function createBrowserDeviceId(): string {
  const browserCrypto = globalThis.crypto;
  if (!browserCrypto) {
    throw new Error('Secure browser ID generation is unavailable.');
  }
  if (typeof browserCrypto.randomUUID === 'function') {
    return browserCrypto.randomUUID();
  }
  if (typeof browserCrypto.getRandomValues !== 'function') {
    throw new Error('Secure browser ID generation is unavailable.');
  }

  const bytes = browserCrypto.getRandomValues(new Uint8Array(16));
  const versionByte = bytes[6];
  const variantByte = bytes[8];
  if (versionByte === undefined || variantByte === undefined) {
    throw new Error('Secure browser ID generation failed.');
  }
  bytes[6] = (versionByte & 0x0f) | 0x40;
  bytes[8] = (variantByte & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getBrowserDeviceId(): string {
  const saved = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (
    saved &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      saved,
    )
  ) {
    return saved;
  }
  const deviceId = createBrowserDeviceId();
  localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
  return deviceId;
}

export class ApiError extends Error {
  status: number;
  data: ApiErrorData;
  constructor(message: string, status: number, data: ApiErrorData = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function getTemporaryAccessInfo(
  error: unknown,
): TemporaryAccessInfo | null {
  if (!(error instanceof ApiError)) return null;
  const { data } = error;
  if (data.status === 'underage_banned' && data.permanent) {
    return {
      kind: 'underage_ban',
      reason: data.reason || error.message,
    };
  }
  const kind =
    data.status === 'kicked'
      ? 'kick'
      : data.status === 'restricted'
        ? 'restriction'
        : null;
  const until = kind === 'kick' ? data.kickedUntil : data.restrictedUntil;
  if (!kind || !until || !Number.isFinite(Date.parse(until))) return null;

  return {
    kind,
    until,
    reason: data.reason || error.message,
  };
}

export function readTemporaryAccessInfo(): TemporaryAccessInfo | null {
  try {
    const saved = localStorage.getItem(TEMPORARY_ACCESS_STORAGE_KEY);
    if (!saved) return null;
    const access = JSON.parse(saved) as TemporaryAccessInfo;
    if (
      access.kind === 'underage_ban' &&
      typeof access.reason === 'string'
    ) {
      return access;
    }
    if (
      (access.kind !== 'kick' && access.kind !== 'restriction') ||
      typeof access.until !== 'string' ||
      !Number.isFinite(Date.parse(access.until)) ||
      Date.parse(access.until) <= Date.now() ||
      typeof access.reason !== 'string'
    ) {
      localStorage.removeItem(TEMPORARY_ACCESS_STORAGE_KEY);
      return null;
    }
    return access;
  } catch {
    localStorage.removeItem(TEMPORARY_ACCESS_STORAGE_KEY);
    return null;
  }
}

export function persistTemporaryAccessInfo(
  access: TemporaryAccessInfo | null,
): void {
  if (access) {
    localStorage.setItem(TEMPORARY_ACCESS_STORAGE_KEY, JSON.stringify(access));
  } else {
    localStorage.removeItem(TEMPORARY_ACCESS_STORAGE_KEY);
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (typeof window !== 'undefined') {
    headers['X-Device-ID'] = getBrowserDeviceId();
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const data = (await response.json().catch(() => ({}))) as ApiErrorData;
  if (!response.ok) {
    throw new ApiError(
      data.error ?? `Request failed (${response.status})`,
      response.status,
      data,
    );
  }
  return data as T;
}

export async function apiUpload<T>(
  path: string,
  file: File,
  token: string,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Device-ID': getBrowserDeviceId(),
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      'X-File-Type': file.type,
      ...extraHeaders,
    },
    body: file,
  });

  const data = (await response.json().catch(() => ({}))) as ApiErrorData;
  if (!response.ok) {
    throw new ApiError(
      data.error ?? `Upload failed (${response.status})`,
      response.status,
      data,
    );
  }
  return data as T;
}

export function getSocketBaseUrl(): string {
  return apiBaseUrl || window.location.origin;
}

export function resolveAssetUrl(url: string): string {
  if (!url.startsWith('/api/') || !apiBaseUrl) return url;
  return new URL(url, apiBaseUrl).toString();
}
