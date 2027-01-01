import type { Server } from 'socket.io';
import { z } from 'zod';
import { config } from '../config.js';
import {
  hasPermission,
  isUserKicked,
  isUserMuted,
  isUserRestricted,
} from '../domain/permissions.js';
import {
  isSafeGiphyMediaUrl,
  isSafeHttpUrl,
  parseSafeAttachmentsFromText,
  SlidingWindowLimiter,
} from '../domain/security.js';
import type {
  MessageAttachment,
  PublicMessage,
  ReplyRef,
  Role,
} from '../domain/types.js';
import { dataStore } from '../store/dataStore.js';
import { GIF_CATALOG, STICKER_CATALOG } from '../store/seedData.js';
import { publicRoom } from './publicRoom.js';

const chatLimiter = new SlidingWindowLimiter();
const mentionLimiter = new SlidingWindowLimiter();
const STICKER_BY_ID = new Map(
  STICKER_CATALOG.map((sticker) => [sticker.id, sticker]),
);
const GIF_BY_URL = new Map(GIF_CATALOG.map((gif) => [gif.url, gif]));

const publicStickerSchema = z
  .object({
    stickerId: z.string().max(64).optional(),
    giphyStickerId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    stickerTitle: z.string().max(120).optional(),
    stickerAttribution: z.string().max(120).optional(),
    stickerAttributionUrl: z
      .string()
      .url()
      .max(2048)
      .refine((value) => {
        try {
          return isSafeHttpUrl(value) && new URL(value).protocol === 'https:';
        } catch {
          return false;
        }
      })
      .optional(),
    previewUrl: z
      .string()
      .url()
      .max(2048)
      .refine(isSafeGiphyMediaUrl)
      .optional(),
    position: z.number().int().min(0).max(2000),
  })
  .superRefine((sticker, context) => {
    if (Boolean(sticker.stickerId) === Boolean(sticker.giphyStickerId)) {
      context.addIssue({
        code: 'custom',
        message: 'Choose one sticker source',
        path: ['stickerId'],
      });
    }
    if (sticker.previewUrl && !sticker.giphyStickerId) {
      context.addIssue({
        code: 'custom',
        message: 'A preview URL is only valid for a GIPHY sticker',
        path: ['previewUrl'],
      });
    }
  });

export const publicMessageSchema = z
  .object({
    text: z.string().trim().max(100_000).default(''),
    stickers: z.array(publicStickerSchema).optional(),
    stickerId: z.string().max(64).optional(),
    giphyStickerId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    stickerTitle: z.string().max(120).optional(),
    stickerAttribution: z.string().max(120).optional(),
    stickerAttributionUrl: z
      .string()
      .url()
      .max(2048)
      .refine((value) => {
        try {
          return isSafeHttpUrl(value) && new URL(value).protocol === 'https:';
        } catch {
          return false;
        }
      })
      .optional(),
    stickerPreviewUrl: z
      .string()
      .url()
      .max(2048)
      .refine(isSafeGiphyMediaUrl)
      .optional(),
    stickerPosition: z.number().int().min(0).max(2000).optional(),
    gifUrl: z.string().max(2048).optional(),
    gifPreviewUrl: z
      .string()
      .url()
      .max(2048)
      .refine(isSafeGiphyMediaUrl)
      .optional(),
    gifTitle: z.string().max(120).optional(),
    giphyId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
    gifAttribution: z.string().max(120).optional(),
    gifAttributionUrl: z
      .string()
      .url()
      .max(2048)
      .refine((value) => {
        try {
          return isSafeHttpUrl(value) && new URL(value).protocol === 'https:';
        } catch {
          return false;
        }
      })
      .optional(),
    mediaIds: z.array(z.uuid()).max(4).optional(),
    replyToId: z.string().max(80).optional(),
  })
  .superRefine((payload, context) => {
    if (payload.gifUrl && payload.giphyId) {
      context.addIssue({
        code: 'custom',
        message: 'Choose one GIF source',
        path: ['giphyId'],
      });
    }
    if (payload.gifPreviewUrl && !payload.giphyId) {
      context.addIssue({
        code: 'custom',
        message: 'A preview URL is only valid for a GIPHY GIF',
        path: ['gifPreviewUrl'],
      });
    }
    if (payload.stickerPreviewUrl && !payload.giphyStickerId) {
      context.addIssue({
        code: 'custom',
        message: 'A preview URL is only valid for a GIPHY sticker',
        path: ['stickerPreviewUrl'],
      });
    }
    if (payload.giphyStickerId && payload.stickerId) {
      context.addIssue({
        code: 'custom',
        message: 'Choose one sticker source',
        path: ['giphyStickerId'],
      });
    }
    if (payload.giphyStickerId && (payload.gifUrl || payload.giphyId)) {
      context.addIssue({
        code: 'custom',
        message: 'Choose one media source',
        path: ['giphyStickerId'],
      });
    }
    if (
      payload.stickers?.length &&
      (payload.stickerId || payload.giphyStickerId)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Choose one sticker payload',
        path: ['stickers'],
      });
    }
  });

