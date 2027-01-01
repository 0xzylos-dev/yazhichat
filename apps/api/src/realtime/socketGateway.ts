import type { Server, Socket } from 'socket.io';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import {
  hasPermission,
  isUserKicked,
  isUserMuted,
  isUserRestricted,
} from '../domain/permissions.js';
import {
  parseSafeAttachmentsFromText,
  SlidingWindowLimiter,
  verifySessionToken,
  type SessionTokenPayload,
} from '../domain/security.js';
import {
  getProxyLocation,
  normalizeClientIp,
  recordClientIpAccess,
} from '../domain/clientNetwork.js';
import { consumePrivateMessageRateLimit } from '../domain/privateMessageRateLimit.js';
import { canAccessStaffRoom } from '../domain/staffRoomAccess.js';
import {
  resolveDeviceHash,
  UNDERAGE_BLOCK_REASON,
} from '../domain/underage.js';
import { getPublicChatDisplayPreferences } from '../domain/types.js';
import type { OnlineUserPresence } from '../domain/types.js';
import { isLikeEligibleMessage, publicRoom } from '../realtime/publicRoom.js';
import { staffRoom } from '../realtime/staffRoom.js';
import {
  attachCommunityRoomHandlers,
  handleCommunityRoomDisconnect,
} from '../realtime/communityRoomSocket.js';
import { attachPartyGamesSocket } from '../games/partyGames.js';
import { processPublicMessageSend } from '../realtime/publicSend.js';
import {
  dataStore,
  MAX_PM_MESSAGES_PER_CONVERSATION,
  toPublicUser,
} from '../store/dataStore.js';

const likeLimiter = new SlidingWindowLimiter();
const staffRoomMessageLimiter = new SlidingWindowLimiter();

function broadcastPublicJoinNotice(
  io: Server,
  userId: string,
  username: string,
): void {
  const joinedAt = new Date().toISOString();
  const noticeId = `join:${userId}:${joinedAt}`;
  io.to('public').emit('public:user_joined', {
    id: noticeId,
    userId,
    username,
    joinedAt,
  });
}

interface AuthedSocket extends Socket {
  data: {
    session?: SessionTokenPayload;
    deviceHash?: string;
    clientIp?: string;
    clientLocation?: string;
  };
}

