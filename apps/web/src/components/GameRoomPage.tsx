import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Coins,
  Gamepad2,
  Grid3x3,
  Hand,
  HelpCircle,
  LoaderCircle,
  MessageCircleQuestion,
  PartyPopper,
  Search,
  Sparkles,
  Ticket,
  Trophy,
  Type,
  Users,
  X,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import type { PublicUserSummary, SessionState } from '../types';
import { LeaderboardsView } from './LeaderboardsView';
import { UserAvatar } from './RoleBadge';
import type { PartyGameId } from './games/PartyGamesPanel';
import './GameRoomPage.css';

const PartyGamesPanel = lazy(() =>
  import('./games/PartyGamesPanel').then(({ PartyGamesPanel: component }) => ({
    default: component,
  })),
);

const EmojiTriviaGame = lazy(() =>
  import('./games/EmojiTriviaGame').then(({ EmojiTriviaGame: component }) => ({
    default: component,
  })),
);

const PARTY_GAME_CARDS: ReadonlyArray<{
  id: PartyGameId;
  title: string;
  description: string;
  badge: string;
  icon: typeof Gamepad2;
}> = [
    {
      id: 'rps',
      title: 'Rock Paper Scissors',
      description: '10-round 1v1 duel with tie-breaker.',
      badge: '2 players',
      icon: Hand,
    },
    {
      id: 'connect-four',
      title: 'Connect 4',
      description: 'Drop discs. Line up four to win.',
      badge: '2 players',
      icon: Grid3x3,
    },
    {
      id: 'word-chain',
      title: 'Letter Clash',
      description: '10-round word duel with tie-breaker.',
      badge: '2 players',
      icon: Type,
    },
    {
      id: 'emoji-trivia',
      title: 'Emoji Trivia',
      description: 'Guess the movie from emoji clues.',
      badge: 'Multiplayer',
      icon: HelpCircle,
    },
  ];

type ChallengeVisibility = 'direct' | 'open';
type GameType =
  | 'tic-tac-toe'
  | 'bingo'
  | 'rps'
  | 'connect-four'
  | 'letter-clash';
type BingoSize = 5 | 8;

function gameTypeLabel(gameType: GameType, bingoSize?: BingoSize): string {
  switch (gameType) {
    case 'bingo':
      return bingoSize ? `Bingo ${bingoSize}×${bingoSize}` : 'Bingo';
    case 'rps':
      return 'Rock Paper Scissors';
    case 'connect-four':
      return 'Connect 4';
    case 'letter-clash':
      return 'Letter Clash';
    default:
      return 'Tic-Tac-Toe';
  }
}

interface ChallengeView {
  id: string;
  gameType: GameType;
  bingoSize?: BingoSize;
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
  gameType: GameType;
  bingoSize?: BingoSize;
  visibility: ChallengeVisibility;
  targetId?: string;
  currentTurnId?: string;
  initiatorId: string;
  acceptedById?: string;
  opponentUsername?: string;
}

