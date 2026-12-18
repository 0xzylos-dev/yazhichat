import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { getPublicChatDisplayPreferences } from '../domain/types.js';
import type {
  MentionRef,
  OnlineUserPresence,
  PublicMessage,
  UserRecord,
} from '../domain/types.js';
import { createSeedPublicMessages } from '../store/seedData.js';
import { config } from '../config.js';
import {
  expirePublicVideos,
  PUBLIC_VIDEO_RETENTION_MS,
} from '../domain/publicVideoRetention.js';

export const MAX_PUBLIC_MESSAGES = 500;

type NewPublicMessage = Omit<
  PublicMessage,
  'id' | 'likes' | 'likedBy' | 'createdAt'
>;

export function isLikeEligibleMessage(
  message: Pick<PublicMessage, 'attachments'>,
): boolean {
  return message.attachments.some((attachment) =>
    ['sticker', 'gif', 'image', 'audio', 'video'].includes(attachment.kind),
  );
}

interface SocketEntry {
  socketId: string;
  presence: OnlineUserPresence;
}

export class PublicRoomState {
  private messages: PublicMessage[] = [];
  private socketsById = new Map<string, SocketEntry>();
  private socketCountByUser = new Map<string, number>();
  private presenceByUser = new Map<string, OnlineUserPresence>();
  private socketsVersion = 0;
  private cachedMentionKnownUsers:
    Pick<UserRecord, 'id' | 'username'>[] | null = null;
  private cachedMentionSocketsVersion = -1;
  private cachedMentionUsersByUsername = new Map<
    string,
    { userId: string; username: string }
  >();
  private cachedMentionSortedUsernames: string[] = [];
  private typingUsers = new Map<
    string,
    { username: string; expiresAt: number }
  >();

  seed(users: UserRecord[]): void {
    if (this.messages.length === 0) {
      this.messages = createSeedPublicMessages(users);
    }
  }

  getMessages(): PublicMessage[] {
    return this.messages;
  }

  replaceMessages(messages: PublicMessage[]): void {
    const recent = messages.slice(-MAX_PUBLIC_MESSAGES);
    const postedAt = new Map(
      recent.map((message) => [message.id, message.createdAt]),
    );
    this.messages = recent.map((message) =>
      expirePublicVideos(
        message,
        Date.now(),
        message.replyTo ? postedAt.get(message.replyTo.messageId) : undefined,
      ),
    );
  }

  expireVideos(now = Date.now()): PublicMessage[] {
    const changed: PublicMessage[] = [];
    this.messages = this.messages.map((message) => {
      const next = expirePublicVideos(message, now);
      if (
        next.attachments.length !== message.attachments.length ||
        next.replyTo?.attachments?.length !==
          message.replyTo?.attachments?.length
      )
        changed.push(next);
      return next;
    });
    return changed;
  }

  resetMessages(): void {
    this.messages = [];
  }

  getMessageById(id: string): PublicMessage | undefined {
    return this.messages.find((m) => m.id === id);
  }

