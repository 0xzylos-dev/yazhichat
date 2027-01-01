import type { Socket } from 'socket.io-client';
import type {
  PublicUserSummary,
  PublicMessage,
  SessionState,
  SiteSettingsData,
  StickerPackItem,
} from '../types';
import { CommunityLoungeView } from './CommunityLoungeView';
import { SecretConfessionsView } from './SecretConfessionsView';

export type CommunityRoomChoice =
  'adults_only' | 'secret_confessions' | 'late_night_thoughts';

interface CommunitiesViewProps {
  mode: 'sheet' | 'room';
  selectedRoom?: CommunityRoomChoice | null;
  targetConfessionId?: string | null;
  onConfessionTargetHandled?: () => void;
  activeRoom?: CommunityRoomChoice | null;
  onSelectRoom?: (room: CommunityRoomChoice) => void;
  onSelectMainLounge?: () => void;
  onBack?: () => void;
  session?: SessionState | null;
  socket: Socket | null;
  token: string | null;
  allUsers?: PublicUserSummary[];
  siteSettings?: SiteSettingsData;
  stickers?: StickerPackItem[];
  showOnlineUsers?: boolean;
  onCloseOnlineUsers?: () => void;
  onToggleOnlineUsers?: () => void;
  onOpenProfile?: (userId: string) => void;
  onOpenPm?: (userId: string) => void;
  onOpenFm?: () => void;
  onReportMessage?: (message: PublicMessage) => void;
  onModerateMessage?: (message: PublicMessage) => void;
  onNotify?: (text: string, kind?: 'info' | 'error') => void;
  onAdultsOnlyRoomRegistered?: () => void;
}

export function CommunitiesView({
  mode,
  selectedRoom,
  targetConfessionId,
  onConfessionTargetHandled,
  activeRoom,
  onSelectRoom,
  onSelectMainLounge,
  onBack,
  session,
  socket,
  token,
  allUsers = [],
  siteSettings,
  stickers = [],
  showOnlineUsers = false,
  onCloseOnlineUsers = () => {},
  onToggleOnlineUsers = () => {},
  onOpenProfile = () => {},
  onOpenPm = () => {},
  onOpenFm = () => {},
  onReportMessage = () => {},
  onModerateMessage = () => {},
  onNotify = () => {},
  onAdultsOnlyRoomRegistered,
}: CommunitiesViewProps) {
  if (mode === 'room') {
    if (selectedRoom === 'adults_only' && session && siteSettings) {
      return (
        <CommunityLoungeView
          roomId="adults_only"
          title="Adults Only"
          session={session}
          socket={socket}
          allUsers={allUsers}
          siteSettings={siteSettings}
          stickers={stickers}
          showOnlineUsers={showOnlineUsers}
          onCloseOnlineUsers={onCloseOnlineUsers}
          onToggleOnlineUsers={onToggleOnlineUsers}
          onOpenProfile={onOpenProfile}
          onOpenPm={onOpenPm}
          onOpenFm={onOpenFm}
          onReportMessage={onReportMessage}
          onModerateMessage={onModerateMessage}
          onNotify={onNotify}
          onBack={onBack ?? (() => {})}
          onRoomRegistered={onAdultsOnlyRoomRegistered}
        />
      );
    }

    if (selectedRoom === 'late_night_thoughts' && session && siteSettings) {
      return (
        <CommunityLoungeView
          roomId="late_night_thoughts"
          title="Late Night Thoughts"
          session={session}
          socket={socket}
          allUsers={allUsers}
          siteSettings={siteSettings}
          stickers={stickers}
          showOnlineUsers={showOnlineUsers}
          onCloseOnlineUsers={onCloseOnlineUsers}
          onToggleOnlineUsers={onToggleOnlineUsers}
          onOpenProfile={onOpenProfile}
          onOpenPm={onOpenPm}
          onOpenFm={onOpenFm}
          onReportMessage={onReportMessage}
          onModerateMessage={onModerateMessage}
          onNotify={onNotify}
          onBack={onBack ?? (() => {})}
        />
      );
    }

    if (selectedRoom === 'secret_confessions') {
      return (
        <SecretConfessionsView
          token={token}
          onBack={onBack ?? (() => {})}
          targetConfessionId={targetConfessionId}
          onTargetHandled={onConfessionTargetHandled}
        />
      );
    }
  }

  return (
    <div
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: '0.75rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
      }}
    >
      <div>
        <h2 style={{ margin: 0, fontSize: '1.1rem', letterSpacing: '0.03em' }}>
          ROOMS
        </h2>
        <p
          style={{ opacity: 0.75, margin: '0.25rem 0 0', fontSize: '0.85rem' }}
        >
          Find your own corner of conversations.
        </p>
      </div>

      <section
        className="panel"
        style={{
          padding: '0.9rem',
          borderRadius: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {activeRoom === 'adults_only' ? (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>💬 Main Lounge</h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Return to the main public lounge.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectMainLounge?.()}
            >
              Enter Main Lounge →
            </button>
          </>
        ) : (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>🔞 Adults Only</h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Private conversations for verified adults.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectRoom?.('adults_only')}
            >
              Enter Lounge →
            </button>
          </>
        )}
      </section>

      <section
        className="panel"
        style={{
          padding: '0.9rem',
          borderRadius: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {activeRoom === 'secret_confessions' ? (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>💬 Main Lounge</h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Return to the main public lounge.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectMainLounge?.()}
            >
              Enter Main Lounge →
            </button>
          </>
        ) : (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>
                🤫 Secret Confessions
              </h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Say what you can&apos;t say elsewhere.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectRoom?.('secret_confessions')}
            >
              Explore Wall →
            </button>
          </>
        )}
      </section>

      <section
        className="panel"
        style={{
          padding: '0.9rem',
          borderRadius: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.6rem',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {activeRoom === 'late_night_thoughts' ? (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>💬 Main Lounge</h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Return to the main public lounge.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectMainLounge?.()}
            >
              Enter Main Lounge →
            </button>
          </>
        ) : (
          <>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>
                🧠 Late Night Thoughts
              </h3>
              <p
                style={{
                  opacity: 0.8,
                  margin: '0.25rem 0 0',
                  fontSize: '0.84rem',
                }}
              >
                Random thoughts. Weird questions. No context needed.
              </p>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ width: '100%' }}
              onClick={() => onSelectRoom?.('late_night_thoughts')}
            >
              Enter Lounge →
            </button>
          </>
        )}
      </section>
    </div>
  );
}