interface GameSessionView {
  id: string;
  gameType: GameType;
  bingoSize?: BingoSize;
  status: 'setting_up' | 'active' | 'completed';
  board: Array<'X' | 'O' | null>;
  bingoBoards?: Record<string, number[]>;
  calledNumbers?: number[];
  readyPlayerIds?: string[];
  completedLineCounts?: Record<string, number>;
  bingoLetters?: string[];
  currentTurnId?: string;
  starterId?: string;
  startedAt?: string;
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
    const handleExpired = ({ id, gold }: { id: string; gold?: number }) => {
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
        try {
          sessionStorage.setItem('yazhi_auto_open_game', challenge.id);
        } catch {
          // ignore storage errors
        }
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
      onNotify(
        error instanceof Error ? error.message : 'Challenge action failed',
      );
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
        <span>
          challenged you to{' '}
          {gameTypeLabel(challenge.gameType, challenge.bingoSize)}
        </span>
      </div>
      <button
        type="button"
        className="game-challenge-accept"
        disabled={busy}
        onClick={() => void respond(challenge, true)}
        aria-label="Accept challenge"
        title="Accept"
      >
        {busy ? (
          <LoaderCircle size={16} className="game-spinner" />
        ) : (
          <Check size={17} />
        )}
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

function BingoGamePanel({
  game,
  session,
  onNotify,
  onUpdated,
  onBack,
  onRematch,
  rematchDisabled,
}: {
  game: GameSessionView;
  session: SessionState;
  onNotify: (message: string) => void;
  onUpdated: (game: GameSessionView) => void;
  onBack: () => void;
  onRematch: () => void;
  rematchDisabled: boolean;
}) {
  const size = game.bingoSize ?? 5;
  const total = size * size;
  const myId = session.user.id;
  const myBoard = game.bingoBoards?.[myId] ?? [];
  const [draft, setDraft] = useState<Array<number | null>>(
    Array<number | null>(total).fill(null),
  );
  const [busy, setBusy] = useState(false);
  const [showStartNotice, setShowStartNotice] = useState(false);
  const boardKey = myBoard.join(',');

  useEffect(() => {
    const savedBoard = boardKey
      ? boardKey.split(',').map((number) => Number(number))
      : [];
    setDraft(
      savedBoard.length === total
        ? savedBoard
        : Array<number | null>(total).fill(null),
    );
  }, [game.id, game.status, boardKey, total]);

  useEffect(() => {
    if (
      game.status !== 'active' ||
      game.starterId !== myId ||
      !game.startedAt
    ) {
      setShowStartNotice(false);
      return;
    }
    const remaining = 1_000 - (Date.now() - new Date(game.startedAt).getTime());
    if (remaining <= 0) return;
    setShowStartNotice(true);
    const timeout = window.setTimeout(
      () => setShowStartNotice(false),
      remaining,
    );
    return () => window.clearTimeout(timeout);
  }, [game.id, game.startedAt, game.starterId, game.status, myId]);

  function fillNextCell(index: number) {
    if (game.status !== 'setting_up' || game.readyPlayerIds?.includes(myId))
      return;
    setDraft((current) => {
      if (current[index] !== null) return current;
      const next = Array.from(
        { length: total },
        (_, offset) => offset + 1,
      ).find((number) => !current.includes(number));
      if (next === undefined) return current;
      const updated = [...current];
      updated[index] = next;
      return updated;
    });
  }

  function fillRandom() {
    const numbers = Array.from({ length: total }, (_, index) => index + 1);
    for (let index = numbers.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      const current = numbers[index]!;
      numbers[index] = numbers[swapIndex]!;
      numbers[swapIndex] = current;
    }
    setDraft(numbers);
  }

  async function submitBoard() {
    if (busy || draft.some((number) => number === null)) return;
    setBusy(true);
    try {
      const response = await apiRequest<{ game: GameSessionView }>(
        `/api/games/sessions/${game.id}/ready`,
        {
          method: 'POST',
          token: session.token,
          body: { board: draft },
        },
      );
      onUpdated(response.game);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not save your board',
      );
    } finally {
      setBusy(false);
    }
  }

  async function callNumber(cell: number) {
    if (busy || game.status !== 'active' || game.currentTurnId !== myId) return;
    setBusy(true);
    try {
      const response = await apiRequest<{ game: GameSessionView }>(
        `/api/games/sessions/${game.id}/moves`,
        { method: 'POST', token: session.token, body: { cell } },
      );
      onUpdated(response.game);
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not call that number',
      );
    } finally {
      setBusy(false);
    }
  }