  createMessage(input: NewPublicMessage): PublicMessage {
    const createdAt = new Date().toISOString();
    return {
      id: `pub_${randomUUID()}`,
      ...input,
      likes: 0,
      likedBy: [],
      attachments: input.attachments.map((attachment) =>
        attachment.kind === 'video'
          ? {
              ...attachment,
              expiresAt: new Date(
                Date.parse(createdAt) + PUBLIC_VIDEO_RETENTION_MS,
              ).toISOString(),
            }
          : attachment,
      ),
      createdAt,
      expiresAt: new Date(
        Date.now() + config.CHAT_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString(),
    };
  }

  appendCreatedMessage(msg: PublicMessage): void {
    this.messages.push(msg);
    if (this.messages.length > MAX_PUBLIC_MESSAGES) {
      // Rolling 500-message FIFO buffer in Node.js RAM
      this.messages.shift();
    }
  }

  appendMessage(input: NewPublicMessage): PublicMessage {
    const msg = this.createMessage(input);
    this.appendCreatedMessage(msg);
    return msg;
  }

  deleteMessage(messageId: string): PublicMessage | null {
    const idx = this.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return null;
    const [removed] = this.messages.splice(idx, 1);
    return removed ?? null;
  }

  deleteMessagesByUser(userId: string): string[] {
    const removed = this.messages.filter(
      (message) => message.senderId === userId,
    );
    this.messages = this.messages.filter(
      (message) => message.senderId !== userId,
    );
    return removed.map((message) => message.id);
  }

  toggleLike(
    messageId: string,
    likerId: string,
  ): { message: PublicMessage; liked: boolean } | null {
    const msg = this.messages.find((m) => m.id === messageId);
    if (!msg || !isLikeEligibleMessage(msg)) return null;
    const idx = msg.likedBy.indexOf(likerId);
    let liked = false;
    if (idx === -1) {
      msg.likedBy.push(likerId);
      liked = true;
    } else {
      msg.likedBy.splice(idx, 1);
      liked = false;
    }
    msg.likes = msg.likedBy.length;
    return { message: msg, liked };
  }

  registerSocket(socketId: string, presence: OnlineUserPresence): void {
    this.socketsById.set(socketId, { socketId, presence });
    this.socketCountByUser.set(
      presence.userId,
      (this.socketCountByUser.get(presence.userId) ?? 0) + 1,
    );
    this.presenceByUser.set(presence.userId, presence);
    this.socketsVersion += 1;
  }

  unregisterSocket(socketId: string): OnlineUserPresence | null {
    const existing = this.socketsById.get(socketId);
    this.socketsById.delete(socketId);
    if (!existing) return null;
    this.socketsVersion += 1;
    const remainingCount =
      (this.socketCountByUser.get(existing.presence.userId) ?? 1) - 1;
    if (remainingCount <= 0) {
      this.socketCountByUser.delete(existing.presence.userId);
      this.presenceByUser.delete(existing.presence.userId);
    } else {
      this.socketCountByUser.set(existing.presence.userId, remainingCount);
      if (
        this.presenceByUser.get(existing.presence.userId) === existing.presence
      ) {
        const remaining = Array.from(this.socketsById.values()).find(
          (entry) => entry.presence.userId === existing.presence.userId,
        );
        if (remaining)
          this.presenceByUser.set(existing.presence.userId, remaining.presence);
      }
    }
    // Clear typing if no other sockets remain for this user
    if (remainingCount <= 0) {
      this.typingUsers.delete(existing.presence.userId);
    }
    return existing.presence;
  }

  updatePresenceUser(
    user: Pick<
      UserRecord,
      | 'id'
      | 'username'
      | 'role'
      | 'gender'
      | 'rewardTier'
      | 'avatarUrl'
      | 'avatarCrop'
      | 'tagline'
      | 'status'
      | 'preferences'
    >,
  ): void {
    for (const entry of this.socketsById.values()) {
      if (entry.presence.userId === user.id) {
        entry.presence.username = user.username;
        entry.presence.role = user.role;
        entry.presence.gender = user.gender;
        entry.presence.rewardTier = user.rewardTier;
        entry.presence.avatarUrl = user.avatarUrl;
        entry.presence.avatarCrop = user.avatarCrop;
        entry.presence.tagline = user.tagline;
        entry.presence.status = user.status;
        entry.presence.chatDisplay = getPublicChatDisplayPreferences(
          user.preferences,
        );
        this.socketsVersion += 1;
      }
    }
    const typingUser = this.typingUsers.get(user.id);
    if (typingUser) typingUser.username = user.username;
  }

  listOnlineUsers(): OnlineUserPresence[] {
    return Array.from(this.presenceByUser.values());
  }

  isUserOnline(userId: string): boolean {
    return this.socketCountByUser.has(userId);
  }

  getOnlineUser(userId: string): OnlineUserPresence | undefined {
    return this.presenceByUser.get(userId);
  }

  setTyping(userId: string, username: string, isTyping: boolean): void {
    if (!isTyping) {
      this.typingUsers.delete(userId);
      return;
    }
    this.typingUsers.set(userId, {
      username,
      expiresAt: Date.now() + 4_500,
    });
  }

  listTypingUsers(): Array<{
    userId: string;
    username: string;
  }> {
    const now = Date.now();
    const active: Array<{
      userId: string;
      username: string;
    }> = [];
    for (const [userId, info] of this.typingUsers.entries()) {
      if (info.expiresAt <= now) {
        this.typingUsers.delete(userId);
      } else {
        active.push({
          userId,
          username: info.username,
        });
      }
    }
    return active;
  }

  extractValidMentions(
    text: string,
    knownUsers: Pick<UserRecord, 'id' | 'username'>[],
  ): MentionRef[] {
    if (!text.includes('@')) return [];

    if (
      this.cachedMentionKnownUsers !== knownUsers ||
      this.cachedMentionSocketsVersion !== this.socketsVersion
    ) {
      const usersByUsername = new Map<
        string,
        { userId: string; username: string }
      >();
      for (const user of knownUsers) {
        usersByUsername.set(user.username.toLowerCase(), {
          userId: user.id,
          username: user.username,
        });
      }
      for (const online of this.listOnlineUsers()) {
        const lower = online.username.toLowerCase();
        if (!usersByUsername.has(lower)) {
          usersByUsername.set(lower, {
            userId: online.userId,
            username: online.username,
          });
        }
      }
      this.cachedMentionUsersByUsername = usersByUsername;
      this.cachedMentionSortedUsernames = Array.from(
        usersByUsername.keys(),
      ).sort((a, b) => b.length - a.length);
      this.cachedMentionKnownUsers = knownUsers;
      this.cachedMentionSocketsVersion = this.socketsVersion;
    }

    const usersByUsername = this.cachedMentionUsersByUsername;
    const usernames = this.cachedMentionSortedUsernames;
    const seen = new Set<string>();
    const mentions: MentionRef[] = [];
    for (const match of text.matchAll(/@/g)) {
      const start = match.index + 1;
      const remaining = text.slice(start).toLowerCase();
      for (const username of usernames) {
        if (!remaining.startsWith(username)) continue;
        const nextCharacter = text[start + username.length];
        if (nextCharacter && /[a-zA-Z0-9_]/.test(nextCharacter)) {
          break;
        }
        if (!seen.has(username)) {
          seen.add(username);
          const user = usersByUsername.get(username);
          if (user) mentions.push(user);
        }
        break;
      }
      if (mentions.length === 6) break;
    }
    return mentions;
  }
}

export const publicRoom = new PublicRoomState();

export function broadcastPresenceChange(io: Server, userId: string): void {
  const presence = publicRoom.getOnlineUser(userId);
  if (presence) {
    io.to('public').emit('presence:changed', presence);
  } else {
    io.to('public').emit('presence:left', { userId });
  }
}
