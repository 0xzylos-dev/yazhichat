import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Clock3,
  LoaderCircle,
  Radio,
  Search,
  Send,
  Trophy,
  Users,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../../lib/api';
import type { PublicUserSummary, SessionState } from '../../types';
import { UserAvatar } from '../RoleBadge';
import './partyGames.css';

type TriviaMode = 'duel' | 'multiplayer';
type TriviaPhase =
  | 'setup'
  | 'lobby'
  | 'creating'
  | 'guessing'
  | 'round_result'
  | 'results';

type InviteStatus = 'pending' | 'accepted' | 'declined';

interface MovieQuestion {
  creatorId: string;
  creatorName: string;
  emojis: string;
  answer: string;
}

interface PlayerScore {
  id: string;
  username: string;
  avatarUrl?: string | null;
  role: PublicUserSummary['role'];
  points: number;
  roundsWon: number;
  correctGuesses: number;
  totalTimeMs: number;
}

const EXAMPLE_MOVIES = [
  { emojis: '🦁👑', answer: 'The Lion King' },
  { emojis: '⚡👓🧙', answer: 'Harry Potter' },
  { emojis: '🚢🧊💔', answer: 'Titanic' },
  { emojis: '🕷️🧑🏙️', answer: 'Spider-Man' },
  { emojis: '🦖🏞️🚙', answer: 'Jurassic Park' },
] as const;

