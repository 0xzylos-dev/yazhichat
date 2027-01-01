import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type {
  OnlineUserPresence,
  PublicMessage,
  PublicUserSummary,
  Role,
  SessionState,
  SiteSettingsData,
  StickerPackItem,
} from '../types';
import { PublicChatView } from './PublicChatView';

export type CommunityRoomId = 'adults_only' | 'late_night_thoughts';

interface RawOnlineMember {
  id: string;
  username: string;
  role: string;
  avatarUrl?: string;
}

interface RawLoungeMessage {
  id: string;
  roomId: CommunityRoomId;
  authorId: string;
  authorUsername: string;
  authorRole: string;
  authorAvatarUrl?: string;
  text: string;
  replyTo?: {
    id: string;
    authorUsername: string;
    text: string;
  };
  attachments?: unknown[];
  createdAt: string;
}

function toPublicMessage(m: RawLoungeMessage): PublicMessage {
  return {
    id: m.id,
    senderId: m.authorId,
    senderUsername: m.authorUsername,
    senderRole: (m.authorRole as Role) ?? 'REGISTERED',
    senderAvatarUrl: m.authorAvatarUrl ?? '',
    senderTier: 'UNRANKED' as PublicMessage['senderTier'],
    text: m.text,
    mentions: [],
    likes: 0,
    likedBy: [],
    attachments: (m.attachments as PublicMessage['attachments']) ?? [],
    replyTo: m.replyTo
      ? ({
          messageId: m.replyTo.id,
          senderUsername: m.replyTo.authorUsername,
          text: m.replyTo.text,
        } as unknown as PublicMessage['replyTo'])
      : undefined,
    createdAt: m.createdAt,
  };
}

function toOnlinePresence(u: RawOnlineMember): OnlineUserPresence {
  return {
    userId: u.id,
    username: u.username,
    role: (u.role as Role) ?? 'REGISTERED',
    avatarUrl: u.avatarUrl ?? '',
    isGuest: false,
    status: 'active',
    rewardTier: 'UNRANKED' as OnlineUserPresence['rewardTier'],
    tagline: '',
    connectedAt: new Date().toISOString(),
  };
}

interface CommunityLoungeViewProps {
  roomId: CommunityRoomId;
  title: string;
  session: SessionState;
  socket: Socket | null;
  allUsers: PublicUserSummary[];
  siteSettings: SiteSettingsData;
  stickers: StickerPackItem[];
  showOnlineUsers: boolean;
  onCloseOnlineUsers: () => void;
  onToggleOnlineUsers: () => void;
  onOpenProfile: (userId: string) => void;
  onOpenPm: (userId: string) => void;
  onOpenFm: () => void;
  onReportMessage: (message: PublicMessage) => void;
  onModerateMessage: (message: PublicMessage) => void;
  onNotify: (text: string, kind?: 'info' | 'error') => void;
  onBack: () => void;
  onRoomRegistered?: () => void;
}

