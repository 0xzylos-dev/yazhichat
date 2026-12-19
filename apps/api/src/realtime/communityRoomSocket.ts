import type { Server, Socket } from 'socket.io';
import {
  hasPermission,
  isUserKicked,
  isUserMuted,
} from '../domain/permissions.js';
import { SlidingWindowLimiter, type SessionTokenPayload } from '../domain/security.js';
import { dataStore } from '../store/dataStore.js';
import {
  checkAdultEligibility,
  COMMUNITY_ROOM_CONFIGS,
  communityRoomEngine,
  isValidCommunityRoomId,
} from './communityRoom.js';

const communityRoomMessageLimiter = new SlidingWindowLimiter();

export function attachCommunityRoomHandlers(
  io: Server,
  socket: Socket,
  session: SessionTokenPayload | undefined,
): void {
  socket.on(
    'community_room:join',
    async (payload: { roomId?: unknown }, ack?: (res: unknown) => void) => {
      if (!session) {
        ack?.({ error: 'Authentication required' });
        return;
      }
      if (!isValidCommunityRoomId(payload?.roomId)) {
        ack?.({ error: 'Invalid community room' });
        return;
      }
      const roomId = payload.roomId;
      const roomConfig = COMMUNITY_ROOM_CONFIGS[roomId];
      const user = dataStore.getUserById(session.sub);
      if (!user || user.status === 'banned') {
        ack?.({ error: 'Account unavailable' });
        return;
      }

      if (roomConfig.requiresAdultEligibility) {
        const eligibility = checkAdultEligibility(user as { age?: number; role?: string });
        if (!eligibility.eligible) {
          ack?.({ error: eligibility.reason ?? 'Not eligible for this lounge' });
          return;
        }
        const accepted = await communityRoomEngine.hasAcceptedRoom(roomId, user.id);
        if (!accepted) {
          ack?.({
            error: 'You must acknowledge the 18+ warning before entering',
            code: 'ADULT_WARNING_REQUIRED',
          });
          return;
        }
      }

      void socket.join(roomConfig.socketRoom);
      const { onlineUsers, messages } = await communityRoomEngine.joinSocket(
        roomId,
        socket.id,
        {
          id: user.id,
          username: user.username,
          role: user.role,
          gender: user.gender,
          avatarUrl: user.avatarUrl,
        },
      );

      io.to(roomConfig.socketRoom).emit('community_room:presence', {
        roomId,
        onlineUsers,
      });

      ack?.({ ok: true, roomId, onlineUsers, messages });
    },
  );

  socket.on(
    'community_room:leave',
    (payload: { roomId?: unknown }, ack?: (res: unknown) => void) => {
      if (!isValidCommunityRoomId(payload?.roomId)) {
        ack?.({ error: 'Invalid community room' });
        return;
      }
      const roomId = payload.roomId;
      const roomConfig = COMMUNITY_ROOM_CONFIGS[roomId];
      void socket.leave(roomConfig.socketRoom);
      const { changed, onlineUsers } = communityRoomEngine.leaveSocket(
        roomId,
        socket.id,
      );
      if (changed) {
        io.to(roomConfig.socketRoom).emit('community_room:presence', {
          roomId,
          onlineUsers,
        });
      }
      ack?.({ ok: true });
    },
  );

  socket.on(
    'community_room:send',
    async (
      payload: {
        roomId?: unknown;
        text?: unknown;
        replyTo?: { id?: string; authorUsername?: string; text?: string };
        attachments?: unknown[];
      },
      ack?: (res: unknown) => void,
    ) => {
      if (!session) {
        ack?.({ error: 'Authentication required' });
        return;
      }
      if (!isValidCommunityRoomId(payload?.roomId)) {
        ack?.({ error: 'Invalid community room' });
        return;
      }
      const roomId = payload.roomId;
      if (!communityRoomEngine.isSocketInRoom(roomId, socket.id)) {
        ack?.({ error: 'Join the lounge before sending messages' });
        return;
      }
      const user = dataStore.getUserById(session.sub);
      if (!user || user.status === 'banned') {
        ack?.({ error: 'Account unavailable' });
        return;
      }
      if (isUserKicked(user)) {
        ack?.({ error: 'You are currently kicked from chat' });
        return;
      }
      if (isUserMuted(user)) {
        ack?.({ error: 'You are currently muted' });
        return;
      }
      const allowed = communityRoomMessageLimiter.consume(
        `croom:${roomId}:${user.id}`,
        12,
        10_000,
      );
      if (!allowed) {
        ack?.({ error: 'Slow down a little before sending more messages' });
        return;
      }
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      const attachments = Array.isArray(payload.attachments)
        ? payload.attachments.slice(0, 4)
        : [];
      if (!text && attachments.length === 0) {
        ack?.({ error: 'Message cannot be empty' });
        return;
      }
      if (text.length > 2000) {
        ack?.({ error: 'Message exceeds 2000 characters' });
        return;
      }

      const replyTo =
        payload.replyTo && typeof payload.replyTo.id === 'string'
          ? {
              id: payload.replyTo.id,
              authorUsername: String(payload.replyTo.authorUsername ?? ''),
              text: String(payload.replyTo.text ?? '').slice(0, 140),
            }
          : undefined;

      const message = await communityRoomEngine.appendMessage(roomId, {
        authorId: user.id,
        authorUsername: user.username,
        authorRole: user.role,
        authorGender: user.gender,
        authorAvatarUrl: user.avatarUrl,
        text,
        replyTo,
        attachments,
      });

      void dataStore.recordPublicMessageStats(user.id, {
        isValidMessage: text.length > 0,
        goldAward: 0,
      });

      const roomConfig = COMMUNITY_ROOM_CONFIGS[roomId];
      io.to(roomConfig.socketRoom).emit('community_room:message', {
        roomId,
        message,
      });
      ack?.({ ok: true, message });
    },
  );

  socket.on(
    'community_room:react',
    async (
      payload: { roomId?: unknown; messageId?: unknown; emoji?: unknown },
      ack?: (res: unknown) => void,
    ) => {
      if (!session) {
        ack?.({ error: 'Authentication required' });
        return;
      }
      if (
        !isValidCommunityRoomId(payload?.roomId) ||
        typeof payload?.messageId !== 'string' ||
        typeof payload?.emoji !== 'string' ||
        payload.emoji.length === 0 ||
        payload.emoji.length > 16
      ) {
        ack?.({ error: 'Invalid reaction payload' });
        return;
      }
      const roomId = payload.roomId;
      if (!communityRoomEngine.isSocketInRoom(roomId, socket.id)) {
        ack?.({ error: 'Join the lounge first' });
        return;
      }
      const updated = await communityRoomEngine.toggleReaction(
        roomId,
        payload.messageId,
        session.sub,
        payload.emoji,
      );
      if (!updated) {
        ack?.({ error: 'Message not found' });
        return;
      }
      io.to(COMMUNITY_ROOM_CONFIGS[roomId].socketRoom).emit(
        'community_room:message_updated',
        { roomId, message: updated },
      );
      ack?.({ ok: true, message: updated });
    },
  );

  socket.on(
    'community_room:edit',
    async (
      payload: { roomId?: unknown; messageId?: unknown; text?: unknown },
      ack?: (res: unknown) => void,
    ) => {
      if (!session) {
        ack?.({ error: 'Authentication required' });
        return;
      }
      if (
        !isValidCommunityRoomId(payload?.roomId) ||
        typeof payload?.messageId !== 'string' ||
        typeof payload?.text !== 'string'
      ) {
        ack?.({ error: 'Invalid edit payload' });
        return;
      }
      const text = payload.text.trim();
      if (!text || text.length > 2000) {
        ack?.({ error: 'Message must be between 1 and 2000 characters' });
        return;
      }
      const roomId = payload.roomId;
      if (!communityRoomEngine.isSocketInRoom(roomId, socket.id)) {
        ack?.({ error: 'Join the lounge first' });
        return;
      }
      const updated = await communityRoomEngine.editMessage(
        roomId,
        payload.messageId,
        session.sub,
        text,
      );
      if (!updated) {
        ack?.({ error: 'Message not found or not editable' });
        return;
      }
      io.to(COMMUNITY_ROOM_CONFIGS[roomId].socketRoom).emit(
        'community_room:message_updated',
        { roomId, message: updated },
      );
      ack?.({ ok: true, message: updated });
    },
  );

  socket.on(
    'community_room:delete',
    async (
      payload: { roomId?: unknown; messageId?: unknown },
      ack?: (res: unknown) => void,
    ) => {
      if (!session) {
        ack?.({ error: 'Authentication required' });
        return;
      }
      if (
        !isValidCommunityRoomId(payload?.roomId) ||
        typeof payload?.messageId !== 'string'
      ) {
        ack?.({ error: 'Invalid delete payload' });
        return;
      }
      const roomId = payload.roomId;
      if (!communityRoomEngine.isSocketInRoom(roomId, socket.id)) {
        ack?.({ error: 'Join the lounge first' });
        return;
      }
      const user = dataStore.getUserById(session.sub);
      const canDeleteAny =
        user?.role === 'OWNER' || user?.role === 'ADMIN';
      if (!canDeleteAny) {
        ack?.({ error: 'Only owners and admins can delete lounge messages' });
        return;
      }
      const deleted = await communityRoomEngine.deleteMessage(
        roomId,
        payload.messageId,
        canDeleteAny,
      );
      if (!deleted) {
        ack?.({ error: 'Message not found or not authorized' });
        return;
      }
      io.to(COMMUNITY_ROOM_CONFIGS[roomId].socketRoom).emit(
        'community_room:message_deleted',
        { roomId, messageId: payload.messageId },
      );
      ack?.({ ok: true });
    },
  );
}

export function handleCommunityRoomDisconnect(io: Server, socketId: string): void {
  const updates = communityRoomEngine.leaveAllSockets(socketId);
  for (const { roomId, onlineUsers } of updates) {
    io.to(COMMUNITY_ROOM_CONFIGS[roomId].socketRoom).emit(
      'community_room:presence',
      { roomId, onlineUsers },
    );
  }
}
