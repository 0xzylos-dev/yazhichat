import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { isUserMuted, isUserRestricted } from '../domain/permissions.js';
import {
  isSafeGiphyMediaUrl,
  isSafeHttpUrl,
  parseSafeAttachmentsFromText,
} from '../domain/security.js';
import { consumePrivateMessageRateLimit } from '../domain/privateMessageRateLimit.js';
import { publicRoom } from '../realtime/publicRoom.js';
import type { MessageAttachment, ReplyRef } from '../domain/types.js';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  dataStore,
  MAX_PM_MESSAGES_PER_CONVERSATION,
  toPublicUser,
} from '../store/dataStore.js';

function isSafePmAttachmentUrl(value: string): boolean {
  const isSameOriginPath =
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !value.includes('#') &&
    ![...value].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 32 || codePoint === 127;
    });

  return isSafeHttpUrl(value) || isSameOriginPath;
}

const pmAttachmentSchema = z
  .object({
    kind: z.enum([
      'sticker',
      'gif',
      'image',
      'audio',
      'video',
      'youtube',
      'link',
    ]),
    url: z.string().max(2048).default(''),
    title: z.string().max(120).optional(),
    provider: z.literal('giphy').optional(),
    providerId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    attribution: z.string().max(120).optional(),
    attributionUrl: z.string().url().max(2048).optional(),
    mimeType: z.string().max(80).optional(),
    stickerId: z.string().max(64).optional(),
    position: z.number().int().min(0).max(1000).optional(),
    youtubeId: z.string().max(20).optional(),
    previewUrl: z.string().max(2048).optional(),
  })
  .superRefine((attachment, context) => {
    if (attachment.provider === 'giphy') {
      if (
        !['gif', 'sticker'].includes(attachment.kind) ||
        !attachment.providerId ||
        attachment.url
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Invalid GIPHY attachment',
          path: ['providerId'],
        });
      }
      if (
        attachment.attributionUrl &&
        (!isSafeHttpUrl(attachment.attributionUrl) ||
          new URL(attachment.attributionUrl).protocol !== 'https:')
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Invalid GIPHY attribution URL',
          path: ['attributionUrl'],
        });
      }
      if (
        attachment.previewUrl &&
        (!isSafeGiphyMediaUrl(attachment.previewUrl) ||
          !isSafePmAttachmentUrl(attachment.previewUrl))
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Invalid GIPHY preview URL',
          path: ['previewUrl'],
        });
      }
      return;
    }

    const catalogSticker =
      attachment.kind === 'sticker' &&
      Boolean(attachment.stickerId) &&
      /^[A-Za-z0-9_-]{1,64}$/.test(attachment.stickerId ?? '');
    if (
      (!attachment.url && !catalogSticker) ||
      attachment.providerId ||
      attachment.attribution ||
      attachment.attributionUrl
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Attachment URL is required',
        path: ['url'],
      });
    }

    if (attachment.url && !isSafePmAttachmentUrl(attachment.url)) {
      context.addIssue({
        code: 'custom',
        message: 'Attachment URL must use HTTP(S) or a same-origin path',
        path: ['url'],
      });
    }

    if (
      attachment.previewUrl &&
      !isSafePmAttachmentUrl(attachment.previewUrl)
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Attachment preview URL must use HTTP(S) or a same-origin path',
        path: ['previewUrl'],
      });
    }
  });

const pmStickerSchema = pmAttachmentSchema.refine(
  (attachment) => attachment.kind === 'sticker',
  'Sticker attachment required',
);

const sendPmSchema = z
  .object({
    text: z.string().trim().max(1000).default(''),
    clientMessageId: z.uuid().optional(),
    replyToId: z.string().max(80).optional(),
    attachment: pmAttachmentSchema.optional(),
    stickers: z.array(pmStickerSchema).max(10).optional(),
  })
  .superRefine((payload, context) => {
    if (
      payload.attachment?.kind === 'sticker' &&
      (payload.stickers?.length ?? 0) >= 10
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Up to 10 stickers are allowed per message',
        path: ['stickers'],
      });
    }
  });