export function CommunityLoungeView({
  roomId,
  title,
  session,
  socket,
  allUsers,
  siteSettings,
  stickers,
  showOnlineUsers,
  onCloseOnlineUsers,
  onToggleOnlineUsers,
  onOpenProfile,
  onOpenPm,
  onOpenFm,
  onReportMessage,
  onModerateMessage,
  onNotify,
  onBack,
  onRoomRegistered,
}: CommunityLoungeViewProps) {
  const [gateState, setGateState] = useState<
    'checking' | 'warning' | 'ineligible' | 'ready'
  >(roomId === 'adults_only' ? 'checking' : 'ready');
  const [ineligibleReason, setIneligibleReason] = useState('');
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUserPresence[]>([]);
  const [registeredMemberIds, setRegisteredMemberIds] =
    useState<Set<string> | null>(null);

  useEffect(() => {
    if (roomId !== 'adults_only' || gateState !== 'ready') return;
    let cancelled = false;
    apiRequest<{ memberIds: string[] }>(
      `/api/communities/rooms/${roomId}/members`,
      { token: session.token },
    )
      .then((res) => {
        if (!cancelled) setRegisteredMemberIds(new Set(res.memberIds));
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, gateState, session.token]);

  useEffect(() => {
    if (roomId !== 'adults_only') {
      setGateState('ready');
      return;
    }
    let cancelled = false;
    setGateState('checking');
    apiRequest<{ eligible: boolean; accepted: boolean; reason?: string }>(
      `/api/communities/rooms/${roomId}/eligibility`,
      { token: session.token },
    )
      .then((res) => {
        if (cancelled) return;
        if (!res.eligible) {
          setIneligibleReason(
            res.reason ?? 'You must be 18 or older to enter this lounge.',
          );
          setGateState('ineligible');
        } else if (!res.accepted) {
          setGateState('warning');
        } else {
          setGateState('ready');
          if (roomId === 'adults_only') onRoomRegistered?.();
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setIneligibleReason(
          err instanceof Error ? err.message : 'Could not verify eligibility.',
        );
        setGateState('ineligible');
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, session.token, onRoomRegistered]);

  useEffect(() => {
    if (gateState !== 'ready' || !socket) return;

    socket.emit(
      'community_room:join',
      { roomId },
      (ack?: {
        ok?: boolean;
        error?: string;
        onlineUsers?: RawOnlineMember[];
        messages?: RawLoungeMessage[];
      }) => {
        if (ack?.error) {
          onNotify(ack.error, 'error');
          return;
        }
        if (ack?.onlineUsers) {
          setOnlineUsers(ack.onlineUsers.map(toOnlinePresence));
        }
        if (ack?.messages) {
          setMessages(ack.messages.map(toPublicMessage));
        }
      },
    );

    const onPresence = (data: {
      roomId: string;
      onlineUsers: RawOnlineMember[];
    }) => {
      if (data.roomId === roomId) {
        setOnlineUsers(data.onlineUsers.map(toOnlinePresence));
      }
    };
    const onMessage = (data: { roomId: string; message: RawLoungeMessage }) => {
      if (data.roomId === roomId) {
        setMessages((prev) => [...prev, toPublicMessage(data.message)]);
      }
    };
    const onMessageDeleted = (data: { roomId: string; messageId: string }) => {
      if (data.roomId === roomId) {
        setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
      }
    };

    socket.on('community_room:presence', onPresence);
    socket.on('community_room:message', onMessage);
    socket.on('community_room:message_deleted', onMessageDeleted);

    return () => {
      socket.emit('community_room:leave', { roomId });
      socket.off('community_room:presence', onPresence);
      socket.off('community_room:message', onMessage);
      socket.off('community_room:message_deleted', onMessageDeleted);
    };
  }, [gateState, roomId, socket, onNotify]);

  const handleAcceptWarning = async () => {
    try {
      await apiRequest(`/api/communities/rooms/${roomId}/accept`, {
        method: 'POST',
        token: session.token,
      });
      setGateState('ready');
      if (roomId === 'adults_only') onRoomRegistered?.();
    } catch (err) {
      setIneligibleReason(
        err instanceof Error ? err.message : 'Could not enter lounge.',
      );
      setGateState('ineligible');
    }
  };

  if (gateState === 'checking') {
    return (
      <section className="community-lounge-gate" aria-live="polite">
        <p>Checking lounge eligibility...</p>
      </section>
    );
  }

  if (gateState === 'ineligible') {
    return (
      <section className="community-lounge-gate">
        <h2>🔞 {title} – Restricted</h2>
        <p>{ineligibleReason}</p>
        <button type="button" className="btn-secondary" onClick={onBack}>
          Go Back
        </button>
      </section>
    );
  }

  if (gateState === 'warning') {
    return (
      <section className="community-lounge-gate">
        <div className="community-lounge-gate-icon" aria-hidden="true">
          🔞
        </div>
        <h2>{title} – Content Warning</h2>
        <ul className="community-lounge-gate-list">
          <li>This lounge is exclusively for adults aged 18+.</li>
          <li>Conversations may contain mature and adult-oriented topics.</li>
          <li>Content may not be suitable for general audiences.</li>
          <li>Participation is voluntary.</li>
          <li>
            You must confirm your eligibility and acknowledge this warning.
          </li>
        </ul>
        <div className="community-lounge-gate-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={handleAcceptWarning}
          >
            Enter Lounge
          </button>
          <button type="button" className="btn-secondary" onClick={onBack}>
            Go Back
          </button>
        </div>
      </section>
    );
  }

  const scopedAllUsers =
    roomId === 'adults_only' && registeredMemberIds
      ? allUsers.filter((u) => registeredMemberIds.has(u.id))
      : allUsers;

  return (
    <PublicChatView
      session={session}
      socket={socket}
      messages={messages}
      joinNotices={[]}
      onlineUsers={onlineUsers}
      allUsers={scopedAllUsers}
      siteSettings={siteSettings}
      stickers={stickers}
      showOnlineUsers={showOnlineUsers}
      onCloseOnlineUsers={onCloseOnlineUsers}
      minimizedPmPeer={null}
      minimizedPmHasUnread={false}
      onResumeMinimizedPmChat={() => {}}
      onToggleOnlineUsers={onToggleOnlineUsers}
      onOpenProfile={onOpenProfile}
      onOpenPm={onOpenPm}
      onOpenFm={onOpenFm}
      onMessageDelivered={(msg) => setMessages((prev) => [...prev, msg])}
      onReportMessage={onReportMessage}
      onModerateMessage={onModerateMessage}
      onNotify={onNotify}
      communityRoomId={roomId}
    />
  );
}
