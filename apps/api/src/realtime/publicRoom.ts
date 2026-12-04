import { randomUUID } from 'node:crypto';
import { getPublicChatDisplayPreferences } from '../domain/types.js';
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
      | 'role'
      | 'gender'
      | 'rewardTier'
      | 'avatarUrl'
      | 'tagline'
      | 'status'
      | 'preferences'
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
        entry.presence.role = user.role;
        entry.presence.gender = user.gender;
        entry.presence.rewardTier = user.rewardTier;
        entry.presence.avatarUrl = user.avatarUrl;
        entry.presence.tagline = user.tagline;
        entry.presence.status = user.status;
        entry.presence.chatDisplay = getPublicChatDisplayPreferences(
          user.preferences,
        );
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
    isTyping: boolean,
  ): void {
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
      if (!usersByUsername.has(online.username.toLowerCase())) {
        usersByUsername.set(online.username.toLowerCase(), {
          userId: online.userId,
          username: online.username,
        });
      }
    }

    const textLower = text.toLowerCase();
    const usernames = Array.from(usersByUsername.keys())
      .filter((username) => textLower.includes(`@${username}`))
      .sort((a, b) => b.length - a.length)
      .map((username) => username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (usernames.length === 0) return [];

    const mentionPattern = new RegExp(
      `@(${usernames.join('|')})(?=$|[^a-zA-Z0-9_])`,
      'gi',
    );
    const seen = new Set<string>();
    const mentions: MentionRef[] = [];
    for (const match of text.matchAll(mentionPattern)) {
      const matchedUsername = match[1];
      if (!matchedUsername) continue;
      const username = matchedUsername.toLowerCase();
      if (seen.has(username)) continue;
      seen.add(username);
      const user = usersByUsername.get(username);
      if (user) mentions.push(user);
    }
    return mentions.slice(0, 6);
  }
}

export const publicRoom = new PublicRoomState();
