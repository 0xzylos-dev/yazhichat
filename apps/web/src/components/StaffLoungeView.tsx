import { useEffect, useRef, useState } from 'react';
import { DoorOpen, Send, Shield } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type { SessionState, StaffRoomMessage } from '../types';
import { LoadingIndicator } from './LoadingIndicator';

interface StaffLoungeViewProps {
  session: SessionState;
  socket: Socket | null;
  onLeave: () => void;
  leaveLabel: string;
  onDisableMaintenance?: () => void;
  disablingMaintenance?: boolean;
}

export function StaffLoungeView({
  session,
  socket,
  onLeave,
  leaveLabel,
  onDisableMaintenance,
  disablingMaintenance = false,
}: StaffLoungeViewProps) {
  const [messages, setMessages] = useState<StaffRoomMessage[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const messageListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const appendMessage = (message: StaffRoomMessage) => {
      setMessages((current) =>
        current.some((item) => item.id === message.id)
          ? current
          : [...current.slice(-499), message],
      );
    };
    const receiveHistory = (history: StaffRoomMessage[]) => {
      setMessages(history);
    };
    const joinRoom = () => {
      socket?.emit(
        'staff-room:join',
        (result: { ok: boolean; error?: string }) => {
          if (active && !result.ok) {
            setError(result.error || 'Staff-room access is unavailable');
          }
        },
      );
    };

    socket?.on('staff-room:message', appendMessage);
    socket?.on('staff-room:history', receiveHistory);
    socket?.on('connect', joinRoom);
    if (socket?.connected) joinRoom();

    apiRequest<{ messages: StaffRoomMessage[] }>('/api/chat/staff-room', {
      token: session.token,
    })
      .then((response) => {
        if (active) setMessages(response.messages);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not load the staff lounge',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      socket?.off('staff-room:message', appendMessage);
      socket?.off('staff-room:history', receiveHistory);
      socket?.off('connect', joinRoom);
    };
  }, [session.token, socket]);

  useEffect(() => {
    const list = messageListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages]);

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || sending) return;
    setError('');
    setSending(true);
    try {
      const response = await apiRequest<{ message: StaffRoomMessage }>(
        '/api/chat/staff-room/messages',
        {
          method: 'POST',
          token: session.token,
          body: { text: cleanText },
        },
      );
      setMessages((current) =>
        current.some((item) => item.id === response.message.id)
          ? current
          : [...current.slice(-499), response.message],
      );
      setText('');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Message could not be sent',
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="staff-lounge" aria-labelledby="staff-lounge-title">
      <header className="staff-lounge-header">
        <div className="staff-lounge-heading">
          <span className="staff-lounge-icon" aria-hidden="true">
            <Shield size={18} />
          </span>
          <div>
            <p>STAFFS · PRIVATE ROOM</p>
            <h1 id="staff-lounge-title">Staff Lounge</h1>
          </div>
        </div>
        <div className="staff-lounge-header-actions">
          {onDisableMaintenance && (
            <button
              type="button"
              className="btn-secondary"
              disabled={disablingMaintenance}
              onClick={onDisableMaintenance}
            >
              {disablingMaintenance ? 'Reopening…' : 'End maintenance'}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onLeave}>
            <DoorOpen size={15} />
            {leaveLabel}
          </button>
        </div>
      </header>
      <div className="staff-lounge-notice">
        Private discussion is visible only to authorized staff.
      </div>
      <div
        className="staff-lounge-messages"
        ref={messageListRef}
        aria-live="polite"
        aria-label="Staff Lounge messages"
      >
        {loading ? (
          <LoadingIndicator
            className="staff-lounge-loading"
            ariaLabel="Loading staff discussion"
          />
        ) : messages.length === 0 ? (
          <p className="staff-lounge-empty">
            No messages yet. Start the staff discussion.
          </p>
        ) : (
          messages.map((message) => (
            <article className="staff-lounge-message" key={message.id}>
              <div>
                <strong>{message.senderUsername}</strong>
                <span>{message.senderUsername}</span>
                <time dateTime={message.createdAt}>
                  {new Date(message.createdAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
              </div>
              <p>{message.text}</p>
            </article>
          ))
        )}
      </div>
      {error && (
        <p className="staff-lounge-error" role="alert">
          {error}
        </p>
      )}
      <form className="staff-lounge-composer" onSubmit={sendMessage}>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={1000}
          rows={2}
          aria-label="Message the Staff Lounge"
          placeholder="Message the staff lounge…"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          type="submit"
          className="btn-primary"
          disabled={sending || !text.trim()}
          aria-label="Send staff message"
        >
          <Send size={16} />
          <span>{sending ? 'Sending…' : 'Send'}</span>
        </button>
      </form>
    </section>
  );
}
