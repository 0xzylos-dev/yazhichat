import type { PrivateMessageItem } from '../types';

export const pmThreadCache = new Map<string, PrivateMessageItem[]>();

const MAX_CACHED_PM_THREADS = 20;

export function cachePmThread(key: string, messages: PrivateMessageItem[]) {
  pmThreadCache.delete(key);
  pmThreadCache.set(key, messages);
  while (pmThreadCache.size > MAX_CACHED_PM_THREADS) {
    const oldestKey = pmThreadCache.keys().next().value;
    if (!oldestKey) break;
    pmThreadCache.delete(oldestKey);
  }
}

export function cacheIncomingPrivateMessage(
  userId: string,
  message: PrivateMessageItem,
) {
  if (message.recipientId !== userId) return;

  const cacheKey = `${userId}:${message.senderId}`;
  const cached = pmThreadCache.get(cacheKey) ?? [];
  if (cached.some((item) => item.id === message.id)) return;
  cachePmThread(cacheKey, [...cached.slice(-99), message]);
}

export function removeCachedPrivateMessage(
  userId: string,
  peerId: string,
  messageId: string,
) {
  const cacheKey = `${userId}:${peerId}`;
  const cached = pmThreadCache.get(cacheKey);
  if (cached) {
    cachePmThread(
      cacheKey,
      cached.filter((message) => message.id !== messageId),
    );
  }
}
