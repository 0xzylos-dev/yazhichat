import type { MessageAttachment, PublicMessage } from './types.js';

export const PUBLIC_VIDEO_RETENTION_MS = 2 * 60 * 60 * 1000;

export function withPublicVideoExpiry(
  attachment: MessageAttachment,
  postedAt: string,
): MessageAttachment {
  if (attachment.kind !== 'video' || attachment.expiresAt) return attachment;
  const time = Date.parse(postedAt);
  return Number.isFinite(time)
    ? {
        ...attachment,
        expiresAt: new Date(time + PUBLIC_VIDEO_RETENTION_MS).toISOString(),
      }
    : attachment;
}

export function expirePublicVideos(
  message: PublicMessage,
  now = Date.now(),
  originalReplyPostedAt?: string,
): PublicMessage {
  const normalize = (items: MessageAttachment[], postedAt: string) =>
    items
      .map((item) => withPublicVideoExpiry(item, postedAt))
      .filter(
        (item) =>
          item.kind !== 'video' ||
          !item.expiresAt ||
          Date.parse(item.expiresAt) > now,
      );
  const attachments = normalize(message.attachments, message.createdAt);
  const replyAttachments = message.replyTo?.attachments;
  // Reply snapshots carry the original video's expiry when created.
  const replyTo = replyAttachments
    ? {
        ...message.replyTo!,
        attachments: replyAttachments
          .flatMap((item) =>
            item.kind === 'video' && !item.expiresAt
              ? originalReplyPostedAt
                ? [withPublicVideoExpiry(item, originalReplyPostedAt)]
                : []
              : [item],
          )
          .filter(
            (item) =>
              item.kind !== 'video' ||
              !item.expiresAt ||
              Date.parse(item.expiresAt) > now,
          ),
      }
    : message.replyTo;
  return { ...message, attachments, ...(replyTo ? { replyTo } : {}) };
}
