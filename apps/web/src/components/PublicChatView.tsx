import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowDown,
  Ban,
  Flag,
  Heart,
  Image as ImageIcon,
  Link2,
  LogIn,
  MessageSquarePlus,
  MoreHorizontal,
  Music2,
  Plus,
  Play,
  Radio,
  Reply,
  Send,
  ShieldAlert,
  Sticker,
  Trash2,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import { removeEmbeddedMediaUrls } from '../lib/chatMessageText';
import {
  EmojiComposerIcon,
  GiphyComposerIcon,
  StickerComposerIcon,
  YouTubeComposerIcon,
} from './ChatComposerIcons';
import {
  getInputCaretOverlayPosition,
  scrollInputCaretIntoView,
} from '../lib/scrollInputCaretIntoView';
import {
  GIPHY_STICKER_PACK,
  getNocturneStickerUrl,
  getStickerCode,
  MAX_STICKERS_PER_MESSAGE,
  serializeStickerTokens,
  splitTextWithInlineStickers,
  updateStickerTokenPositions,
  type SelectedStickerToken,
  type StickerDraft,
} from '../lib/stickerDraft';
import {
  getChatMediaUploadCategory,
  getChatMediaUploadError,
  uploadChatMediaWithPresign,
  type UploadedChatMedia,
} from '../lib/chatMediaUpload';
import { GiphyPicker, type GiphySelection } from './GiphyPicker';
import { ComposerMessageInput } from './ComposerMessageInput';
import { getEditableSelection } from '../lib/editableText';
import { MediaUploadErrorDialog } from './MediaUploadErrorDialog';
import { MediaTransferIndicator } from './MediaTransferIndicator';
import {
  recordRecentMedia,
  WhatsAppMediaPicker,
} from './WhatsAppMediaPicker';
import {
  AUTHORITY_LEVEL,
  CHAT_TEXT_FONT_FAMILIES,
  DEFAULT_CHAT_DISPLAY_PREFERENCES,
  getChatTextAppearanceStyle,
  getChatTextColorStyle,
  getChatWallTextColor,
  type ChatDisplayPreferences,
  type OnlineUserPresence,
  type PublicJoinNotice,
  type PublicMessage,
  type PublicUserSummary,
  type Role,
  type SessionState,
  type SiteSettingsData,
  type MessageAttachment,
  type StickerPackItem,
} from '../types';
import { AttachmentCard } from './AttachmentCard';
import { StickerPackSwipeArea, StickerPackTabs } from './StickerPackTabs';
import { VoiceMessageRecorder } from './VoiceMessageRecorder';
import {
  YouTubePlaylistPicker,
  type YouTubePlaylistItem,
} from './YouTubePlaylistPicker';
import {
  MemberDirectoryPanel,
  type MemberDirectoryUser,
} from './MemberDirectoryPanel';
import { RoleBadge, UserAvatar } from './RoleBadge';
import { UserRankBadge } from './UserRankBadge';
import { MutedChatNotice } from './MutedChatNotice';

const STAFF_ROLES = new Set<Role>([
  'OWNER',
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
]);
const EmojiPicker = lazy(() => import('emoji-picker-react'));

const MAX_MEDIA_ATTACHMENTS = 4;
const INITIAL_VISIBLE_PUBLIC_ITEMS = 70;
const PUBLIC_WINDOW_STEP = 70;

