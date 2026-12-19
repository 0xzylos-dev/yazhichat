import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  CommunityRoomMemberModel,
  CommunityRoomMessageModel,
} from '../models/mongoose.js';
import type { Role } from '../domain/types.js';

export type CommunityRoomId = 'adults_only' | 'late_night_thoughts';

export interface CommunityRoomConfig {
  id: CommunityRoomId;
  title: string;
  socketRoom: string;
  requiresAdultEligibility: boolean;
}

export const COMMUNITY_ROOM_CONFIGS: Record<
  CommunityRoomId,
  CommunityRoomConfig
> = {
  adults_only: {
    id: 'adults_only',
    title: 'Adults Only',
    socketRoom: 'community:adults_only',
    requiresAdultEligibility: true,
  },
  late_night_thoughts: {
    id: 'late_night_thoughts',
    title: 'Late Night Thoughts',
    socketRoom: 'community:late_night_thoughts',
    requiresAdultEligibility: false,
  },
};

export interface CommunityRoomOnlineUser {
  id: string;
  username: string;
  role: Role;
  gender?: string;
  avatarUrl?: string;
  avatarEffect?: string;
  nameEffect?: string;
}

export interface CommunityRoomReaction {
  emoji: string;
  userIds: string[];
}

export interface CommunityRoomMessage {
  id: string;
  roomId: CommunityRoomId;
  authorId: string;
  authorUsername: string;
  authorRole: Role | string;
  authorGender?: string;
  authorAvatarUrl?: string;
  authorAvatarEffect?: string;
  authorNameEffect?: string;
  authorFont?: string;
  text: string;
  replyTo?: {
    id: string;
    authorUsername: string;
    text: string;
  };
  attachments?: unknown[];
  reactions: CommunityRoomReaction[];
  editedAt?: string;
  deletedAt?: string;
  createdAt: string;
}

export const MAX_COMMUNITY_ROOM_MESSAGES = 200;

function isMongoReady(): boolean {
  return mongoose.connection.readyState === 1;
}

export function isValidCommunityRoomId(
  value: unknown,
): value is CommunityRoomId {
  return value === 'adults_only' || value === 'late_night_thoughts';
}

export function checkAdultEligibility(user: {
  age?: number;
  role?: string;
}): { eligible: boolean; reason?: string } {
  if (typeof user.age === 'number' && user.age < 18) {
    return {
      eligible: false,
      reason: 'You must be 18 or older to enter the Adults Only lounge.',
    };
  }
  return { eligible: true };
}

class CommunityRoomEngine {
  private messagesByRoom = new Map<CommunityRoomId, CommunityRoomMessage[]>();
  private loadedRooms = new Set<CommunityRoomId>();
  private onlineByRoom = new Map<
    CommunityRoomId,
    Map<string, { socketIds: Set<string>; user: CommunityRoomOnlineUser }>
  >();
  private acceptedMembers = new Map<string, string>(); // `${roomId}:${userId}` -> acceptedAt

  private getRoomOnlineMap(roomId: CommunityRoomId) {
    let map = this.onlineByRoom.get(roomId);
    if (!map) {
      map = new Map();
      this.onlineByRoom.set(roomId, map);
    }
    return map;
  }

  async ensureMessagesLoaded(
    roomId: CommunityRoomId,
  ): Promise<CommunityRoomMessage[]> {
    if (this.loadedRooms.has(roomId)) {
      return this.messagesByRoom.get(roomId) ?? [];
    }
    this.loadedRooms.add(roomId);
    if (!isMongoReady()) {
      this.messagesByRoom.set(roomId, []);
      return [];
    }
    const docs = await CommunityRoomMessageModel.find({
      roomId,
      deletedAt: { $exists: false },
    })
      .sort({ createdAt: -1 })
      .limit(MAX_COMMUNITY_ROOM_MESSAGES)
      .lean();
    const list: CommunityRoomMessage[] = docs.reverse().map((doc) => ({
      id: String(doc._id),
      roomId: doc.roomId as CommunityRoomId,
      authorId: String(doc.authorId),
      authorUsername: String(doc.authorUsername),
      authorRole: String(doc.authorRole),
      authorGender: doc.authorGender ?? undefined,
      authorAvatarUrl: doc.authorAvatarUrl ?? undefined,
      authorAvatarEffect: doc.authorAvatarEffect ?? undefined,
      authorNameEffect: doc.authorNameEffect ?? undefined,
      authorFont: doc.authorFont ?? undefined,
      text: String(doc.text ?? ''),
      replyTo: doc.replyTo?.id
        ? {
            id: String(doc.replyTo.id),
            authorUsername: String(doc.replyTo.authorUsername ?? ''),
            text: String(doc.replyTo.text ?? ''),
          }
        : undefined,
      attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
      reactions: Array.isArray(doc.reactions)
        ? doc.reactions.map((r) => ({
            emoji: String(r.emoji),
            userIds: Array.isArray(r.userIds) ? r.userIds.map(String) : [],
          }))
        : [],
      editedAt: doc.editedAt ?? undefined,
      createdAt: String(doc.createdAt),
    }));
    this.messagesByRoom.set(roomId, list);
    return list;
  }