export function EmojiTriviaGame({
  session,
  socket,
  onNotify,
  onBack,
}: {
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string) => void;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<TriviaMode>('duel');
  const [phase, setPhase] = useState<TriviaPhase>('setup');
  const [directory, setDirectory] = useState<'friends' | 'search'>('friends');
  const [friends, setFriends] = useState<PublicUserSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserSummary[]>([]);
  const [loadingDir, setLoadingDir] = useState(false);
  const [invites, setInvites] = useState<
    Record<string, { user: PublicUserSummary; status: InviteStatus }>
  >({});
  const [broadcastOpen, setBroadcastOpen] = useState(false);

  // Creation phase
  const requiredMovies = mode === 'duel' ? 3 : 1;
  const [myMovies, setMyMovies] = useState<MovieQuestion[]>([]);
  const [emojiInput, setEmojiInput] = useState('');
  const [answerInput, setAnswerInput] = useState('');

  // Guessing phase
  const [questions, setQuestions] = useState<MovieQuestion[]>([]);
  const [roundIdx, setRoundIdx] = useState(0);
  const [attemptsLeft, setAttemptsLeft] = useState(3);
  const [guessInput, setGuessInput] = useState('');
  const [roundShownAt, setRoundShownAt] = useState<number>(0);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [lastRoundSummary, setLastRoundSummary] = useState<string>('');
  const [scores, setScores] = useState<Record<string, PlayerScore>>({});

  // Load friends
  useEffect(() => {
    if (session.isGuest || directory !== 'friends') return;
    let active = true;
    setLoadingDir(true);
    apiRequest<{ friends: PublicUserSummary[] }>('/api/users/friends', {
      token: session.token,
    })
      .then((res) => {
        if (active) setFriends(res.friends);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingDir(false);
      });
    return () => {
      active = false;
    };
  }, [directory, session.isGuest, session.token]);

  // Search players
  useEffect(() => {
    if (directory !== 'search' || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    let active = true;
    setLoadingDir(true);
    const timer = window.setTimeout(() => {
      apiRequest<{ users: PublicUserSummary[] }>(
        `/api/users?q=${encodeURIComponent(searchQuery.trim())}&limit=12`,
        { token: session.token },
      )
        .then((res) => {
          if (active) setSearchResults(res.users);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingDir(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [directory, searchQuery, session.token]);

  // Guessing timer
  useEffect(() => {
    if (phase !== 'guessing') return;
    const id = window.setInterval(() => {
      setSecondsElapsed(Math.floor((performance.now() - roundShownAt) / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, roundShownAt]);

  function invitePlayer(user: PublicUserSummary) {
    const currentCount = Object.keys(invites).length;
    if (mode === 'duel' && currentCount >= 1 && !invites[user.id]) {
      onNotify('2 Player mode supports 1 invited opponent.');
      return;
    }
    if (mode === 'multiplayer' && currentCount >= 9 && !invites[user.id]) {
      onNotify('Maximum 10 players (including host).');
      return;
    }
    setInvites((prev) => ({
      ...prev,
      [user.id]: { user, status: 'pending' },
    }));
    socket?.emit('party:trivia:invite', {
      targetId: user.id,
      mode,
    });
    onNotify(`Invited ${user.username} to Emoji Trivia.`);
  }

  function enterLobbyOrCreate() {
    const baseScores: Record<string, PlayerScore> = {
      [session.user.id]: {
        id: session.user.id,
        username: session.user.username,
        avatarUrl: session.user.avatarUrl,
        role: session.user.role,
        points: 0,
        roundsWon: 0,
        correctGuesses: 0,
        totalTimeMs: 0,
      },
    };
    for (const inv of Object.values(invites)) {
      baseScores[inv.user.id] = {
        id: inv.user.id,
        username: inv.user.username,
        avatarUrl: inv.user.avatarUrl,
        role: inv.user.role,
        points: 0,
        roundsWon: 0,
        correctGuesses: 0,
        totalTimeMs: 0,
      };
    }
    setScores(baseScores);
    setMyMovies([]);
    setPhase(mode === 'multiplayer' ? 'lobby' : 'creating');
  }

  function countEmojis(str: string): number {
    return Array.from(str.replace(/\s+/g, '')).length;
  }

  function handleAddMovie(e: FormEvent) {
    e.preventDefault();
    const emojis = emojiInput.trim();
    const answer = answerInput.trim();
    if (!emojis || !answer) {
      onNotify('Enter emojis and the movie title.');
      return;
    }
    if (countEmojis(emojis) > 10) {
      onNotify('Maximum 10 emojis allowed per movie.');
      return;
    }
    const next: MovieQuestion[] = [
      ...myMovies,
      {
        creatorId: session.user.id,
        creatorName: session.user.username,
        emojis,
        answer,
      },
    ];
    setMyMovies(next);
    setEmojiInput('');
    setAnswerInput('');
    if (next.length >= requiredMovies) {
      setQuestions(next);
      setRoundIdx(0);
      setAttemptsLeft(3);
      setGuessInput('');
      setRoundShownAt(performance.now());
      setSecondsElapsed(0);
      setPhase('guessing');
    }
  }

  function handleSubmitGuess(e: FormEvent) {
    e.preventDefault();
    const q = questions[roundIdx];
    if (!q || !guessInput.trim()) return;
    const elapsedMs = Math.max(200, Math.round(performance.now() - roundShownAt));
    const isCorrect =
      guessInput.trim().toLowerCase() === q.answer.trim().toLowerCase();
    setGuessInput('');

    if (isCorrect) {
      const attemptBonus = attemptsLeft * 10;
      const speedBonus = Math.max(0, 20 - Math.floor(elapsedMs / 1000));
      const earned = attemptBonus + speedBonus;
      setScores((prev) => {
        const cur = prev[session.user.id];
        if (!cur) return prev;
        return {
          ...prev,
          [session.user.id]: {
            ...cur,
            points: cur.points + earned,
            roundsWon: cur.roundsWon + 1,
            correctGuesses: cur.correctGuesses + 1,
            totalTimeMs: cur.totalTimeMs + elapsedMs,
          },
        };
      });
      setLastRoundSummary(
        `Correct! "${q.answer}" in ${(elapsedMs / 1000).toFixed(2)}s (+${earned} pts).`,
      );
      setPhase('round_result');
      return;
    }

    if (mode === 'duel' && attemptsLeft > 1) {
      setAttemptsLeft((a) => a - 1);
      onNotify(`Wrong guess. ${attemptsLeft - 1} attempt(s) left.`);
    } else {
      setLastRoundSummary(`Out of attempts! The answer was "${q.answer}".`);
      setPhase('round_result');
    }
  }

  function nextRound() {
    if (roundIdx + 1 >= questions.length) {
      setPhase('results');
      return;
    }
    setRoundIdx((i) => i + 1);
    setAttemptsLeft(3);
    setGuessInput('');
    setRoundShownAt(performance.now());
    setSecondsElapsed(0);
    setPhase('guessing');
  }

  const listToShow = (directory === 'friends' ? friends : searchResults).filter(
    (u) => u.id !== session.user.id && u.role !== 'GUEST' && u.status !== 'banned',
  );

  const rankedScores = Object.values(scores).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return a.totalTimeMs - b.totalTimeMs;
  });

  return (
    <section
      className="game-room-board-panel party-game-panel"
      aria-label="Emoji Trivia"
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
            EMOJI TRIVIA · {mode === 'duel' ? '2 PLAYER' : 'MULTIPLAYER (MAX 10)'}
          </span>
          <h2>Emoji Trivia</h2>
        </div>
      </div>

      {phase === 'setup' && (
        <>
          <div className="game-room-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'duel'}
              className={mode === 'duel' ? 'is-selected' : ''}
              onClick={() => {
                setMode('duel');
                setInvites({});
              }}
            >
              <Users size={15} /> 2 Player
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'multiplayer'}
              className={mode === 'multiplayer' ? 'is-selected' : ''}
              onClick={() => setMode('multiplayer')}
            >
              <Users size={15} /> Multiplayer (up to 10)
            </button>
          </div>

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
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search username…"
              />
            </label>
          )}

          <div className="game-room-player-list">
            {loadingDir ? (
              <div className="game-room-list-empty">
                <LoaderCircle size={18} className="game-spinner" />
              </div>
            ) : listToShow.length === 0 ? (
              <div className="game-room-list-empty">
                {directory === 'friends'
                  ? 'No friends found. Try searching.'
                  : 'Type at least 2 characters to search.'}
              </div>
            ) : (
              listToShow.map((u) => {
                const inv = invites[u.id];
                return (
                  <div className="game-room-player-option" key={u.id}>
                    <UserAvatar
                      src={u.avatarUrl}
                      name={u.username}
                      role={u.role}
                      crop={u.avatarCrop}
                      size={34}
                    />
                    <span>{u.username}</span>
                    {inv ? (
                      <span className="game-room-ongoing-state">
                        {inv.status === 'accepted'
                          ? 'Accepted'
                          : inv.status === 'declined'
                            ? 'Declined'
                            : 'Pending'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="chain-chip"
                        onClick={() => invitePlayer(u)}
                      >
                        Invite
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            className="game-room-secondary-button"
            onClick={() => {
              setBroadcastOpen((v) => !v);
              socket?.emit('party:trivia:broadcast', {
                mode,
                open: !broadcastOpen,
              });
              onNotify(
                !broadcastOpen
                  ? 'Invitation broadcast publicly to all lounges.'
                  : 'Public broadcast turned off.',
              );
            }}
          >
            <Radio size={15} />
            {broadcastOpen
              ? 'Public Broadcast: ON'
              : 'Broadcast Invitation Publicly'}
          </button>

          <button
            type="button"
            className="game-room-primary-button"
            onClick={enterLobbyOrCreate}
          >
            {mode === 'duel' ? 'Start Movie Creation' : 'Open Lobby'}
          </button>
        </>
      )}

      {phase === 'lobby' && (
        <>
          <div className="party-game-status">
            <span>
              Players: {1 + Object.keys(invites).length} / 10
            </span>
            <span>{broadcastOpen ? 'Open to everyone' : 'Invite only'}</span>
          </div>
          <div className="game-room-player-list">
            <div className="game-room-player-option">
              <UserAvatar
                src={session.user.avatarUrl}
                name={session.user.username}
                role={session.user.role}
                crop={session.user.avatarCrop}
                size={34}
              />
              <span>{session.user.username} (Host)</span>
              <span className="game-room-ongoing-state">Joined</span>
            </div>
            {Object.values(invites).map(({ user, status }) => (
              <div className="game-room-player-option" key={user.id}>
                <UserAvatar
                  src={user.avatarUrl}
                  name={user.username}
                  role={user.role}
                  crop={user.avatarCrop}
                  size={34}
                />
                <span>{user.username}</span>
                <span className="game-room-ongoing-state">{status}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="game-room-primary-button"
            onClick={() => setPhase('creating')}
          >
            <Check size={16} /> Start Game
          </button>
        </>
      )}

      {phase === 'creating' && (
        <>
          <div className="party-game-status">
            <span>
              Movie {myMovies.length + 1} of {requiredMovies}
            </span>
            <span>Max 10 emojis</span>
          </div>
          <div className="chain-recent">
            {EXAMPLE_MOVIES.map((ex) => (
              <button
                type="button"
                key={ex.answer}
                className="chain-chip"
                onClick={() => {
                  setEmojiInput(ex.emojis);
                  setAnswerInput(ex.answer);
                }}
              >
                {ex.emojis} {ex.answer}
              </button>
            ))}
          </div>
          <form
            className="chain-form"
            style={{ flexDirection: 'column' }}
            onSubmit={handleAddMovie}
          >
            <input
              type="text"
              className="chain-input"
              value={emojiInput}
              onChange={(e) => setEmojiInput(e.target.value)}
              placeholder="Enter up to 10 emojis representing a movie…"
              maxLength={40}
            />
            <input
              type="text"
              className="chain-input"
              value={answerInput}
              onChange={(e) => setAnswerInput(e.target.value)}
              placeholder="Correct movie title (hidden from others)"
              maxLength={60}
            />
            <button type="submit" className="game-room-primary-button">
              <Send size={15} />{' '}
              {myMovies.length + 1 >= requiredMovies
                ? 'Submit & Start Guessing'
                : 'Save Movie'}
            </button>
          </form>
        </>
      )}

      {phase === 'guessing' && questions[roundIdx] && (
        <>
          <div className="party-game-status">
            <span>
              Round {roundIdx + 1} / {questions.length}
            </span>
            <span>
              <Clock3 size={14} style={{ verticalAlign: 'middle' }} />{' '}
              {secondsElapsed}s
              {mode === 'duel' ? ` · ${attemptsLeft} tries left` : ''}
            </span>
          </div>
          <div className="trivia-clues">{questions[roundIdx]!.emojis}</div>
          <form className="chain-form" onSubmit={handleSubmitGuess}>
            <input
              type="text"
              className="chain-input"
              value={guessInput}
              onChange={(e) => setGuessInput(e.target.value)}
              placeholder="Type the movie title…"
              autoFocus
              maxLength={60}
            />
            <button type="submit" className="game-room-primary-button">
              <Send size={15} /> Guess
            </button>
          </form>
        </>
      )}

      {phase === 'round_result' && (
        <div className="party-game-center">
          <div className="rps-result-banner">{lastRoundSummary}</div>
          <button
            type="button"
            className="game-room-primary-button"
            onClick={nextRound}
          >
            {roundIdx + 1 >= questions.length
              ? 'View Final Results'
              : 'Next Movie'}
          </button>
        </div>
      )}

      {phase === 'results' && (
        <>
          <div className="party-game-center">
            <Trophy size={28} />
            <strong>Final Leaderboard</strong>
          </div>
          <div className="trivia-leaderboard">
            {rankedScores.map((entry, idx) => (
              <div className="trivia-leader-row" key={entry.id}>
                <span>
                  #{idx + 1} {entry.username} · {entry.roundsWon} win(s) ·{' '}
                  {entry.correctGuesses > 0
                    ? `${(entry.totalTimeMs / entry.correctGuesses / 1000).toFixed(2)}s avg`
                    : '—'}
                </span>
                <strong>{entry.points} pts</strong>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="game-room-primary-button"
            onClick={() => setPhase('setup')}
          >
            Play Again
          </button>
        </>
      )}
    </section>
  );
}
