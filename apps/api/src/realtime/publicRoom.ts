import { randomUUID } from 'node:crypto';
import type {
  MentionRef,
  MessageAttachment,
  OnlineUserPresence,
  PublicMessage,
  ReplyRef,
  UserRecord,
} from '../domain/types.js';
import { createSeedPublicMessages } from '../store/seedData.js';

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
  private typingUsers = new Map<
    string,
    { username: string; displayName: string; expiresAt: number }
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
    this.messages = messages.slice(-MAX_PUBLIC_MESSAGES);
  }

  resetMessages(): void {
    this.messages = [];
  }

  getMessageById(id: string): PublicMessage | undefined {
    return this.messages.find((m) => m.id === id);
  }

  createMessage(input: NewPublicMessage): PublicMessage {
    return {
      id: `pub_${randomUUID()}`,
      ...input,
      likes: 0,
      likedBy: [],
      createdAt: new Date().toISOString(),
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
  }

  unregisterSocket(socketId: string): OnlineUserPresence | null {
    const existing = this.socketsById.get(socketId);
    this.socketsById.delete(socketId);
    if (!existing) return null;
    // Clear typing if no other sockets remain for this user
    const stillConnected = Array.from(this.socketsById.values()).some(
      (s) => s.presence.userId === existing.presence.userId,
    );
    if (!stillConnected) {
      this.typingUsers.delete(existing.presence.userId);
    }
    return existing.presence;
  }

  updatePresenceUser(
    user: Pick<
      UserRecord,
      | 'id'
      | 'displayName'
      | 'role'
      | 'gender'
      | 'rewardTier'
      | 'avatarUrl'
      | 'tagline'
      | 'status'
    >,
  ): void {
    for (const message of this.messages) {
      if (message.senderId === user.id) {
        message.senderAvatarUrl = user.avatarUrl;
        message.senderRole = user.role;
        message.senderGender = user.gender;
      }
    }
    for (const entry of this.socketsById.values()) {
      if (entry.presence.userId === user.id) {
        entry.presence.displayName = user.displayName;
        entry.presence.role = user.role;
        entry.presence.gender = user.gender;
        entry.presence.rewardTier = user.rewardTier;
        entry.presence.avatarUrl = user.avatarUrl;
        entry.presence.tagline = user.tagline;
        entry.presence.status = user.status;
      }
    }
  }

  listOnlineUsers(): OnlineUserPresence[] {
    const dedup = new Map<string, OnlineUserPresence>();
    for (const entry of this.socketsById.values()) {
      dedup.set(entry.presence.userId, entry.presence);
    }
    return Array.from(dedup.values());
  }

  setTyping(
    userId: string,
    username: string,
    displayName: string,
    isTyping: boolean,
  ): void {
    if (!isTyping) {
      this.typingUsers.delete(userId);
      return;
    }
    this.typingUsers.set(userId, {
      username,
      displayName,
      expiresAt: Date.now() + 4_500,
    });
  }

  listTypingUsers(): Array<{
    userId: string;
    username: string;
    displayName: string;
  }> {
    const now = Date.now();
    const active: Array<{
      userId: string;
      username: string;
      displayName: string;
    }> = [];
    for (const [userId, info] of this.typingUsers.entries()) {
      if (info.expiresAt <= now) {
        this.typingUsers.delete(userId);
      } else {
        active.push({
          userId,
          username: info.username,
          displayName: info.displayName,
        });
      }
    }
    return active;
  }

  extractValidMentions(text: string, knownUsers: UserRecord[]): MentionRef[] {
    const matches = text.match(/@([a-zA-Z0-9_]{2,24})/g) ?? [];
    const seen = new Set<string>();
    const mentions: MentionRef[] = [];

    const byUsername = new Map(
      knownUsers.map((u) => [u.username.toLowerCase(), u]),
    );
    const onlineByUsername = new Map(
      this.listOnlineUsers().map((p) => [p.username.toLowerCase(), p]),
    );

    for (const raw of matches) {
      const uname = raw.slice(1).toLowerCase();
      if (seen.has(uname)) continue;
      const durable = byUsername.get(uname);
      if (durable) {
        seen.add(uname);
        mentions.push({
          userId: durable.id,
          username: durable.username,
          displayName: durable.displayName,
        });
        continue;
      }
      const online = onlineByUsername.get(uname);
      if (online) {
        seen.add(uname);
        mentions.push({
          userId: online.userId,
          username: online.username,
          displayName: online.displayName,
        });
      }
    }
    return mentions.slice(0, 6);
  }
}

export const publicRoom = new PublicRoomState();