export function createPmRouter(io: Server): Router {
  const router = Router();

  router.use(requireAuth, requirePermission('pm:access'));

  router.get('/conversations', async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const includeDirectory = req.query.includeDirectory !== '0';
    const conversations = await dataStore.listConversationsForUserOnDemand(
      auth.sub,
    );
    const directory = includeDirectory
      ? dataStore
          .listUsers()
          .filter(
            (u) =>
              u.id !== auth.sub &&
              u.status !== 'banned' &&
              !dataStore.areUsersIgnoring(auth.sub, u.id),
          )
          .map((u) => toPublicUser(u))
      : [];

    res.json({
      conversations,
      directory,
      maxMessagesPerConversation: MAX_PM_MESSAGES_PER_CONVERSATION,
      totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(auth.sub),
    });
  });

  router.get(
    '/conversations/:peerId/messages',
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const peerId = String(req.params.peerId);
      const peerAccount = dataStore.getUserById(peerId);
      const peer = dataStore.getPublicUserSummaryById(peerId);
      if (!peer) {
        res.status(404).json({ error: 'Recipient not found' });
        return;
      }
      if (dataStore.areUsersIgnoring(auth.sub, peerId)) {
        res.status(404).json({ error: 'Conversation unavailable' });
        return;
      }
      const senderAccount = dataStore.getUserById(auth.sub);
      if (
        (senderAccount && !senderAccount.preferences.privateChatEnabled) ||
        (peerAccount && !peerAccount.preferences.privateChatEnabled)
      ) {
        res
          .status(403)
          .json({ error: 'Private chat is disabled for this account' });
        return;
      }

      const after =
        typeof req.query.after === 'string' &&
        Number.isFinite(Date.parse(req.query.after))
          ? req.query.after
          : undefined;
      const readAtPromise = dataStore.markConversationRead(auth.sub, peerId);
      const messagesPromise = dataStore.listConversationMessages(
        auth.sub,
        peerId,
        after,
      );
      const readAt = await readAtPromise;
      if (readAt) {
        io.to(`user:${peerId}`).emit('pm:read', {
          readerId: auth.sub,
          readAt,
        });
      }
      const messages = await messagesPromise;
      if (readAt) {
        for (const message of messages) {
          if (message.recipientId === auth.sub && !message.readAt) {
            message.readAt = readAt;
          }
        }
      }

      res.json({
        peer,
        messages,
        maxMessagesPerConversation: MAX_PM_MESSAGES_PER_CONVERSATION,
        totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(auth.sub),
      });
    },
  );

  router.post(
    '/conversations/:peerId/read',
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const peerId = String(req.params.peerId);
      const readAt = await dataStore.markConversationRead(auth.sub, peerId);
      if (readAt) {
        io.to(`user:${peerId}`).emit('pm:read', {
          readerId: auth.sub,
          readAt,
        });
      }
      res.json({
        ok: true,
        totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(auth.sub),
      });
    },
  );

  router.post(
    '/conversations/:peerId/clear',
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const peerId = String(req.params.peerId);
      await dataStore.clearConversationForUser(auth.sub, peerId);
      res.json({
        ok: true,
        totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(auth.sub),
      });
    },
  );

  router.delete(
    '/conversations/:peerId/messages/:messageId',
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const peerId = String(req.params.peerId);
      const messageId = String(req.params.messageId);
      if (peerId === auth.sub) {
        res.status(404).json({ error: 'Message not found' });
        return;
      }

      const deleted = await dataStore.deletePrivateMessageForSender(
        auth.sub,
        peerId,
        messageId,
      );
      if (!deleted) {
        res.status(404).json({ error: 'Message not found' });
        return;
      }

      const senderTotalUnread = await dataStore.getTotalUnreadPmCountOnDemand(
        auth.sub,
      );
      const recipientTotalUnread =
        await dataStore.getTotalUnreadPmCountOnDemand(peerId);
      const senderConversation = {
        unreadCount: deleted.conversation.unreadCounts[auth.sub] ?? 0,
        lastMessageText: deleted.conversation.lastMessageText,
        lastMessageAt: deleted.conversation.lastMessageAt,
      };
      io.to(`user:${auth.sub}`).emit('pm:message_deleted', {
        peerId,
        messageId,
        deletedBy: auth.sub,
        totalUnread: senderTotalUnread,
        conversation: senderConversation,
      });
      io.to(`user:${peerId}`).emit('pm:message_deleted', {
        peerId: auth.sub,
        messageId,
        deletedBy: auth.sub,
        totalUnread: recipientTotalUnread,
        conversation: {
          unreadCount: deleted.conversation.unreadCounts[peerId] ?? 0,
          lastMessageText: deleted.conversation.lastMessageText,
          lastMessageAt: deleted.conversation.lastMessageAt,
        },
      });

      res.json({
        ok: true,
        totalUnread: senderTotalUnread,
        conversation: senderConversation,
      });
    },
  );

  router.delete(
    '/conversations/:peerId',
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const peerId = String(req.params.peerId);
      if (peerId === auth.sub || !dataStore.getPublicUserSummaryById(peerId)) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      const deleted = await dataStore.deleteConversationForParticipants(
        auth.sub,
        peerId,
      );
      if (!deleted) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      const ownerUnread = await dataStore.getTotalUnreadPmCountOnDemand(
        auth.sub,
      );
      const peerUnread = await dataStore.getTotalUnreadPmCountOnDemand(peerId);
      io.to(`user:${auth.sub}`).emit('pm:conversation_deleted', {
        peerId,
        deletedBy: auth.sub,
        totalUnread: ownerUnread,
      });
      io.to(`user:${peerId}`).emit('pm:conversation_deleted', {
        peerId: auth.sub,
        deletedBy: auth.sub,
        totalUnread: peerUnread,
      });

      res.json({
        ok: true,
        totalUnread: ownerUnread,
      });
    },
  );

  router.post(
    '/conversations/:peerId/messages',
    async (req: AuthenticatedRequest, res) => {
      const routeStartedAt = performance.now();
      const auth = req.auth!;
      const senderAccount = dataStore.getUserById(auth.sub);
      const sender = senderAccount
        ? toPublicUser(senderAccount)
        : dataStore.getGuestSummaryById(auth.sub);
      if (!sender) {
        res.status(401).json({ error: 'Account not found' });
        return;
      }

      if (senderAccount && isUserMuted(senderAccount)) {
        res.status(403).json({
          error:
            senderAccount.restrictionReason ||
            'Your account is temporarily muted',
        });
        return;
      }

      if (senderAccount && isUserRestricted(senderAccount)) {
        res.status(403).json({
          error:
            senderAccount.restrictionReason ||
            'Your account is temporarily restricted',
        });
        return;
      }

      if (!consumePrivateMessageRateLimit(sender.id)) {
        res
          .status(429)
          .json({ error: 'Slow down — private message rate limit reached' });
        return;
      }

      const peerId = String(req.params.peerId);
      if (peerId === sender.id) {
        res
          .status(400)
          .json({ error: 'Cannot start a private conversation with yourself' });
        return;
      }

      const peerAccount = dataStore.getUserById(peerId);
      const peer = dataStore.getPublicUserSummaryById(peerId);
      if (!peer || peer.status === 'banned') {
        res.status(404).json({ error: 'Recipient unavailable' });
        return;
      }
      const peerIsOnline = publicRoom.isUserOnline(peer.id);
      if (dataStore.areUsersIgnoring(sender.id, peer.id)) {
        res.status(404).json({ error: 'Recipient unavailable' });
        return;
      }
      if (
        (senderAccount && !senderAccount.preferences.privateChatEnabled) ||
        (peerAccount && !peerAccount.preferences.privateChatEnabled)
      ) {
        res
          .status(403)
          .json({ error: 'Private chat is disabled for this account' });
        return;
      }
      if (
        (senderAccount?.childSafety?.privateMessagesFromFriendsOnly ||
          peerAccount?.childSafety?.privateMessagesFromFriendsOnly) &&
        !dataStore.areFriends(sender.id, peer.id)
      ) {
        res.status(403).json({
          error:
            'Private messages are limited to accepted friends for this account',
        });
        return;
      }

      const parsed = sendPmSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid private message payload' });
        return;
      }

      if (
        !parsed.data.text &&
        !parsed.data.attachment &&
        !parsed.data.stickers?.length
      ) {
        res
          .status(400)
          .json({ error: 'Message text or attachment is required' });
        return;
      }

      const siteSettings = dataStore.getSiteSettings();
      const attachments: MessageAttachment[] = [];
      if (parsed.data.attachment) {
        attachments.push(parsed.data.attachment);
      }
      attachments.push(...(parsed.data.stickers ?? []));
      const autoAttachments = parseSafeAttachmentsFromText(parsed.data.text, {
        allowExternalMediaUrls: siteSettings.allowExternalMediaUrls,
        allowYouTubeEmbeds: siteSettings.allowYouTubeEmbeds,
      });
      for (const item of autoAttachments) {
        if (!attachments.some((a) => a.url === item.url)) {
          attachments.push(item);
        }
      }

      let replyTo: ReplyRef | undefined;
      if (parsed.data.replyToId) {
        const targetMessage = peerIsOnline
          ? dataStore.getCachedPrivateMessageById(
              sender.id,
              peer.id,
              parsed.data.replyToId,
            )
          : await dataStore.getPrivateMessageById(
              sender.id,
              peer.id,
              parsed.data.replyToId,
            );
        if (!targetMessage) {
          res.status(400).json({ error: 'Reply target is unavailable' });
          return;
        }
        replyTo = {
          messageId: targetMessage.id,
          senderUsername:
            dataStore.getPublicUserSummaryById(targetMessage.senderId)
              ?.username ?? 'Member',
          excerpt: targetMessage.text.slice(0, 80) || '[Media]',
          attachments: targetMessage.attachments.map((item) => ({ ...item })),
        };
      }

      const clientMessageId = parsed.data.clientMessageId ?? randomUUID();
      if (peerIsOnline) {
        await dataStore.getConversationForParticipants(sender.id, peer.id);
        const deliveryStartedAt = performance.now();
        const realtime = dataStore.createRealtimePrivateMessage(
          sender.id,
          peer.id,
          parsed.data.text,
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
        const payload = { message: realtime.message, sender, clientMessageId };
        io.to(`user:${peer.id}`).emit('pm:receive', {
          ...payload,
          totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(peer.id),
        });
        io.to(`user:${sender.id}`).emit('pm:sent', payload);
        res.setHeader(
          'Server-Timing',
          `pm_delivery;dur=${(performance.now() - deliveryStartedAt).toFixed(1)}`,
        );
        res.status(201).json({ message: realtime.message, clientMessageId });
        return;
      }

      const storeStartedAt = performance.now();
      const { message, reachedLevel } = await dataStore.addPrivateMessage(
        sender.id,
        peer.id,
        parsed.data.text,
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
      const storeDurationMs = performance.now() - storeStartedAt;
      res.setHeader(
        'Server-Timing',
        `pm_store;dur=${storeDurationMs.toFixed(1)}, pm_route;dur=${(performance.now() - routeStartedAt).toFixed(1)}`,
      );

      const payload = {
        message,
        sender,
        clientMessageId,
      };

      io.to(`user:${peer.id}`).emit('pm:receive', {
        ...payload,
        totalUnread: await dataStore.getTotalUnreadPmCountOnDemand(peer.id),
      });
      io.to(`user:${sender.id}`).emit('pm:sent', payload);

      res.status(201).json({
        message,
        clientMessageId,
      });
    },
  );

  return router;
}