export function attachSocketGateway(io: Server): void {
  io.use((socket: AuthedSocket, next) => {
    const cookieHeader = socket.handshake.headers.cookie;
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : undefined;

    let payload: SessionTokenPayload | undefined;
    if (token) {
      payload = verifySessionToken(token) ?? undefined;
      if (!payload) {
        next(new Error('Invalid or revoked session'));
        return;
      }
    }

    const deviceHash = resolveDeviceHash(
      typeof cookieHeader === 'string' ? cookieHeader : undefined,
      config.SESSION_SECRET,
      payload?.deviceHash,
    );
    if (!deviceHash) {
      next(new Error('Signed device cookie required'));
      return;
    }
    if (dataStore.getActiveUnderageDeviceBlock(deviceHash)) {
      next(new Error(UNDERAGE_BLOCK_REASON));
      return;
    }
    socket.data.deviceHash = deviceHash;
    const forwardedFor = socket.handshake.headers['x-forwarded-for'];
    const forwardedAddresses =
      typeof forwardedFor === 'string'
        ? forwardedFor.split(',').map((address) => address.trim())
        : [];
    const forwardedIndex = Math.max(
      0,
      forwardedAddresses.length - config.TRUST_PROXY_HOPS,
    );
    socket.data.clientIp = normalizeClientIp(
      config.TRUST_PROXY_HOPS > 0 && forwardedAddresses.length > 0
        ? forwardedAddresses[forwardedIndex]
        : socket.handshake.address,
    );
    socket.data.clientLocation = getProxyLocation(
      socket.handshake.headers,
      config.TRUST_PROXY_HOPS > 0,
    );

    if (payload) {
      if (payload.isGuest) {
        const guest = dataStore.getGuestSummaryById(payload.sub);
        if (
          !guest ||
          guest.status === 'banned' ||
          isUserKicked(guest) ||
          isUserRestricted(guest)
        ) {
          next(new Error('Invalid or revoked guest session'));
          return;
        }
        payload.role = 'GUEST';
        payload.username = guest.username;
      } else {
        const user = dataStore.getUserById(payload.sub);
        if (
          !user ||
          payload.authVersion !== (user.authVersion ?? 0) ||
          user.status === 'banned' ||
          isUserKicked(user) ||
          isUserRestricted(user)
        ) {
          next(new Error('Invalid or revoked session'));
          return;
        }
        payload.role = user.role;
        payload.username = user.username;
      }
      socket.data.session = payload;
    }
    next();
  });

  io.on('connection', (socket: AuthedSocket) => {
    const session = socket.data.session;
    attachCommunityRoomHandlers(io, socket, session);
    const maintenanceMode = dataStore.getSiteSettings().maintenanceMode;
    if (!maintenanceMode) void socket.join('public');
    if (socket.data.deviceHash) {
      void socket.join(`device:${socket.data.deviceHash}`);
    }

    if (session) {
      void socket.join(`auth-user:${session.sub}`);
      if (!session.isGuest && socket.data.clientIp) {
        void dataStore
          .updateUser(session.sub, (user) => {
            user.lastAccessIp = socket.data.clientIp;
            if (socket.data.clientLocation) {
              user.lastAccessLocation = socket.data.clientLocation;
            }
            user.lastAccessAt = new Date().toISOString();
            recordClientIpAccess(
              user,
              socket.data.clientIp,
              socket.data.clientLocation,
              user.lastAccessAt,
            );
          })
          .catch((error: unknown) => {
            console.error('Could not record the account access IP.', error);
          });
      }
      const staffRoomAllowed = canAccessStaffRoom(session);
      if (!maintenanceMode || staffRoomAllowed) {
        void socket.join(`user:${session.sub}`);
      }
      const durableUser = session.isGuest
        ? undefined
        : dataStore.getUserById(session.sub);

      if (!maintenanceMode) {
        const presence: OnlineUserPresence = {
          userId: session.sub,
          username: durableUser?.username ?? session.username,
          role: durableUser?.role ?? session.role,
          gender: durableUser?.gender ?? session.gender,
          femaleVerificationStatus:
            durableUser?.gender === 'WOMAN' &&
            durableUser.profilePrivacy?.showGender !== false
              ? (durableUser.femaleVerificationStatus ?? 'unverified')
              : undefined,
          rewardTier: durableUser?.rewardTier ?? 'BRONZE',
          avatarUrl: durableUser?.avatarUrl ?? '',
          avatarCrop: durableUser?.avatarCrop,
          tagline:
            durableUser?.tagline ?? (session.isGuest ? 'Guest visitor' : ''),
          status: durableUser?.status ?? 'active',
          chatDisplay: getPublicChatDisplayPreferences(
            durableUser?.preferences,
          ),
          isGuest: session.isGuest,
          connectedAt: new Date().toISOString(),
        };

        const wasOnline = publicRoom.isUserOnline(presence.userId);
        publicRoom.registerSocket(socket.id, presence);
        if (!wasOnline) {
          io.to('public').emit('presence:joined', presence);
          broadcastPublicJoinNotice(io, presence.userId, presence.username);
          void (async () => {
            await socket.join(`user:${session.sub}`);
            const totalUnread = await dataStore.getTotalUnreadPmCountOnDemand(
              session.sub,
            );
            let after: { createdAt: string; id: string } | undefined;
            while (socket.connected) {
              const pendingMessages =
                await dataStore.listPendingPrivateMessages(
                  session.sub,
                  100,
                  after,
                );
              if (pendingMessages.length === 0) break;
              for (const message of pendingMessages) {
                dataStore.registerPrivateMessageForDelivery(message);
                const messageSender =
                  dataStore.getPublicUserSummaryById(message.senderId) ??
                  dataStore.getGuestSummaryById(message.senderId) ??
                  (
                    await dataStore.getConversationForParticipants(
                      message.senderId,
                      message.recipientId,
                    )
                  )?.participantSummaries?.[message.senderId];
                socket.emit('pm:receive', {
                  message,
                  ...(messageSender ? { sender: messageSender } : {}),
                  ...(message.clientMessageId
                    ? { clientMessageId: message.clientMessageId }
                    : {}),
                  totalUnread,
                });
              }
              const last = pendingMessages[pendingMessages.length - 1]!;
              after = { createdAt: last.createdAt, id: last.id };
              if (pendingMessages.length < 100) break;
            }
          })().catch((error) =>
            console.error('Unable to recover pending private messages:', error),
          );
        }
      }

      if (staffRoomAllowed) {
        void socket.join('staffs');
        socket.emit('staff-room:history', staffRoom.getMessages());
      }
    }
    attachPartyGamesSocket(io, socket);

    const skipInitialHistory =
      socket.handshake.auth?.skipInitialHistory === true;
    if (!maintenanceMode) {
      if (!skipInitialHistory) {
        socket.emit('public:history', publicRoom.getMessages());
      }
      socket.emit('presence:update', publicRoom.listOnlineUsers());
      socket.emit('typing:update', publicRoom.listTypingUsers());
    }

    socket.on('public:join', async () => {
      if (
        dataStore.getSiteSettings().maintenanceMode ||
        socket.rooms.has('public')
      ) {
        return;
      }
      await socket.join('public');
      if (session) {
        const durableUser = session.isGuest
          ? undefined
          : dataStore.getUserById(session.sub);
        const presence: OnlineUserPresence = {
          userId: session.sub,
          username: durableUser?.username ?? session.username,
          role: durableUser?.role ?? session.role,
          gender: durableUser?.gender ?? session.gender,
          femaleVerificationStatus:
            durableUser?.gender === 'WOMAN' &&
            durableUser.profilePrivacy?.showGender !== false
              ? (durableUser.femaleVerificationStatus ?? 'unverified')
              : undefined,
          rewardTier: durableUser?.rewardTier ?? 'BRONZE',
          avatarUrl: durableUser?.avatarUrl ?? '',
          avatarCrop: durableUser?.avatarCrop,
          tagline:
            durableUser?.tagline ?? (session.isGuest ? 'Guest visitor' : ''),
          status: durableUser?.status ?? 'active',
          chatDisplay: getPublicChatDisplayPreferences(
            durableUser?.preferences,
          ),
          isGuest: session.isGuest,
          connectedAt: new Date().toISOString(),
        };
        const wasOnline = publicRoom.isUserOnline(presence.userId);
        publicRoom.registerSocket(socket.id, presence);
        if (!wasOnline) {
          io.to('public').emit('presence:joined', presence);
          broadcastPublicJoinNotice(io, presence.userId, presence.username);
        }
      }
      socket.emit('public:history', publicRoom.getMessages());
      socket.emit('presence:update', publicRoom.listOnlineUsers());
      socket.emit('typing:update', publicRoom.listTypingUsers());
    });

    socket.on(
      'staff-room:join',
      (ack?: (result: { ok: boolean; error?: string }) => void) => {
        if (!canAccessStaffRoom(session)) {
          ack?.({ ok: false, error: 'Staff-room access is not available' });
          return;
        }
        void socket.join('staffs');
        socket.emit('staff-room:history', staffRoom.getMessages());
        ack?.({ ok: true });
      },
    );

    socket.on(
      'staff-room:send',
      (
        rawPayload: unknown,
        ack?: (result: { ok: boolean; error?: string }) => void,
      ) => {
        if (!canAccessStaffRoom(session) || !session) {
          ack?.({ ok: false, error: 'Staff-room access is not available' });
          return;
        }
        if (!staffRoomMessageLimiter.consume(session.sub, 20, 60_000)) {
          ack?.({
            ok: false,
            error: 'Staff-room message limit reached. Try again shortly.',
          });
          return;
        }
        const text =
          rawPayload &&
          typeof rawPayload === 'object' &&
          'text' in rawPayload &&
          typeof rawPayload.text === 'string'
            ? rawPayload.text.trim()
            : '';
        if (!text || text.length > 1000) {
          ack?.({ ok: false, error: 'Enter a message up to 1000 characters' });
          return;
        }
        const user = dataStore.getUserById(session.sub);
        if (!user) {
          ack?.({ ok: false, error: 'Account no longer exists' });
          return;
        }
        const message = staffRoom.appendMessage({
          senderId: user.id,
          senderUsername: user.username,
          senderRole: user.role,
          text,
        });
        io.to('staffs').emit('staff-room:message', message);
        ack?.({ ok: true });
      },
    );

    socket.on('public:typing', (isTyping: unknown) => {
      if (!session || dataStore.getSiteSettings().maintenanceMode) return;
      publicRoom.setTyping(session.sub, session.username, Boolean(isTyping));
      io.to('public').emit('typing:update', publicRoom.listTypingUsers());
    });

    socket.on(
      'public:send',
      async (
        rawPayload: unknown,
        ack?: (res: {
          ok: boolean;
          error?: string;
          messageId?: string;
        }) => void,
      ) => {
        if (!session) {
          ack?.({ ok: false, error: 'Sign in or enter as guest to chat' });
          return;
        }
        if (dataStore.getSiteSettings().maintenanceMode) {
          ack?.({ ok: false, error: 'The public lounge is under maintenance' });
          return;
        }
        const result = await processPublicMessageSend(
          io,
          {
            userId: session.sub,
            username: session.username,
            role: session.role,
            isGuest: session.isGuest,
          },
          rawPayload,
        );
        if (!result.ok) {
          ack?.({ ok: false, error: result.error });
          return;
        }
        ack?.({ ok: true, messageId: result.message?.id });
      },
    );

    socket.on(
      'public:like',
      async (
        payload: { messageId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        if (dataStore.getSiteSettings().maintenanceMode) {
          ack?.({ ok: false, error: 'The public lounge is under maintenance' });
          return;
        }
        if (!session) {
          ack?.({ ok: false, error: 'Sign in to like messages' });
          return;
        }
        if (session.isGuest) {
          ack?.({ ok: false, error: 'Create an account to like messages' });
          return;
        }
        if (!payload?.messageId) return;
        const targetMsg = publicRoom.getMessageById(payload.messageId);
        if (!targetMsg) {
          ack?.({ ok: false, error: 'Message no longer in buffer' });
          return;
        }
        if (targetMsg.senderId === session.sub) {
          ack?.({ ok: false, error: 'Cannot like your own message' });
          return;
        }
        if (!isLikeEligibleMessage(targetMsg)) {
          ack?.({
            ok: false,
            error: 'Only messages with stickers, GIFs, or media can be liked',
          });
          return;
        }
        if (!likeLimiter.consume(`like:${session.sub}`, 15, 30_000)) {
          ack?.({ ok: false, error: 'Like cooldown active' });
          return;
        }

        const result = publicRoom.toggleLike(payload.messageId, session.sub);
        if (!result) return;

        if (result.liked && !targetMsg.senderId.startsWith('guest_')) {
          const rewardConfig = dataStore.getRewardConfig();
          await dataStore.updateUser(targetMsg.senderId, (u) => {
            u.likesReceived += 1;
          });
          await dataStore.awardBoundedGold(
            targetMsg.senderId,
            rewardConfig.goldPerLikeReceived,
          );
        } else if (!result.liked && !targetMsg.senderId.startsWith('guest_')) {
          await dataStore.updateUser(targetMsg.senderId, (u) => {
            u.likesReceived = Math.max(0, u.likesReceived - 1);
          });
        }

        if (!targetMsg.senderId.startsWith('guest_')) {
          const sender = dataStore.getUserById(targetMsg.senderId);
          if (sender) {
            io.to('public').emit('user:likes_updated', {
              userId: sender.id,
              likesReceived: sender.likesReceived,
            });
          }
        }
        io.to('public').emit('public:message_updated', result.message);
        ack?.({ ok: true });
      },
    );

    socket.on(
      'public:delete',
      async (
        payload: { messageId?: string },
        ack?: (res: { ok: boolean; error?: string }) => void,
      ) => {
        if (dataStore.getSiteSettings().maintenanceMode) {
          ack?.({ ok: false, error: 'The public lounge is under maintenance' });
          return;
        }
        if (!session || !payload?.messageId) {
          ack?.({ ok: false, error: 'Unauthorized' });
          return;
        }
        const msg = publicRoom.getMessageById(payload.messageId);
        if (!msg) {
          ack?.({ ok: false, error: 'Message not found' });
          return;
        }

        const durableUser = session.isGuest
          ? undefined
          : dataStore.getUserById(session.sub);
        const actorRole = durableUser?.role ?? session.role;

        if (actorRole !== 'OWNER' && actorRole !== 'ADMIN') {
          ack?.({
            ok: false,
            error: 'Only owners and admins can delete lounge messages',
          });
          return;
        }
        if (msg.senderId !== session.sub) {
          await dataStore.recordAudit({
            actorId: session.sub,
            actorUsername: session.username,
            actorRole,
            targetId: msg.senderId,
            targetUsername: msg.senderUsername,
            action: 'PUBLIC_MESSAGE_DELETED',
            details: `Deleted message from ${msg.senderUsername}: "${msg.text.slice(0, 60)}"`,
          });
        }

        try {
          await dataStore.deleteArchivedPublicMessage(payload.messageId);
        } catch (error) {
          console.error(
            'Failed to delete archived public lounge message:',
            error,
          );
          ack?.({
            ok: false,
            error: 'Could not delete the message from the chat archive',
          });
          return;
        }
        publicRoom.deleteMessage(payload.messageId);
        io.to('public').emit('public:message_deleted', {
          messageId: payload.messageId,
        });
        ack?.({ ok: true });
      },
    );

    socket.on(
      'pm:typing',
      (payload: { peerId?: string; isTyping?: boolean }) => {
        if (dataStore.getSiteSettings().maintenanceMode) return;
        if (!session || !payload?.peerId) return;
        const sender =
          dataStore.getUserById(session.sub) ??
          (session.isGuest
            ? dataStore.getGuestSummaryById(session.sub)
            : undefined);
        const role = sender?.role ?? session.role;
        if (
          !hasPermission(role, 'pm:access', dataStore.getPermissionMatrix())
        ) {
          return;
        }
        if (sender && (isUserMuted(sender) || isUserRestricted(sender))) {
          return;
        }
        if (!sender) return;
        io.to(`user:${payload.peerId}`).emit('pm:typing', {
          fromUserId: session.sub,
          isTyping: Boolean(payload.isTyping),
        });
      },
    );

    socket.on(
      'pm:send',
      async (
        raw: {
          peerId?: string;
          text?: string;
          clientMessageId?: string;
          replyToId?: string;
        },
        ack?: (res: {
          ok: boolean;
          error?: string;
          message?: import('../domain/types.js').PrivateMessageItem;
          clientMessageId?: string;
        }) => void,
      ) => {
        try {
          if (dataStore.getSiteSettings().maintenanceMode) {
            ack?.({
              ok: false,
              error: 'Private messaging is paused during maintenance',
            });
            return;
          }
          if (
            !session ||
            !hasPermission(
              dataStore.getUserById(session.sub)?.role ?? session.role,
              'pm:access',
              dataStore.getPermissionMatrix(),
            )
          ) {
            ack?.({
              ok: false,
              error: 'Forbidden: missing permission "pm:access"',
            });
            return;
          }
          const peerId = typeof raw?.peerId === 'string' ? raw.peerId : '';
          const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
          if (!peerId || !text || text.length > 1000) {
            ack?.({ ok: false, error: 'Recipient and message are required' });
            return;
          }
          const peerAccount = dataStore.getUserById(peerId);
          const peer = dataStore.getPublicUserSummaryById(peerId);
          if (!peer || peer.status === 'banned') {
            ack?.({ ok: false, error: 'Recipient unavailable' });
            return;
          }
          const peerIsOnline = publicRoom.isUserOnline(peer.id);
          const senderAccount = dataStore.getUserById(session.sub);
          const sender = senderAccount
            ? toPublicUser(senderAccount)
            : dataStore.getGuestSummaryById(session.sub);
          if (!sender) {
            ack?.({ ok: false, error: 'Sender not found' });
            return;
          }
          if (peer.id === sender.id) {
            ack?.({ ok: false, error: 'Cannot message yourself' });
            return;
          }
          if (
            senderAccount &&
            (senderAccount.status === 'banned' ||
              isUserKicked(senderAccount) ||
              (senderAccount.authVersion ?? 0) !== (session.authVersion ?? 0))
          ) {
            ack?.({ ok: false, error: 'Session expired; sign in again' });
            return;
          }
          if (dataStore.areUsersIgnoring(sender.id, peer.id)) {
            ack?.({ ok: false, error: 'Recipient unavailable' });
            return;
          }
          if (isUserMuted(sender)) {
            ack?.({
              ok: false,
              error:
                senderAccount?.restrictionReason ??
                sender.restrictionReason ??
                'Your account is temporarily muted',
            });
            return;
          }
          if (isUserRestricted(sender)) {
            ack?.({
              ok: false,
              error:
                senderAccount?.restrictionReason ??
                sender.restrictionReason ??
                'Your account is temporarily restricted',
            });
            return;
          }
          if (
            (senderAccount && !senderAccount.preferences.privateChatEnabled) ||
            (peerAccount && !peerAccount.preferences.privateChatEnabled)
          ) {
            ack?.({
              ok: false,
              error: 'Private chat is disabled for this account',
            });
            return;
          }
          if (
            (senderAccount?.childSafety?.privateMessagesFromFriendsOnly ||
              peerAccount?.childSafety?.privateMessagesFromFriendsOnly) &&
            !dataStore.areFriends(sender.id, peer.id)
          ) {
            ack?.({
              ok: false,
              error:
                'Private messages are limited to accepted friends for this account',
            });
            return;
          }
          if (!consumePrivateMessageRateLimit(sender.id)) {
            ack?.({
              ok: false,
              error: 'Slow down — private message rate limit reached',
            });
            return;
          }
          const siteSettings = dataStore.getSiteSettings();
          const attachments = parseSafeAttachmentsFromText(text, {
            allowExternalMediaUrls: siteSettings.allowExternalMediaUrls,
            allowYouTubeEmbeds: siteSettings.allowYouTubeEmbeds,
          });
          let replyTo: import('../domain/types.js').ReplyRef | undefined;
          const replyToId =
            typeof raw?.replyToId === 'string' && raw.replyToId.length <= 80
              ? raw.replyToId
              : '';
          if (replyToId) {
            const targetMessage = peerIsOnline
              ? dataStore.getCachedPrivateMessageById(
                  sender.id,
                  peer.id,
                  replyToId,
                )
              : await dataStore.getPrivateMessageById(
                  sender.id,
                  peer.id,
                  replyToId,
                );
            if (!targetMessage) {
              ack?.({ ok: false, error: 'Reply target is unavailable' });
              return;
            }
            replyTo = {
              messageId: targetMessage.id,
              senderUsername:
                dataStore.getPublicUserSummaryById(targetMessage.senderId)
                  ?.username ?? 'Member',
              excerpt: targetMessage.text.slice(0, 80) || '[Media]',
              attachments: targetMessage.attachments.map((item) => ({
                ...item,
              })),
            };
          }
          const clientMessageId =
            typeof raw?.clientMessageId === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              raw.clientMessageId,
            )
              ? raw.clientMessageId
              : randomUUID();
          if (peerIsOnline) {
            await dataStore.getConversationForParticipants(sender.id, peer.id);
            const realtime = dataStore.createRealtimePrivateMessage(
              sender.id,
              peer.id,
              text,
              attachments,
              replyTo,
              clientMessageId,
              {
                [sender.id]: sender,
                [peer.id]: peer,
              },
            );
            if (realtime.reachedLevel !== null) {
              io.to(`user:${sender.id}`).emit('account:level_up', {
                level: realtime.reachedLevel,
              });
            }
            const payload = {
              message: realtime.message,
              sender,
              clientMessageId,
            };
            const deliveryStartedAt = performance.now();
            io.to(`user:${peer.id}`).emit('pm:receive', {
              ...payload,
              totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(
                peer.id,
              ),
            });
            io.to(`user:${sender.id}`).emit('pm:sent', payload);
            ack?.({ ok: true, message: realtime.message, clientMessageId });
            console.info('Private message realtime delivery', {
              messageId: realtime.message.id,
              deliveryEmitMs: Number(
                (performance.now() - deliveryStartedAt).toFixed(2),
              ),
              persistenceQueueLength:
                dataStore.getPrivateMessagePersistenceQueueLength(),
              persistenceQueued: realtime.queued,
            });
            return;
          }
          const { message, reachedLevel } = await dataStore.addPrivateMessage(
            sender.id,
            peer.id,
            text,
            attachments,
            replyTo,
            clientMessageId,
            {
              [sender.id]: sender,
              [peer.id]: peer,
            },
          );
          if (reachedLevel !== null) {
            io.to(`user:${sender.id}`).emit('account:level_up', {
              level: reachedLevel,
            });
          }
          const payload = {
            message,
            sender,
            ...(clientMessageId ? { clientMessageId } : {}),
          };
          io.to(`user:${peer.id}`).emit('pm:receive', {
            ...payload,
            totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(peer.id),
          });
          io.to(`user:${sender.id}`).emit('pm:sent', payload);
          ack?.({
            ok: true,
            message,
            ...(clientMessageId ? { clientMessageId } : {}),
          });
        } catch (error) {
          console.error('Private message socket send failed:', error);
          ack?.({
            ok: false,
            error: 'Private message could not be saved. Please retry.',
          });
        }
      },
    );

    socket.on('pm:delivered', (raw: { messageId?: string }) => {
      if (!session || typeof raw?.messageId !== 'string') return;
      const delivery = dataStore.acknowledgePrivateMessageDelivery(
        raw.messageId,
        session.sub,
      );
      if (delivery)
        io.to(`user:${delivery.senderId}`).emit('pm:delivered', {
          messageId: raw.messageId,
          deliveredAt: delivery.deliveredAt,
        });
    });

    socket.on('disconnect', () => {
      handleCommunityRoomDisconnect(io, socket.id);
      const removed = publicRoom.unregisterSocket(socket.id);
      if (removed) {
        const isOffline = !publicRoom.isUserOnline(removed.userId);
        if (isOffline) {
          io.to('public').emit('presence:left', { userId: removed.userId });
          if (!session?.isGuest) {
            void dataStore
              .updateUser(removed.userId, (user) => {
                user.lastActiveAt = new Date().toISOString();
              })
              .catch((error: unknown) => {
                console.error('Could not update last-seen activity.', error);
              });
          }
        }
        io.to('public').emit('typing:update', publicRoom.listTypingUsers());
      }
    });
  });

  // Expose helper symbol usage for clarity
  void MAX_PM_MESSAGES_PER_CONVERSATION;
}