  function renderBoard(
    playerId: string,
    values: Array<number | null>,
    label: string,
    interactive: boolean,
  ) {
    const progress = Math.min(size, game.completedLineCounts?.[playerId] ?? 0);
    const letters = game.bingoLetters ?? [];
    const called = new Set(game.calledNumbers ?? []);
    return (
      <div className="game-room-bingo-player-board" key={playerId}>
        <div className="game-room-bingo-board-heading">
          <strong>{label}</strong>
          <span>
            {progress}/{size}
          </span>
        </div>
        <div
          className="game-room-bingo-letters"
          aria-label={`${progress} of ${size} lines`}
        >
          {letters.map((letter, index) => (
            <span
              className={index < progress ? 'is-active' : ''}
              key={`${letter}-${index}`}
            >
              {letter}
            </span>
          ))}
        </div>
        <div
          className={`game-room-bingo-grid ${size === 8 ? 'is-large' : ''}`}
          role="grid"
          aria-label={`${label} Bingo board`}
        >
          {Array.from({ length: total }, (_, index) => {
            const number = values[index] ?? null;
            const isCalled = number !== null && called.has(number);
            return (
              <button
                type="button"
                role="gridcell"
                key={index}
                className={`game-room-bingo-cell ${isCalled ? 'is-called' : ''}`}
                disabled={
                  !interactive ||
                  busy ||
                  (game.status === 'active' &&
                    (!isMyTurn || number === null || isCalled))
                }
                aria-label={`Cell ${index + 1}${number === null ? ', empty' : `, ${number}`}${isCalled ? ', called' : ''}`}
                onClick={() => {
                  if (game.status === 'setting_up') fillNextCell(index);
                  else void callNumber(index);
                }}
              >
                {number}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const isMyTurn = game.status === 'active' && game.currentTurnId === myId;
  const myReady = game.readyPlayerIds?.includes(myId) ?? false;
  const myName =
    game.players.find((player) => player.id === myId)?.username ?? 'You';

  return (
    <section
      className={`game-room-board-panel game-room-bingo-panel ${game.status === 'completed' ? 'is-completed' : ''
        }`}
      aria-label={`Bingo ${size} by ${size} game`}
    >
      <div className="game-room-panel-heading">
        <button
          type="button"
          className="game-room-back-button"
          onClick={onBack}
          aria-label="Back to games"
        >
          <ArrowLeft size={17} />
        </button>
        <div>
          <span className="game-room-overline">
            BINGO · {size}×{size}
          </span>
          <h2>Bingo</h2>
        </div>
      </div>

      {game.status === 'setting_up' ? (
        <>
          <p className="game-room-bingo-hint">
            {myReady
              ? 'Your board is ready. The game starts when both players are ready.'
              : 'Tap cells to fill numbers in order, or shuffle a random board.'}
          </p>
          {renderBoard(myId, myReady ? myBoard : draft, myName, !myReady)}
          {!myReady && (
            <div className="game-room-bingo-setup-actions">
              <button
                type="button"
                className="game-room-bingo-random"
                onClick={fillRandom}
                disabled={busy}
              >
                <Sparkles size={15} /> Fill random
              </button>
              <button
                type="button"
                className="game-room-primary-button"
                onClick={() => void submitBoard()}
                disabled={busy || draft.some((number) => number === null)}
              >
                {busy ? 'Saving…' : 'Set ready'}
                <Check size={16} />
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="game-room-bingo-turn" aria-live="polite">
            <span>
              {game.status === 'completed'
                ? game.result === 'draw'
                  ? 'Draw'
                  : game.winnerId === myId
                    ? 'You won'
                    : 'You lost'
                : isMyTurn
                  ? 'Your turn'
                  : 'Opponent’s turn'}
            </span>
            <span>
              Last called:{' '}
              {game.calledNumbers?.length
                ? game.calledNumbers[game.calledNumbers.length - 1]
                : '—'}
            </span>
          </div>
          {renderBoard(myId, myBoard, 'You', game.status === 'active')}
          {showStartNotice && (
            <div className="game-room-bingo-start-notice" role="status">
              You start!
            </div>
          )}
          {game.status === 'completed' && (
            <button
              type="button"
              className="game-room-primary-button game-room-rematch-button"
              onClick={onRematch}
              disabled={rematchDisabled}
            >
              {game.result === 'draw' ? 'Play again' : 'Rematch'}
              <span>10</span>
              <Coins size={15} />
            </button>
          )}
        </>
      )}
    </section>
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
  const [gamePickerOpen, setGamePickerOpen] = useState(false);
  const [retargetId, setRetargetId] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<ChallengeVisibility>('direct');
  const [selectedGameType, setSelectedGameType] =
    useState<GameType>('tic-tac-toe');
  const [bingoSize, setBingoSize] = useState<BingoSize>(5);
  const [directory, setDirectory] = useState<'friends' | 'search'>('friends');
  const [friends, setFriends] = useState<PublicUserSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [selectedPlayer, setSelectedPlayer] =
    useState<PublicUserSummary | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [myChallenge, setMyChallenge] = useState<MyGame | null>(null);
  const [showWaitingChallenge, setShowWaitingChallenge] = useState(false);
  const [ongoingGames, setOngoingGames] = useState<MyGame[]>([]);
  const [openingGameId, setOpeningGameId] = useState<string | null>(null);
  const [game, setGame] = useState<GameSessionView | null>(null);
  const [activePartyGame, setActivePartyGame] = useState<PartyGameId | null>(
    null,
  );
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [showGameResult, setShowGameResult] = useState(false);
  const shownResultGameId = useRef<string | null>(null);
  const selectedGameIdRef = useRef<string | null>(null);
  const showWaitingChallengeRef = useRef(false);
  const gamePickerRef = useRef<HTMLDivElement>(null);
  const completedGameId = game?.status === 'completed' ? game.id : null;

  useEffect(() => {
    showWaitingChallengeRef.current = showWaitingChallenge;
  }, [showWaitingChallenge]);

  const refreshGames = useCallback(async () => {
    if (session.isGuest) return;
    try {
      const response = await apiRequest<{ games: MyGame[] }>(
        '/api/games/challenges/mine',
        { token: session.token },
      );
      const currentChallenge = response.games.find(
        (item) =>
          item.status === 'pending' || item.status === 'choosing_player',
      );
      const activeGames = response.games.filter(
        (item) => item.status === 'active' || item.status === 'setting_up',
      );
      let pendingAcceptId: string | null = null;
      try {
        pendingAcceptId = sessionStorage.getItem('yazhi_auto_open_game');
      } catch {
        pendingAcceptId = null;
      }
      const autoJoinGame = !selectedGameIdRef.current
        ? pendingAcceptId
          ? activeGames.find((item) => item.id === pendingAcceptId)
          : showWaitingChallengeRef.current && activeGames.length === 1
            ? activeGames[0]
            : undefined
        : undefined;
      if (autoJoinGame) {
        selectedGameIdRef.current = autoJoinGame.id;
        setShowWaitingChallenge(false);
        try {
          sessionStorage.removeItem('yazhi_auto_open_game');
        } catch {
          // ignore storage errors
        }
      }
      const selectedGame = selectedGameIdRef.current
        ? response.games.find(
          (item) =>
            item.id === selectedGameIdRef.current &&
            (item.status === 'active' ||
              item.status === 'setting_up' ||
              item.status === 'completed'),
        )
        : undefined;
      setMyChallenge(currentChallenge ?? null);
      setOngoingGames(activeGames);
      if (selectedGame) {
        const sessionResponse = await apiRequest<{ game: GameSessionView }>(
          `/api/games/sessions/${selectedGame.id}`,
          { token: session.token },
        );
        setGame(sessionResponse.game);
      } else {
        setGame(null);
      }
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not load your games',
      );
    }
  }, [onNotify, session.isGuest, session.token]);

  async function openOngoingGame(match: MyGame) {
    if (openingGameId) return;
    setOpeningGameId(match.id);
    selectedGameIdRef.current = match.id;
    try {
      const response = await apiRequest<{ game: GameSessionView }>(
        `/api/games/sessions/${match.id}`,
        { token: session.token },
      );
      setGame(response.game);
    } catch (error) {
      selectedGameIdRef.current = null;
      onNotify(
        error instanceof Error ? error.message : 'Could not open this game',
      );
      await refreshGames();
    } finally {
      setOpeningGameId(null);
    }
  }

  function closeGameView() {
    const closingId = selectedGameIdRef.current;
    if (closingId && game?.status === 'completed') {
      setOngoingGames((current) =>
        current.filter((item) => item.id !== closingId),
      );
    }
    selectedGameIdRef.current = null;
    setGame(null);
    setShowGameResult(false);
  }

  useEffect(() => {
    void refreshGames();
  }, [refreshGames]);

  useEffect(() => {
    if (!completedGameId || shownResultGameId.current === completedGameId) {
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
    const handleSessionUpdated = (payload?: { gameId?: string }) => {
      const updatedId = payload?.gameId;
      if (updatedId && updatedId === selectedGameIdRef.current) {
        void apiRequest<{ game: GameSessionView }>(
          `/api/games/sessions/${updatedId}`,
          { token: session.token },
        )
          .then((response) => {
            setGame(response.game);
            if (response.game.status === 'completed') {
              setOngoingGames((current) =>
                current.filter((item) => item.id !== updatedId),
              );
            }
          })
          .catch(() => void refreshGames());
        return;
      }
      void refreshGames();
    };
    const handleExpired = () => {
      void refreshGames();
    };
    socket.on('games:session_updated', handleSessionUpdated);
    socket.on('games:challenge_updated', refresh);
    socket.on('games:challenge_retarget', refresh);
    socket.on('games:challenge_closed', refresh);
    socket.on('games:challenge_expired', handleExpired);
    return () => {
      socket.off('games:session_updated', handleSessionUpdated);
      socket.off('games:challenge_updated', refresh);
      socket.off('games:challenge_retarget', refresh);
      socket.off('games:challenge_closed', refresh);
      socket.off('games:challenge_expired', handleExpired);
    };
  }, [refreshGames, session.token, socket]);

  useEffect(() => {
    if (!challengeModalOpen || visibility !== 'direct' || session.isGuest)
      return;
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

  useEffect(() => {
    if (!gamePickerOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!gamePickerRef.current?.contains(event.target as Node)) {
        setGamePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, [gamePickerOpen]);

  function openChallengeModal(
    challengeId: string | null = null,
    gameType: GameType = 'tic-tac-toe',
  ) {
    setRetargetId(challengeId);
    setSelectedGameType(
      challengeId && myChallenge ? myChallenge.gameType : gameType,
    );
    setBingoSize(challengeId && myChallenge ? (myChallenge.bingoSize ?? 5) : 5);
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
            gameType: selectedGameType,
            ...(selectedGameType === 'bingo' ? { bingoSize } : {}),
            visibility: nextVisibility,
            ...(targetId ? { targetId } : {}),
          },
        });
        onGoldChange(response.user.gold);
      }
      setChallengeModalOpen(false);
      setShowWaitingChallenge(true);
      setSelectedPlayer(null);
      onNotify(
        retargetId
          ? 'Your challenge is on its way!'
          : 'Challenge sent! 10 Gold has been reserved.',
      );
      await refreshGames();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not send challenge',
      );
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
      setShowWaitingChallenge(false);
      onNotify('Challenge cancelled. Your 10 Gold was refunded.');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not cancel challenge',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function playMove(cell: number) {
    if (!game || submitting || game.board[cell] !== null) return;
    const previousGame = game;
    const nextBoard = [...game.board];
    nextBoard[cell] = game.viewerMark;
    const nextTurn = game.players.find((p) => p.id !== session.user.id)?.id;
    setGame({
      ...game,
      board: nextBoard,
      moveCount: game.moveCount + 1,
      ...(nextTurn ? { currentTurnId: nextTurn } : {}),
    });
    setSubmitting(true);
    try {
      const response = await apiRequest<{ game: GameSessionView }>(
        `/api/games/sessions/${game.id}/moves`,
        { method: 'POST', token: session.token, body: { cell } },
      );
      setGame(response.game);
    } catch (error) {
      setGame(previousGame);
      onNotify(
        error instanceof Error ? error.message : 'Could not play that move',
      );
      await refreshGames();
    } finally {
      setSubmitting(false);
    }
  }

  async function startRematch() {
    if (!game || game.status !== 'completed' || submitting) return;
    const opponent = game.players.find(
      (player) => player.id !== session.user.id,
    );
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
            gameType: game.gameType,
            ...(game.gameType === 'bingo'
              ? { bingoSize: game.bingoSize ?? 5 }
              : {}),
            visibility: 'direct',
            targetId: opponent.id,
          },
        },
      );
      onGoldChange(response.user.gold);
      selectedGameIdRef.current = null;
      setGame(null);
      onNotify(
        `Rematch challenge sent to ${opponent.username}. 10 Gold charged to you.`,
      );
      await refreshGames();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Could not start rematch',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const playerList =
    game?.players.map((player, index) => ({
      ...player,
      mark: index === 0 ? 'X' : 'O',
    })) ?? [];
  const isMyTurn =
    game?.status === 'active' && game.currentTurnId === session.user.id;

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
            <div className="game-room-game-select" ref={gamePickerRef}>
              <button
                type="button"
                className="game-room-game-select-trigger"
                aria-label="Choose a game"
                aria-haspopup="menu"
                aria-expanded={gamePickerOpen}
                disabled={
                  session.isGuest ||
                  game?.status === 'active' ||
                  game?.status === 'setting_up' ||
                  Boolean(myChallenge)
                }
                onClick={() => setGamePickerOpen((open) => !open)}
              >
                <Gamepad2 size={16} aria-hidden="true" />
                <span>Choose game</span>
                <ChevronDown
                  className={gamePickerOpen ? 'is-open' : ''}
                  size={15}
                  aria-hidden="true"
                />
              </button>
              {gamePickerOpen && (
                <div className="game-room-game-menu" role="menu">
                  {(
                    [
                      ['tic-tac-toe', 'Tic-Tac-Toe'],
                      ['bingo', 'Bingo'],
                      ['rps', 'Rock Paper Scissors'],
                      ['connect-four', 'Connect 4'],
                      ['letter-clash', 'Letter Clash'],
                      ['emoji-trivia', 'Emoji Trivia'],
                    ] as const
                  ).map(([type, label]) => (
                    <button
                      type="button"
                      role="menuitem"
                      key={type}
                      onClick={() => {
                        setGamePickerOpen(false);
                        if (type === 'emoji-trivia') {
                          closeGameView();
                          setActivePartyGame('emoji-trivia');
                        } else {
                          openChallengeModal(null, type);
                        }
                      }}
                    >
                      {type === 'bingo' ? (
                        <Ticket size={17} />
                      ) : type === 'rps' ? (
                        <Hand size={17} />
                      ) : type === 'connect-four' ? (
                        <Grid3x3 size={17} />
                      ) : type === 'letter-clash' ? (
                        <Type size={17} />
                      ) : type === 'emoji-trivia' ? (
                        <HelpCircle size={17} />
                      ) : (
                        <Gamepad2 size={17} />
                      )}
                      <span>{label}</span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
            </div>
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

        {!game &&
          !activePartyGame &&
          !(myChallenge && showWaitingChallenge) &&
          (ongoingGames.length > 0 || myChallenge) && (
            <section className="game-room-ongoing" aria-label="Ongoing matches">
              <div className="game-room-ongoing-heading">
                <span className="game-room-live-dot" />
                <strong>Ongoing matches</strong>
              </div>
              <div className="game-room-ongoing-list">
                {myChallenge && (
                  <button
                    type="button"
                    className="game-room-ongoing-match"
                    onClick={() => {
                      closeGameView();
                      setShowWaitingChallenge(true);
                    }}
                    disabled={openingGameId !== null}
                  >
                    <span className="game-room-ongoing-icon">
                      {myChallenge.gameType === 'bingo' ? (
                        <Ticket size={17} />
                      ) : (
                        <Gamepad2 size={17} />
                      )}
                    </span>
                    <span className="game-room-ongoing-copy">
                      <strong>
                        {gameTypeLabel(myChallenge.gameType, myChallenge.bingoSize)}
                      </strong>
                      <small>
                        {myChallenge.opponentUsername
                          ? `vs ${myChallenge.opponentUsername}`
                          : 'Open challenge'}
                      </small>
                    </span>
                    <span className="game-room-ongoing-state">
                      {myChallenge.status === 'choosing_player'
                        ? 'Choose player'
                        : 'Waiting'}
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
                {ongoingGames.map((match) => {
                  const gameName = gameTypeLabel(match.gameType, match.bingoSize);
                  const state =
                    match.status === 'setting_up'
                      ? 'Setting up'
                      : match.currentTurnId === session.user.id
                        ? 'Your turn'
                        : 'In progress';
                  return (
                    <button
                      type="button"
                      className="game-room-ongoing-match"
                      key={match.id}
                      onClick={() => void openOngoingGame(match)}
                      disabled={openingGameId !== null}
                    >
                      <span className="game-room-ongoing-icon">
                        {match.gameType === 'bingo' ? (
                          <Ticket size={17} />
                        ) : (
                          <Gamepad2 size={17} />
                        )}
                      </span>
                      <span className="game-room-ongoing-copy">
                        <strong>{gameName}</strong>
                        <small>
                          {match.opponentUsername
                            ? `vs ${match.opponentUsername}`
                            : 'Waiting for a player'}
                        </small>
                      </span>
                      <span className="game-room-ongoing-state">
                        {openingGameId === match.id ? 'Opening…' : state}
                      </span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}

        {activePartyGame ? (
          <Suspense
            fallback={
              <div className="game-room-board-panel">
                <LoaderCircle size={22} className="game-spinner" />
              </div>
            }
          >
            {activePartyGame === 'emoji-trivia' ? (
              <EmojiTriviaGame
                session={session}
                socket={socket}
                onNotify={onNotify}
                onBack={() => setActivePartyGame(null)}
              />
            ) : (
              <PartyGamesPanel
                gameId={activePartyGame}
                session={session}
                socket={socket}
                onNotify={onNotify}
                onBack={() => setActivePartyGame(null)}
              />
            )}
          </Suspense>
        ) : game ? (
          game.gameType === 'rps' ||
            game.gameType === 'connect-four' ||
            game.gameType === 'letter-clash' ? (
            <Suspense
              fallback={
                <div className="game-room-board-panel">
                  <LoaderCircle size={22} className="game-spinner" />
                </div>
              }
            >
              <PartyGamesPanel
                gameId={
                  game.gameType === 'letter-clash'
                    ? 'word-chain'
                    : game.gameType
                }
                sessionId={game.id}
                session={session}
                socket={socket}
                onNotify={onNotify}
                onBack={closeGameView}
              />
            </Suspense>
          ) : game.gameType === 'bingo' ? (
            <BingoGamePanel
              game={game}
              session={session}
              onNotify={onNotify}
              onUpdated={setGame}
              onBack={closeGameView}
              onRematch={() => void startRematch()}
              rematchDisabled={submitting}
            />
          ) : (
            <section
              className={`game-room-board-panel ${game.status === 'completed' ? 'is-completed' : ''
                }`}
              aria-label="Tic-Tac-Toe game"
            >
              <div className="game-room-panel-heading">
                <button
                  type="button"
                  className="game-room-back-button"
                  onClick={closeGameView}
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
                    <span>
                      {player.id === session.user.id ? 'You' : player.username}
                    </span>
                    <b
                      className={`game-room-mark game-room-mark-${player.mark.toLowerCase()}`}
                    >
                      {player.mark}
                    </b>
                  </div>
                ))}
              </div>
              <div
                className="game-room-board"
                role="grid"
                aria-label="Tic-Tac-Toe board"
              >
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
          )
        ) : myChallenge && showWaitingChallenge ? (
          <section className="game-room-waiting-panel">
            <div className="game-room-waiting-icon">
              {myChallenge.status === 'choosing_player' ? (
                <Users size={24} />
              ) : (
                <Clock3 size={24} />
              )}
            </div>
            <div className="game-room-waiting-copy">
              <span className="game-room-overline">
                {myChallenge.gameType === 'bingo' ? 'BINGO' : 'TIC-TAC-TOE'}
                {myChallenge.gameType === 'bingo' && myChallenge.bingoSize
                  ? ` · ${myChallenge.bingoSize}×${myChallenge.bingoSize}`
                  : ''}
              </span>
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
                  onClick={() => openChallengeModal(null, 'tic-tac-toe')}
                  disabled={session.isGuest || Boolean(myChallenge)}
                  title={
                    session.isGuest
                      ? 'Sign in to play'
                      : 'Create a challenge for 10 Gold'
                  }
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
                <span className="game-room-card-badge">2 players</span>
              </div>
              <div className="game-room-card-copy">
                <h2>Bingo</h2>
                <p>Choose your numbers. Complete your letters.</p>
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
                  onClick={() => openChallengeModal(null, 'bingo')}
                  disabled={session.isGuest || Boolean(myChallenge)}
                  title={
                    session.isGuest
                      ? 'Sign in to play'
                      : 'Create a Bingo challenge for 10 Gold'
                  }
                >
                  Play <ArrowRight size={16} />
                </button>
              </div>
            </article>
            {PARTY_GAME_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <article className="game-room-card" key={card.id}>
                  <div className="game-room-card-topline">
                    <div className="game-room-card-icon">
                      <Icon size={24} />
                    </div>
                    <span className="game-room-card-badge">{card.badge}</span>
                  </div>
                  <div className="game-room-card-copy">
                    <h2>{card.title}</h2>
                    <p>{card.description}</p>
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
                      onClick={() => {
                        if (
                          card.id === 'rps' ||
                          card.id === 'connect-four' ||
                          card.id === 'word-chain'
                        ) {
                          const mappedType: GameType =
                            card.id === 'word-chain' ? 'letter-clash' : card.id;
                          openChallengeModal(null, mappedType);
                        } else {
                          setActivePartyGame(card.id);
                        }
                      }}
                      disabled={session.isGuest || Boolean(myChallenge)}
                      title={
                        session.isGuest
                          ? 'Sign in to play'
                          : 'Create a challenge for 10 Gold'
                      }
                    >
                      Play <ArrowRight size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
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
              className={`game-room-result-message ${game.result === 'draw'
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
              {selectedGameType === 'bingo' && (
                <div className="game-room-bingo-size-select">
                  <span>Bingo board</span>
                  <div
                    className="game-room-bingo-size-options"
                    role="radiogroup"
                    aria-label="Bingo board size"
                  >
                    {(
                      [
                        [5, '5×5', 'BINGO'],
                        [8, '8×8', 'BINGOOMG'],
                      ] as const
                    ).map(([size, label, letters]) => (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={bingoSize === size}
                        className={`game-room-bingo-size-option ${bingoSize === size ? 'is-selected' : ''
                          }`}
                        disabled={Boolean(retargetId)}
                        key={size}
                        onClick={() => setBingoSize(size)}
                      >
                        <strong>{label}</strong>
                        <small>{letters}</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {visibility === 'open' ? (
                <div className="game-room-open-challenge">
                  <p>
                    Anyone available can accept. First to join gets the game.
                  </p>
                  <button
                    type="button"
                    className="game-room-primary-button"
                    onClick={() => void createChallenge('open')}
                    disabled={submitting}
                  >
                    {submitting
                      ? 'Sending…'
                      : retargetId
                        ? 'Open challenge'
                        : 'Challenge everyone'}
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
                    ) : directory === 'search' &&
                      searchQuery.trim().length < 2 ? (
                      <div className="game-room-list-empty">
                        Search with at least 2 characters.
                      </div>
                    ) : (directory === 'friends' ? friends : searchResults)
                      .length === 0 ? (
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
                            {selectedPlayer?.id === user.id && (
                              <Check size={17} />
                            )}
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
