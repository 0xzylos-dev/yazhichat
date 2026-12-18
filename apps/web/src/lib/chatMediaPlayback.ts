import { useSyncExternalStore } from 'react';

export type ChatMediaKind = 'audio' | 'video';

export interface ActiveChatMedia {
  id: string;
  kind: ChatMediaKind;
  title: string;
  url: string;
  provider: 'file' | 'youtube';
  youtubeId?: string;
  expiresAt?: string;
}

export interface ChatMediaSnapshot {
  audio: ActiveChatMedia | null;
  video: ActiveChatMedia | null;
  minimized: Record<ChatMediaKind, boolean>;
}

const listeners = new Set<() => void>();
let videoExpiryTimer: ReturnType<typeof setTimeout> | undefined;
let snapshot: ChatMediaSnapshot = {
  audio: null,
  video: null,
  minimized: { audio: false, video: false },
};

function notifyListeners() {
  for (const listener of listeners) listener();
}

export function subscribeToChatMedia(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getChatMediaSnapshot() {
  return snapshot;
}

export function useChatMediaSnapshot() {
  return useSyncExternalStore(
    subscribeToChatMedia,
    getChatMediaSnapshot,
    getChatMediaSnapshot,
  );
}

export function startChatMedia(media: ActiveChatMedia) {
  if (media.expiresAt && Date.parse(media.expiresAt) <= Date.now()) return;
  if (snapshot[media.kind]?.id === media.id) {
    setChatMediaMinimized(media.kind, false);
    return;
  }
  snapshot = {
    ...snapshot,
    [media.kind]: media,
    minimized: { ...snapshot.minimized, [media.kind]: false },
  };
  if (media.kind === 'video') {
    if (videoExpiryTimer) clearTimeout(videoExpiryTimer);
    const remaining = media.expiresAt ? Date.parse(media.expiresAt) - Date.now() : NaN;
    videoExpiryTimer = Number.isFinite(remaining)
      ? setTimeout(() => releaseChatMedia('video', media.id), Math.max(0, remaining))
      : undefined;
  }
  notifyListeners();
}

export function setChatMediaMinimized(kind: ChatMediaKind, minimized: boolean) {
  if (snapshot.minimized[kind] === minimized) return;
  snapshot = {
    ...snapshot,
    minimized: { ...snapshot.minimized, [kind]: minimized },
  };
  notifyListeners();
}

export function stopChatMedia(kind: ChatMediaKind) {
  if (!snapshot[kind]) return;
  if (kind === 'video' && videoExpiryTimer) {
    clearTimeout(videoExpiryTimer);
    videoExpiryTimer = undefined;
  }
  snapshot = {
    ...snapshot,
    [kind]: null,
    minimized: { ...snapshot.minimized, [kind]: false },
  };
  notifyListeners();
}

export function releaseChatMedia(kind: ChatMediaKind, id: string) {
  if (snapshot[kind]?.id === id) stopChatMedia(kind);
}

export function clearChatMedia() {
  if (!snapshot.audio && !snapshot.video) return;
  if (videoExpiryTimer) clearTimeout(videoExpiryTimer);
  videoExpiryTimer = undefined;
  snapshot = {
    audio: null,
    video: null,
    minimized: { audio: false, video: false },
  };
  notifyListeners();
}
