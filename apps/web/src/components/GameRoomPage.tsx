import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Coins,
  Gamepad2,
  LoaderCircle,
  PartyPopper,
  Search,
  Sparkles,
  Ticket,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type { PublicUserSummary, SessionState } from '../types';
import { LeaderboardsView } from './LeaderboardsView';
import { UserAvatar } from './RoleBadge';
import './GameRoomPage.css';

type ChallengeVisibility = 'direct' | 'open';

interface ChallengeView {
  id: string;
  gameType: 'tic-tac-toe';
  visibility: ChallengeVisibility;
  status: string;
  targetId?: string;
  expiresAt: string;
  createdAt: string;
  challenger: Pick<PublicUserSummary, 'id' | 'username' | 'avatarUrl' | 'role'>;
}

interface MyGame {
  id: string;
  status: string;
  gameType: 'tic-tac-toe';
  visibility: ChallengeVisibility;
  targetId?: string;
  currentTurnId?: string;
  initiatorId: string;
}

interface GameSessionView {
  id: string;
  gameType: 'tic-tac-toe';
  status: 'active' | 'completed';
  board: Array<'X' | 'O' | null>;
  currentTurnId?: string;
  winnerId?: string;
  result?: 'win' | 'draw';
  moveCount: number;
  expiresAt: string;
  players: Array<
    Pick<PublicUserSummary, 'id' | 'username' | 'avatarUrl' | 'role'>
  >;
  viewerMark: 'X' | 'O';
}

function displayName(user: Pick<PublicUserSummary, 'username'>): string {
  return user.username;
}

export function GameChallengePrompt({
  session,
  socket,
  onNotify,
  onGoldChange,
  onOpenGame,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string) => void;
  onGoldChange: (gold: number) => void;
  onOpenGame: () => void;
}) {
  const [challenges, setChallenges] = useState<ChallengeView[]>([]);
  const [busy, setBusy] = useState(false);

  const loadChallenges = useCallback(async () => {
    if (session.isGuest) return;
    try {
      const response = await apiRequest<{ challenges: ChallengeView[] }>(
        '/api/games/challenges/inbox',
        { token: session.token },
      );
      setChallenges(response.challenges);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not load challenges',
      );
    }
  }, [onNotify, session.isGuest, session.token]);

  useEffect(() => {
    if (session.isGuest) return;
    const handleChallenge = (challenge: ChallengeView) => {
      setChallenges((current) => [
        challenge,
        ...current.filter((item) => item.id !== challenge.id),
      ]);
    };
    const handleClosed = ({ id }: { id: string }) => {
      setChallenges((current) => current.filter((item) => item.id !== id));
    };
    const handleGoldUpdated = ({ gold }: { gold?: number }) => {
      if (typeof gold === 'number') onGoldChange(gold);
    };
    const handleExpired = ({
      id,
      gold,
    }: {
      id: string;
      gold?: number;
    }) => {
      handleClosed({ id });
      handleGoldUpdated({ gold });
    };
    socket?.on('games:challenge', handleChallenge);
    socket?.on('games:challenge_closed', handleClosed);
    socket?.on('games:challenge_expired', handleExpired);
    socket?.on('games:gold_updated', handleGoldUpdated);
    socket?.on('connect', loadChallenges);
    void loadChallenges();
    return () => {
      socket?.off('games:challenge', handleChallenge);
      socket?.off('games:challenge_closed', handleClosed);
      socket?.off('games:challenge_expired', handleExpired);
      socket?.off('games:gold_updated', handleGoldUpdated);
      socket?.off('connect', loadChallenges);
    };
  }, [loadChallenges, onGoldChange, session.isGuest, socket]);

  async function respond(challenge: ChallengeView, accept: boolean) {
    setBusy(true);
    try {
      if (accept) {
        await apiRequest(`/api/games/challenges/${challenge.id}/accept`, {
          method: 'POST',
          token: session.token,
        });
        setChallenges((current) =>
          current.filter((item) => item.id !== challenge.id),
        );
        onOpenGame();
      } else {
        await apiRequest(`/api/games/challenges/${challenge.id}/deny`, {
          method: 'POST',
          token: session.token,
        });
        setChallenges((current) =>
          current.filter((item) => item.id !== challenge.id),
        );
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Challenge action failed');
      void loadChallenges();
    } finally {
      setBusy(false);
    }
  }

  const challenge = challenges[0];
  if (!challenge || session.isGuest) return null;

  return (
    <aside className="game-challenge-toast" aria-live="polite">
      <UserAvatar
        src={challenge.challenger.avatarUrl}
        name={challenge.challenger.username}
        role={challenge.challenger.role}
        size={42}
      />
      <div className="game-challenge-toast-copy">
        <strong>{challenge.challenger.username}</strong>
        <span>challenged you to Tic-Tac-Toe</span>
      </div>
      <button
        type="button"
        className="game-challenge-accept"
        disabled={busy}
        onClick={() => void respond(challenge, true)}
        aria-label="Accept challenge"
        title="Accept"
      >
        {busy ? <LoaderCircle size={16} className="game-spinner" /> : <Check size={17} />}
      </button>
      <button
        type="button"
        className="game-challenge-deny"
        disabled={busy}
        onClick={() => void respond(challenge, false)}
        aria-label="Decline challenge"
        title="Decline"
      >
        <X size={17} />
      </button>
    </aside>
  );
}