export interface PublicSendResult {
  ok: boolean;
  status: number;
  error?: string;
  message?: PublicMessage;
}

export async function processPublicMessageSend(
  io: Server,
  sender: {
    userId: string;
    username: string;
    role: Role;
    isGuest: boolean;
  },
  rawPayload: unknown,
): Promise<PublicSendResult> {
  const matrix = dataStore.getPermissionMatrix();
  const guest = sender.isGuest
    ? dataStore.getGuestSummaryById(sender.userId)
    : undefined;
  const durableUser = sender.isGuest
    ? undefined
    : dataStore.getUserById(sender.userId);
  const effectiveRole = durableUser?.role ?? sender.role;

  if (
    (sender.isGuest && !guest) ||
    (guest &&
      (guest.status === 'banned' ||
        isUserKicked(guest) ||
        isUserRestricted(guest)))
  ) {
    return {
      ok: false,
      status: 403,
      error: 'This guest session cannot send messages',
    };
  }

  if (!hasPermission(effectiveRole, 'public_chat:send', matrix)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have permission to send public messages',
    };
  }

  const siteSettings = dataStore.getSiteSettings();
  if (siteSettings.maintenanceMode) {
    return {
      ok: false,
      status: 403,
      error: 'Lounge is temporarily in maintenance mode',
    };
  }

  if (durableUser) {
    if (durableUser.status === 'banned') {
      return { ok: false, status: 403, error: 'Account suspended' };
    }
    if (isUserMuted(durableUser)) {
      return {
        ok: false,
        status: 403,
        error:
          durableUser.restrictionReason ||
          'You are currently muted in public chat',
      };
    }
  }
  if (guest && isUserMuted(guest)) {
    return {
      ok: false,
      status: 403,
      error:
        guest.restrictionReason || 'You are currently muted in public chat',
    };
  }

  const parsed = publicMessageSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return { ok: false, status: 400, error: 'Invalid message format' };
  }

  const text =
    effectiveRole === 'OWNER'
      ? parsed.data.text
      : parsed.data.text.slice(0, siteSettings.maxMessageLength);
  const mediaIds = parsed.data.mediaIds ?? [];
  if (
    !text &&
    !parsed.data.stickerId &&
    !parsed.data.giphyStickerId &&
    !parsed.data.stickers?.length &&
    !parsed.data.gifUrl &&
    !parsed.data.giphyId &&
    mediaIds.length === 0
  ) {
    return { ok: false, status: 400, error: 'Cannot send an empty message' };
  }
  if (new Set(mediaIds).size !== mediaIds.length) {
    return {
      ok: false,
      status: 400,
      error: 'Duplicate media attachments are not allowed',
    };
  }

  const slowMs = Math.max(1200, siteSettings.slowModeSeconds * 1000);
  if (
    effectiveRole !== 'OWNER' &&
    effectiveRole !== 'ADMIN' &&
    !chatLimiter.consume(
      `pub:${sender.userId}`,
      siteSettings.slowModeSeconds > 0 ? 1 : 5,
      slowMs,
    )
  ) {
    return {
      ok: false,
      status: 429,
      error: 'Rate limit active — please wait a moment before sending',
    };
  }

  const attachments: MessageAttachment[] = [];

  for (const stickerPayload of parsed.data.stickers ?? []) {
    if (stickerPayload.stickerId) {
      const sticker = STICKER_BY_ID.get(stickerPayload.stickerId);
      if (!sticker) {
        return { ok: false, status: 400, error: 'Sticker is unavailable' };
      }
      attachments.push({
        kind: 'sticker',
        url: sticker.url,
        stickerId: sticker.id,
        title: sticker.label,
        position: Math.min(stickerPayload.position, text.length),
      });
    } else if (stickerPayload.giphyStickerId) {
      attachments.push({
        kind: 'sticker',
        url: '',
        provider: 'giphy',
        providerId: stickerPayload.giphyStickerId,
        previewUrl: stickerPayload.previewUrl,
        title: stickerPayload.stickerTitle || 'Sticker',
        attribution: stickerPayload.stickerAttribution,
        attributionUrl: stickerPayload.stickerAttributionUrl,
        position: Math.min(stickerPayload.position, text.length),
      });
    }
  }

  if (parsed.data.stickerId) {
    const sticker = STICKER_BY_ID.get(parsed.data.stickerId);
    if (sticker) {
      attachments.push({
        kind: 'sticker',
        url: sticker.url,
        stickerId: sticker.id,
        title: sticker.label,
        position: Math.min(
          parsed.data.stickerPosition ?? text.length,
          text.length,
        ),
      });
    }
  }

  if (parsed.data.giphyStickerId) {
    attachments.push({
      kind: 'sticker',
      url: '',
      provider: 'giphy',
      providerId: parsed.data.giphyStickerId,
      previewUrl: parsed.data.stickerPreviewUrl,
      title: parsed.data.stickerTitle || 'Sticker',
      attribution: parsed.data.stickerAttribution,
      attributionUrl: parsed.data.stickerAttributionUrl,
      position: Math.min(
        parsed.data.stickerPosition ?? text.length,
        text.length,
      ),
    });
  }

  const giphyId = parsed.data.giphyId;
  const gifUrl = parsed.data.gifUrl;
  const catalogGif = gifUrl ? GIF_BY_URL.get(gifUrl) : undefined;
  const canSendLegacyGif =
    gifUrl !== undefined && (catalogGif !== undefined || isSafeHttpUrl(gifUrl));

  if (giphyId || canSendLegacyGif) {
    if (durableUser && isUserRestricted(durableUser)) {
      return {
        ok: false,
        status: 403,
        error: 'Media sharing is temporarily restricted on your account',
      };
    }
    if (durableUser) await dataStore.recordGifShare(durableUser.id);

    if (giphyId) {
      attachments.push({
        kind: 'gif',
        url: '',
        provider: 'giphy',
        providerId: giphyId,
        previewUrl: parsed.data.gifPreviewUrl,
        title: parsed.data.gifTitle || 'GIF',
        attribution: parsed.data.gifAttribution,
        attributionUrl: parsed.data.gifAttributionUrl,
      });
    } else if (gifUrl) {
      attachments.push({
        kind: 'gif',
        url: gifUrl,
        title: parsed.data.gifTitle || catalogGif?.title || 'GIF',
      });
    }
  }

  if (mediaIds.length > 0) {
    const canGuestSendMedia =
      sender.isGuest && Boolean(dataStore.getGuestSummaryById(sender.userId));
    if (
      (!canGuestSendMedia && !durableUser) ||
      (durableUser && isUserRestricted(durableUser))
    ) {
      return {
        ok: false,
        status: 403,
        error: 'Media sharing is unavailable for this account',
      };
    }

    for (const mediaId of mediaIds) {
      const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId);
      if (
        !media ||
        media.ownerId !== sender.userId ||
        media.mediaType !== 'public_chat' ||
        !media.mimeType
      ) {
        return {
          ok: false,
          status: 403,
          error: 'Invalid or unavailable media attachment',
        };
      }
      attachments.push({
        kind: media.mimeType.startsWith('image/')
          ? 'image'
          : media.mimeType.startsWith('audio/')
            ? 'audio'
            : 'video',
        url: media.url,
        title: media.title ?? 'Shared media',
        mimeType: media.mimeType,
      });
    }
  }

  const allowMedia = durableUser ? !isUserRestricted(durableUser) : false;
  const parsedUrls = parseSafeAttachmentsFromText(text, {
    allowExternalMediaUrls: siteSettings.allowExternalMediaUrls && allowMedia,
    allowYouTubeEmbeds: siteSettings.allowYouTubeEmbeds && allowMedia,
  });
  for (const item of parsedUrls) {
    if (!attachments.some((a) => a.url === item.url)) {
      attachments.push(item);
    }
  }

  if (!text.trim() && attachments.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Add text or an attachment before sending',
    };
  }

  const mentions = publicRoom
    .extractValidMentions(text, dataStore.listMentionUsers())
    .filter(
      (mention) => !dataStore.areUsersIgnoring(sender.userId, mention.userId),
    );
  let replyTo: ReplyRef | undefined;
  if (parsed.data.replyToId) {
    const targetMsg = publicRoom.getMessageById(parsed.data.replyToId);
    if (targetMsg) {
      replyTo = {
        messageId: targetMsg.id,
        senderUsername: targetMsg.senderUsername,
        excerpt: targetMsg.text.slice(0, 80) || '[Media]',
        attachments: targetMsg.attachments.map((attachment) => ({
          ...attachment,
        })),
      };
    }
  }

  const msg = publicRoom.createMessage({
    senderId: sender.userId,
    senderUsername: sender.username,
    senderRole: effectiveRole,
    senderGender: durableUser?.gender,
    senderTier: durableUser?.rewardTier ?? 'BRONZE',
    senderAvatarUrl: durableUser?.avatarUrl ?? '',
    senderAvatarCrop: durableUser?.avatarCrop,
    text,
    mentions,
    attachments,
    replyTo,
  });

  const deferWrites = config.NODE_ENV !== 'test';
  if (deferWrites) {
    publicRoom.appendCreatedMessage(msg);
    dataStore.enqueuePublicMessageArchive(msg);
  } else {
    try {
      await dataStore.archivePublicMessage(msg);
    } catch (error) {
      console.error('Failed to archive public lounge message:', error);
      return {
        ok: false,
        status: 503,
        error: 'Could not save your message to the chat archive. Please retry.',
      };
    }
    publicRoom.appendCreatedMessage(msg);
  }

  publicRoom.setTyping(sender.userId, sender.username, false);
  io.to('public').emit('typing:update', publicRoom.listTypingUsers());
  io.to('public').emit('public:message', msg);

  for (const mention of mentions) {
    if (mention.userId === sender.userId) continue;
    if (
      !mentionLimiter.consume(
        `mention:${sender.userId}:${mention.userId}`,
        3,
        30_000,
      )
    ) {
      continue;
    }
    io.to(`user:${mention.userId}`).emit('mention:notify', {
      messageId: msg.id,
      fromUserId: sender.userId,
      fromUsername: msg.senderUsername,
      ...(durableUser
        ? {
            fromProfile: {
              userId: durableUser.id,
              username: durableUser.username,
              role: durableUser.role,
              avatarUrl: durableUser.avatarUrl || undefined,
              avatarCrop: durableUser.avatarCrop,
              gender: durableUser.gender,
              isProfileAvailable: true,
            },
          }
        : {}),
      text: msg.text,
      createdAt: msg.createdAt,
    });
  }

  if (/(?:^|\s)@all\b/i.test(msg.text)) {
    const mentionedIds = new Set(mentions.map((m) => m.userId));
    for (const online of publicRoom.listOnlineUsers()) {
      if (online.userId === sender.userId || mentionedIds.has(online.userId)) {
        continue;
      }
      io.to(`user:${online.userId}`).emit('mention:notify', {
        messageId: msg.id,
        fromUserId: sender.userId,
        fromUsername: msg.senderUsername,
        ...(durableUser
          ? {
              fromProfile: {
                userId: durableUser.id,
                username: durableUser.username,
                role: durableUser.role,
                avatarUrl: durableUser.avatarUrl || undefined,
                avatarCrop: durableUser.avatarCrop,
                gender: durableUser.gender,
                isProfileAvailable: true,
              },
            }
          : {}),
        text: msg.text,
        createdAt: msg.createdAt,
      });
    }
  }

  if (durableUser) {
    const isValidMessage =
      text.length >= 6 ||
      attachments.some((attachment) => attachment.kind !== 'link');
    const goldAward = isValidMessage
      ? dataStore.getRewardConfig().goldPerValidMessage
      : 0;
    const reachedLevel = await dataStore.recordPublicMessageStats(
      durableUser.id,
      {
        isValidMessage,
        goldAward,
        deferFlush: deferWrites,
      },
    );
    if (reachedLevel !== null) {
      io.to(`user:${durableUser.id}`).emit('account:level_up', {
        level: reachedLevel,
      });
    }
  }

  return { ok: true, status: 201, message: msg };
}