  async hasAcceptedRoom(
    roomId: CommunityRoomId,
    userId: string,
  ): Promise<boolean> {
    if (!COMMUNITY_ROOM_CONFIGS[roomId].requiresAdultEligibility) {
      return true;
    }
    const key = `${roomId}:${userId}`;
    if (this.acceptedMembers.has(key)) return true;
    if (!isMongoReady()) return false;
    const existing = await CommunityRoomMemberModel.findOne({
      roomId,
      userId,
    }).lean();
    if (existing) {
      this.acceptedMembers.set(key, String(existing.acceptedAt));
      return true;
    }
    return false;
  }

  async acceptRoom(roomId: CommunityRoomId, userId: string): Promise<string> {
    const acceptedAt = new Date().toISOString();
    const key = `${roomId}:${userId}`;
    this.acceptedMembers.set(key, acceptedAt);
    if (isMongoReady()) {
      await CommunityRoomMemberModel.updateOne(
        { roomId, userId },
        {
          $setOnInsert: {
            _id: `cm_${randomUUID().replace(/-/g, '')}`,
            roomId,
            userId,
            acceptedAt,
          },
        },
        { upsert: true },
      );
    }
    return acceptedAt;
  }

  async getAcceptedMemberIds(roomId: CommunityRoomId): Promise<string[]> {
    if (!COMMUNITY_ROOM_CONFIGS[roomId].requiresAdultEligibility) {
      return [];
    }
    if (!isMongoReady()) {
      const ids: string[] = [];
      const prefix = `${roomId}:`;
      for (const key of this.acceptedMembers.keys()) {
        if (key.startsWith(prefix)) {
          ids.push(key.slice(prefix.length));
        }
      }
      return ids;
    }
    const docs = await CommunityRoomMemberModel.find({ roomId })
      .select({ userId: 1 })
      .lean();
    return docs.map((d) => String(d.userId));
  }

  getOnlineUsers(roomId: CommunityRoomId): CommunityRoomOnlineUser[] {
    const map = this.getRoomOnlineMap(roomId);
    return Array.from(map.values()).map((entry) => entry.user);
  }

  isSocketInRoom(roomId: CommunityRoomId, socketId: string): boolean {
    const map = this.getRoomOnlineMap(roomId);
    for (const entry of map.values()) {
      if (entry.socketIds.has(socketId)) return true;
    }
    return false;
  }

  async joinSocket(
    roomId: CommunityRoomId,
    socketId: string,
    user: CommunityRoomOnlineUser,
  ): Promise<{
    onlineUsers: CommunityRoomOnlineUser[];
    messages: CommunityRoomMessage[];
  }> {
    const map = this.getRoomOnlineMap(roomId);
    const existing = map.get(user.id);
    if (existing) {
      existing.socketIds.add(socketId);
      existing.user = user;
    } else {
      map.set(user.id, { socketIds: new Set([socketId]), user });
    }
    const messages = await this.ensureMessagesLoaded(roomId);
    return {
      onlineUsers: this.getOnlineUsers(roomId),
      messages,
    };
  }

  leaveSocket(
    roomId: CommunityRoomId,
    socketId: string,
  ): {
    changed: boolean;
    onlineUsers: CommunityRoomOnlineUser[];
  } {
    const map = this.getRoomOnlineMap(roomId);
    let changed = false;
    for (const [userId, entry] of map.entries()) {
      if (entry.socketIds.delete(socketId)) {
        changed = true;
        if (entry.socketIds.size === 0) {
          map.delete(userId);
        }
      }
    }
    return {
      changed,
      onlineUsers: this.getOnlineUsers(roomId),
    };
  }