export function GameRoomPage({
  session,
  socket,
  onNotify,
  onGoldChange,
  onOpenProfile,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string) => void;
  onGoldChange: (gold: number) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const [challengeModalOpen, setChallengeModalOpen] = useState(false);
  const [retargetId, setRetargetId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<ChallengeVisibility>('direct');
  const [directory, setDirectory] = useState<'friends' | 'search'>('friends');
  const [friends, setFriends] = useState<PublicUserSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [selectedPlayer, setSelectedPlayer] =
    useState<PublicUserSummary | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [myChallenge, setMyChallenge] = useState<MyGame | null>(null);
  const [game, setGame] = useState<GameSessionView | null>(null);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [showGameResult, setShowGameResult] = useState(false);
  const shownResultGameId = useRef<string | null>(null);
  const completedGameId =
    game?.status === 'completed' ? game.id : null;

  const refreshGames = useCallback(async () => {
    if (session.isGuest) return;
    try {
      const response = await apiRequest<{ games: MyGame[] }>(
        '/api/games/challenges/mine',
        { token: session.token },
      );
      const currentChallenge = response.games.find(
        (item) => item.status === 'pending' || item.status === 'choosing_player',
      );
      const activeGame = response.games.find(
        (item) => item.status === 'active',
      );
      const completedGame = currentChallenge
        ? undefined
        : response.games.find((item) => item.status === 'completed');
      const visibleGame = activeGame ?? completedGame;
      setMyChallenge(currentChallenge ?? null);
      if (visibleGame) {
        const sessionResponse = await apiRequest<{ game: GameSessionView }>(
          `/api/games/sessions/${visibleGame.id}`,
          { token: session.token },
        );
        setGame(sessionResponse.game);
      } else {
        setGame(null);
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not load your games');
    }
  }, [onNotify, session.isGuest, session.token]);

  useEffect(() => {
    void refreshGames();
  }, [refreshGames]);

  useEffect(() => {
    if (
      !completedGameId ||
      shownResultGameId.current === completedGameId
    ) {
      return;
    }

    shownResultGameId.current = completedGameId;
    setShowGameResult(true);
  }, [completedGameId]);

  useEffect(() => {
    if (!showGameResult || !completedGameId) return;
    const timeout = window.setTimeout(() => {
      setShowGameResult(false);
    }, 3_200);
    return () => window.clearTimeout(timeout);
  }, [completedGameId, showGameResult]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void refreshGames();
    const handleExpired = () => {
      void refreshGames();
    };
    socket.on('games:session_updated', refresh);
    socket.on('games:challenge_updated', refresh);
    socket.on('games:challenge_retarget', refresh);
    socket.on('games:challenge_closed', refresh);
    socket.on('games:challenge_expired', handleExpired);
    return () => {
      socket.off('games:session_updated', refresh);
      socket.off('games:challenge_updated', refresh);
      socket.off('games:challenge_retarget', refresh);
      socket.off('games:challenge_closed', refresh);
      socket.off('games:challenge_expired', handleExpired);
    };
  }, [refreshGames, socket]);

  useEffect(() => {
    if (!challengeModalOpen || visibility !== 'direct' || session.isGuest) return;
    let active = true;
    setLoadingDirectory(true);
    if (directory === 'friends') {
      apiRequest<{ friends: PublicUserSummary[] }>('/api/users/friends', {
        token: session.token,
      })
        .then((response) => {
          if (active) setFriends(response.friends);
        })
        .catch((error) => {
          if (active) {
            onNotify(
              error instanceof Error ? error.message : 'Could not load friends',
            );
          }
        })
        .finally(() => {
          if (active) setLoadingDirectory(false);
        });
    } else if (searchQuery.trim().length >= 2) {
      const timer = window.setTimeout(() => {
        apiRequest<{ users: PublicUserSummary[] }>(
          `/api/users?q=${encodeURIComponent(searchQuery.trim())}&limit=12`,
          { token: session.token },
        )
          .then((response) => {
            if (active) setSearchResults(response.users);
          })
          .catch((error) => {
            if (active) {
              onNotify(
                error instanceof Error ? error.message : 'User search failed',
              );
            }
          })
          .finally(() => {
            if (active) setLoadingDirectory(false);
          });
      }, 250);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    } else {
      setSearchResults([]);
      setLoadingDirectory(false);
    }
    return () => {
      active = false;
    };
  }, [
    challengeModalOpen,
    directory,
    onNotify,
    searchQuery,
    session.isGuest,
    session.token,
    visibility,
  ]);

  function openChallengeModal(challengeId: string | null = null) {
    setRetargetId(challengeId);
    setVisibility('direct');
    setDirectory('friends');
    setSelectedPlayer(null);
    setSearchQuery('');
    setChallengeModalOpen(true);
  }

  async function createChallenge(
    nextVisibility: ChallengeVisibility,
    targetId?: string,
  ) {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (retargetId) {
        await apiRequest(`/api/games/challenges/${retargetId}/retarget`, {
          method: 'POST',
          token: session.token,
          body: {
            visibility: nextVisibility,
            ...(targetId ? { targetId } : {}),
          },
        });
      } else {
        const response = await apiRequest<{
          user: PublicUserSummary;
        }>('/api/games/challenges', {
          method: 'POST',
          token: session.token,
          body: {
            gameType: 'tic-tac-toe',
            visibility: nextVisibility,
            ...(targetId ? { targetId } : {}),
          },
        });
        onGoldChange(response.user.gold);
      }
      setChallengeModalOpen(false);
      setSelectedPlayer(null);
      onNotify(
        retargetId
          ? 'Your challenge is on its way!'
          : 'Challenge sent! 10 Gold has been reserved.',
      );
      await refreshGames();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not send challenge');
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelChallenge() {
    if (!myChallenge || submitting) return;
    setSubmitting(true);
    try {
      const response = await apiRequest<{
        user: PublicUserSummary;
      }>(`/api/games/challenges/${myChallenge.id}/cancel`, {
        method: 'POST',
        token: session.token,
      });
      onGoldChange(response.user.gold);
      setMyChallenge(null);
      onNotify('Challenge cancelled. Your 10 Gold was refunded.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not cancel challenge');
    } finally {
      setSubmitting(false);
    }
  }

  async function playMove(cell: number) {
    if (!game || submitting) return;
    setSubmitting(true);
    try {
      const response = await apiRequest<{ game: GameSessionView }>(
        `/api/games/sessions/${game.id}/moves`,
        { method: 'POST', token: session.token, body: { cell } },
      );
      setGame(response.game);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not play that move');
      await refreshGames();
    } finally {
      setSubmitting(false);
    }
  }

  async function startRematch() {
    if (!game || game.status !== 'completed' || submitting) return;
    const opponent = game.players.find((player) => player.id !== session.user.id);
    if (!opponent) {
      onNotify('Could not find the other player for a rematch.');
      return;
    }
    if (session.user.gold < 10) {
      onNotify('You need 10 Gold to start a rematch.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiRequest<{ user: PublicUserSummary }>(
        '/api/games/challenges',
        {
          method: 'POST',
          token: session.token,
          body: {
            gameType: 'tic-tac-toe',
            visibility: 'direct',
            targetId: opponent.id,
          },
        },
      );
      onGoldChange(response.user.gold);
      setGame(null);
      onNotify(`Rematch challenge sent to ${opponent.username}. 10 Gold charged to you.`);
      await refreshGames();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not start rematch');
    } finally {
      setSubmitting(false);
    }
  }

  const playerList =
    game?.players.map((player, index) => ({
      ...player,
      mark: index === 0 ? 'X' : 'O',
    })) ?? [];
  const isMyTurn = game?.status === 'active' && game.currentTurnId === session.user.id;

  if (leaderboardOpen) {
    return (
      <LeaderboardsView
        mode="games"
        session={session}
        onClose={() => setLeaderboardOpen(false)}
        onOpenProfile={onOpenProfile}
      />
    );
  }

  return (
    <div className="page-scroll game-room-scroll">
      <section className="game-room-page" aria-label="Game Room">
        <header className="game-room-header">
          <div className="game-room-title">
            <span className="game-room-title-icon">
              <Gamepad2 size={22} />
            </span>
            <div>
              <h1>Game Room</h1>
              <p>Pick a game. Challenge a friend.</p>
            </div>
          </div>
          <div className="game-room-header-actions">
            <label className="game-room-game-select">
              <select
                aria-label="Choose a game"
                value=""
                disabled={
                  session.isGuest ||
                  game?.status === 'active' ||
                  Boolean(myChallenge)
                }
                onChange={(event) => {
                  if (event.currentTarget.value === 'tic-tac-toe') {
                    openChallengeModal();
                  }
                }}
              >
                <option value="" disabled>
                  Choose game
                </option>
                <option value="tic-tac-toe">Tic-Tac-Toe</option>
                <option value="bingo" disabled>
                  Bingo · coming soon
                </option>
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
            <span className="game-room-gold" title="Your Gold balance">
              <Coins size={16} />
              {session.user.gold.toLocaleString()}
            </span>
            <button
              type="button"
              className="game-room-leaderboard-button"
              onClick={() => setLeaderboardOpen(true)}
            >
              <Trophy size={17} />
              <span>Leaderboard</span>
            </button>
          </div>
        </header>

        {game ? (
          <section
            className={`game-room-board-panel ${
              game.status === 'completed' ? 'is-completed' : ''
            }`}
            aria-label="Tic-Tac-Toe game"
          >
            <div className="game-room-panel-heading">
              <button
                type="button"
                className="game-room-back-button"
                onClick={() => setGame(null)}
                aria-label="Back to games"
              >
                <ArrowLeft size={17} />
              </button>
              <div>
                <span className="game-room-overline">TIC-TAC-TOE</span>
                <h2>
                  {game.status === 'completed'
                    ? game.result === 'draw'
                      ? 'It’s a draw!'
                      : game.winnerId === session.user.id
                        ? 'You win!'
                        : 'You lost — better luck next time!'
                    : isMyTurn
                      ? 'Your turn'
                      : 'Waiting for your turn'}
                </h2>
              </div>
            </div>
            <div className="game-room-player-row">
              {playerList.map((player) => (
                <div className="game-room-player" key={player.id}>
                  <UserAvatar
                    src={player.avatarUrl}
                    name={player.username}
                    role={player.role}
                    size={38}
                  />
                  <span>{player.id === session.user.id ? 'You' : player.username}</span>
                  <b className={`game-room-mark game-room-mark-${player.mark.toLowerCase()}`}>
                    {player.mark}
                  </b>
                </div>
              ))}
            </div>
            <div className="game-room-board" role="grid" aria-label="Tic-Tac-Toe board">
              {game.board.map((mark, index) => (
                <button
                  type="button"
                  role="gridcell"
                  key={index}
                  className={`game-room-cell ${mark ? `is-${mark.toLowerCase()}` : ''}`}
                  disabled={!isMyTurn || mark !== null || submitting}
                  aria-label={`Square ${index + 1}${mark ? `, ${mark}` : ''}`}
                  onClick={() => void playMove(index)}
                >
                  {mark}
                </button>
              ))}
            </div>
            {game.status === 'completed' && (
              <button
                type="button"
                className="game-room-primary-button game-room-rematch-button"
                onClick={() => void startRematch()}
                disabled={submitting}
                aria-label={
                  game.result === 'draw'
                    ? 'Play again for 10 Gold'
                    : 'Rematch for 10 Gold'
                }
              >
                {game.result === 'draw' ? 'Play again' : 'Rematch'}
                <span>10</span>
                <Coins size={15} />
              </button>
            )}
          </section>
        ) : myChallenge ? (
          <section className="game-room-waiting-panel">
            <div className="game-room-waiting-icon">
              {myChallenge.status === 'choosing_player' ? (
                <Users size={24} />
              ) : (
                <Clock3 size={24} />
              )}
            </div>
            <div className="game-room-waiting-copy">
              <span className="game-room-overline">TIC-TAC-TOE</span>
              <h2>
                {myChallenge.status === 'choosing_player'
                  ? 'Pick someone else'
                  : 'Waiting for a player'}
              </h2>
              <p>
                {myChallenge.visibility === 'open'
                  ? 'Your open challenge is waiting for someone to join.'
                  : 'Your challenge is waiting for a response.'}
              </p>
            </div>
            <div className="game-room-waiting-actions">
              {myChallenge.status === 'choosing_player' && (
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() => openChallengeModal(myChallenge.id)}
                >
                  Choose player
                </button>
              )}
              <button
                type="button"
                className="game-room-secondary-button"
                onClick={() => void cancelChallenge()}
                disabled={submitting}
              >
                Cancel & refund
              </button>
            </div>
          </section>
        ) : (
          <section className="game-room-games" aria-label="Choose a game">
            <article className="game-room-card game-room-card-tictactoe">
              <div className="game-room-card-topline">
                <div className="game-room-card-icon">
                  <span
                    className="game-room-tictactoe-icon"
                    role="img"
                    aria-label="Tic-Tac-Toe board with X and O"
                  >
                    <span>X</span>
                    <span />
                    <span />
                    <span>O</span>
                  </span>
                </div>
                <span className="game-room-card-badge">2 players</span>
              </div>
              <div className="game-room-card-copy">
                <h2>Tic-Tac-Toe</h2>
                <p>Quick match. Friendly rivalry.</p>
              </div>
              <div className="game-room-card-footer">
                <span className="game-room-card-price">
                  <Coins size={16} />
                  <span>
                    10 Gold
                    <small>per game</small>
                  </span>
                </span>
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() => openChallengeModal()}
                  disabled={session.isGuest}
                  title={session.isGuest ? 'Sign in to play' : 'Create a challenge for 10 Gold'}
                >
                  Play <ArrowRight size={16} />
                </button>
              </div>
            </article>
            <article className="game-room-card game-room-card-bingo">
              <div className="game-room-card-topline">
                <div className="game-room-card-icon">
                  <Ticket size={25} />
                </div>
                <span className="game-room-card-badge">Coming soon</span>
              </div>
              <div className="game-room-card-copy">
                <h2>Bingo</h2>
                <p>Lucky lines are on their way.</p>
              </div>
              <div className="game-room-card-footer">
                <span className="game-room-card-note">
                  New game on the way
                </span>
                <span className="game-room-coming-soon">Soon</span>
              </div>
            </article>
          </section>
        )}

        {showGameResult && game?.status === 'completed' && (
          <div
            className="game-room-result-celebration"
            role="status"
            aria-live="polite"
          >
            {game.winnerId === session.user.id && (
              <div className="game-room-win-confetti" aria-hidden="true">
                {Array.from({ length: 36 }, (_, index) => (
                  <i
                    key={index}
                    style={{
                      left: `${(index * 37) % 100}%`,
                      animationDelay: `${(index % 8) * 45}ms`,
                    }}
                  />
                ))}
              </div>
            )}
            <div
              className={`game-room-result-message ${
                game.result === 'draw'
                  ? 'is-draw'
                  : game.winnerId === session.user.id
                    ? 'is-win'
                    : 'is-loss'
              }`}
            >
              {game.result === 'draw' ? (
                <Users size={27} />
              ) : game.winnerId === session.user.id ? (
                <PartyPopper size={27} />
              ) : (
                <Gamepad2 size={27} />
              )}
              <strong>
                {game.result === 'draw'
                  ? 'It’s a draw!'
                  : game.winnerId === session.user.id
                    ? 'You win!'
                    : 'You lost'}
              </strong>
              <span>
                {game.result === 'draw'
                  ? 'Well played, both of you!'
                  : game.winnerId === session.user.id
                    ? 'Congratulations — great game!'
                    : 'Better luck next time!'}
              </span>
            </div>
          </div>
        )}

        {challengeModalOpen && (
          <div
            className="game-room-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setChallengeModalOpen(false);
              }
            }}
          >
            <section
              className="game-room-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="game-room-challenge-title"
            >
              <div className="game-room-modal-heading">
                <div>
                  <span className="game-room-overline">
                    {retargetId ? 'SAME CHALLENGE' : '10 GOLD'}
                  </span>
                  <h2 id="game-room-challenge-title">
                    {retargetId ? 'Choose a player' : 'Who’s playing?'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="game-room-modal-close"
                  aria-label="Close"
                  onClick={() => setChallengeModalOpen(false)}
                >
                  <X size={19} />
                </button>
              </div>
              <div className="game-room-mode-tabs">
                <button
                  type="button"
                  className={visibility === 'direct' ? 'is-selected' : ''}
                  onClick={() => setVisibility('direct')}
                >
                  <Users size={15} /> Choose player
                </button>
                <button
                  type="button"
                  className={visibility === 'open' ? 'is-selected' : ''}
                  onClick={() => setVisibility('open')}
                >
                  <Sparkles size={15} /> Open challenge
                </button>
              </div>
              {visibility === 'open' ? (
                <div className="game-room-open-challenge">
                  <p>Anyone available can accept. First to join gets the game.</p>
                  <button
                    type="button"
                    className="game-room-primary-button"
                    onClick={() => void createChallenge('open')}
                    disabled={submitting}
                  >
                    {submitting ? 'Sending…' : retargetId ? 'Open challenge' : 'Challenge everyone'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="game-room-directory-tabs">
                    <button
                      type="button"
                      className={directory === 'friends' ? 'is-selected' : ''}
                      onClick={() => setDirectory('friends')}
                    >
                      Friends
                    </button>
                    <button
                      type="button"
                      className={directory === 'search' ? 'is-selected' : ''}
                      onClick={() => setDirectory('search')}
                    >
                      Search people
                    </button>
                  </div>
                  {directory === 'search' && (
                    <label className="game-room-search">
                      <Search size={16} />
                      <input
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder="Type a username"
                        autoFocus
                      />
                    </label>
                  )}
                  <div className="game-room-player-list">
                    {loadingDirectory ? (
                      <div className="game-room-list-empty">
                        <LoaderCircle size={19} className="game-spinner" />
                      </div>
                    ) : directory === 'search' && searchQuery.trim().length < 2 ? (
                      <div className="game-room-list-empty">
                        Search with at least 2 characters.
                      </div>
                    ) : (directory === 'friends' ? friends : searchResults).length === 0 ? (
                      <div className="game-room-list-empty">
                        {directory === 'friends'
                          ? 'No friends yet. Search for a player instead.'
                          : 'No players found.'}
                      </div>
                    ) : (
                      (directory === 'friends' ? friends : searchResults)
                        .filter(
                          (user) =>
                            user.id !== session.user.id &&
                            user.role !== 'GUEST' &&
                            user.status !== 'banned',
                        )
                        .map((user) => (
                          <button
                            type="button"
                            key={user.id}
                            className={`game-room-player-option ${selectedPlayer?.id === user.id ? 'is-selected' : ''}`}
                            onClick={() => setSelectedPlayer(user)}
                          >
                            <UserAvatar
                              src={user.avatarUrl}
                              name={user.username}
                              role={user.role}
                              size={35}
                            />
                            <span>{displayName(user)}</span>
                            {selectedPlayer?.id === user.id && <Check size={17} />}
                          </button>
                        ))
                    )}
                  </div>
                  <button
                    type="button"
                    className="game-room-primary-button game-room-send-challenge"
                    disabled={!selectedPlayer || submitting}
                    onClick={() => {
                      if (selectedPlayer) {
                        void createChallenge('direct', selectedPlayer.id);
                      }
                    }}
                  >
                    {submitting
                      ? 'Sending…'
                      : selectedPlayer
                        ? `Challenge ${selectedPlayer.username}`
                        : 'Select a player'}
                    {!retargetId && <Coins size={15} />}
                  </button>
                </>
              )}
            </section>
          </div>
        )}

      </section>
    </div>
  );
}