function renderRichMessageText(
  msg: PublicMessage,
  sourceText: string,
  textColor: string,
  appearance: ChatDisplayPreferences['messageAppearance'],
  gradientScale: number,
  gradientColorSpacing: number,
  myUsernameLower: string,
  onInsertMention: (username: string) => void,
) {
  const visibleText = removeEmbeddedMediaUrls(sourceText, msg.attachments);
  const mentionedUsernames = new Set(
    msg.mentions.map((m) => m.username.toLowerCase()),
  );
  const mentionNames = Array.from(
    new Set([...mentionedUsernames, myUsernameLower]),
  )
    .sort((a, b) => b.length - a.length)
    .map((username) => username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const mentionPattern =
    mentionNames.length > 0
      ? new RegExp(`(@(?:${mentionNames.join('|')}))(?=$|[^a-zA-Z0-9_])`, 'gi')
      : null;
  const parts = mentionPattern
    ? visibleText.split(mentionPattern)
    : [visibleText];

  return parts.map((part, idx) => {
    if (part.startsWith('@')) {
      const username = part.slice(1).toLowerCase();
      if (mentionedUsernames.has(username) || username === myUsernameLower) {
        const isMe = username === myUsernameLower;
        return (
          <span
            key={idx}
            className={`mention-pill ${isMe ? 'is-me' : ''}`}
            style={getChatTextAppearanceStyle(appearance)}
            onClick={() => onInsertMention(part.slice(1))}
            title={`Tap to mention @${part.slice(1)}`}
          >
            {part}
          </span>
        );
      }
    }
    return (
      <span
        key={idx}
        style={{
          ...getChatTextColorStyle(
            getChatWallTextColor(
              textColor,
              DEFAULT_CHAT_DISPLAY_PREFERENCES.messageColor,
            ),
            gradientScale,
            gradientColorSpacing,
          ),
          ...getChatTextAppearanceStyle(appearance),
        }}
      >
        {part}
      </span>
    );
  });
}

function ReplyMediaPreview({
  attachment,
  stickersById,
}: {
  attachment: MessageAttachment;
  stickersById: ReadonlyMap<string, StickerPackItem>;
}) {
  const stickerUrl =
    attachment.kind === 'sticker' && attachment.stickerId
      ? stickersById.get(attachment.stickerId)?.url
      : undefined;
  const mediaUrl =
    attachment.previewUrl ||
    stickerUrl ||
    attachment.url ||
    (attachment.provider === 'giphy' && attachment.providerId
      ? `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId)}/giphy.gif`
      : '');

  if (
    (attachment.kind === 'sticker' || attachment.kind === 'gif') &&
    mediaUrl
  ) {
    return (
      <img
        className="reply-quote-thumbnail"
        src={mediaUrl}
        alt={
          attachment.title ??
          (attachment.kind === 'sticker' ? 'Sticker' : 'GIF')
        }
        loading="lazy"
        decoding="async"
      />
    );
  }

  if (attachment.kind === 'youtube' && attachment.youtubeId) {
    return (
      <span className="reply-quote-thumbnail reply-quote-video-thumb">
        <img
          src={
            attachment.previewUrl?.startsWith('https://')
              ? attachment.previewUrl
              : `https://i.ytimg.com/vi/${attachment.youtubeId}/hqdefault.jpg`
          }
          alt=""
          loading="lazy"
          decoding="async"
        />
        <Play size={15} fill="currentColor" aria-hidden="true" />
      </span>
    );
  }

  const MediaIcon =
    attachment.kind === 'audio'
      ? Music2
      : attachment.kind === 'video'
        ? Video
        : attachment.kind === 'image'
          ? ImageIcon
          : attachment.kind === 'sticker'
            ? Sticker
            : Link2;

  return (
    <span
      className={`reply-quote-thumbnail reply-quote-media-mask is-${attachment.kind}`}
      aria-hidden="true"
    >
      <MediaIcon size={19} />
      {attachment.kind === 'video' && <Play size={9} fill="currentColor" />}
    </span>
  );
}

interface PublicMessageRowProps {
  msg: PublicMessage;
  sessionUserId: string;
  myUsernameLower: string;
  sessionIsGuest: boolean;
  socketConnected: boolean;
  canDeleteAny: boolean;
  senderChatDisplay: ChatDisplayPreferences;
  stickersById: ReadonlyMap<string, StickerPackItem>;
  replyTargetMessage?: PublicMessage;
  actionsOpen: boolean;
  actionsOpenAbove: boolean;
  messageActionsRef: RefObject<HTMLDivElement | null>;
  onOpenMemberSheet: (target: MemberSheetTarget) => void;
  onToggleLike: (messageId: string) => void;
  onInsertMention: (username: string) => void;
  onReinsertSticker: (attachment: MessageAttachment) => void;
  onToggleActions: (messageId: string, openAbove: boolean) => void;
  onCloseActions: () => void;
  onReportMessage: (msg: PublicMessage) => void;
  onReply: (msg: PublicMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  onDeleteMessage: (messageId: string) => void;
}

const PublicMessageRow = memo(function PublicMessageRow({
  msg,
  sessionUserId,
  myUsernameLower,
  sessionIsGuest,
  socketConnected,
  canDeleteAny,
  senderChatDisplay,
  stickersById,
  replyTargetMessage,
  actionsOpen,
  actionsOpenAbove,
  messageActionsRef,
  onOpenMemberSheet,
  onToggleLike,
  onInsertMention,
  onReinsertSticker,
  onToggleActions,
  onCloseActions,
  onReportMessage,
  onReply,
  onJumpToMessage,
  onDeleteMessage,
}: PublicMessageRowProps) {
  const swipeStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  const isMentionedMe =
    msg.senderId !== sessionUserId &&
    msg.mentions.some((m) => m.userId === sessionUserId);
  const isOwn = msg.senderId === sessionUserId;
  const canDelete = canDeleteAny;
  const inlineStickers = msg.attachments.filter(
    (attachment) =>
      attachment.kind === 'sticker' && Number.isInteger(attachment.position),
  );
  const canLikeMessage = msg.attachments.some((attachment) =>
    ['sticker', 'gif', 'image', 'audio', 'video'].includes(attachment.kind),
  );
  const likedByMe = msg.likedBy.includes(sessionUserId);
  const otherAttachments = msg.attachments.filter(
    (attachment) => !inlineStickers.includes(attachment),
  );
  const youtubeAttachments = otherAttachments.filter(
    (attachment) => attachment.kind === 'youtube',
  );
  const remainingAttachments = otherAttachments.filter(
    (attachment) => attachment.kind !== 'youtube',
  );

  const sortedInlineStickers =
    inlineStickers.length > 0
      ? [...inlineStickers].sort(
          (left, right) => (left.position ?? 0) - (right.position ?? 0),
        )
      : [];
  const stickerOnly =
    !msg.replyTo &&
    msg.attachments.length > 0 &&
    removeEmbeddedMediaUrls(msg.text, msg.attachments).trim().length === 0 &&
    msg.attachments.every((attachment) => attachment.kind === 'sticker');

  function handleSwipeStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select')
    ) {
      return;
    }
    swipeStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      active: false,
    };
  }

  function handleSwipeMove(event: ReactPointerEvent<HTMLDivElement>) {
    const swipe = swipeStartRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (!swipe.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx >= 0 || Math.abs(dy) > Math.abs(dx)) {
        swipeStartRef.current = null;
        return;
      }
      swipe.active = true;
      event.currentTarget.classList.add('is-swiping');
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    event.currentTarget.style.setProperty(
      '--reply-swipe-offset',
      `${Math.max(dx, -72)}px`,
    );
  }

  function handleSwipeEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const swipe = swipeStartRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    swipeStartRef.current = null;
    if (swipe.active) {
      const shouldReply = event.clientX - swipe.x <= -56;
      event.currentTarget.classList.remove('is-swiping');
      event.currentTarget.style.setProperty('--reply-swipe-offset', '0px');
      if (shouldReply) onReply(msg);
    }
  }

  function handleSwipeCancel(event: ReactPointerEvent<HTMLDivElement>) {
    swipeStartRef.current = null;
    event.currentTarget.classList.remove('is-swiping');
    event.currentTarget.style.setProperty('--reply-swipe-offset', '0px');
  }

  const replyAttachments =
    msg.replyTo?.attachments ?? replyTargetMessage?.attachments ?? [];
  const replyExcerpt = msg.replyTo
    ? removeEmbeddedMediaUrls(msg.replyTo.excerpt, replyAttachments)
    : '';

  return (
    <div
      id={`public-message-${msg.id}`}
      className={`message-card ${isMentionedMe ? 'mention-me' : ''} ${msg.replyTo ? 'has-reply' : ''} ${actionsOpen ? 'actions-open' : ''}`}
      onPointerDown={handleSwipeStart}
      onPointerMove={handleSwipeMove}
      onPointerUp={handleSwipeEnd}
      onPointerCancel={handleSwipeCancel}
    >
      <span className="message-reply-swipe-indicator" aria-hidden="true">
        <Reply size={17} />
      </span>
      <div className="message-avatar-rail">
        <button
          type="button"
          onClick={() => onOpenMemberSheet(memberSheetTargetFromMessage(msg))}
          className="message-avatar-trigger"
          title="View member options"
        >
          <UserAvatar
            src={msg.senderAvatarUrl}
            name={msg.senderUsername}
            size={36}
            role={msg.senderRole}
            gender={msg.senderGender}
            crop={msg.senderAvatarCrop}
          />
        </button>
        {canLikeMessage && !isOwn && (
          <button
            type="button"
            className={`message-like-btn${likedByMe ? ' is-liked' : ''}`}
            title={
              sessionIsGuest
                ? 'Create an account to like messages'
                : likedByMe
                  ? 'Remove your like'
                  : 'Like this media message'
            }
            aria-label={`${likedByMe ? 'Unlike' : 'Like'} media message; ${msg.likes} likes`}
            aria-pressed={likedByMe}
            disabled={sessionIsGuest || !socketConnected}
            onClick={() => onToggleLike(msg.id)}
          >
            <Heart size={13} aria-hidden="true" />
            <span>{msg.likes}</span>
          </button>
        )}
      </div>

      <div className="message-body">
        <div className="message-header">
          <button
            type="button"
            className="sender-trigger"
            style={{
              fontFamily:
                CHAT_TEXT_FONT_FAMILIES[senderChatDisplay.usernameFont],
            }}
            onClick={() => onInsertMention(msg.senderUsername)}
            title={`Tap to @mention ${msg.senderUsername}`}
          >
            <UserRankBadge
              role={msg.senderRole}
              size={18}
              className="message-rank-badge"
            />
            <span
              style={{
                ...getChatTextColorStyle(
                  getChatWallTextColor(
                    senderChatDisplay.usernameColor,
                    DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
                  ),
                  senderChatDisplay.usernameGradientScale,
                  senderChatDisplay.usernameGradientColorSpacing,
                ),
                ...getChatTextAppearanceStyle(
                  senderChatDisplay.usernameAppearance,
                ),
              }}
              className="sender-name"
            >
              {msg.senderUsername}
            </span>
          </button>
          <time className="msg-time" dateTime={msg.createdAt}>
            {new Date(msg.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </div>

        {msg.replyTo && (
          <button
            type="button"
            className="reply-quote"
            onClick={() => onJumpToMessage(msg.replyTo!.messageId)}
            aria-label={`Jump to ${msg.replyTo.senderUsername}'s original message`}
            title="Jump to original message"
          >
            <span className="reply-quote-icon">
              <Reply size={12} aria-hidden="true" />
            </span>
            <div className="reply-quote-content">
              <strong>{msg.replyTo.senderUsername}</strong>
              {replyExcerpt && replyExcerpt !== '[Media]' && (
                <span className="reply-quote-excerpt">{replyExcerpt}</span>
              )}
              {replyAttachments.length > 0 && (
                <span className="reply-quote-media-list" aria-hidden="true">
                  {replyAttachments.slice(0, 3).map((attachment, index) => (
                    <ReplyMediaPreview
                      key={`${msg.replyTo!.messageId}-reply-media-${index}`}
                      attachment={attachment}
                      stickersById={stickersById}
                    />
                  ))}
                  {replyAttachments.length > 3 && (
                    <span className="reply-quote-media-count">
                      +{replyAttachments.length - 3}
                    </span>
                  )}
                </span>
              )}
            </div>
          </button>
        )}

        {stickerOnly ? (
          <div className="sticker-only-attachments">
            {msg.attachments.map((attachment, index) => (
              <AttachmentCard
                key={`${msg.id}-sticker-${index}`}
                attachment={attachment}
                stickersById={stickersById}
                onStickerClick={() => onReinsertSticker(attachment)}
              />
            ))}
          </div>
        ) : (
          <>
            {youtubeAttachments.length > 0 && (
              <div className="msg-attachments youtube-message-attachments">
                {youtubeAttachments.map((attachment, index) => (
                  <AttachmentCard
                    key={`${msg.id}-youtube-${index}`}
                    attachment={attachment}
                    stickersById={stickersById}
                  />
                ))}
              </div>
            )}

            {(msg.text || sortedInlineStickers.length > 0) && (
              <div
                className={`message-text${sortedInlineStickers.length > 0 ? ' has-inline-stickers' : ''}${youtubeAttachments.length > 0 ? ' message-context-after-youtube' : ''}`}
                style={{
                  fontFamily:
                    CHAT_TEXT_FONT_FAMILIES[senderChatDisplay.messageFont],
                  ...getChatTextAppearanceStyle(
                    senderChatDisplay.messageAppearance,
                  ),
                }}
              >
                {sortedInlineStickers.length === 0
                  ? renderRichMessageText(
                      msg,
                      msg.text,
                      senderChatDisplay.messageColor,
                      senderChatDisplay.messageAppearance,
                      senderChatDisplay.messageGradientScale,
                      senderChatDisplay.messageGradientColorSpacing,
                      myUsernameLower,
                      onInsertMention,
                    )
                  : splitTextWithInlineStickers(
                      msg.text,
                      sortedInlineStickers,
                    ).map((part, index) =>
                      part.kind === 'text' ? (
                        <span
                          className="inline-sticker-text"
                          key={`text-${index}`}
                        >
                          {renderRichMessageText(
                            msg,
                            part.text,
                            senderChatDisplay.messageColor,
                            senderChatDisplay.messageAppearance,
                            senderChatDisplay.messageGradientScale,
                            senderChatDisplay.messageGradientColorSpacing,
                            myUsernameLower,
                            onInsertMention,
                          )}
                        </span>
                      ) : (
                        <AttachmentCard
                          key={`sticker-${index}`}
                          attachment={part.attachment}
                          stickersById={stickersById}
                          inline
                          onStickerClick={() =>
                            onReinsertSticker(part.attachment)
                          }
                        />
                      ),
                    )}
              </div>
            )}

            {remainingAttachments.length > 0 && (
              <div className="msg-attachments">
                {remainingAttachments.map((att, attIdx) => (
                  <AttachmentCard
                    key={`${msg.id}-att-${attIdx}`}
                    attachment={att}
                    stickersById={stickersById}
                    onStickerClick={() => onReinsertSticker(att)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <div
        className="msg-action-rail"
        ref={actionsOpen ? messageActionsRef : null}
      >
        <button
          type="button"
          className="mini-action-btn"
          title="Message options"
          aria-label={`Message options for ${msg.senderUsername}`}
          aria-haspopup="menu"
          aria-expanded={actionsOpen}
          onClick={(event) => {
            const trigger = event.currentTarget.getBoundingClientRect();
            onToggleActions(
              msg.id,
              trigger.top + trigger.height / 2 > window.innerHeight / 2,
            );
          }}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="mini-action-btn message-reply-action"
          title="Reply"
          aria-label={`Reply to ${msg.senderUsername}'s message`}
          onClick={() => onReply(msg)}
        >
          <Reply size={15} aria-hidden="true" />
        </button>
        {actionsOpen && (
          <div
            className="msg-action-menu"
            data-placement={actionsOpenAbove ? 'above' : 'below'}
            role="menu"
            aria-label={`Actions for ${msg.senderUsername}'s message`}
          >
            {!isOwn && msg.senderRole !== 'OWNER' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseActions();
                  onReportMessage(msg);
                }}
              >
                <Flag size={14} aria-hidden="true" />
                <span>Report</span>
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  onCloseActions();
                  onDeleteMessage(msg.id);
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

interface PublicChatViewProps {
  session: SessionState;
  socket: Socket | null;
  messages: PublicMessage[];
  joinNotices: PublicJoinNotice[];
  onlineUsers: OnlineUserPresence[];
  allUsers: PublicUserSummary[];
  siteSettings: SiteSettingsData;
  stickers: StickerPackItem[];
  showOnlineUsers: boolean;
  onCloseOnlineUsers: () => void;
  minimizedPmPeer: PublicUserSummary | null;
  minimizedPmHasUnread: boolean;
  onResumeMinimizedPmChat: () => void;
  onToggleOnlineUsers: () => void;
  onOpenProfile: (userId: string) => void;
  onOpenPm: (userId: string) => void;
  onOpenFm: () => void;
  onMessageDelivered: (msg: PublicMessage) => void;
  onReportMessage: (msg: PublicMessage) => void;
  onModerateMessage: (msg: PublicMessage) => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
  communityRoomId?: 'adults_only' | 'late_night_thoughts';
}

function canDirectlyModerateMessage(
  session: SessionState,
  targetRole: Role,
  higherStaffOnline: boolean,
): boolean {
  const role = session.user.role;
  if (
    session.isGuest ||
    targetRole === 'GUEST' ||
    AUTHORITY_LEVEL[role] <= AUTHORITY_LEVEL[targetRole]
  ) {
    return false;
  }

  const permissions = new Set(session.permissions);
  return (
    ((role === 'OWNER' || role === 'ADMIN' || role === 'MODERATOR') &&
      (permissions.has('moderation:warn') ||
        permissions.has('moderation:restrict') ||
        permissions.has('moderation:kick'))) ||
    ((role === 'OWNER' || role === 'ADMIN') &&
      permissions.has('moderation:ban')) ||
    ((role === 'OWNER' ||
      role === 'ADMIN' ||
      role === 'MODERATOR' ||
      role === 'PATROL') &&
      permissions.has('moderation:mute') &&
      (role !== 'PATROL' || !higherStaffOnline))
  );
}

interface MemberSheetTarget {
  userId: string;
  username: string;
  role: Role;
  rewardTier: PublicMessage['senderTier'];
  avatarUrl: string;
  avatarCrop?: PublicMessage['senderAvatarCrop'];
  gender?: PublicMessage['senderGender'];
  isGuest: boolean;
  message?: PublicMessage;
}

type PublicFeedItem =
  | {
      kind: 'message';
      id: string;
      createdAt: string;
      message: PublicMessage;
    }
  | {
      kind: 'join';
      id: string;
      createdAt: string;
      notice: PublicJoinNotice;
    };

function memberSheetTargetFromMessage(
  message: PublicMessage,
): MemberSheetTarget {
  return {
    userId: message.senderId,
    username: message.senderUsername,
    role: message.senderRole,
    rewardTier: message.senderTier,
    avatarUrl: message.senderAvatarUrl,
    avatarCrop: message.senderAvatarCrop,
    gender: message.senderGender,
    isGuest:
      message.senderRole === 'GUEST' || message.senderId.startsWith('guest_'),
    message,
  };
}

export function PublicChatView({
  session,
  socket,
  messages,
  joinNotices,
  onlineUsers,
  allUsers,
  siteSettings,
  stickers,
  showOnlineUsers,
  onCloseOnlineUsers,
  minimizedPmPeer,
  minimizedPmHasUnread,
  onResumeMinimizedPmChat,
  onToggleOnlineUsers,
  onOpenProfile,
  onOpenPm,
  onOpenFm,
  onMessageDelivered,
  onReportMessage,
  onModerateMessage,
  onNotify,
  communityRoomId,
}: PublicChatViewProps) {
  const composerRoomLabel =
    communityRoomId === 'adults_only'
      ? 'Private Lounge'
      : communityRoomId === 'late_night_thoughts'
        ? 'Late Night Thoughts'
        : siteSettings.roomName;
  const onlineUsersById = useMemo(() => {
    const map = new Map<string, OnlineUserPresence>();
    for (const presence of onlineUsers) {
      map.set(presence.userId, presence);
    }
    return map;
  }, [onlineUsers]);

  const chatDisplayByUserId = useMemo(() => {
    const preferences = new Map<string, ChatDisplayPreferences>();
    for (const user of allUsers) {
      preferences.set(
        user.id,
        user.chatDisplay ?? DEFAULT_CHAT_DISPLAY_PREFERENCES,
      );
    }
    for (const presence of onlineUsers) {
      if (presence.chatDisplay) {
        preferences.set(presence.userId, presence.chatDisplay);
      }
    }

    const ownPreferences = session.preferences;
    const ownDisplay = session.user.chatDisplay;
    preferences.set(session.user.id, {
      usernameColor:
        ownPreferences?.loungeUsernameColor ??
        ownDisplay?.usernameColor ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameColor,
      usernameFont:
        ownPreferences?.loungeUsernameFont ??
        ownDisplay?.usernameFont ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameFont,
      usernameAppearance:
        ownPreferences?.loungeUsernameAppearance ??
        ownDisplay?.usernameAppearance ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameAppearance,
      usernameGradientScale:
        ownPreferences?.loungeUsernameGradientScale ??
        ownDisplay?.usernameGradientScale ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientScale,
      usernameGradientColorSpacing:
        ownPreferences?.loungeUsernameGradientColorSpacing ??
        ownDisplay?.usernameGradientColorSpacing ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.usernameGradientColorSpacing,
      messageColor:
        ownPreferences?.loungeMessageColor ??
        ownDisplay?.messageColor ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageColor,
      messageFont:
        ownPreferences?.loungeMessageFont ??
        ownDisplay?.messageFont ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageFont,
      messageAppearance:
        ownPreferences?.loungeMessageAppearance ??
        ownDisplay?.messageAppearance ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageAppearance,
      messageGradientScale:
        ownPreferences?.loungeMessageGradientScale ??
        ownDisplay?.messageGradientScale ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageGradientScale,
      messageGradientColorSpacing:
        ownPreferences?.loungeMessageGradientColorSpacing ??
        ownDisplay?.messageGradientColorSpacing ??
        DEFAULT_CHAT_DISPLAY_PREFERENCES.messageGradientColorSpacing,
    });
    return preferences;
  }, [allUsers, onlineUsers, session.preferences, session.user]);

  const feedItems = useMemo<PublicFeedItem[]>(() => {
    const latestJoinByUserId = new Map<string, PublicJoinNotice>();
    for (const notice of joinNotices) {
      latestJoinByUserId.set(notice.userId, notice);
    }
    const joinItems = [...latestJoinByUserId.values()].map(
      (notice): PublicFeedItem => ({
        kind: 'join',
        id: notice.id,
        createdAt: notice.joinedAt,
        notice,
      }),
    );
    return [
      ...messages.map((message): PublicFeedItem => ({
        kind: 'message',
        id: message.id,
        createdAt: message.createdAt,
        message,
      })),
      ...joinItems,
    ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [joinNotices, messages]);

  const messagesById = useMemo(
    () => new Map(messages.map((message) => [message.id, message])),
    [messages],
  );

  const [visiblePublicCount, setVisiblePublicCount] = useState(
    INITIAL_VISIBLE_PUBLIC_ITEMS,
  );
  const visibleFeedItems = useMemo(
    () =>
      feedItems.length <= visiblePublicCount
        ? feedItems
        : feedItems.slice(-visiblePublicCount),
    [feedItems, visiblePublicCount],
  );
  const hiddenPublicCount = Math.max(
    0,
    feedItems.length - visibleFeedItems.length,
  );

  function showOlderMessages() {
    const el = feedRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    setVisiblePublicCount((count) => count + PUBLIC_WINDOW_STEP);
    if (el) {
      window.requestAnimationFrame(() => {
        const delta = el.scrollHeight - prevScrollHeight;
        if (delta > 0) el.scrollTop += delta;
      });
    }
  }

  const jumpToMessage = useCallback(
    (messageId: string) => {
      const targetIndex = feedItems.findIndex(
        (item) => item.kind === 'message' && item.message.id === messageId,
      );
      if (targetIndex < 0) return;

      const requiredVisibleCount = feedItems.length - targetIndex;
      if (requiredVisibleCount > visiblePublicCount) {
        setVisiblePublicCount(requiredVisibleCount);
      }

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const target = document.getElementById(`public-message-${messageId}`);
          if (!target) return;
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('message-jump-highlight');
          window.setTimeout(
            () => target.classList.remove('message-jump-highlight'),
            1500,
          );
        });
      });
    },
    [feedItems, visiblePublicCount],
  );

  const [text, setText] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [visualCaretX, setVisualCaretX] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaSending, setMediaSending] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaSelectionError, setMediaSelectionError] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<UploadedChatMedia[]>([]);
  const [activePopover, setActivePopover] = useState<
    'emoji' | 'sticker' | 'gif' | 'youtube' | null
  >(null);
  const [selectedStickerPack, setSelectedStickerPack] = useState('');
  const [selectedStickerTokens, setSelectedStickerTokens] = useState<
    SelectedStickerToken[]
  >([]);
  const [replyTo, setReplyTo] = useState<PublicMessage | null>(null);
  const [openMessageActionsId, setOpenMessageActionsId] = useState<
    string | null
  >(null);
  const [messageActionsOpenAbove, setMessageActionsOpenAbove] = useState(false);
  const [memberSheetTarget, setMemberSheetTarget] =
    useState<MemberSheetTarget | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const mediaUploadControllerRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);
  const composerSelectionRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  const messageActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => mediaUploadControllerRef.current?.abort(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const allFilesInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  const canDeleteAny =
    session.user.role === 'OWNER' || session.user.role === 'ADMIN';
  const isMuted = session.user.status === 'muted';
  const higherStaffOnline = onlineUsers.some(
    (user) =>
      !user.isGuest &&
      user.status !== 'banned' &&
      ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
  );
  const canModerateMemberSheetTarget = Boolean(
    memberSheetTarget?.message &&
    canDirectlyModerateMessage(
      session,
      memberSheetTarget.role,
      higherStaffOnline,
    ),
  );

  useEffect(() => {
    if (isMuted) setActivePopover(null);
  }, [isMuted]);

  useEffect(() => {
    if (!activePopover) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (['emoji', 'sticker', 'gif'].includes(activePopover)) return;
      if (
        event.target instanceof Node &&
        !composerRef.current?.contains(event.target) &&
        !(
          event.target instanceof Element &&
          event.target.closest('.youtube-playlist-menu')
        )
      ) {
        setActivePopover(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (['emoji', 'sticker', 'gif'].includes(activePopover)) {
        closeComposerPopover();
      } else {
        setActivePopover(null);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [activePopover]);

  function toggleComposerPopover(popover: NonNullable<typeof activePopover>) {
    const nextPopover = activePopover === popover ? null : popover;
    if (nextPopover && ['emoji', 'sticker', 'gif'].includes(nextPopover)) {
      const focusedElement = document.activeElement;
      rememberComposerSelection();
      if (
        focusedElement instanceof HTMLElement &&
        composerRef.current?.contains(focusedElement)
      ) {
        focusedElement.blur();
      }
    }
    if (!nextPopover && ['emoji', 'sticker', 'gif'].includes(popover)) {
      closeComposerPopover();
    } else {
      setActivePopover(nextPopover);
    }
  }

  function rememberComposerSelection() {
    const input = messageInputRef.current;
    if (input) composerSelectionRef.current = getEditableSelection(input);
  }

  function closeComposerPopover() {
    setActivePopover(null);
    setVisualCaretX(null);
    window.requestAnimationFrame(() => {
      const input = messageInputRef.current;
      if (!input || input.disabled) return;
      const end = input.value.length;
      input.setSelectionRange(end, end);
      scrollInputCaretIntoView(input, end);
    });
  }

  function showComposerCaretAt(cursor: number) {
    composerSelectionRef.current = { start: cursor, end: cursor };
    window.requestAnimationFrame(() => {
      const input = messageInputRef.current;
      if (!input || input.disabled) return;
      const position = Math.min(cursor, input.value.length);
      input.setSelectionRange(position, position);
      setVisualCaretX(scrollInputCaretIntoView(input, position));
    });
  }

  function handleComposerFocus() {
    setComposerFocused(true);
    setVisualCaretX(null);
    setActivePopover(null);
  }

  function handleComposerBlur() {
    setComposerFocused(false);
    rememberComposerSelection();
  }

  useEffect(() => {
    if (!openMessageActionsId) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !messageActionsRef.current?.contains(event.target)
      ) {
        setOpenMessageActionsId(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMessageActionsId(null);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [openMessageActionsId]);

  const latestPublicMessageId = messages[messages.length - 1]?.id;
  const latestJoinNoticeId =
    joinNotices.length > 0
      ? joinNotices[joinNotices.length - 1]?.id
      : undefined;

  useEffect(() => {
    const el = feedRef.current;
    if (!el) return;
    let cancelled = false;
    const timers: number[] = [];
    const frames: number[] = [];
    const scrollToLatest = () => {
      if (cancelled) return;
      el.scrollTop = el.scrollHeight;
      frames.push(
        window.requestAnimationFrame(() => {
          if (cancelled) return;
          el.scrollTop = el.scrollHeight;
          frames.push(
            window.requestAnimationFrame(() => {
              if (cancelled) return;
              el.scrollTop = el.scrollHeight;
            }),
          );
        }),
      );
      setIsAtBottom(true);
    };
    el.setAttribute('data-scroll-anchoring', 'true');
    const frame = window.requestAnimationFrame(() => {
      scrollToLatest();
      [50, 150, 350, 900].forEach((delay) =>
        timers.push(
          window.setTimeout(() => {
            scrollToLatest();
            if (delay === 900 && !cancelled) {
              el.removeAttribute('data-scroll-anchoring');
            }
          }, delay),
        ),
      );
    });
    frames.push(frame);
    return () => {
      cancelled = true;
      frames.forEach((id) => window.cancelAnimationFrame(id));
      timers.forEach((id) => window.clearTimeout(id));
      el.removeAttribute('data-scroll-anchoring');
    };
  }, [latestJoinNoticeId, latestPublicMessageId]);

  function handleFeedScroll() {
    const el = feedRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAtBottom(distance < 90);
  }

  function scrollToBottom() {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setIsAtBottom(true);
  }

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const map = new Map<
      string,
      {
        userId: string;
        username: string;
        role: Role;
        avatarUrl: string;
        avatarCrop: OnlineUserPresence['avatarCrop'];
        gender: OnlineUserPresence['gender'];
      }
    >();

    for (const u of allUsers) {
      map.set(u.username.toLowerCase(), {
        userId: u.id,
        username: u.username,
        role: u.role,
        avatarUrl: u.avatarUrl,
        avatarCrop: u.avatarCrop,
        gender: u.gender,
      });
    }
    for (const o of onlineUsers) {
      if (!map.has(o.username.toLowerCase())) {
        map.set(o.username.toLowerCase(), {
          userId: o.userId,
          username: o.username,
          role: o.role,
          avatarUrl: o.avatarUrl,
          avatarCrop: o.avatarCrop,
          gender: o.gender,
        });
      }
    }

    return Array.from(map.values())
      .filter(
        (c) =>
          c.userId !== session.user.id && c.username.toLowerCase().includes(q),
      )
      .slice(0, 7);
  }, [mentionQuery, allUsers, onlineUsers, session.user.id]);

  function updateMentionState(nextValue: string, cursor?: number) {
    const selection =
      cursor ??
      (messageInputRef.current
        ? getEditableSelection(messageInputRef.current).start
        : nextValue.length);
    const slice = nextValue.slice(0, selection);
    const match = slice.match(/(^|\s)@([a-zA-Z0-9_ ]{0,20})$/);
    if (match) {
      setMentionQuery(match[2] ?? '');
      setMentionIndex(0);
    } else {
      setMentionQuery(null);
    }
  }

  function insertMention(username: string) {
    const current = text;
    const input = messageInputRef.current;
    const selection =
      input && document.activeElement === input
        ? getEditableSelection(input)
        : (composerSelectionRef.current ?? {
            start: current.length,
            end: current.length,
          });
    const start = Math.min(selection.start, current.length);
    const end = Math.min(Math.max(selection.end, start), current.length);
    const before = current.slice(0, start);
    const after = current.slice(end);
    const query = /(^|\s)@([a-zA-Z0-9_ ]{0,20})$/.exec(before);
    let nextText: string;
    let nextCursor: number;

    if (query && query.index !== undefined) {
      const mentionStart = query.index + (query[1]?.length ?? 0);
      const inserted = `@${username} `;
      nextText = `${before.slice(0, mentionStart)}${inserted}${after}`;
      nextCursor = mentionStart + inserted.length;
    } else {
      const leadingSpace = before && !/\s$/.test(before) ? ' ' : '';
      const inserted = `${leadingSpace}@${username} `;
      nextText = `${before}${inserted}${after}`;
      nextCursor = before.length + inserted.length;
    }

    handleTextChange(nextText, nextCursor);
    setMentionQuery(null);
    setMemberSheetTarget(null);
    showComposerCaretAt(nextCursor);
  }

  async function ignoreUser(userId: string) {
    try {
      await apiRequest(`/api/users/me/ignores/${encodeURIComponent(userId)}`, {
        method: 'POST',
        token: session.token,
      });
      setMemberSheetTarget(null);
      onNotify('User added to your ignore list');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not ignore user',
        'error',
      );
    }
  }

  function handleTextChange(
    value: string,
    cursor?: number,
    nextStickerTokens?: SelectedStickerToken[],
  ) {
    if (nextStickerTokens) {
      setSelectedStickerTokens(nextStickerTokens);
    } else {
      setSelectedStickerTokens((current) =>
        updateStickerTokenPositions(current, text, value),
      );
    }
    setText(value);
    updateMentionState(value, cursor);
  }

  function insertEmoji(emoji: string) {
    const start = composerSelectionRef.current?.start ?? text.length;
    const end = composerSelectionRef.current?.end ?? start;
    const nextText = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
    if (nextText.length > siteSettings.maxMessageLength) {
      onNotify('There is not enough room for this emoji.', 'error');
      return;
    }

    const nextCursor = start + emoji.length;
    handleTextChange(nextText, nextCursor);
    showComposerCaretAt(nextCursor);
  }

  function handleMediaFilesSelected(selected: File[]) {
    if (selected.length === 0) return;

    setMediaSelectionError('');
    const allowed: File[] = [];
    const errors: string[] = [];
    for (const file of selected) {
      const error = getChatMediaUploadError(file);
      if (error) {
        errors.push(error);
      } else {
        allowed.push(file);
      }
    }

    const availableSlots =
      MAX_MEDIA_ATTACHMENTS - mediaFiles.length - uploadedMedia.length;
    if (allowed.length > availableSlots) {
      errors.push(
        `You can attach up to ${MAX_MEDIA_ATTACHMENTS} media files per message.`,
      );
    }
    if (errors.length > 0) setMediaSelectionError(errors.join(' '));
    if (availableSlots <= 0) return;
    setMediaFiles((current) => [
      ...current,
      ...allowed.slice(0, availableSlots),
    ]);
    setActivePopover(null);
  }

  function cancelMediaUpload() {
    mediaUploadControllerRef.current?.abort();
  }

  function handleKeyboardMediaFiles(files: File[]) {
    const availableSlots = Math.max(
      0,
      MAX_MEDIA_ATTACHMENTS - mediaFiles.length - uploadedMedia.length,
    );
    const accepted = files
      .filter((file) => !getChatMediaUploadError(file))
      .slice(0, availableSlots);
    if (accepted.length === 0) {
      setMediaSelectionError(
        availableSlots <= 0
          ? `You can attach up to ${MAX_MEDIA_ATTACHMENTS} media files per message.`
          : 'The keyboard did not provide a supported media file.',
      );
      return;
    }
    setMediaSelectionError('');
    if (sending) {
      setMediaFiles((current) => [...current, ...accepted]);
      return;
    }
    void sendMessage(undefined, accepted);
  }

  function handleVoiceMessageRecorded(file: File) {
    setMediaSelectionError('');
    const error = getChatMediaUploadError(file);
    if (error) {
      setMediaSelectionError(error);
      return;
    }

    if (mediaFiles.length + uploadedMedia.length >= MAX_MEDIA_ATTACHMENTS) {
      setMediaSelectionError(
        `You can attach up to ${MAX_MEDIA_ATTACHMENTS} media files per message.`,
      );
      return;
    }
    setMediaFiles((current) => [...current, file]);
  }

  async function removeUploadedMedia(mediaId: string) {
    try {
      await apiRequest(`/api/chat/media/${mediaId}`, {
        method: 'DELETE',
        token: session.token,
      });
      setUploadedMedia((current) =>
        current.filter((media) => media.id !== mediaId),
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not remove image',
        'error',
      );
    }
  }

  function selectYouTubeVideo(video: YouTubePlaylistItem) {
    const nextText = text.trim()
      ? `${text}${text.endsWith('\n') ? '' : '\n'}${video.url}`
      : video.url;
    if (nextText.length > siteSettings.maxMessageLength) {
      onNotify(
        'There is not enough room for the selected video link.',
        'error',
      );
      return;
    }
    handleTextChange(nextText);
    setActivePopover(null);
    messageInputRef.current?.focus();
  }

  async function sendViaRest(payload: {
    text: string;
    stickers?: Array<{
      stickerId?: string;
      giphyStickerId?: string;
      stickerTitle?: string;
      stickerAttribution?: string;
      stickerAttributionUrl?: string;
      position: number;
    }>;
    stickerId?: string;
    giphyStickerId?: string;
    stickerTitle?: string;
    stickerAttribution?: string;
    stickerAttributionUrl?: string;
    stickerPosition?: number;
    gifUrl?: string;
    gifTitle?: string;
    giphyId?: string;
    gifAttribution?: string;
    gifAttributionUrl?: string;
    mediaIds?: string[];
    replyToId?: string;
  }): Promise<boolean> {
    try {
      const res = await apiRequest<{ message: PublicMessage }>(
        '/api/chat/public-messages',
        {
          method: 'POST',
          token: session.token,
          body: payload,
        },
      );
      onMessageDelivered(res.message);
      return true;
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to send message',
        'error',
      );
      return false;
    }
  }

  function selectSticker(sticker: StickerDraft) {
    const composition = serializeStickerTokens(
      text,
      selectedStickerTokens,
      stickers.map((item) => ({
        source: 'catalog' as const,
        id: item.id,
        title: item.label,
        code: item.code,
        previewUrl: item.url,
      })),
    );
    if (composition.stickers.length >= MAX_STICKERS_PER_MESSAGE) {
      onNotify(
        `You can add up to ${MAX_STICKERS_PER_MESSAGE} stickers per message.`,
        'error',
      );
      return;
    }

    const start = Math.max(
      0,
      Math.min(composerSelectionRef.current?.start ?? text.length, text.length),
    );
    const end = Math.max(
      start,
      Math.min(composerSelectionRef.current?.end ?? start, text.length),
    );
    const code = getStickerCode(sticker, selectedStickerTokens, text);
    const before = text.slice(0, start);
    const after = text.slice(end);
    const leadingSpace = before && !/\s$/.test(before) ? ' ' : '';
    const trailingSpace = !after || !/^\s/.test(after) ? ' ' : '';
    const nextText = `${before}${leadingSpace}${code}${trailingSpace}${after}`;
    if (nextText.length > siteSettings.maxMessageLength) {
      onNotify('There is not enough room for this sticker code.', 'error');
      return;
    }
    const nextTokens = [
      ...updateStickerTokenPositions(selectedStickerTokens, text, nextText),
      { code, position: start + leadingSpace.length, sticker },
    ];

    handleTextChange(
      nextText,
      start + leadingSpace.length + code.length + trailingSpace.length,
      nextTokens,
    );
    showComposerCaretAt(
      start + leadingSpace.length + code.length + trailingSpace.length,
    );
  }

  function reinsertSticker(attachment: MessageAttachment) {
    if (attachment.provider === 'giphy' && attachment.providerId) {
      selectSticker({
        source: 'giphy',
        id: attachment.providerId,
        title: attachment.title ?? 'Sticker',
        previewUrl:
          attachment.previewUrl ??
          `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId)}/giphy.gif`,
        attribution: attachment.attribution,
        attributionUrl: attachment.attributionUrl,
      });
      return;
    }

    if (!attachment.stickerId) return;
    const sticker = stickers.find((item) => item.id === attachment.stickerId);
    if (!sticker) return;
    selectSticker({
      source: 'catalog',
      id: sticker.id,
      title: sticker.label,
      code: sticker.code,
      previewUrl: sticker.url,
    });
  }

  async function sendMessage(
    extra?: {
      gifUrl?: string;
      gifPreviewUrl?: string;
      gifTitle?: string;
      giphyId?: string;
      gifAttribution?: string;
      gifAttributionUrl?: string;
    },
    directMediaFiles: File[] = [],
  ) {
    if (isMuted) return;
    const catalog = stickers.map((item) => ({
      source: 'catalog' as const,
      id: item.id,
      title: item.label,
      code: item.code,
      previewUrl: item.url,
    }));
    const composition = serializeStickerTokens(
      text,
      selectedStickerTokens,
      catalog,
    );
    if (composition.stickers.length > MAX_STICKERS_PER_MESSAGE) {
      onNotify(
        `You can add up to ${MAX_STICKERS_PER_MESSAGE} stickers per message.`,
        'error',
      );
      return;
    }
    const filesToUpload = extra ? [] : [...mediaFiles, ...directMediaFiles];
    const trimmed = composition.text.trim();
    const leadingTrim =
      composition.text.length - composition.text.trimStart().length;
    const stickerPayloads = composition.stickers.map(
      ({ sticker, position }) => ({
        ...(sticker.source === 'catalog'
          ? { stickerId: sticker.id }
          : {
              giphyStickerId: sticker.id,
              stickerTitle: sticker.title,
              previewUrl: sticker.previewUrl,
              stickerAttribution: sticker.attribution,
              stickerAttributionUrl: sticker.attributionUrl,
            }),
        position: Math.max(0, Math.min(position - leadingTrim, trimmed.length)),
      }),
    );
    if (
      !trimmed &&
      stickerPayloads.length === 0 &&
      !extra?.gifUrl &&
      !extra?.giphyId &&
      filesToUpload.length === 0 &&
      uploadedMedia.length === 0
    ) {
      return;
    }
    if (sending) return;

    setSending(true);
    const hasMediaToSend =
      !extra && (filesToUpload.length > 0 || uploadedMedia.length > 0);
    setMediaSending(hasMediaToSend);
    const mediaToSend = extra ? [] : [...uploadedMedia];
    const uploadController =
      !extra && filesToUpload.length > 0 ? new AbortController() : null;
    if (uploadController) {
      mediaUploadControllerRef.current = uploadController;
      setUploadingMedia(true);
    }
    let remainingDirectMediaFiles = [...directMediaFiles];
    if (!extra) {
      try {
        for (const file of filesToUpload) {
          const result = await uploadChatMediaWithPresign(
            file,
            session.token,
            'public-chat',
            uploadController?.signal,
          );
          if (uploadController?.signal.aborted) {
            throw new DOMException('Upload cancelled', 'AbortError');
          }
          mediaToSend.push(result.attachment);
          setUploadedMedia((current) => [...current, result.attachment]);
          setMediaFiles((current) =>
            current.filter((pending) => pending !== file),
          );
          remainingDirectMediaFiles = remainingDirectMediaFiles.filter(
            (pending) => pending !== file,
          );
        }
      } catch (err) {
        setSending(false);
        setMediaSending(false);
        if (remainingDirectMediaFiles.length > 0) {
          setMediaFiles((current) => [
            ...current,
            ...remainingDirectMediaFiles.filter(
              (file) => !current.includes(file),
            ),
          ]);
        }
        if (uploadController?.signal.aborted) return;
        onNotify(
          err instanceof Error ? err.message : 'Media upload failed',
          'error',
        );
        return;
      } finally {
        if (uploadController) {
          if (mediaUploadControllerRef.current === uploadController) {
            mediaUploadControllerRef.current = null;
          }
          setUploadingMedia(false);
        }
      }
    }

    const payload = {
      text: trimmed,
      stickers: !extra ? stickerPayloads : undefined,
      gifUrl: extra?.gifUrl,
      gifPreviewUrl: extra?.gifPreviewUrl,
      gifTitle: extra?.gifTitle,
      giphyId: extra?.giphyId,
      gifAttribution: extra?.gifAttribution,
      gifAttributionUrl: extra?.gifAttributionUrl,
      mediaIds: mediaToSend.map((media) => media.id),
      replyToId: replyTo?.id,
    };

    const originalText = text;
    const originalStickerTokens = selectedStickerTokens;
    if (!extra) {
      setText('');
      setSelectedStickerTokens([]);
      composerSelectionRef.current = null;
    }
    setReplyTo(null);
    if (!extra) setActivePopover(null);
    setMentionQuery(null);

    if (socket?.connected) {
      socket.emit(
        communityRoomId ? 'community_room:send' : 'public:send',
        communityRoomId ? { ...payload, roomId: communityRoomId } : payload,
        async (ack: { ok: boolean; error?: string }) => {
          setSending(false);
          setMediaSending(false);
          if (ack?.ok && !extra) {
            setUploadedMedia([]);
          }
          if (!ack?.ok) {
            if (!extra) {
              setText(originalText);
              setSelectedStickerTokens(originalStickerTokens);
              composerSelectionRef.current = {
                start: originalText.length,
                end: originalText.length,
              };
            }
            onNotify(ack?.error ?? 'Failed to send message', 'error');
          }
        },
      );
      return;
    }

    // Seamless REST fallback when socket is connecting/offline
    const ok = await sendViaRest(payload);
    setSending(false);
    setMediaSending(false);
    if (ok && !extra) {
      setUploadedMedia([]);
    }
    if (!ok && !extra) {
      setText(originalText);
      setSelectedStickerTokens(originalStickerTokens);
      composerSelectionRef.current = {
        start: originalText.length,
        end: originalText.length,
      };
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (mentionQuery !== null && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex(
          (prev) =>
            (prev - 1 + mentionCandidates.length) % mentionCandidates.length,
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const chosen = mentionCandidates[mentionIndex];
        if (chosen) insertMention(chosen.username);
        return;
      }
      if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      void sendMessage();
    }
  }

  const insertMentionRef = useRef(insertMention);
  insertMentionRef.current = insertMention;
  const reinsertStickerRef = useRef(reinsertSticker);
  reinsertStickerRef.current = reinsertSticker;

  const stableInsertMention = useCallback((username: string) => {
    insertMentionRef.current(username);
  }, []);
  const stableReinsertSticker = useCallback((attachment: MessageAttachment) => {
    reinsertStickerRef.current(attachment);
  }, []);
  const stableToggleLike = useCallback(
    (messageId: string) => {
      socket?.emit(
        'public:like',
        { messageId },
        (ack: { ok: boolean; error?: string }) => {
          if (!ack?.ok && ack?.error) onNotify(ack.error, 'error');
        },
      );
    },
    [onNotify, socket],
  );
  const stableDeleteMessage = useCallback(
    (messageId: string) => {
      socket?.emit(
        'public:delete',
        { messageId },
        (ack: { ok: boolean; error?: string }) => {
          if (!ack?.ok && ack?.error) onNotify(ack.error, 'error');
        },
      );
    },
    [onNotify, socket],
  );
  const stableToggleActions = useCallback(
    (messageId: string, openAbove: boolean) => {
      setOpenMessageActionsId((current) =>
        current === messageId ? null : messageId,
      );
      setMessageActionsOpenAbove(openAbove);
    },
    [],
  );
  const stableCloseActions = useCallback(() => {
    setOpenMessageActionsId(null);
  }, []);
  const stableReply = useCallback((msg: PublicMessage) => {
    setReplyTo(msg);
    messageInputRef.current?.focus();
  }, []);

  const myUsernameLower = session.user.username.toLowerCase();
  const socketConnected = Boolean(socket?.connected);

  const stickersById = useMemo(
    () => new Map(stickers.map((sticker) => [sticker.id, sticker])),
    [stickers],
  );
  const stickerPacks = useMemo(
    () => Array.from(new Set(stickers.map((sticker) => sticker.pack))),
    [stickers],
  );
  const availableStickerPacks = useMemo(
    () => [...stickerPacks, GIPHY_STICKER_PACK],
    [stickerPacks],
  );
  const activeStickerPack = availableStickerPacks.includes(selectedStickerPack)
    ? selectedStickerPack
    : (stickerPacks[0] ?? GIPHY_STICKER_PACK);
  const isDarkTheme = document.documentElement.dataset.theme === 'dark';
  const packStickers = useMemo(
    () => stickers.filter((sticker) => sticker.pack === activeStickerPack),
    [stickers, activeStickerPack],
  );
  const hasComposerContent = Boolean(
    text.trim() ||
    selectedStickerTokens.length > 0 ||
    mediaFiles.length > 0 ||
    uploadedMedia.length > 0,
  );

  return (
    <div
      className={`chat-layout public-chat-layout ${showOnlineUsers ? '' : 'no-sidebar'} ${session.preferences?.compactChat ? 'compact-messages' : ''}`}
    >
      <div className="chat-main">
        <div className="message-feed" ref={feedRef} onScroll={handleFeedScroll}>
          {hiddenPublicCount > 0 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                padding: '6px 0 10px',
              }}
            >
              <button
                type="button"
                className="btn-secondary"
                onClick={showOlderMessages}
                style={{ fontSize: 12, minHeight: 32, borderRadius: 999 }}
              >
                Show older messages (
                {Math.min(PUBLIC_WINDOW_STEP, hiddenPublicCount)} of{' '}
                {hiddenPublicCount})
              </button>
            </div>
          )}
          {visibleFeedItems.map((item) => {
            if (item.kind === 'join') {
              return (
                <div key={item.id} className="lounge-join-notice" role="status">
                  <LogIn size={15} aria-hidden="true" />
                  <span>
                    <button
                      type="button"
                      className="lounge-join-notice-user"
                      aria-label={`Mention @${item.notice.username}`}
                      onClick={() => stableInsertMention(item.notice.username)}
                    >
                      {item.notice.username}
                    </button>{' '}
                    joined the Main Lounge
                  </span>
                </div>
              );
            }

            const msg = item.message;
            const livePeer = onlineUsersById.get(msg.senderId);
            const liveMsg =
              msg.senderId === session.user.id
                ? {
                    ...msg,
                    senderAvatarUrl: session.user.avatarUrl || msg.senderAvatarUrl,
                    senderAvatarCrop:
                      session.user.avatarCrop ?? msg.senderAvatarCrop,
                    senderRole: session.user.role,
                    senderUsername: session.user.username,
                    senderGender: session.user.gender ?? msg.senderGender,
                  }
                : livePeer
                  ? {
                      ...msg,
                      senderAvatarUrl:
                        livePeer.avatarUrl || msg.senderAvatarUrl,
                      senderAvatarCrop:
                        livePeer.avatarCrop ?? msg.senderAvatarCrop,
                      senderRole: livePeer.role,
                      senderUsername: livePeer.username,
                      senderGender: livePeer.gender ?? msg.senderGender,
                    }
                  : msg;
            const senderChatDisplay =
              chatDisplayByUserId.get(msg.senderId) ??
              DEFAULT_CHAT_DISPLAY_PREFERENCES;

            return (
              <PublicMessageRow
                key={msg.id}
                msg={liveMsg}
                sessionUserId={session.user.id}
                myUsernameLower={myUsernameLower}
                sessionIsGuest={session.isGuest}
                socketConnected={socketConnected}
                canDeleteAny={canDeleteAny}
                senderChatDisplay={senderChatDisplay}
                stickersById={stickersById}
                replyTargetMessage={
                  msg.replyTo
                    ? messagesById.get(msg.replyTo.messageId)
                    : undefined
                }
                actionsOpen={openMessageActionsId === msg.id}
                actionsOpenAbove={messageActionsOpenAbove}
                messageActionsRef={messageActionsRef}
                onOpenMemberSheet={setMemberSheetTarget}
                onToggleLike={stableToggleLike}
                onInsertMention={stableInsertMention}
                onReinsertSticker={stableReinsertSticker}
                onToggleActions={stableToggleActions}
                onCloseActions={stableCloseActions}
                onReportMessage={onReportMessage}
                onReply={stableReply}
                onJumpToMessage={jumpToMessage}
                onDeleteMessage={stableDeleteMessage}
              />
            );
          })}
        </div>

        {!isAtBottom && (
          <button
            type="button"
            className="btn-primary"
            onClick={scrollToBottom}
            style={{
              position: 'absolute',
              bottom: 120,
              right: 16,
              minHeight: 32,
              borderRadius: 999,
              fontSize: 12,
              zIndex: 20,
            }}
          >
            <ArrowDown size={13} /> Latest
          </button>
        )}

        {isMuted ? (
          <div className="composer-wrap">
            <MutedChatNotice mutedUntil={session.user.mutedUntil} />
          </div>
        ) : (
          <div className="composer-wrap" ref={composerRef}>
            {mentionQuery !== null && mentionCandidates.length > 0 && (
              <div className="mention-autocomplete" role="listbox">
                <div
                  style={{
                    padding: '4px 8px 6px',
                    fontSize: 10,
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                    textTransform: 'uppercase',
                    letterSpacing: 0.6,
                  }}
                >
                  Mention member
                </div>
                {mentionCandidates.map((cand, idx) => (
                  <button
                    key={cand.username}
                    type="button"
                    className={`mention-option ${idx === mentionIndex ? 'selected' : ''}`}
                    onClick={() => insertMention(cand.username)}
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        minWidth: 0,
                      }}
                    >
                      <UserAvatar
                        src={cand.avatarUrl}
                        name={cand.username}
                        size={26}
                        role={cand.role}
                        gender={cand.gender}
                        crop={cand.avatarCrop}
                      />
                      <span style={{ minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            display: 'block',
                          }}
                        >
                          {cand.username}
                        </span>
                        <span
                          style={{ fontSize: 11, color: 'var(--text-muted)' }}
                        >
                          @{cand.username}
                        </span>
                      </span>
                    </span>
                    <RoleBadge role={cand.role} />
                  </button>
                ))}
              </div>
            )}

            {activePopover === 'emoji' && !isMuted && (
              <div
                className="floating-popover emoji-picker-popover"
                role="dialog"
                aria-label="Emoji picker"
              >
                <div className="composer-popover-heading">
                  <span>Emoji</span>
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={closeComposerPopover}
                    aria-label="Close emoji picker"
                  >
                    <X size={14} />
                  </button>
                </div>
                <Suspense
                  fallback={
                    <div className="emoji-picker-loading" role="status">
                      Loading emoji…
                    </div>
                  }
                >
                  <EmojiPicker
                    className="app-emoji-picker"
                    autoFocusSearch={false}
                    height={320}
                    onEmojiClick={({ emoji }) => insertEmoji(emoji)}
                    previewConfig={{ showPreview: false }}
                    searchPlaceHolder="Search emoji"
                    theme="light"
                    width="100%"
                  />
                </Suspense>
              </div>
            )}

            {activePopover === 'sticker' && !isMuted && (
              <div className="floating-popover giphy-stickers-popover">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 700 }}>
                    Stickers
                  </span>
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={closeComposerPopover}
                    aria-label="Close sticker picker"
                  >
                    <X size={14} />
                  </button>
                </div>
                <StickerPackTabs
                  packs={availableStickerPacks}
                  selectedPack={activeStickerPack}
                  onSelect={setSelectedStickerPack}
                />
                <StickerPackSwipeArea
                  packs={availableStickerPacks}
                  selectedPack={activeStickerPack}
                  onSelect={setSelectedStickerPack}
                >
                  {activeStickerPack === GIPHY_STICKER_PACK ? (
                    <GiphyPicker
                      className="giphy-sticker-picker"
                      disabled={sending || isMuted}
                      apiKey={
                        import.meta.env.VITE_GIPHY_PUBLIC_STICKER_API_KEY?.trim() ??
                        ''
                      }
                      envVarName="VITE_GIPHY_PUBLIC_STICKER_API_KEY"
                      mediaType="stickers"
                      onSelect={(sticker: GiphySelection) =>
                        selectSticker({
                          source: 'giphy',
                          id: sticker.id,
                          title: sticker.title,
                          previewUrl: sticker.previewUrl,
                          attribution: sticker.attribution,
                          attributionUrl: sticker.attributionUrl,
                        })
                      }
                    />
                  ) : (
                    <div className="sticker-grid">
                      {packStickers.map((stk) => (
                        <button
                          key={stk.id}
                          type="button"
                          className={`sticker-choice${activeStickerPack === 'Nocturne' ? ' sticker-choice-nocturne' : ''}`}
                          onClick={() =>
                            selectSticker({
                              source: 'catalog',
                              id: stk.id,
                              title: stk.label,
                              code: stk.code,
                              previewUrl: stk.url,
                            })
                          }
                        >
                          <img
                            src={
                              activeStickerPack === 'Nocturne'
                                ? getNocturneStickerUrl(stk.url, isDarkTheme)
                                : stk.url
                            }
                            alt={stk.label}
                            loading="lazy"
                            decoding="async"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </StickerPackSwipeArea>
              </div>
            )}

            {activePopover === 'youtube' && !isMuted && (
              <YouTubePlaylistPicker
                token={session.token}
                disabled={isMuted}
                initialScope="personal-favorites"
                canManageMainLounge={['OWNER', 'ADMIN'].includes(
                  session.user.role,
                )}
                onSelect={selectYouTubeVideo}
                onClose={() => setActivePopover(null)}
              />
            )}

            <div className="composer-box">
              <input
                ref={fileInputRef}
                className="composer-file-input"
                type="file"
                accept="image/*,audio/*,video/*"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = '';
                  files.forEach((file) => recordRecentMedia(file));
                  handleMediaFilesSelected(files);
                }}
                disabled={sending || isMuted}
                aria-label="Choose photos, audio, or video from device"
              />
              <MediaUploadErrorDialog
                message={mediaSelectionError}
                onChooseAnother={() => {
                  setMediaSelectionError('');
                  fileInputRef.current?.click();
                }}
                onClose={() => setMediaSelectionError('')}
              />
              <input
                ref={allFilesInputRef}
                className="composer-file-input"
                type="file"
                multiple
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = '';
                  files.forEach((file) => recordRecentMedia(file));
                  handleMediaFilesSelected(files);
                }}
                tabIndex={-1}
                aria-hidden="true"
              />
              <WhatsAppMediaPicker
                open={mediaPickerOpen}
                onClose={() => setMediaPickerOpen(false)}
                onCaptureFile={(file) => void handleMediaFilesSelected([file])}
                onOpenGallery={() => fileInputRef.current?.click()}
                onOpenFiles={() => allFilesInputRef.current?.click()}
              />
              {activePopover === 'gif' && !isMuted && (
                <div className="floating-popover giphy-popover">
                  <div className="composer-popover-heading">
                    <span style={{ fontSize: 12, fontWeight: 700 }}>GIFs</span>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={closeComposerPopover}
                      aria-label="Close GIF picker"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <GiphyPicker
                    disabled={sending || isMuted}
                    apiKey={
                      import.meta.env.VITE_GIPHY_PUBLIC_CHAT_API_KEY?.trim() ??
                      ''
                    }
                    envVarName="VITE_GIPHY_PUBLIC_CHAT_API_KEY"
                    mediaType="gifs"
                    onSelect={(gif: GiphySelection) =>
                      void sendMessage({
                        giphyId: gif.id,
                        gifPreviewUrl: gif.previewUrl,
                        gifTitle: gif.title,
                        gifAttribution: gif.attribution,
                        gifAttributionUrl: gif.attributionUrl,
                      })
                    }
                  />
                </div>
              )}

              {replyTo && (
                <div className="composer-reply-bar">
                  <span>
                    Replying to <strong>{replyTo.senderUsername}</strong>:{' '}
                    {removeEmbeddedMediaUrls(
                      replyTo.text,
                      replyTo.attachments,
                    ).slice(0, 50) || '[Media]'}
                  </span>
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={() => setReplyTo(null)}
                    disabled={isMuted}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {(selectedStickerTokens.length > 0 ||
                mediaFiles.length > 0 ||
                uploadedMedia.length > 0) && (
                <div
                  className="composer-media-drafts"
                  aria-label="Attachments to send"
                >
                  {uploadedMedia.map((media) => {
                    const category = getChatMediaUploadCategory(media.mimeType);
                    const Icon =
                      category === 'audio'
                        ? Music2
                        : category === 'video'
                          ? Video
                          : ImageIcon;
                    return (
                      <div className="composer-media-draft" key={media.id}>
                        {category === 'image' ? (
                          <img src={media.url} alt={media.title} />
                        ) : (
                          <Icon size={17} aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          className="mini-action-btn"
                          onClick={() => void removeUploadedMedia(media.id)}
                          disabled={sending || isMuted}
                          aria-label={`Remove ${media.title}`}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                  {mediaFiles.map((file, index) => (
                    <div
                      className="composer-media-draft"
                      key={`${file.name}-${file.lastModified}-${index}`}
                    >
                      {(() => {
                        const category = getChatMediaUploadCategory(file.type);
                        const Icon =
                          category === 'audio'
                            ? Music2
                            : category === 'video'
                              ? Video
                              : ImageIcon;
                        return <Icon size={17} aria-hidden="true" />;
                      })()}
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() =>
                          setMediaFiles((current) =>
                            current.filter((pending) => pending !== file),
                          )
                        }
                        disabled={sending || isMuted}
                        aria-label={`Remove ${file.name}`}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="composer-input-row">
                <ComposerMessageInput
                  ref={messageInputRef}
                  className="composer-message-input"
                  value={text}
                  disabled={sending || isMuted}
                  maxLength={
                    session.user.role === 'OWNER'
                      ? 100_000
                      : siteSettings.maxMessageLength
                  }
                  onChange={(value, cursor) => handleTextChange(value, cursor)}
                  onSelectionChange={rememberComposerSelection}
                  onReceiveFiles={handleKeyboardMediaFiles}
                  onBlur={handleComposerBlur}
                  onPointerDown={() => setActivePopover(null)}
                  onFocus={handleComposerFocus}
                  onKeyDown={handleKeyDown}
                  placeholder={`#${composerRoomLabel} @username`}
                  ariaLabel={`Message #${composerRoomLabel}`}
                />
                {!composerFocused &&
                  visualCaretX !== null &&
                  ['emoji', 'sticker', 'gif'].includes(activePopover ?? '') &&
                  messageInputRef.current && (
                    <span
                      className="composer-visual-caret"
                      aria-hidden="true"
                      style={getInputCaretOverlayPosition(
                        messageInputRef.current,
                        visualCaretX,
                      )}
                    />
                  )}
                {minimizedPmPeer && (
                  <button
                    type="button"
                    className="composer-minimized-chat-btn"
                    onClick={onResumeMinimizedPmChat}
                    title={`Resume minimized chat with ${minimizedPmPeer.username}${minimizedPmHasUnread ? ' (unread messages)' : ''}`}
                    aria-label={`Resume minimized chat with ${minimizedPmPeer.username}${minimizedPmHasUnread ? ', unread messages' : ''}`}
                  >
                    <UserAvatar
                      src={minimizedPmPeer.avatarUrl}
                      name={minimizedPmPeer.username}
                      size={28}
                      role={minimizedPmPeer.role}
                      gender={minimizedPmPeer.gender}
                      crop={minimizedPmPeer.avatarCrop}
                    />
                    {minimizedPmHasUnread && (
                      <span
                        className="composer-minimized-chat-unread"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )}
                {session.user.role !== 'OWNER' &&
                (!hasComposerContent || voiceRecording) ? (
                  <VoiceMessageRecorder
                    className="composer-send-btn composer-mic-send-btn"
                    disabled={
                      sending ||
                      isMuted ||
                      mediaFiles.length + uploadedMedia.length >=
                        MAX_MEDIA_ATTACHMENTS
                    }
                    onRecordingComplete={handleVoiceMessageRecorded}
                    onRecordingStateChange={setVoiceRecording}
                    onError={(message) => onNotify(message, 'error')}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn-primary composer-send-btn"
                    onClick={() => void sendMessage()}
                    disabled={!hasComposerContent || sending || isMuted}
                    style={{ minHeight: 34 }}
                    title="Send message"
                    aria-label="Send message"
                  >
                    <Send size={15} />
                  </button>
                )}
              </div>

              <div className="composer-toolbar">
                <div className="composer-tools-left">
                  <button
                    type="button"
                    className="tool-pill composer-icon-btn"
                    onClick={() =>
                      uploadingMedia
                        ? cancelMediaUpload()
                        : setMediaPickerOpen(true)
                    }
                    disabled={
                      (sending && !uploadingMedia) ||
                      isMuted ||
                      (!uploadingMedia &&
                        mediaFiles.length + uploadedMedia.length >=
                          MAX_MEDIA_ATTACHMENTS)
                    }
                    title={
                      uploadingMedia
                        ? 'Cancel media upload'
                        : mediaSending
                          ? 'Sending media'
                          : 'Add media: photos 5 MB, videos 7.5 MB, audio 2 minutes'
                    }
                    aria-label={
                      uploadingMedia
                        ? 'Cancel media upload'
                        : mediaSending
                          ? 'Sending media'
                          : 'Add media from device'
                    }
                  >
                    {mediaSending ? (
                      <MediaTransferIndicator cancellable={uploadingMedia} />
                    ) : (
                      <Plus size={19} />
                    )}
                  </button>
                  <button
                    type="button"
                    className={`tool-pill composer-icon-btn ${activePopover === 'emoji' ? 'active' : ''}`}
                    onClick={() => toggleComposerPopover('emoji')}
                    disabled={isMuted}
                    title="Emoji"
                    aria-label="Emoji"
                    aria-expanded={activePopover === 'emoji'}
                  >
                    <EmojiComposerIcon />
                  </button>
                  <button
                    type="button"
                    className={`tool-pill composer-icon-btn ${activePopover === 'sticker' ? 'active' : ''}`}
                    onClick={() => toggleComposerPopover('sticker')}
                    disabled={isMuted}
                    title="Stickers"
                    aria-label="Stickers"
                    aria-expanded={activePopover === 'sticker'}
                  >
                    <StickerComposerIcon />
                  </button>
                  <button
                    type="button"
                    className={`tool-pill composer-icon-btn ${activePopover === 'gif' ? 'active' : ''}`}
                    onClick={() => toggleComposerPopover('gif')}
                    disabled={isMuted}
                    title="GIFs"
                    aria-label="GIFs"
                    aria-expanded={activePopover === 'gif'}
                  >
                    <GiphyComposerIcon />
                  </button>
                  <button
                    type="button"
                    className={`tool-pill composer-icon-btn ${activePopover === 'youtube' ? 'active' : ''}`}
                    onClick={() => toggleComposerPopover('youtube')}
                    disabled={isMuted}
                    title="Your YouTube playlist"
                    aria-label="Open YouTube playlist"
                    aria-expanded={activePopover === 'youtube'}
                  >
                    <YouTubeComposerIcon />
                  </button>
                </div>

                <div className="composer-tools-right">
                  <button
                    type="button"
                    className="tool-pill composer-icon-btn composer-fm-btn"
                    onClick={onOpenFm}
                    title="Open FM radio"
                    aria-label="Open FM radio"
                  >
                    <Radio size={15} />
                    <span>FM</span>
                  </button>
                  <button
                    type="button"
                    className={`tool-pill composer-icon-btn composer-online-users-btn ${showOnlineUsers ? 'active' : ''}`}
                    onClick={onToggleOnlineUsers}
                    title="Online users"
                    aria-label={`Online users: ${onlineUsers.length}`}
                    aria-expanded={showOnlineUsers}
                  >
                    <Users size={15} />
                    <span>{onlineUsers.length}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {showOnlineUsers && (
        <>
          <div className="drawer-backdrop" onClick={onCloseOnlineUsers} />
          <aside className="online-sidebar">
            <MemberDirectoryPanel
              session={session}
              users={allUsers}
              onlineUsers={onlineUsers}
              onClose={onCloseOnlineUsers}
              onSelectUser={(user: MemberDirectoryUser) =>
                insertMention(user.username)
              }
              onOpenMember={(user) => {
                onCloseOnlineUsers();
                setMemberSheetTarget({
                  userId: user.id,
                  username: user.username,
                  role: user.role,
                  rewardTier: user.rewardTier,
                  avatarUrl: user.avatarUrl,
                  gender: user.gender,
                  isGuest: user.isGuest,
                });
              }}
              onOpenPm={onOpenPm}
              onNotify={onNotify}
            />
          </aside>
        </>
      )}

      {/* Layered Member Quick-Profile Sheet */}
      {memberSheetTarget && (
        <div
          className="sheet-backdrop member-action-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Member options"
          onClick={() => setMemberSheetTarget(null)}
        >
          <div
            className="sheet-panel member-action-panel"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="auth-sheet-handle" aria-hidden="true" />
            <div className="auth-inline-heading">
              <h2 className="auth-inline-title">Member</h2>
              <button
                type="button"
                className="auth-sheet-close"
                aria-label="Close member options"
                onClick={() => setMemberSheetTarget(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              <div className="member-action-identity">
                <UserAvatar
                  src={memberSheetTarget.avatarUrl}
                  name={memberSheetTarget.username}
                  size={60}
                  role={memberSheetTarget.role}
                  gender={memberSheetTarget.gender}
                  crop={memberSheetTarget.avatarCrop}
                />
                <strong>{memberSheetTarget.username}</strong>
              </div>

              <div className="member-action-options">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => insertMention(memberSheetTarget.username)}
                >
                  @{memberSheetTarget.username}
                </button>

                {!memberSheetTarget.isGuest && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      const uid = memberSheetTarget.userId;
                      setMemberSheetTarget(null);
                      onOpenProfile(uid);
                    }}
                  >
                    <User size={15} /> View Full Profile
                  </button>
                )}
                {session.permissions.includes('pm:access') &&
                  memberSheetTarget.userId !== session.user.id && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        const uid = memberSheetTarget.userId;
                        setMemberSheetTarget(null);
                        onOpenPm(uid);
                      }}
                    >
                      <MessageSquarePlus size={15} /> Send Private Message
                    </button>
                  )}

                {!session.isGuest &&
                  memberSheetTarget.userId !== session.user.id &&
                  !memberSheetTarget.isGuest &&
                  !STAFF_ROLES.has(memberSheetTarget.role) && (
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => void ignoreUser(memberSheetTarget.userId)}
                    >
                      <Ban size={15} /> Ignore user
                    </button>
                  )}

                {memberSheetTarget.message &&
                  memberSheetTarget.userId !== session.user.id &&
                  memberSheetTarget.role !== 'OWNER' && (
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => {
                        const target = memberSheetTarget.message;
                        if (!target) return;
                        setMemberSheetTarget(null);
                        if (canModerateMemberSheetTarget) {
                          onModerateMessage(target);
                        } else {
                          onReportMessage(target);
                        }
                      }}
                    >
                      {canModerateMemberSheetTarget ? (
                        <>
                          <ShieldAlert size={15} /> Moderate Message
                        </>
                      ) : (
                        <>
                          <Flag size={15} /> Report Message
                        </>
                      )}
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