  leaveAllSockets(
    socketId: string,
  ): Array<{ roomId: CommunityRoomId; onlineUsers: CommunityRoomOnlineUser[] }> {
    const updates: Array<{
      roomId: CommunityRoomId;
      onlineUsers: CommunityRoomOnlineUser[];
    }> = [];
    for (const roomId of Object.keys(
      COMMUNITY_ROOM_CONFIGS,
    ) as CommunityRoomId[]) {
      const res = this.leaveSocket(roomId, socketId);
      if (res.changed) {
        updates.push({ roomId, onlineUsers: res.onlineUsers });
      }
    }
    return updates;
  }

  async appendMessage(
    roomId: CommunityRoomId,
    input: Omit<CommunityRoomMessage, 'id' | 'roomId' | 'reactions' | 'createdAt'>,
  ): Promise<CommunityRoomMessage> {
    const list = await this.ensureMessagesLoaded(roomId);
    const message: CommunityRoomMessage = {
      id: `cmsg_${randomUUID().replace(/-/g, '')}`,
      roomId,
      ...input,
      reactions: [],
      createdAt: new Date().toISOString(),
    };
    list.push(message);
    if (list.length > MAX_COMMUNITY_ROOM_MESSAGES) {
      list.shift();
    }
    if (isMongoReady()) {
      await CommunityRoomMessageModel.create({
        _id: message.id,
        roomId: message.roomId,
        authorId: message.authorId,
        authorUsername: message.authorUsername,
        authorRole: message.authorRole,
        authorGender: message.authorGender,
        authorAvatarUrl: message.authorAvatarUrl,
        authorAvatarEffect: message.authorAvatarEffect,
        authorNameEffect: message.authorNameEffect,
        authorFont: message.authorFont,
        text: message.text,
        replyTo: message.replyTo,
        attachments: message.attachments ?? [],
        reactions: [],
        expiresAt:
          roomId === 'late_night_thoughts'
            ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
            : undefined,
        createdAt: message.createdAt,
      });
    }
    return message;
  }

  async toggleReaction(
    roomId: CommunityRoomId,
    messageId: string,
    userId: string,
    emoji: string,
  ): Promise<CommunityRoomMessage | null> {
    const list = await this.ensureMessagesLoaded(roomId);
    const msg = list.find((m) => m.id === messageId);
    if (!msg) return null;

    let reaction = msg.reactions.find((r) => r.emoji === emoji);
    if (!reaction) {
      reaction = { emoji, userIds: [userId] };
      msg.reactions.push(reaction);
    } else if (reaction.userIds.includes(userId)) {
      reaction.userIds = reaction.userIds.filter((id) => id !== userId);
      if (reaction.userIds.length === 0) {
        msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
      }
    } else {
      reaction.userIds.push(userId);
    }

    if (isMongoReady()) {
      await CommunityRoomMessageModel.updateOne(
        { _id: messageId, roomId },
        { $set: { reactions: msg.reactions } },
      );
    }
    return msg;
  }

  async editMessage(
    roomId: CommunityRoomId,
    messageId: string,
    userId: string,
    text: string,
  ): Promise<CommunityRoomMessage | null> {
    const list = await this.ensureMessagesLoaded(roomId);
    const msg = list.find((m) => m.id === messageId);
    if (!msg || msg.authorId !== userId) return null;

    msg.text = text;
    msg.editedAt = new Date().toISOString();

    if (isMongoReady()) {
      await CommunityRoomMessageModel.updateOne(
        { _id: messageId, roomId },
        { $set: { text: msg.text, editedAt: msg.editedAt } },
      );
    }
    return msg;
  }

  async deleteMessage(
    roomId: CommunityRoomId,
    messageId: string,
    canDeleteAny: boolean,
  ): Promise<boolean> {
    const list = await this.ensureMessagesLoaded(roomId);
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1 || !canDeleteAny) return false;
    const msg = list[idx];
    if (!msg) return false;

    list.splice(idx, 1);
    if (isMongoReady()) {
      await CommunityRoomMessageModel.updateOne(
        { _id: messageId, roomId },
        { $set: { deletedAt: new Date().toISOString() } },
      );
    }
    return true;
  }
}

export const communityRoomEngine = new CommunityRoomEngine();
