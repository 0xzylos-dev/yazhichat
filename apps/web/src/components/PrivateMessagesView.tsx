import {
  lazy,
  memo,
  Suspense,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Ban,
  Check,
  CheckCheck,
  Flag,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Minus,
  MoreHorizontal,
  Music2,
  Plus,
  Radio,
  Reply,
  Search,
  Send,
  Sticker,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import {
  getInputCaretOverlayPosition,
  scrollInputCaretIntoView,
} from '../lib/scrollInputCaretIntoView';
import { createClientMessageId } from '../lib/clientMessageId';
import {
  cachePmThread,
  pmThreadCache,
  removeCachedPrivateMessage,
} from '../lib/privateMessageCache';
import {
  EmojiComposerIcon,
  GiphyComposerIcon,
  StickerComposerIcon,
  YouTubeComposerIcon,
} from './ChatComposerIcons';
import {
  getStickerCode,
  getNocturneStickerUrl,
  GIPHY_STICKER_PACK,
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
import { removeEmbeddedMediaUrls } from '../lib/chatMessageText';
import { GiphyPicker, type GiphySelection } from './GiphyPicker';
import { ComposerMessageInput } from './ComposerMessageInput';
import { getEditableSelection } from '../lib/editableText';
import { MediaUploadErrorDialog } from './MediaUploadErrorDialog';
import { MediaTransferIndicator } from './MediaTransferIndicator';
import { LoadingIndicator } from './LoadingIndicator';
import {
  recordRecentMedia,
  WhatsAppMediaPicker,
} from './WhatsAppMediaPicker';
import type {
  ConversationSummary,
  MessageAttachment,
  OnlineUserPresence,
  PrivateMessageItem,
  PublicUserSummary,
  SessionState,
  StickerPackItem,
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
import { UserAvatar } from './RoleBadge';
import { UserRankBadge } from './UserRankBadge';
import { MutedChatNotice } from './MutedChatNotice';

const EmojiPicker = lazy(() => import('emoji-picker-react'));

const INITIAL_VISIBLE_PM_MESSAGES = 70;
const PM_WINDOW_STEP = 70;
const pmConversationCache = new Map<string, ConversationSummary[]>();
const pmConversationRequests = new Map<
  string,
  Promise<{ conversations: ConversationSummary[]; totalUnread: number }>
>();

function fetchPmConversations(userId: string, token: string) {
  const pending = pmConversationRequests.get(userId);
  if (pending) return pending;
  const request = apiRequest<{
    conversations: ConversationSummary[];
    totalUnread: number;
  }>('/api/pm/conversations?includeDirectory=0', { token })
    .then((data) => {
      pmConversationCache.set(userId, data.conversations);
      return data;
    })
    .finally(() => pmConversationRequests.delete(userId));
  pmConversationRequests.set(userId, request);
  return request;
}

export async function prefetchPmConversations(userId: string, token: string) {
  if (pmConversationCache.has(userId)) return;
  try {
    await fetchPmConversations(userId, token);
  } catch {
    // The visible inbox retries and reports errors when it opens.
  }
}

interface PrivateMessageRowProps {
  message: PrivateMessageItem;
  isMe: boolean;
  isSending: boolean;
  senderUsername: string;
  stickersById: ReadonlyMap<string, StickerPackItem>;
  onReinsertSticker: (attachment: MessageAttachment) => void;
  onReply: (message: PrivateMessageItem) => void;
  onDelete: (message: PrivateMessageItem) => void;
  onJumpToMessage: (messageId: string) => void;
}

function getLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatPmTimeBand(date: Date): string {
  const now = new Date();
  const today = getLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const dateKey = getLocalDateKey(date);
  const time = date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (dateKey === today) return `Today ${time}`;
  if (dateKey === getLocalDateKey(yesterday)) return `Yesterday ${time}`;
  return `${date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })} ${time}`;
}

function formatPmDateBand(date: Date): string {
  const now = new Date();
  const today = getLocalDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const dateKey = getLocalDateKey(date);

  if (dateKey === today) return 'Today';
  if (dateKey === getLocalDateKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

const PrivateMessageRow = memo(function PrivateMessageRow({
  message: m,
  isMe,
  isSending,
  senderUsername,
  stickersById,
  onReinsertSticker,
  onReply,
  onDelete,
  onJumpToMessage,
}: PrivateMessageRowProps) {
  const swipeStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    active: boolean;
    direction: 'reply' | 'delete' | null;
  } | null>(null);
  const inlineStickers = m.attachments.filter(
    (attachment) =>
      attachment.kind === 'sticker' && Number.isInteger(attachment.position),
  );
  const otherAttachments = m.attachments.filter(
    (attachment) => !inlineStickers.includes(attachment),
  );
  const youtubeAttachments = otherAttachments.filter(
    (attachment) => attachment.kind === 'youtube',
  );
  const remainingAttachments = otherAttachments.filter(
    (attachment) => attachment.kind !== 'youtube',
  );
  const replyAttachments = m.replyTo?.attachments ?? [];
  const replyExcerpt = m.replyTo
    ? removeEmbeddedMediaUrls(m.replyTo.excerpt, replyAttachments)
    : '';
  const mediaOnly =
    !m.replyTo &&
    m.attachments.length > 0 &&
    removeEmbeddedMediaUrls(m.text, m.attachments).trim().length === 0 &&
    m.attachments.every((attachment) =>
      ['gif', 'sticker', 'youtube'].includes(attachment.kind),
    );
  const stickerOnly =
    mediaOnly &&
    m.attachments.every((attachment) => attachment.kind === 'sticker');

  function handleSwipeStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    if (
      event.target instanceof Element &&
      event.target.closest('input, textarea, select')
    )
      return;
    swipeStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      active: false,
      direction: null,
    };
  }

  function handleSwipeMove(event: ReactPointerEvent<HTMLDivElement>) {
    const swipe = swipeStartRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    const direction = dx > 0 ? 'delete' : 'reply';
    if (!swipe.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (
        (direction === 'delete' && (!isMe || isSending)) ||
        Math.abs(dy) > Math.abs(dx)
      ) {
        swipeStartRef.current = null;
        return;
      }
      swipe.active = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (direction === 'delete' && (!isMe || isSending)) return;
    swipe.direction = direction;
    event.currentTarget.classList.toggle(
      'is-delete-swiping',
      direction === 'delete',
    );
    event.currentTarget.classList.add('is-swiping');
    event.currentTarget.style.setProperty(
      '--reply-swipe-offset',
      `${Math.max(-64, Math.min(dx, 64))}px`,
    );
  }

  function handleSwipeEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const swipe = swipeStartRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    swipeStartRef.current = null;
    if (!swipe.active) return;
    const dx = event.clientX - swipe.x;
    const shouldReply = swipe.direction === 'reply' && dx <= -36;
    const shouldDelete =
      swipe.direction === 'delete' && dx >= 48 && isMe && !isSending;
    event.currentTarget.classList.remove('is-swiping');
    event.currentTarget.classList.remove('is-delete-swiping');
    event.currentTarget.style.setProperty('--reply-swipe-offset', '0px');
    if (shouldReply) onReply(m);
    if (shouldDelete) onDelete(m);
  }

  function handleSwipeCancel(event: ReactPointerEvent<HTMLDivElement>) {
    swipeStartRef.current = null;
    event.currentTarget.classList.remove('is-swiping');
    event.currentTarget.classList.remove('is-delete-swiping');
    event.currentTarget.style.setProperty('--reply-swipe-offset', '0px');
  }

  return (
    <div
      id={`pm-message-${m.id}`}
      className={`pm-bubble-row ${isMe ? 'me' : 'peer'}${m.replyTo ? ' has-reply' : ''}${mediaOnly ? ' is-media-only' : ''}`}
      onPointerDown={handleSwipeStart}
      onPointerMove={handleSwipeMove}
      onPointerUp={handleSwipeEnd}
      onPointerCancel={handleSwipeCancel}
    >
      <span className="message-reply-swipe-indicator" aria-hidden="true">
        <Reply size={17} />
      </span>
      <span className="message-delete-swipe-indicator" aria-hidden="true">
        <Trash2 size={17} />
      </span>
      {mediaOnly ? (
        stickerOnly ? (
          <div className="sticker-only-attachments">
            {m.attachments.map((attachment, index) => (
              <AttachmentCard
                key={`${m.id}-sticker-${index}`}
                attachment={attachment}
                stickersById={stickersById}
                onStickerClick={() => onReinsertSticker(attachment)}
              />
            ))}
          </div>
        ) : (
          <>
            {youtubeAttachments.map((attachment, index) => (
              <AttachmentCard
                key={`${m.id}-youtube-${index}`}
                attachment={attachment}
                stickersById={stickersById}
              />
            ))}
            {inlineStickers.length > 0
              ? splitTextWithInlineStickers(m.text, inlineStickers).map(
                  (part, index) =>
                    part.kind === 'text' ? null : (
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
                )
              : null}
            {remainingAttachments.map((att, idx) => (
              <AttachmentCard
                key={`${m.id}-${idx}`}
                attachment={att}
                stickersById={stickersById}
                onStickerClick={() => onReinsertSticker(att)}
              />
            ))}
          </>
        )
      ) : (
        <div className="pm-bubble">
          {m.replyTo && (
            <button
              type="button"
              className="reply-quote pm-reply-quote"
              onClick={() => onJumpToMessage(m.replyTo!.messageId)}
              aria-label={`Jump to ${m.replyTo.senderUsername}'s original message`}
              title="Jump to original message"
            >
              <span className="reply-quote-icon">
                <Reply size={12} aria-hidden="true" />
              </span>
              <span className="reply-quote-content">
                <strong>{m.replyTo.senderUsername || senderUsername}</strong>
                {replyExcerpt && replyExcerpt !== '[Media]' && (
                  <span className="reply-quote-excerpt">{replyExcerpt}</span>
                )}
                {replyAttachments.length > 0 && (
                  <span className="reply-quote-media-list" aria-hidden="true">
                    {replyAttachments.slice(0, 3).map((attachment, index) => {
                      const mediaUrl =
                        attachment.kind === 'audio'
                          ? ''
                          : attachment.previewUrl ||
                            (attachment.kind === 'youtube' &&
                            attachment.youtubeId
                              ? `https://i.ytimg.com/vi/${attachment.youtubeId}/hqdefault.jpg`
                              : '') ||
                            (attachment.kind === 'sticker' &&
                            attachment.stickerId
                              ? stickersById.get(attachment.stickerId)?.url
                              : undefined) ||
                            (['sticker', 'gif'].includes(attachment.kind)
                              ? attachment.url ||
                                (attachment.provider === 'giphy' &&
                                attachment.providerId
                                  ? `https://media.giphy.com/media/${encodeURIComponent(attachment.providerId)}/giphy.gif`
                                  : '')
                              : '');
                      return mediaUrl ? (
                        <img
                          key={`${m.replyTo!.messageId}-${index}`}
                          className="reply-quote-thumbnail"
                          src={mediaUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span
                          key={`${m.replyTo!.messageId}-${index}`}
                          className={`reply-quote-thumbnail reply-quote-media-mask is-${attachment.kind}`}
                        >
                          {attachment.kind === 'audio' ? (
                            <Music2 size={17} />
                          ) : attachment.kind === 'video' ||
                            attachment.kind === 'youtube' ? (
                            <Video size={17} />
                          ) : attachment.kind === 'image' ? (
                            <ImageIcon size={17} />
                          ) : (
                            <Sticker size={17} />
                          )}
                        </span>
                      );
                    })}
                  </span>
                )}
              </span>
            </button>
          )}
          {youtubeAttachments.length > 0 &&
            youtubeAttachments.map((attachment, index) => (
              <AttachmentCard
                key={`${m.id}-youtube-${index}`}
                attachment={attachment}
                stickersById={stickersById}
              />
            ))}
          {inlineStickers.length > 0
            ? splitTextWithInlineStickers(m.text, inlineStickers).map(
                (part, index) =>
                  part.kind === 'text' ? (
                    <span className="inline-sticker-text" key={`text-${index}`}>
                      {removeEmbeddedMediaUrls(part.text, m.attachments)}
                    </span>
                  ) : (
                    <AttachmentCard
                      key={`sticker-${index}`}
                      attachment={part.attachment}
                      stickersById={stickersById}
                      inline
                      onStickerClick={() => onReinsertSticker(part.attachment)}
                    />
                  ),
              )
            : removeEmbeddedMediaUrls(m.text, m.attachments)}
          {remainingAttachments.length > 0 && (
            <div className="msg-attachments">
              {remainingAttachments.map((att, idx) => (
                <AttachmentCard
                  key={`${m.id}-${idx}`}
                  attachment={att}
                  stickersById={stickersById}
                  onStickerClick={() => onReinsertSticker(att)}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        className="mini-action-btn pm-reply-action"
        onClick={() => onReply(m)}
        aria-label={`Reply to ${senderUsername}'s message`}
        title="Reply"
      >
        <Reply size={14} aria-hidden="true" />
      </button>
      <div
        className="pm-message-meta"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 12,
          color: '#d8e4f3',
          justifyContent: 'flex-end',
        }}
      >
        {isMe && (
          <span
            title={
              isSending
                ? 'Sending'
                : m.readAt
                  ? 'Seen'
                  : m.deliveredAt
                    ? 'Delivered'
                    : 'Sent'
            }
            aria-label={
              isSending
                ? 'Sending'
                : m.readAt
                  ? 'Seen'
                  : m.deliveredAt
                    ? 'Delivered'
                    : 'Sent'
            }
          >
            {isSending ? (
              <span aria-hidden="true">…</span>
            ) : m.readAt ? (
              <CheckCheck size={13} color="#319cff" />
            ) : m.deliveredAt ? (
              <CheckCheck size={13} color="#b9c7d8" />
            ) : (
              <Check size={13} color="#b9c7d8" />
            )}
          </span>
        )}
      </div>
    </div>
  );
});

interface PrivateMessagesViewProps {
  allowedUserIds?: Set<string> | null;
  session: SessionState;
  socket: Socket | null;
  onlineUsers: OnlineUserPresence[];
  allUsers: PublicUserSummary[];
  stickers: StickerPackItem[];
  showOnlineUsers: boolean;
  onToggleOnlineUsers: () => void;
  onCloseOnlineUsers: () => void;
  onOpenFm: () => void;
  onOpenProfile: (userId: string) => void;
  initialPeerId?: string | null;
  onUnreadCountChange: (count: number) => void;
  onMinimizedPmRead: (peerId: string) => void;
  onSwitchAccount: () => void;
  onMinimizeChat: (peer: PublicUserSummary) => void;
  onCloseChat: (peerId: string) => void;
  onReportUser: (peer: PublicUserSummary) => void;
  onConversationDeleted: (peerId: string) => void;
  onMobileThreadOpenChange: (open: boolean) => void;
  initialInboxOnly: boolean;
  inboxBackdropExternal?: boolean;
  onCloseInbox: () => void;
  onOpenInboxThread: (userId: string) => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}

export function PrivateMessagesView({
  session,
  socket,
  onlineUsers,
  allUsers,
  allowedUserIds,
  stickers,
  showOnlineUsers,
  onToggleOnlineUsers,
  onCloseOnlineUsers,
  onOpenFm,
  onOpenProfile,
  initialPeerId,
  onUnreadCountChange,
  onMinimizedPmRead,
  onSwitchAccount,
  onMinimizeChat,
  onCloseChat,
  onReportUser,
  onConversationDeleted,
  onMobileThreadOpenChange,
  initialInboxOnly,
  inboxBackdropExternal = false,
  onCloseInbox,
  onOpenInboxThread,
  onNotify,
}: PrivateMessagesViewProps) {
  const canAccessPrivateMessages = session.permissions.includes('pm:access');
  const conversationCacheKey = session.user.id;
  const cachedConversations =
    pmConversationCache.get(conversationCacheKey) ?? [];
  const earlyPeer = initialPeerId
    ? (allUsers.find((user) => user.id === initialPeerId) ??
      cachedConversations.find(
        (conversation) => conversation.peer.id === initialPeerId,
      )?.peer ??
      null)
    : null;
  const [conversations, setConversations] =
    useState<ConversationSummary[]>(cachedConversations);
  const [selectedPeer, setSelectedPeer] = useState<PublicUserSummary | null>(
    earlyPeer,
  );
  const selectedPeerRef = useRef(selectedPeer);
  const [messages, setMessages] = useState<PrivateMessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [visibleMessageCount, setVisibleMessageCount] = useState(
    INITIAL_VISIBLE_PM_MESSAGES,
  );
  const [search, setSearch] = useState('');
  const [searchedUsers, setSearchedUsers] = useState<PublicUserSummary[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<PrivateMessageItem | null>(
    null,
  );
  const [composerFocused, setComposerFocused] = useState(false);
  const [visualCaretX, setVisualCaretX] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaSending, setMediaSending] = useState(false);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [pendingMessageIds, setPendingMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [pendingMedia, setPendingMedia] = useState<File | null>(null);
  const [mediaSelectionError, setMediaSelectionError] = useState('');
  const [uploadedMedia, setUploadedMedia] = useState<UploadedChatMedia | null>(
    null,
  );
  const [activePopover, setActivePopover] = useState<
    'emoji' | 'sticker' | 'gif' | 'youtube' | null
  >(null);
  const [selectedStickerPack, setSelectedStickerPack] = useState('');
  const [selectedStickerTokens, setSelectedStickerTokens] = useState<
    SelectedStickerToken[]
  >([]);
  const [peerTyping, setPeerTyping] = useState(false);
  const [confirmDeleteConversation, setConfirmDeleteConversation] =
    useState(false);
  const [profileActionsOpen, setProfileActionsOpen] = useState(false);
  const [inboxOnly, setInboxOnly] = useState(initialInboxOnly);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(
    Boolean(initialPeerId),
  );
  const isMuted = session.user.status === 'muted';

  const threadRef = useRef<HTMLDivElement | null>(null);
  const mediaUploadControllerRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const profileActionsRef = useRef<HTMLDivElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);
  const composerSelectionRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const allFilesInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const threadRequestRef = useRef(0);
  const unreadRevisionRef = useRef(0);
  const confirmedClientMessageIdsRef = useRef(
    new Map<string, PrivateMessageItem>(),
  );
  const deletingMessageIdsRef = useRef(new Set<string>());

  useEffect(() => {
    pmConversationCache.set(conversationCacheKey, conversations);
  }, [conversationCacheKey, conversations]);

  useEffect(() => {
    selectedPeerRef.current = selectedPeer;
  }, [selectedPeer]);

  useEffect(
    () => () => {
      if (typingTimeoutRef.current !== null) {
        window.clearTimeout(typingTimeoutRef.current);
      }
      mediaUploadControllerRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (isMuted) setActivePopover(null);
  }, [isMuted]);

  useEffect(() => {
    if (!profileActionsOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !profileActionsRef.current?.contains(event.target)
      ) {
        setProfileActionsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileActionsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [profileActionsOpen]);

  const selectedPeerId = selectedPeer?.id;
  useEffect(() => {
    const mobileThreadActive = Boolean(mobileThreadOpen && selectedPeerId);
    onMobileThreadOpenChange(mobileThreadActive);
    if (!mobileThreadActive || window.innerWidth >= 768) return;

    window.history.pushState(
      { ...window.history.state, yazhiPmThreadOpen: true },
      '',
      window.location.href,
    );

    const handleMobileBack = () => {
      setMobileThreadOpen(false);
      onMobileThreadOpenChange(false);
    };
    window.addEventListener('popstate', handleMobileBack);
    return () => window.removeEventListener('popstate', handleMobileBack);
  }, [mobileThreadOpen, selectedPeerId, onMobileThreadOpenChange]);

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

  function handleComposerFocus() {
    setComposerFocused(true);
    setVisualCaretX(null);
    setActivePopover(null);
  }

  function handleComposerBlur() {
    setComposerFocused(false);
    rememberComposerSelection();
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

  useEffect(() => {
    if (!showOnlineUsers) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseOnlineUsers();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [showOnlineUsers, onCloseOnlineUsers]);

  useEffect(() => {
    if (!inboxOnly) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseInbox();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [inboxOnly, onCloseInbox]);

  async function loadConversations() {
    if (!canAccessPrivateMessages) return;
    const unreadRevision = unreadRevisionRef.current;
    // Open a requested thread immediately from the user directory or cache;
    // don't hold thread loading behind the inbox request.
    if (initialPeerId) {
      const peer =
        allUsers.find((user) => user.id === initialPeerId) ??
        pmConversationCache
          .get(conversationCacheKey)
          ?.find((conversation) => conversation.peer.id === initialPeerId)
          ?.peer;
      if (peer) {
        setSelectedPeer(peer);
        setMobileThreadOpen(true);
      }
    }
    try {
      const data = await fetchPmConversations(
        conversationCacheKey,
        session.token,
      );
      const activePeerId = selectedPeerRef.current?.id;
      setConversations(
        data.conversations.map((conversation) =>
          conversation.peer.id === activePeerId
            ? { ...conversation, unreadCount: 0 }
            : conversation,
        ),
      );
      if (unreadRevision === unreadRevisionRef.current) {
        onUnreadCountChange(data.totalUnread);
      }

      if (initialPeerId) {
        const peer =
          allUsers.find((user) => user.id === initialPeerId) ??
          data.conversations.find(
            (conversation) => conversation.peer.id === initialPeerId,
          )?.peer;
        if (peer) {
          setSelectedPeer(peer);
          setMobileThreadOpen(true);
        }
      } else if (
        !inboxOnly &&
        !selectedPeer &&
        data.conversations[0] &&
        window.innerWidth >= 768
      ) {
        setSelectedPeer(data.conversations[0].peer);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to load inbox',
        'error',
      );
    }
  }

  async function loadThread(peerId: string) {
    if (!canAccessPrivateMessages) return;
    unreadRevisionRef.current += 1;
    const unreadRevision = unreadRevisionRef.current;
    setConversations((prev) =>
      prev.map((conversation) =>
        conversation.peer.id === peerId
          ? { ...conversation, unreadCount: 0 }
          : conversation,
      ),
    );
    const requestId = ++threadRequestRef.current;
    const cacheKey = `${session.user.id}:${peerId}`;
    const cached = pmThreadCache.get(cacheKey);
    if (cached) {
      cachePmThread(cacheKey, cached);
      setMessages(cached);
      setLoadingThread(false);
    } else {
      setLoadingThread(true);
    }
    try {
      const data = await apiRequest<{
        peer: PublicUserSummary;
        messages: PrivateMessageItem[];
        totalUnread: number;
      }>(`/api/pm/conversations/${encodeURIComponent(peerId)}/messages`, {
        token: session.token,
      });
      // The cache is shown immediately above, but replace it with the latest
      // server window. Timestamp-only deltas can miss messages when a device
      // clock is ahead or a cached optimistic message has not been persisted.
      if (requestId === threadRequestRef.current) {
        cachePmThread(cacheKey, data.messages);
        setMessages(data.messages);
        const el = threadRef.current;
        if (el) {
          [0, 50, 150, 350].forEach((delay) =>
            window.setTimeout(() => {
              el.scrollTop = el.scrollHeight;
            }, delay),
          );
        }
        if (unreadRevision === unreadRevisionRef.current) {
          onUnreadCountChange(data.totalUnread);
        }
        onMinimizedPmRead(peerId);
        setConversations((prev) =>
          prev.map((c) =>
            c.peer.id === peerId ? { ...c, unreadCount: 0 } : c,
          ),
        );
      }
    } catch (err) {
      if (requestId === threadRequestRef.current) {
        onNotify(
          err instanceof Error ? err.message : 'Failed to load messages',
          'error',
        );
      }
    } finally {
      if (requestId === threadRequestRef.current) setLoadingThread(false);
    }
  }

  useEffect(() => {
    void loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.token, initialPeerId]);

  useEffect(() => {
    if (selectedPeer) {
      void loadThread(selectedPeer.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPeer?.id]);

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) {
      setSearchedUsers([]);
      setSearchLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      void apiRequest<{ users: PublicUserSummary[] }>(
        `/api/users?q=${encodeURIComponent(query)}&limit=50`,
        { token: session.token },
      )
        .then((response) => {
          if (active) setSearchedUsers(response.users);
        })
        .catch(() => {
          if (active) setSearchedUsers([]);
        })
        .finally(() => {
          if (active) setSearchLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, session.token]);

  const latestThreadMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    let cancelled = false;
    const scrollToLatest = () => {
      if (cancelled) return;
      el.scrollTop = el.scrollHeight;
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        el.scrollTop = el.scrollHeight;
        window.requestAnimationFrame(() => {
          if (cancelled) return;
          el.scrollTop = el.scrollHeight;
        });
      });
    };
    el.setAttribute('data-scroll-anchoring', 'true');
    const frame = window.requestAnimationFrame(() => {
      scrollToLatest();
      [50, 150, 350, 900].forEach((delay) =>
        window.setTimeout(() => {
          scrollToLatest();
          if (delay === 900 && !cancelled) {
            el.removeAttribute('data-scroll-anchoring');
          }
        }, delay),
      );
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      el.removeAttribute('data-scroll-anchoring');
    };
  }, [latestThreadMessageId, selectedPeer?.id]);

  useEffect(() => {
    if (!socket || !canAccessPrivateMessages) return;

    const handleReceive = (payload: {
      message: PrivateMessageItem;
      clientMessageId?: string;
      totalUnread?: number;
      sender?: PublicUserSummary;
    }) => {
      unreadRevisionRef.current += 1;
      const msg = payload.message;
      const peerId =
        msg.senderId === session.user.id ? msg.recipientId : msg.senderId;
      const cacheKey = `${session.user.id}:${peerId}`;
      const pendingId = payload.clientMessageId
        ? `pending_${payload.clientMessageId}`
        : undefined;
      if (payload.clientMessageId) {
        confirmedClientMessageIdsRef.current.set(payload.clientMessageId, msg);
      }
      const cached = pmThreadCache.get(cacheKey) ?? [];
      const withoutPending = pendingId
        ? cached.filter((existing) => existing.id !== pendingId)
        : cached;
      const wasAlreadyKnown = withoutPending.some(
        (existing) => existing.id === msg.id,
      );
      if (!wasAlreadyKnown) {
        cachePmThread(cacheKey, [...withoutPending.slice(-99), msg]);
      } else if (pendingId) {
        cachePmThread(cacheKey, withoutPending);
      }
      if (pendingId) {
        setPendingMessageIds((current) => {
          if (!current.has(pendingId)) return current;
          const next = new Set(current);
          next.delete(pendingId);
          return next;
        });
      }
      if (selectedPeer?.id === peerId) {
        setMessages((prev) => {
          const next = pendingId
            ? prev.filter((existing) => existing.id !== pendingId)
            : prev;
          return next.some((existing) => existing.id === msg.id)
            ? next
            : [...next.slice(-99), msg];
        });
        if (msg.recipientId === session.user.id) {
          setConversations((current) =>
            current.map((conversation) =>
              conversation.peer.id === peerId
                ? { ...conversation, unreadCount: 0 }
                : conversation,
            ),
          );
          onMinimizedPmRead(peerId);
          const readRevision = unreadRevisionRef.current;
          void apiRequest<{ totalUnread: number }>(
            `/api/pm/conversations/${peerId}/read`,
            {
              method: 'POST',
              token: session.token,
            },
          )
            .then((res) => {
              if (readRevision === unreadRevisionRef.current) {
                onUnreadCountChange(res.totalUnread);
              }
            })
            .catch((error: unknown) => {
              onNotify(
                error instanceof Error
                  ? error.message
                  : 'Could not mark private messages as read',
                'error',
              );
            });
        }
      }
      const unreadDelta =
        !wasAlreadyKnown &&
        msg.recipientId === session.user.id &&
        selectedPeer?.id !== peerId
          ? 1
          : 0;
      if (msg.recipientId === session.user.id) {
        if (Number.isFinite(payload.totalUnread)) {
          onUnreadCountChange(Math.max(0, payload.totalUnread ?? 0));
        } else if (unreadDelta) {
          onUnreadCountChange(session.unreadPmCount + unreadDelta);
        }
      }
      setConversations((current) => {
        const existing = current.find((item) => item.peer.id === peerId);
        const peer =
          existing?.peer ??
          (selectedPeer?.id === peerId
            ? selectedPeer
            : allUsers.find((user) => user.id === peerId)) ??
          (payload.sender?.id === peerId ? payload.sender : undefined);
        if (!peer) return current;
        const next: ConversationSummary = {
          conversationId: msg.conversationId,
          peer,
          unreadCount:
            msg.recipientId === session.user.id && selectedPeer?.id === peerId
              ? 0
              : (existing?.unreadCount ?? 0) + unreadDelta,
          lastMessageText:
            msg.text || `[${msg.attachments[0]?.kind ?? 'media'}]`,
          lastMessageAt: msg.createdAt,
        };
        return [
          next,
          ...current.filter((item) => item.peer.id !== peerId),
        ].sort((left, right) =>
          right.lastMessageAt.localeCompare(left.lastMessageAt),
        );
      });
    };

    const handleConversationDeleted = (payload: {
      peerId: string;
      deletedBy: string;
      totalUnread: number;
    }) => {
      unreadRevisionRef.current += 1;
      setConversations((prev) =>
        prev.filter((conversation) => conversation.peer.id !== payload.peerId),
      );
      onUnreadCountChange(payload.totalUnread);
      onConversationDeleted(payload.peerId);
      pmThreadCache.delete(`${session.user.id}:${payload.peerId}`);
      if (selectedPeer?.id === payload.peerId) {
        setSelectedPeer(null);
        setMessages([]);
        setMobileThreadOpen(false);
        setProfileActionsOpen(false);
        setConfirmDeleteConversation(false);
        onMobileThreadOpenChange(false);
      }
      if (payload.deletedBy !== session.user.id) {
        onNotify('This conversation was deleted by the other user');
      }
    };

    const handleMessageDeleted = (payload: {
      peerId: string;
      messageId: string;
      deletedBy: string;
      totalUnread: number;
      conversation: Pick<
        ConversationSummary,
        'unreadCount' | 'lastMessageText' | 'lastMessageAt'
      >;
    }) => {
      unreadRevisionRef.current += 1;
      removeCachedPrivateMessage(
        session.user.id,
        payload.peerId,
        payload.messageId,
      );
      if (selectedPeer?.id === payload.peerId) {
        setMessages((current) =>
          current.filter((message) => message.id !== payload.messageId),
        );
      }
      const updateConversation = (items: ConversationSummary[]) =>
        items
          .map((conversation) =>
            conversation.peer.id === payload.peerId
              ? { ...conversation, ...payload.conversation }
              : conversation,
          )
          .sort((left, right) =>
            right.lastMessageAt.localeCompare(left.lastMessageAt),
          );
      setConversations((current) => {
        const updated = updateConversation(current);
        pmConversationCache.set(conversationCacheKey, updated);
        return updated;
      });
      onUnreadCountChange(payload.totalUnread);
      if (payload.deletedBy !== session.user.id) {
        onNotify('A private message was deleted by the other user');
      }
    };

    const handleTyping = (payload: {
      fromUserId: string;
      isTyping: boolean;
    }) => {
      if (selectedPeer?.id === payload.fromUserId) {
        setPeerTyping(payload.isTyping);
      }
    };

    const handleRead = (payload: { readerId: string; readAt: string }) => {
      if (selectedPeer?.id !== payload.readerId) return;
      const cacheKey = `${session.user.id}:${payload.readerId}`;
      const updateReadState = (items: PrivateMessageItem[]) =>
        items.map((message) =>
          message.senderId === session.user.id &&
          message.recipientId === payload.readerId &&
          message.createdAt <= payload.readAt
            ? { ...message, readAt: message.readAt ?? payload.readAt }
            : message,
        );
      setMessages(updateReadState);
      const cached = pmThreadCache.get(cacheKey);
      if (cached) cachePmThread(cacheKey, updateReadState(cached));
    };

    const handleDelivered = (payload: {
      messageId: string;
      deliveredAt: string;
    }) => {
      const updateDelivered = (items: PrivateMessageItem[]) =>
        items.map((message) =>
          message.id === payload.messageId
            ? {
                ...message,
                deliveredAt: message.deliveredAt ?? payload.deliveredAt,
              }
            : message,
        );
      setMessages(updateDelivered);
      if (selectedPeer) {
        const key = `${session.user.id}:${selectedPeer.id}`;
        const cached = pmThreadCache.get(key);
        if (cached) cachePmThread(key, updateDelivered(cached));
      }
    };

    socket.on('pm:receive', handleReceive);
    socket.on('pm:sent', handleReceive);
    socket.on('pm:conversation_deleted', handleConversationDeleted);
    socket.on('pm:message_deleted', handleMessageDeleted);
    socket.on('pm:read', handleRead);
    socket.on('pm:delivered', handleDelivered);
    socket.on('pm:typing', handleTyping);
    return () => {
      socket.off('pm:receive', handleReceive);
      socket.off('pm:sent', handleReceive);
      socket.off('pm:conversation_deleted', handleConversationDeleted);
      socket.off('pm:message_deleted', handleMessageDeleted);
      socket.off('pm:read', handleRead);
      socket.off('pm:delivered', handleDelivered);
      socket.off('pm:typing', handleTyping);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, selectedPeer?.id, session.token]);

  function handleDraftChange(
    value: string,
    nextStickerTokens?: SelectedStickerToken[],
  ) {
    if (nextStickerTokens) {
      setSelectedStickerTokens(nextStickerTokens);
    } else {
      setSelectedStickerTokens((current) =>
        updateStickerTokenPositions(current, draft, value),
      );
    }
    setDraft(value);
    if (!selectedPeer) return;
    socket?.emit('pm:typing', {
      peerId: selectedPeer.id,
      isTyping: value.trim().length > 0,
    });
    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      if (selectedPeer) {
        socket?.emit('pm:typing', {
          peerId: selectedPeer.id,
          isTyping: false,
        });
      }
    }, 3200);
  }

  function insertEmoji(emoji: string) {
    const start = composerSelectionRef.current?.start ?? draft.length;
    const end = composerSelectionRef.current?.end ?? start;
    const nextDraft = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    if (nextDraft.length > 1000) {
      onNotify('There is not enough room for this emoji.', 'error');
      return;
    }

    const nextCursor = start + emoji.length;
    handleDraftChange(nextDraft);
    showComposerCaretAt(nextCursor);
  }

  function handleMediaFilesSelected(files: File[]) {
    const file = files[0];
    if (!file) return;
    setMediaSelectionError('');
    const error = getChatMediaUploadError(file);
    if (error) {
      setMediaSelectionError(error);
      return;
    }
    if (uploadedMedia) {
      setMediaSelectionError(
        'Remove the current attachment before choosing another.',
      );
      return;
    }
    setPendingMedia(file);
    setActivePopover(null);
  }

  function cancelMediaUpload() {
    mediaUploadControllerRef.current?.abort();
  }

  function handleKeyboardMediaFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    const error = getChatMediaUploadError(file);
    if (error) {
      setMediaSelectionError(error);
      return;
    }
    if (pendingMedia || uploadedMedia) {
      setMediaSelectionError(
        'Remove the current attachment before sending keyboard media.',
      );
      return;
    }
    setMediaSelectionError('');
    if (sending) {
      setPendingMedia(file);
      return;
    }
    void sendMessage(undefined, file);
  }

  function handleVoiceMessageRecorded(file: File) {
    setMediaSelectionError('');
    const error = getChatMediaUploadError(file);
    if (error) {
      setMediaSelectionError(error);
      return;
    }
    if (pendingMedia || uploadedMedia) {
      setMediaSelectionError(
        'Remove the current attachment before choosing another.',
      );
      return;
    }
    setPendingMedia(file);
  }

  async function removeUploadedMedia() {
    if (!uploadedMedia) return;
    try {
      await apiRequest(`/api/chat/media/${uploadedMedia.id}`, {
        method: 'DELETE',
        token: session.token,
      });
      setUploadedMedia(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not remove media',
        'error',
      );
    }
  }

  function selectYouTubeVideo(video: YouTubePlaylistItem) {
    const nextDraft = draft.trim()
      ? `${draft.trimEnd()} ${video.url}`
      : video.url;
    if (nextDraft.length > 1000) {
      onNotify(
        'There is not enough room for the selected video link.',
        'error',
      );
      return;
    }
    handleDraftChange(nextDraft);
    setActivePopover(null);
    messageInputRef.current?.focus();
  }

  function selectSticker(sticker: StickerDraft) {
    const catalog = stickers.map((item) => ({
      source: 'catalog' as const,
      id: item.id,
      title: item.label,
      code: item.code,
      previewUrl: item.url,
    }));
    const composition = serializeStickerTokens(
      draft,
      selectedStickerTokens,
      catalog,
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
      Math.min(
        composerSelectionRef.current?.start ?? draft.length,
        draft.length,
      ),
    );
    const end = Math.max(
      start,
      Math.min(composerSelectionRef.current?.end ?? start, draft.length),
    );
    const code = getStickerCode(sticker, selectedStickerTokens, draft);
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const leadingSpace = before && !/\s$/.test(before) ? ' ' : '';
    const trailingSpace = !after || !/^\s/.test(after) ? ' ' : '';
    const nextDraft = `${before}${leadingSpace}${code}${trailingSpace}${after}`;
    if (nextDraft.length > 1000) {
      onNotify('There is not enough room for this sticker code.', 'error');
      return;
    }

    const nextTokens = [
      ...updateStickerTokenPositions(selectedStickerTokens, draft, nextDraft),
      { code, position: start + leadingSpace.length, sticker },
    ];
    handleDraftChange(nextDraft, nextTokens);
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
    attachment?: MessageAttachment,
    directMediaFile?: File,
  ) {
    if (!selectedPeer || sending || isMuted) return;
    const peer = selectedPeer;
    const replyTargetSnapshot = replyTarget;
    const originalDraft = draft;
    const originalStickerTokens = selectedStickerTokens;
    const originalPendingMedia = pendingMedia;
    const originalUploadedMedia = uploadedMedia;
    let directMediaUploaded = false;
    const catalog = stickers.map((item) => ({
      source: 'catalog' as const,
      id: item.id,
      title: item.label,
      code: item.code,
      previewUrl: item.url,
    }));
    const composition = serializeStickerTokens(
      draft,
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
    const text = composition.text.trim();
    const leadingTrim =
      composition.text.length - composition.text.trimStart().length;
    const stickerAttachments: MessageAttachment[] = composition.stickers.map(
      ({ sticker, position }) => ({
        kind: 'sticker',
        // Built-in sticker previews use data: URLs for local rendering. Send
        // their catalog ID instead; the receiver resolves the safe catalog URL.
        url: '',
        ...(sticker.source === 'giphy'
          ? {
              provider: 'giphy',
              providerId: sticker.id,
              attribution: sticker.attribution,
              attributionUrl: sticker.attributionUrl,
            }
          : { stickerId: sticker.id }),
        title: sticker.title,
        position: Math.max(0, Math.min(position - leadingTrim, text.length)),
      }),
    );
    if (
      !text &&
      !attachment &&
      stickerAttachments.length === 0 &&
      !pendingMedia &&
      !directMediaFile &&
      !uploadedMedia
    ) {
      return;
    }

    setSending(true);
    const mediaUploadController =
      !uploadedMedia && (directMediaFile || pendingMedia)
        ? new AbortController()
        : null;
    const hasMediaToSend = Boolean(
      directMediaFile || pendingMedia || uploadedMedia,
    );
    setMediaSending(hasMediaToSend);
    if (mediaUploadController) {
      mediaUploadControllerRef.current = mediaUploadController;
      setUploadingMedia(true);
    }
    let optimisticId: string | null = null;
    let clientMessageId: string | null = null;
    try {
      let nextAttachment = attachment;
      if (!nextAttachment && uploadedMedia) {
        const category = getChatMediaUploadCategory(uploadedMedia.mimeType);
        if (!category) throw new Error('Unsupported media attachment type');
        nextAttachment = {
          kind: category,
          url: uploadedMedia.url,
          title: uploadedMedia.title,
          mimeType: uploadedMedia.mimeType,
        };
      } else if (!nextAttachment && (directMediaFile || pendingMedia)) {
        const fileToUpload = directMediaFile ?? pendingMedia!;
        const result = await uploadChatMediaWithPresign(
          fileToUpload,
          session.token,
          'public-chat',
          mediaUploadController?.signal,
        );
        if (mediaUploadController?.signal.aborted) {
          throw new DOMException('Upload cancelled', 'AbortError');
        }
        directMediaUploaded = Boolean(directMediaFile);
        setUploadedMedia(result.attachment);
        setPendingMedia(null);
        const category = getChatMediaUploadCategory(result.attachment.mimeType);
        if (!category) throw new Error('Unsupported media attachment type');
        nextAttachment = {
          kind: category,
          url: result.attachment.url,
          title: result.attachment.title,
          mimeType: result.attachment.mimeType,
        };
      }

      const nextClientMessageId = createClientMessageId();
      clientMessageId = nextClientMessageId;
      const optimisticMessageId = `pending_${nextClientMessageId}`;
      optimisticId = optimisticMessageId;
      const optimisticMessage: PrivateMessageItem = {
        id: optimisticMessageId,
        conversationId:
          conversations.find((item) => item.peer.id === peer.id)
            ?.conversationId ?? `pending_${peer.id}`,
        senderId: session.user.id,
        recipientId: peer.id,
        text,
        attachments: [
          ...(nextAttachment ? [nextAttachment] : []),
          ...stickerAttachments,
        ],
        ...(replyTargetSnapshot
          ? {
              replyTo: {
                messageId: replyTargetSnapshot.id,
                senderUsername:
                  replyTargetSnapshot.senderId === session.user.id
                    ? session.user.username
                    : peer.username,
                excerpt: replyTargetSnapshot.text.slice(0, 80) || '[Media]',
                attachments: replyTargetSnapshot.attachments.map((item) => ({
                  ...item,
                })),
              },
            }
          : {}),
        createdAt: new Date().toISOString(),
      };
      const cacheKey = `${session.user.id}:${peer.id}`;
      const cached = pmThreadCache.get(cacheKey) ?? [];
      setMessages((prev) => [...prev.slice(-99), optimisticMessage]);
      cachePmThread(cacheKey, [...cached.slice(-99), optimisticMessage]);
      setPendingMessageIds((current) =>
        new Set(current).add(optimisticMessageId),
      );
      setDraft('');
      setReplyTarget(null);
      setSelectedStickerTokens([]);
      setPendingMedia(null);
      setUploadedMedia(null);
      composerSelectionRef.current = null;
      setActivePopover(null);
      socket?.emit('pm:typing', { peerId: peer.id, isTyping: false });

      const sendViaHttp = () =>
        apiRequest<{
          message: PrivateMessageItem;
          clientMessageId?: string;
        }>(`/api/pm/conversations/${encodeURIComponent(peer.id)}/messages`, {
          method: 'POST',
          token: session.token,
          body: {
            text,
            ...(nextAttachment ? { attachment: nextAttachment } : {}),
            stickers: stickerAttachments,
            clientMessageId: nextClientMessageId,
            ...(replyTargetSnapshot
              ? { replyToId: replyTargetSnapshot.id }
              : {}),
          },
        });
      let result: {
        message: PrivateMessageItem;
        clientMessageId?: string;
      };
      if (
        socket?.connected &&
        !nextAttachment &&
        stickerAttachments.length === 0
      ) {
        try {
          result = await new Promise<{
            message: PrivateMessageItem;
            clientMessageId?: string;
          }>((resolve, reject) => {
            const timeout = window.setTimeout(
              () => reject(new Error('Private message confirmation timed out')),
              10_000,
            );
            socket.emit(
              'pm:send',
              {
                peerId: peer.id,
                text,
                clientMessageId: nextClientMessageId,
                ...(replyTargetSnapshot
                  ? { replyToId: replyTargetSnapshot.id }
                  : {}),
              },
              (response: {
                ok: boolean;
                error?: string;
                message?: PrivateMessageItem;
                clientMessageId?: string;
              }) => {
                window.clearTimeout(timeout);
                if (!response.ok || !response.message) {
                  reject(
                    new Error(
                      response.error ?? 'Failed to send private message',
                    ),
                  );
                  return;
                }
                resolve({
                  message: response.message,
                  ...(response.clientMessageId
                    ? { clientMessageId: response.clientMessageId }
                    : {}),
                });
              },
            );
          });
        } catch (socketError) {
          const deliveredMessage =
            confirmedClientMessageIdsRef.current.get(nextClientMessageId);
          if (deliveredMessage) {
            result = {
              message: deliveredMessage,
              clientMessageId: nextClientMessageId,
            };
          } else {
            console.warn(
              'Private message socket send failed; retrying over HTTP:',
              socketError,
            );
            result = await sendViaHttp();
          }
        }
      } else {
        result = await sendViaHttp();
      }
      setMessages((prev) => {
        const next = prev.filter(
          (message) => message.id !== optimisticMessageId,
        );
        return next.some((message) => message.id === result.message.id)
          ? next
          : [...next.slice(-99), result.message];
      });
      const latest = pmThreadCache.get(cacheKey) ?? [];
      const withoutOptimistic = latest.filter(
        (message) => message.id !== optimisticMessageId,
      );
      if (
        !withoutOptimistic.some((message) => message.id === result.message.id)
      ) {
        cachePmThread(cacheKey, [
          ...withoutOptimistic.slice(-99),
          result.message,
        ]);
      } else {
        cachePmThread(cacheKey, withoutOptimistic);
      }
      setPendingMessageIds((current) => {
        if (!current.has(optimisticMessageId)) return current;
        const next = new Set(current);
        next.delete(optimisticMessageId);
        return next;
      });
      confirmedClientMessageIdsRef.current.delete(clientMessageId);
    } catch (err) {
      if (
        clientMessageId &&
        confirmedClientMessageIdsRef.current.delete(clientMessageId)
      ) {
        return;
      }
      if (optimisticId) {
        const failedOptimisticId = optimisticId;
        setMessages((prev) =>
          prev.filter((message) => message.id !== failedOptimisticId),
        );
        const cached = pmThreadCache.get(`${session.user.id}:${peer.id}`) ?? [];
        cachePmThread(
          `${session.user.id}:${peer.id}`,
          cached.filter((message) => message.id !== failedOptimisticId),
        );
        setPendingMessageIds((current) => {
          const next = new Set(current);
          next.delete(failedOptimisticId);
          return next;
        });
      }
      setDraft((current) => current || originalDraft);
      setReplyTarget((current) => current ?? replyTargetSnapshot);
      setSelectedStickerTokens((current) =>
        current.length ? current : originalStickerTokens,
      );
      setPendingMedia(
        (current) =>
          current ??
          originalPendingMedia ??
          (directMediaUploaded ? null : (directMediaFile ?? null)),
      );
      setUploadedMedia((current) => current ?? originalUploadedMedia);
      if (!mediaUploadController?.signal.aborted) {
        onNotify(
          err instanceof Error ? err.message : 'Failed to send private message',
          'error',
        );
      }
    } finally {
      setSending(false);
      setMediaSending(false);
      if (mediaUploadController) {
        if (mediaUploadControllerRef.current === mediaUploadController) {
          mediaUploadControllerRef.current = null;
        }
        setUploadingMedia(false);
      }
    }
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void sendMessage();
    }
  }

  async function handleDeletePrivateMessage(message: PrivateMessageItem) {
    const peer = selectedPeerRef.current;
    if (
      !peer ||
      message.senderId !== session.user.id ||
      pendingMessageIds.has(message.id) ||
      deletingMessageIdsRef.current.has(message.id)
    ) {
      return;
    }

    deletingMessageIdsRef.current.add(message.id);
    try {
      const peerId = peer.id;
      const result = await apiRequest<{
        totalUnread: number;
        conversation: Pick<
          ConversationSummary,
          'unreadCount' | 'lastMessageText' | 'lastMessageAt'
        >;
      }>(
        `/api/pm/conversations/${encodeURIComponent(peerId)}/messages/${encodeURIComponent(message.id)}`,
        {
          method: 'DELETE',
          token: session.token,
        },
      );
      setMessages((current) =>
        current.filter((item) => item.id !== message.id),
      );
      removeCachedPrivateMessage(session.user.id, peerId, message.id);
      setConversations((current) => {
        const updated = current
          .map((conversation) =>
            conversation.peer.id === peerId
              ? { ...conversation, ...result.conversation }
              : conversation,
          )
          .sort((left, right) =>
            right.lastMessageAt.localeCompare(left.lastMessageAt),
          );
        pmConversationCache.set(conversationCacheKey, updated);
        return updated;
      });
      onUnreadCountChange(result.totalUnread);
      onNotify('Message deleted for both participants');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not delete message',
        'error',
      );
    } finally {
      deletingMessageIdsRef.current.delete(message.id);
    }
  }

  async function handleDeleteConversation() {
    if (!selectedPeer) return;
    try {
      const peerId = selectedPeer.id;
      const result = await apiRequest<{ totalUnread: number }>(
        `/api/pm/conversations/${encodeURIComponent(peerId)}`,
        {
          method: 'DELETE',
          token: session.token,
        },
      );
      setConversations((prev) =>
        prev.filter((conversation) => conversation.peer.id !== peerId),
      );
      pmThreadCache.delete(`${session.user.id}:${peerId}`);
      setSelectedPeer(null);
      setMessages([]);
      setMobileThreadOpen(false);
      setProfileActionsOpen(false);
      setConfirmDeleteConversation(false);
      onMobileThreadOpenChange(false);
      onConversationDeleted(peerId);
      onUnreadCountChange(result.totalUnread);
      onNotify('Conversation and messages deleted for both users');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not delete conversation',
        'error',
      );
    }
  }

  async function handleIgnoreUser() {
    if (!selectedPeer) return;
    setProfileActionsOpen(false);
    try {
      await apiRequest(
        `/api/users/me/ignores/${encodeURIComponent(selectedPeer.id)}`,
        {
          method: 'POST',
          token: session.token,
        },
      );
      onNotify('User added to your ignore list');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not ignore user',
        'error',
      );
    }
  }

  const filteredPmUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const users =
      q.length >= 2
        ? searchedUsers
        : q
          ? allUsers.filter(
              (user) =>
                user.username.toLowerCase().includes(q) &&
                (!allowedUserIds || allowedUserIds.has(user.id)),
            )
          : conversations.map((conversation) => conversation.peer);
    return users
      .filter((user) => !allowedUserIds || allowedUserIds.has(user.id))
      .map((user) => ({
        user,
        conversation: conversations.find(
          (conversation) => conversation.peer.id === user.id,
        ),
      }));
  }, [allUsers, allowedUserIds, conversations, search, searchedUsers]);
  const stickersById = useMemo(
    () => new Map(stickers.map((sticker) => [sticker.id, sticker])),
    [stickers],
  );
  const reinsertStickerRef = useRef(reinsertSticker);
  reinsertStickerRef.current = reinsertSticker;
  const stableReinsertSticker = useCallback((attachment: MessageAttachment) => {
    reinsertStickerRef.current(attachment);
  }, []);

  useEffect(() => {
    setReplyTarget(null);
    setVisibleMessageCount(INITIAL_VISIBLE_PM_MESSAGES);
  }, [selectedPeer?.id]);

  const visibleMessages = useMemo(
    () =>
      messages.length <= visibleMessageCount
        ? messages
        : messages.slice(-visibleMessageCount),
    [messages, visibleMessageCount],
  );
  const hiddenMessageCount = Math.max(
    0,
    messages.length - visibleMessages.length,
  );

  function showOlderMessages() {
    const el = threadRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    setVisibleMessageCount((count) => count + PM_WINDOW_STEP);
    if (el) {
      window.requestAnimationFrame(() => {
        const delta = el.scrollHeight - prevScrollHeight;
        if (delta > 0) el.scrollTop += delta;
      });
    }
  }

  const jumpToMessage = useCallback(
    (messageId: string) => {
      const targetIndex = messages.findIndex(
        (message) => message.id === messageId,
      );
      if (targetIndex < 0) return;
      const requiredVisibleCount = messages.length - targetIndex;
      if (requiredVisibleCount > visibleMessageCount) {
        setVisibleMessageCount(requiredVisibleCount);
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const target = document.getElementById(`pm-message-${messageId}`);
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
    [messages, visibleMessageCount],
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

  function openDirectoryConversation(userId: string) {
    const peer =
      allUsers.find((user) => user.id === userId) ??
      searchedUsers.find((user) => user.id === userId);
    if (!peer) return;
    if (inboxOnly) {
      onOpenInboxThread(userId);
      onCloseOnlineUsers();
      return;
    }
    setSelectedPeer(peer);
    setMobileThreadOpen(true);
    setInboxOnly(false);
    onCloseOnlineUsers();
  }

  const hasComposerContent = Boolean(
    draft.trim() ||
    selectedStickerTokens.length > 0 ||
    pendingMedia ||
    uploadedMedia,
  );

  if (!canAccessPrivateMessages) {
    const guestAccessDenied = session.isGuest;
    return (
      <div
        className="page-scroll"
        style={{ display: 'grid', placeItems: 'center' }}
      >
        <div
          className="card-elevated"
          style={{ maxWidth: 460, textAlign: 'center', padding: 32 }}
        >
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: 16,
              background: 'var(--accent-soft)',
              border: '1px solid var(--border-accent)',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px',
            }}
          >
            <Lock size={24} color="#a991ff" />
          </div>
          <h2 style={{ fontFamily: 'var(--font-display)', margin: '0 0 8px' }}>
            {guestAccessDenied
              ? 'Private Messages Require an Account'
              : 'Private Messages Are Unavailable'}
          </h2>
          <p
            style={{
              fontSize: 13,
              color: 'var(--text-secondary)',
              lineHeight: 1.6,
              margin: '0 0 20px',
            }}
          >
            {guestAccessDenied
              ? 'Guest sessions cannot use private messages with the current access settings. Register or sign in to continue.'
              : 'Private messaging is not enabled for your role. Contact an administrator if you need access.'}
          </p>
          {guestAccessDenied && (
            <button
              type="button"
              className="btn-primary"
              onClick={onSwitchAccount}
            >
              Sign In or Create Account
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`pm-shell ${inboxOnly ? 'pm-inbox-only' : ''} ${
        mobileThreadOpen && selectedPeer ? 'mobile-thread-active' : ''
      } ${showOnlineUsers ? 'pm-online-open' : ''}`}
    >
      {inboxOnly && !inboxBackdropExternal && (
        <div
          className="drawer-backdrop pm-inbox-backdrop"
          onClick={onCloseInbox}
        />
      )}
      <aside className="pm-sidebar">
        <div className="sidebar-header">
          <h3>Direct Inbox</h3>
          <button
            type="button"
            className={`pm-search-toggle ${searchOpen ? 'active' : ''}`}
            onClick={() => setSearchOpen((open) => !open)}
            title={searchOpen ? 'Close user search' : 'Search users'}
            aria-label={searchOpen ? 'Close user search' : 'Search users'}
            aria-expanded={searchOpen}
          >
            <Search size={14} />
          </button>
        </div>

        {searchOpen && (
          <div className="pm-search-field">
            <input
              className="input"
              autoFocus
              aria-label="Search users and conversations"
              placeholder="Search users..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}

        <div className="sidebar-scroll">
          {searchLoading && <p className="pm-empty">Searching members…</p>}
          {filteredPmUsers.map(({ user, conversation }) => (
            <div
              key={user.id}
              className={`pm-conv-item ${selectedPeer?.id === user.id ? 'active' : ''}`}
            >
              <button
                type="button"
                className="pm-conv-avatar-trigger"
                aria-label={`View ${user.username}'s profile`}
                title={`View ${user.username}'s profile`}
                onClick={() => onOpenProfile(user.id)}
              >
                <UserAvatar
                  src={user.avatarUrl}
                  name={user.username}
                  size={38}
                  role={user.role}
                  gender={user.gender}
                  crop={user.avatarCrop}
                />
              </button>
              <button
                type="button"
                className="pm-conv-open"
                aria-label={`Open conversation with ${user.username}`}
                onClick={() => {
                  if (inboxOnly) {
                    onOpenInboxThread(user.id);
                    return;
                  }
                  setSelectedPeer(user);
                  setMobileThreadOpen(true);
                  setInboxOnly(false);
                }}
              >
                <span className="pm-conv-name-row">
                  <UserRankBadge
                    role={user.role}
                    size={22}
                    className="pm-conv-rank-badge"
                  />
                  <span className="pm-conv-name">{user.username}</span>
                  {conversation && conversation.unreadCount > 0 && (
                    <span className="pm-conv-unread">
                      {conversation.unreadCount}
                    </span>
                  )}
                </span>
                <span className="pm-conv-last-message">
                  {conversation?.lastMessageText ?? 'Start a conversation'}
                </span>
              </button>
            </div>
          ))}
        </div>
      </aside>

      <section className="pm-thread">
        {selectedPeer ? (
          <>
            <div className="room-banner pm-thread-header">
              <div className="pm-thread-identity">
                <button
                  type="button"
                  className="pm-thread-profile-trigger"
                  onClick={() => onOpenProfile(selectedPeer.id)}
                  aria-label={`View ${selectedPeer.username}'s profile`}
                  title={`View ${selectedPeer.username}'s profile`}
                >
                  <UserAvatar
                    src={selectedPeer.avatarUrl}
                    name={selectedPeer.username}
                    size={34}
                    role={selectedPeer.role}
                    gender={selectedPeer.gender}
                    crop={selectedPeer.avatarCrop}
                  />
                  <span className="pm-thread-user">
                    <span className="pm-thread-name-row">
                      <strong className="pm-thread-username">
                        {selectedPeer.username}
                      </strong>
                    </span>
                  </span>
                </button>
              </div>

              <div className="pm-thread-actions">
                <button
                  type="button"
                  className="pm-header-icon-action"
                  onClick={() => onMinimizeChat(selectedPeer)}
                  title="Minimize chat"
                  aria-label={`Minimize chat with ${selectedPeer.username}`}
                >
                  <Minus size={17} />
                </button>
                <button
                  type="button"
                  className="pm-header-icon-action pm-delete-header-action"
                  onClick={() => setConfirmDeleteConversation(true)}
                  title="Delete conversation for both users"
                  aria-label={`Delete conversation with ${selectedPeer.username} for both users`}
                >
                  <Trash2 size={17} />
                </button>
                <div className="pm-profile-actions" ref={profileActionsRef}>
                  <button
                    type="button"
                    className="pm-header-icon-action"
                    aria-haspopup="menu"
                    aria-expanded={profileActionsOpen}
                    onClick={() => setProfileActionsOpen((open) => !open)}
                    title="More profile actions"
                    aria-label={`More actions for ${selectedPeer.username}`}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                  {profileActionsOpen && (
                    <div
                      className="msg-action-menu pm-profile-action-menu"
                      role="menu"
                      aria-label={`Actions for ${selectedPeer.username}`}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleIgnoreUser()}
                      >
                        <Ban size={14} aria-hidden="true" />
                        <span>Ignore user</span>
                      </button>
                      {selectedPeer.role !== 'OWNER' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setProfileActionsOpen(false);
                            onReportUser(selectedPeer);
                          }}
                        >
                          <Flag size={14} aria-hidden="true" />
                          <span>Report user</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="pm-header-icon-action pm-close-btn"
                  onClick={() => onCloseChat(selectedPeer.id)}
                  title="Close private chat and return to Main Lounge"
                  aria-label="Close private chat and return to Main Lounge"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="message-feed" ref={threadRef} style={{ gap: 10 }}>
              {messages.length === 0 && loadingThread ? (
                <LoadingIndicator
                  className="pm-thread-loading"
                  label="Loading messages…"
                />
              ) : messages.length === 0 ? (
                <div
                  style={{
                    margin: 'auto',
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: 13,
                  }}
                >
                  <MessageSquare
                    size={28}
                    style={{ opacity: 0.4, marginBottom: 8 }}
                  />
                  <div>
                    No messages yet with {selectedPeer.username}. Say hello!
                  </div>
                </div>
              ) : null}

              {hiddenMessageCount > 0 && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    padding: '4px 0 8px',
                  }}
                >
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={showOlderMessages}
                    style={{ fontSize: 12, minHeight: 30, borderRadius: 999 }}
                  >
                    Show older messages (
                    {Math.min(PM_WINDOW_STEP, hiddenMessageCount)} of{' '}
                    {hiddenMessageCount})
                  </button>
                </div>
              )}

              {visibleMessages.map((m, index) => {
                const messageDate = new Date(m.createdAt);
                const previousDate =
                  index > 0
                    ? new Date(visibleMessages[index - 1]!.createdAt)
                    : null;
                const showDayBand =
                  !previousDate ||
                  getLocalDateKey(messageDate) !==
                    getLocalDateKey(previousDate);
                return (
                  <Fragment key={m.id}>
                    {showDayBand && (
                      <div className="pm-time-band">
                        {index === 0
                          ? formatPmTimeBand(messageDate)
                          : formatPmDateBand(messageDate)}
                      </div>
                    )}
                    <PrivateMessageRow
                      message={m}
                      isMe={m.senderId === session.user.id}
                      isSending={pendingMessageIds.has(m.id)}
                      senderUsername={
                        m.senderId === session.user.id
                          ? session.user.username
                          : (selectedPeer?.username ?? 'Member')
                      }
                      stickersById={stickersById}
                      onReinsertSticker={stableReinsertSticker}
                      onReply={(message) => {
                        setReplyTarget(message);
                        window.requestAnimationFrame(() =>
                          messageInputRef.current?.focus(),
                        );
                      }}
                      onDelete={handleDeletePrivateMessage}
                      onJumpToMessage={jumpToMessage}
                    />
                  </Fragment>
                );
              })}
            </div>

            {isMuted ? (
              <div className="composer-wrap">
                <MutedChatNotice mutedUntil={session.user.mutedUntil} />
              </div>
            ) : (
              <div className="composer-wrap" ref={composerRef}>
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
                    <div className="composer-popover-heading">
                      <span>Stickers</span>
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={closeComposerPopover}
                        aria-label="Close sticker picker"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <>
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
                              import.meta.env.VITE_GIPHY_PRIVATE_STICKER_API_KEY?.trim() ??
                              ''
                            }
                            envVarName="VITE_GIPHY_PRIVATE_STICKER_API_KEY"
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
                        ) : packStickers.length > 0 ? (
                          <div className="sticker-grid">
                            {packStickers.map((sticker) => (
                              <button
                                key={sticker.id}
                                type="button"
                                className={`sticker-choice${activeStickerPack === 'Nocturne' ? ' sticker-choice-nocturne' : ''}`}
                                onClick={() =>
                                  selectSticker({
                                    source: 'catalog',
                                    id: sticker.id,
                                    title: sticker.label,
                                    code: sticker.code,
                                    previewUrl: sticker.url,
                                  })
                                }
                              >
                                <img
                                  src={
                                    activeStickerPack === 'Nocturne'
                                      ? getNocturneStickerUrl(
                                          sticker.url,
                                          isDarkTheme,
                                        )
                                      : sticker.url
                                  }
                                  alt={sticker.label}
                                  loading="lazy"
                                  decoding="async"
                                />
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="pm-composer-empty">
                            No stickers available.
                          </p>
                        )}
                      </StickerPackSwipeArea>
                    </>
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

                {peerTyping && (
                  <div className="typing-bar">
                    <span>{selectedPeer.username} is typing...</span>
                  </div>
                )}

                <div className="composer-box">
                  <input
                    ref={fileInputRef}
                    className="composer-file-input"
                    type="file"
                    accept="image/*,audio/*,video/*"
                    onChange={(event) => {
                      const files = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = '';
                      files.forEach((file) => recordRecentMedia(file));
                      handleMediaFilesSelected(files);
                    }}
                    disabled={sending || isMuted}
                    aria-label="Choose a photo, audio, or video from device"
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
                    onCaptureFile={(file) =>
                      void handleMediaFilesSelected([file])
                    }
                    onOpenGallery={() => fileInputRef.current?.click()}
                    onOpenFiles={() => allFilesInputRef.current?.click()}
                  />
                  {activePopover === 'gif' && !isMuted && (
                    <div className="floating-popover giphy-popover">
                      <div className="composer-popover-heading">
                        <span>GIFs</span>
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
                          import.meta.env.VITE_GIPHY_PRIVATE_CHAT_API_KEY?.trim() ??
                          ''
                        }
                        envVarName="VITE_GIPHY_PRIVATE_CHAT_API_KEY"
                        mediaType="gifs"
                        onSelect={(gif: GiphySelection) =>
                          void sendMessage({
                            kind: 'gif',
                            url: '',
                            provider: 'giphy',
                            providerId: gif.id,
                            previewUrl: gif.previewUrl,
                            title: gif.title,
                            attribution: gif.attribution,
                            attributionUrl: gif.attributionUrl,
                          })
                        }
                      />
                    </div>
                  )}

                  {replyTarget && (
                    <div className="pm-reply-composer-preview">
                      <span className="reply-quote-icon">
                        <Reply size={13} aria-hidden="true" />
                      </span>
                      <span>
                        <strong>
                          Replying to{' '}
                          {replyTarget.senderId === session.user.id
                            ? session.user.username
                            : selectedPeer.username}
                        </strong>
                        <small>
                          {removeEmbeddedMediaUrls(
                            replyTarget.text,
                            replyTarget.attachments,
                          ).slice(0, 100) ||
                            `${replyTarget.attachments[0]?.kind ?? 'Media'} attachment`}
                        </small>
                      </span>
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => setReplyTarget(null)}
                        aria-label="Cancel reply"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {(pendingMedia || uploadedMedia) && (
                    <div
                      className="composer-media-drafts"
                      aria-label="Attachments to send"
                    >
                      <div className="composer-media-draft">
                        {uploadedMedia &&
                        getChatMediaUploadCategory(uploadedMedia.mimeType) ===
                          'image' ? (
                          <ImageIcon
                            className="composer-media-image-mask"
                            size={17}
                            aria-label="Photo attachment"
                          />
                        ) : (
                          (() => {
                            const mimeType =
                              uploadedMedia?.mimeType ??
                              pendingMedia?.type ??
                              '';
                            const category =
                              getChatMediaUploadCategory(mimeType);
                            const Icon =
                              category === 'audio'
                                ? Music2
                                : category === 'video'
                                  ? Video
                                  : ImageIcon;
                            return <Icon size={17} aria-hidden="true" />;
                          })()
                        )}
                        <button
                          type="button"
                          className="mini-action-btn"
                          onClick={() => {
                            if (uploadedMedia) void removeUploadedMedia();
                            else setPendingMedia(null);
                          }}
                          disabled={sending || isMuted}
                          aria-label="Remove attached media"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="composer-input-row">
                    <ComposerMessageInput
                      ref={messageInputRef}
                      className="composer-message-input"
                      value={draft}
                      disabled={sending || isMuted}
                      maxLength={1000}
                      onChange={(value) => handleDraftChange(value)}
                      onSelectionChange={rememberComposerSelection}
                      onReceiveFiles={handleKeyboardMediaFiles}
                      onBlur={handleComposerBlur}
                      onPointerDown={() => setActivePopover(null)}
                      onFocus={handleComposerFocus}
                      onKeyDown={handleComposerKeyDown}
                      placeholder={`Message ${selectedPeer.username}...`}
                      ariaLabel={`Message ${selectedPeer.username}`}
                    />
                    {!composerFocused &&
                      visualCaretX !== null &&
                      ['emoji', 'sticker', 'gif'].includes(
                        activePopover ?? '',
                      ) &&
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
                    {session.user.role !== 'OWNER' &&
                    (!hasComposerContent || voiceRecording) ? (
                      <VoiceMessageRecorder
                        className="composer-send-btn composer-mic-send-btn"
                        disabled={
                          sending ||
                          isMuted ||
                          Boolean(pendingMedia || uploadedMedia)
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
                          (!uploadingMedia && Boolean(uploadedMedia))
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
                          <MediaTransferIndicator
                            cancellable={uploadingMedia}
                          />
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
          </>
        ) : (
          <div
            style={{ margin: 'auto', color: 'var(--text-muted)', fontSize: 13 }}
          >
            Select a conversation or click New to message a member.
          </div>
        )}
      </section>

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
                openDirectoryConversation(user.id)
              }
              onOpenMember={(user) => {
                onCloseOnlineUsers();
                onOpenProfile(user.id);
              }}
              onOpenPm={openDirectoryConversation}
              onNotify={onNotify}
            />
          </aside>
        </>
      )}

      {confirmDeleteConversation && selectedPeer && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Delete private conversation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setConfirmDeleteConversation(false);
            }
          }}
        >
          <div className="sheet-panel">
            <div className="sheet-header">
              <h3>Delete Conversation for Both?</h3>
            </div>
            <div className="sheet-body">
              <p
                style={{
                  fontSize: 14,
                  color: 'var(--text-secondary)',
                  margin: 0,
                  lineHeight: 1.55,
                }}
              >
                This permanently deletes the chat and all its messages for both
                you and <strong>{selectedPeer.username}</strong>. The
                conversation will be removed from both inboxes.
              </p>
            </div>
            <div className="sheet-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirmDeleteConversation(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => void handleDeleteConversation()}
              >
                Delete for Both
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
