import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, LoaderCircle, RefreshCw, Send } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../../lib/api';
import type { SessionState } from '../../types';
import './partyGames.css';

export type PartyGameId =
  | 'rps'
  | 'connect-four'
  | 'word-chain'
  | 'emoji-trivia';

interface PlayerRef {
  id: string;
  username: string;
}

interface RpsState {
  id: string;
  players: [PlayerRef, PlayerRef];
  scores: [number, number];
  round: number;
  myChoice: 'rock' | 'paper' | 'scissors' | null;
  opponentReady: boolean;
  lastResult: {
    round: number;
    p1Choice: string;
    p2Choice: string;
    winnerId: string | null;
  } | null;
  winnerId: string | null;
}

interface C4State {
  id: string;
  players: [PlayerRef, PlayerRef];
  board: Array<0 | 1 | 2>;
  turnId: string;
  winnerId: string | null;
  draw: boolean;
}

interface WyrState {
  id: string;
  a: string;
  b: string;
  countA: number;
  countB: number;
  total: number;
}

interface ChainState {
  word: string;
  requiredLetter: string;
  lastPlayerId: string | null;
  lastUsername: string | null;
  streak: number;
  recent: string[];
}

interface TriviaState {
  id: string;
  clues: string;
  hint: string;
  options: readonly string[];
  answeredCount: number;
  leaderboard: Array<{ username: string; score: number }>;
}

interface ClashState {
  id: string;
  players: [PlayerRef, PlayerRef];
  scores: [number, number];
  round: number;
  phase: 'picking' | 'solving' | 'round_result' | 'completed';
  myPick: string | null;
  opponentPicked: boolean;
  letters: [string, string] | null;
  mySubmission: { word: string; elapsedMs: number; valid: boolean } | null;
  opponentSubmitted: boolean;
  lastRoundWinnerId: string | null;
  lastRoundNote: string | null;
  winnerId: string | null;
}

const RPS_META = [
  ['rock', '🪨', 'Rock'],
  ['paper', '📄', 'Paper'],
  ['scissors', '✂️', 'Scissors'],
] as const;

function WinConfetti() {
  return (
    <div className="game-room-result-celebration" role="status" aria-live="polite">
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
    </div>
  );
}

export function PartyGamesPanel({
  gameId,
  sessionId,
  session,
  socket,
  onNotify,
  onBack,
}: {
  gameId: PartyGameId;
  sessionId?: string;
  session: SessionState;
  socket: Socket | null;
  onNotify: (message: string) => void;
  onBack: () => void;
}) {
  const myId = session.user.id;

  // RPS
  const [rpsWaiting, setRpsWaiting] = useState(false);
  const [rpsState, setRpsState] = useState<RpsState | null>(null);

  // Connect 4
  const [c4Waiting, setC4Waiting] = useState(false);
  const [c4State, setC4State] = useState<C4State | null>(null);

  // Would You Rather
  const [wyr, setWyr] = useState<WyrState | null>(null);
  const [myWyrVote, setMyWyrVote] = useState<'a' | 'b' | null>(null);

  // Word Chain (now Letter Clash 1v1)
  const [chain, setChain] = useState<ChainState | null>(null);
  const [chainDraft, setChainDraft] = useState('');
  const [clashWaiting, setClashWaiting] = useState(false);
  const [clash, setClash] = useState<ClashState | null>(null);
  const [clashWord, setClashWord] = useState('');
  const [clashSecondsLeft, setClashSecondsLeft] = useState(20);
  const [clashShownAt, setClashShownAt] = useState<number | null>(null);

  // Emoji Trivia (custom 2-player & up to 10-player multiplayer)
  const [trivia, setTrivia] = useState<TriviaState | null>(null);
  const [pickedOption, setPickedOption] = useState<number | null>(null);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [emojiClueDraft, setEmojiClueDraft] = useState('');
  const [movieAnswerDraft, setMovieAnswerDraft] = useState('');
  const [guessDraft, setGuessDraft] = useState('');
  const [customTrivia, setCustomTrivia] = useState<{
    creator: string;
    clues: string;
    answer: string;
    shownAt: number;
    guesses: Array<{ username: string; guess: string; elapsedMs: number; accepted?: boolean }>;
  } | null>(null);
  const [triviaRoundsLeft, setTriviaRoundsLeft] = useState(3);

  useEffect(() => {
    if (!socket) return;
    socket.emit('party:join');

    const onWyr = (state: WyrState) => {
      setWyr((prev) => {
        if (prev && prev.id !== state.id) setMyWyrVote(null);
        return state;
      });
    };
    const onChain = (state: ChainState) => setChain(state);
    const onTrivia = (state: TriviaState) => {
      setTrivia((prev) => {
        if (prev && prev.id !== state.id) {
          setPickedOption(null);
          setCorrectIndex(null);
        }
        return state;
      });
    };
    const onRpsWait = () => {
      setRpsWaiting(true);
      setRpsState(null);
    };
    const onRps = (state: RpsState) => {
      setRpsWaiting(false);
      setRpsState(state);
    };
    const onRpsClose = () => {
      setRpsWaiting(false);
      setRpsState(null);
      onNotify('Opponent left Rock Paper Scissors.');
    };
    const onC4Wait = () => {
      setC4Waiting(true);
      setC4State(null);
    };
    const onC4 = (state: C4State) => {
      setC4Waiting(false);
      setC4State(state);
    };
    const onC4Close = () => {
      setC4Waiting(false);
      setC4State(null);
      onNotify('Opponent left Connect 4.');
    };
    const onClashWait = () => {
      setClashWaiting(true);
      setClash(null);
    };
    const onClash = (state: ClashState) => {
      setClashWaiting(false);
      setClash((prev) => {
        if (state.phase === 'solving' && prev?.phase !== 'solving') {
          setClashShownAt(performance.now());
          setClashSecondsLeft(20);
          setClashWord('');
        }
        return state;
      });
    };
    const onClashClose = () => {
      setClashWaiting(false);
      setClash(null);
      onNotify('Opponent left Letter Clash.');
    };

    socket.on('party:wyr:state', onWyr);
    socket.on('party:chain:state', onChain);
    socket.on('party:trivia:state', onTrivia);
    socket.on('party:rps:waiting', onRpsWait);
    socket.on('party:rps:state', onRps);
    socket.on('party:rps:closed', onRpsClose);
    socket.on('party:c4:waiting', onC4Wait);
    socket.on('party:c4:state', onC4);
    socket.on('party:c4:closed', onC4Close);
    socket.on('party:clash:waiting', onClashWait);
    socket.on('party:clash:state', onClash);
    socket.on('party:clash:closed', onClashClose);

    if (gameId === 'rps') socket.emit('party:rps:join');
    if (gameId === 'connect-four') socket.emit('party:c4:join');
    if (gameId === 'word-chain') socket.emit('party:clash:join');

    return () => {
      socket.emit('party:leave');
      if (gameId === 'rps') {
        socket.emit('party:rps:leave', { matchId: rpsState?.id });
      }
      if (gameId === 'connect-four') {
        socket.emit('party:c4:leave', { matchId: c4State?.id });
      }
      if (gameId === 'word-chain') {
        socket.emit('party:clash:leave', { matchId: clash?.id });
      }
      socket.off('party:wyr:state', onWyr);
      socket.off('party:chain:state', onChain);
      socket.off('party:trivia:state', onTrivia);
      socket.off('party:rps:waiting', onRpsWait);
      socket.off('party:rps:state', onRps);
      socket.off('party:rps:closed', onRpsClose);
      socket.off('party:c4:waiting', onC4Wait);
      socket.off('party:c4:state', onC4);
      socket.off('party:c4:closed', onC4Close);
      socket.off('party:clash:waiting', onClashWait);
      socket.off('party:clash:state', onClash);
      socket.off('party:clash:closed', onClashClose);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, socket]);

  const titles: Record<PartyGameId, { overline: string; title: string }> = {
    rps: { overline: '1V1 · 10 ROUNDS', title: 'Rock Paper Scissors' },
    'connect-four': { overline: '1V1 · 7×6 GRID', title: 'Connect 4' },
    'word-chain': { overline: '1V1 · 10 ROUNDS', title: 'Letter Clash' },
    'emoji-trivia': { overline: 'RAPID QUIZ', title: 'Emoji Trivia' },
  };

  useEffect(() => {
    if (gameId !== 'word-chain' || clash?.phase !== 'solving' || clash.mySubmission) {
      return;
    }
    const timer = window.setInterval(() => {
      setClashSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          socket?.emit('party:clash:submit', {
            matchId: clash.id,
            word: '',
            elapsedMs: 20_000,
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [clash?.id, clash?.mySubmission, clash?.phase, gameId, socket]);

  function handleClashSubmit(event: FormEvent) {
    event.preventDefault();
    if (!socket || !clash || clash.phase !== 'solving' || !clashWord.trim()) return;
    const elapsedMs = clashShownAt
      ? Math.round(performance.now() - clashShownAt)
      : 20_000;
    socket.emit(
      'party:clash:submit',
      { matchId: clash.id, word: clashWord.trim(), elapsedMs },
      (res: { ok: boolean; valid?: boolean }) => {
        if (res.ok && res.valid === false) {
          onNotify('Word not found in dictionary or missing both letters.');
        }
      },
    );
  }

  const anyWin =
    (gameId === 'rps' && rpsState?.winnerId === myId) ||
    (gameId === 'connect-four' && c4State?.winnerId === myId) ||
    (gameId === 'word-chain' && clash?.winnerId === myId);

  function handleChainSubmit(event: FormEvent) {
    event.preventDefault();
    if (!socket || !chainDraft.trim()) return;
    socket.emit(
      'party:chain:submit',
      { word: chainDraft.trim() },
      (res: { ok: boolean; error?: string }) => {
        if (!res.ok) {
          onNotify(res.error ?? 'Invalid word');
          return;
        }
        setChainDraft('');
      },
    );
  }

  return (
    <section
      className="game-room-board-panel party-game-panel"
      aria-label={titles[gameId].title}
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
          <span className="game-room-overline">{titles[gameId].overline}</span>
          <h2>{titles[gameId].title}</h2>
        </div>
      </div>

      {anyWin && <WinConfetti />}

      {gameId === 'rps' &&
        (rpsState ? (
          <>
            <div className="rps-scores">
              <span>
                {rpsState.players[0].username}: {rpsState.scores[0]}
              </span>
              <span>Round {rpsState.round}</span>
              <span>
                {rpsState.players[1].username}: {rpsState.scores[1]}
              </span>
            </div>
            {rpsState.lastResult && (
              <div className="rps-result-banner">
                Round {rpsState.lastResult.round}:{' '}
                <strong>{rpsState.lastResult.p1Choice}</strong> vs{' '}
                <strong>{rpsState.lastResult.p2Choice}</strong>{' '}
                {rpsState.lastResult.winnerId
                  ? rpsState.lastResult.winnerId === myId
                    ? '— You won the round!'
                    : '— Opponent won the round!'
                  : '— Tie!'}
              </div>
            )}
            {rpsState.winnerId ? (
              <div className="party-game-center">
                <strong>
                  {rpsState.winnerId === myId ? 'You win! 🎉' : 'You lost!'}
                </strong>
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() => socket?.emit('party:rps:join')}
                >
                  Find new match
                </button>
              </div>
            ) : (
              <>
                <div className="party-game-status">
                  <span>
                    {rpsState.myChoice
                      ? 'Waiting for opponent…'
                      : 'Pick your move'}
                  </span>
                  <span>
                    {rpsState.opponentReady ? 'Opponent locked in!' : ''}
                  </span>
                </div>
                <div className="rps-choices">
                  {RPS_META.map(([choice, emoji, label]) => (
                    <button
                      type="button"
                      key={choice}
                      className={`rps-choice-btn ${rpsState.myChoice === choice ? 'is-selected' : ''}`}
                      disabled={Boolean(rpsState.myChoice)}
                      onClick={() =>
                        socket?.emit('party:rps:move', {
                          matchId: rpsState.id,
                          choice,
                        })
                      }
                    >
                      <span className="rps-emoji">{emoji}</span>
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <div className="party-game-center">
            <LoaderCircle size={24} className="game-spinner" />
            <span>
              {rpsWaiting
                ? 'Waiting for another player to join…'
                : 'Joining queue…'}
            </span>
          </div>
        ))}

      {gameId === 'connect-four' &&
        (c4State ? (
          <>
            <div className="party-game-status">
              <span>
                {c4State.winnerId
                  ? c4State.winnerId === myId
                    ? 'You win! 🎉'
                    : 'You lost!'
                  : c4State.draw
                    ? 'It’s a draw!'
                    : c4State.turnId === myId
                      ? 'Your turn — tap any column'
                      : 'Opponent’s turn'}
              </span>
              <span>
                {c4State.players[0].id === myId ? '🔴 You' : '🟡 You'}
              </span>
            </div>
            <div className="c4-grid" role="grid" aria-label="Connect 4 board">
              {c4State.board.map((cell, index) => {
                const col = index % 7;
                return (
                  <button
                    type="button"
                    key={index}
                    className={`c4-cell ${cell === 1 ? 'is-p1' : cell === 2 ? 'is-p2' : ''}`}
                    disabled={
                      Boolean(c4State.winnerId || c4State.draw) ||
                      c4State.turnId !== myId
                    }
                    aria-label={`Column ${col + 1}`}
                    onClick={() =>
                      socket?.emit('party:c4:drop', {
                        matchId: c4State.id,
                        col,
                      })
                    }
                  />
                );
              })}
            </div>
            {(c4State.winnerId || c4State.draw) && (
              <div className="party-game-footer-actions">
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() => socket?.emit('party:c4:join')}
                >
                  Play again
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="party-game-center">
            <LoaderCircle size={24} className="game-spinner" />
            <span>
              {c4Waiting
                ? 'Waiting for another player to join…'
                : 'Joining queue…'}
            </span>
          </div>
        ))}

      {gameId === 'word-chain' &&
        (clash ? (
          <>
            <div className="rps-scores">
              <span>
                {clash.players[0].username}: {clash.scores[0]}
              </span>
              <span>Round {clash.round}</span>
              <span>
                {clash.players[1].username}: {clash.scores[1]}
              </span>
            </div>
            {clash.phase === 'picking' && (
              <>
                <div className="party-game-status">
                  <span>
                    {clash.myPick
                      ? `You picked ${clash.myPick}. Waiting for opponent…`
                      : 'Pick one letter (A–Z)'}
                  </span>
                  <span>{clash.opponentPicked ? 'Opponent ready!' : ''}</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                    gap: '6px',
                  }}
                >
                  {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => (
                    <button
                      type="button"
                      key={ch}
                      className={`trivia-option-btn ${clash.myPick === ch ? 'is-correct' : ''}`}
                      disabled={Boolean(clash.myPick)}
                      style={{ padding: '10px 0' }}
                      onClick={() =>
                        socket?.emit('party:clash:pick', {
                          matchId: clash.id,
                          letter: ch,
                        })
                      }
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </>
            )}
            {clash.phase === 'solving' && clash.letters && (
              <>
                <div className="chain-current">
                  <small>Make a real word containing both letters</small>
                  <strong>
                    {clash.letters[0]} + {clash.letters[1]}
                  </strong>
                  <span>{clashSecondsLeft}s left</span>
                </div>
                {clash.mySubmission ? (
                  <div className="rps-result-banner">
                    Submitted <strong>{clash.mySubmission.word || '—'}</strong>{' '}
                    ({(clash.mySubmission.elapsedMs / 1000).toFixed(2)}s).
                    Waiting for opponent…
                  </div>
                ) : (
                  <form className="chain-form" onSubmit={handleClashSubmit}>
                    <input
                      type="text"
                      className="chain-input"
                      value={clashWord}
                      onChange={(e) => setClashWord(e.target.value)}
                      placeholder={`Word with ${clash.letters[0]} and ${clash.letters[1]}…`}
                      autoFocus
                      maxLength={24}
                    />
                    <button type="submit" className="game-room-primary-button">
                      <Send size={15} /> Submit
                    </button>
                  </form>
                )}
              </>
            )}
            {clash.phase === 'round_result' && (
              <div className="party-game-center">
                <div className="rps-result-banner">{clash.lastRoundNote}</div>
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() =>
                    socket?.emit('party:clash:next', { matchId: clash.id })
                  }
                >
                  Next round
                </button>
              </div>
            )}
            {clash.phase === 'completed' && (
              <div className="party-game-center">
                <div className="rps-result-banner">{clash.lastRoundNote}</div>
                <strong>
                  {clash.winnerId === myId ? 'You win! 🎉' : 'You lost!'}
                </strong>
                <button
                  type="button"
                  className="game-room-primary-button"
                  onClick={() => socket?.emit('party:clash:join')}
                >
                  Play again
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="party-game-center">
            <LoaderCircle size={24} className="game-spinner" />
            <span>
              {clashWaiting
                ? 'Waiting for another player to join…'
                : 'Joining Letter Clash queue…'}
            </span>
          </div>
        ))}

      {gameId === 'emoji-trivia' && (
        <>
          {!customTrivia ? (
            <>
              <div className="party-game-status">
                <span>Create a movie clue with emojis ({triviaRoundsLeft} left)</span>
                <span>Examples below</span>
              </div>
              <div className="chain-recent">
                {(
                  [
                    ['🦁👑', 'The Lion King'],
                    ['⚡👓🧙', 'Harry Potter'],
                    ['🚢🧊💔', 'Titanic'],
                    ['🕷️🧑🏙️', 'Spider-Man'],
                  ] as const
                ).map(([exClue, exAns]) => (
                  <button
                    type="button"
                    key={exAns}
                    className="chain-chip"
                    onClick={() => {
                      setEmojiClueDraft(exClue);
                      setMovieAnswerDraft(exAns);
                    }}
                  >
                    {exClue} {exAns}
                  </button>
                ))}
              </div>
              <form
                className="chain-form"
                style={{ flexDirection: 'column' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!emojiClueDraft.trim() || !movieAnswerDraft.trim()) return;
                  setCustomTrivia({
                    creator: session.user.username,
                    clues: emojiClueDraft.trim(),
                    answer: movieAnswerDraft.trim(),
                    shownAt: performance.now(),
                    guesses: [],
                  });
                  setTriviaRoundsLeft((r) => Math.max(0, r - 1));
                  setEmojiClueDraft('');
                  setMovieAnswerDraft('');
                }}
              >
                <input
                  type="text"
                  className="chain-input"
                  value={emojiClueDraft}
                  onChange={(e) => setEmojiClueDraft(e.target.value)}
                  placeholder="Enter emoji clues (e.g. 🦁👑)"
                  maxLength={32}
                />
                <input
                  type="text"
                  className="chain-input"
                  value={movieAnswerDraft}
                  onChange={(e) => setMovieAnswerDraft(e.target.value)}
                  placeholder="Secret movie answer"
                  maxLength={60}
                />
                <button type="submit" className="game-room-primary-button">
                  <Send size={15} /> Save &amp; Broadcast Clue
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="party-game-status">
                <span>By {customTrivia.creator}</span>
                <span>{customTrivia.guesses.length} guess(es)</span>
              </div>
              <div className="trivia-clues">{customTrivia.clues}</div>
              <form
                className="chain-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!guessDraft.trim()) return;
                  const elapsedMs = Math.round(performance.now() - customTrivia.shownAt);
                  setCustomTrivia((prev) =>
                    prev
                      ? {
                          ...prev,
                          guesses: [
                            ...prev.guesses,
                            {
                              username: session.user.username,
                              guess: guessDraft.trim(),
                              elapsedMs,
                            },
                          ],
                        }
                      : null,
                  );
                  setGuessDraft('');
                }}
              >
                <input
                  type="text"
                  className="chain-input"
                  value={guessDraft}
                  onChange={(e) => setGuessDraft(e.target.value)}
                  placeholder="Guess the movie…"
                  maxLength={60}
                />
                <button type="submit" className="game-room-primary-button">
                  <Send size={15} /> Guess
                </button>
              </form>
              {customTrivia.guesses.length > 0 && (
                <div className="trivia-leaderboard">
                  <strong>Guesses (acknowledge correct answer)</strong>
                  {customTrivia.guesses.map((g, idx) => (
                    <div className="trivia-leader-row" key={`${g.username}-${idx}`}>
                      <span>
                        {g.username}: <b>{g.guess}</b> ({(g.elapsedMs / 1000).toFixed(2)}s)
                      </span>
                      {g.accepted ? (
                        <span style={{ color: '#22c55e', fontWeight: 700 }}>Correct ✓</span>
                      ) : (
                        <button
                          type="button"
                          className="chain-chip"
                          onClick={() => {
                            setCustomTrivia((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    guesses: prev.guesses.map((item, i) =>
                                      i === idx ? { ...item, accepted: true } : item,
                                    ),
                                  }
                                : null,
                            );
                            onNotify(`${g.username} guessed correctly in ${(g.elapsedMs / 1000).toFixed(2)}s!`);
                          }}
                        >
                          Mark Correct
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="party-game-footer-actions">
                <button
                  type="button"
                  className="game-room-secondary-button"
                  onClick={() => setCustomTrivia(null)}
                >
                  <RefreshCw size={15} /> Next Movie
                </button>
              </div>
            </>
          )}
          {trivia && trivia.leaderboard.length > 0 && (
            <div className="trivia-leaderboard">
              <strong>Top scorers</strong>
              {trivia.leaderboard.map((entry, idx) => (
                <div className="trivia-leader-row" key={entry.username}>
                  <span>
                    #{idx + 1} {entry.username}
                  </span>
                  <span>{entry.score} pts</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {(gameId === 'rps' || gameId === 'connect-four' || gameId === 'word-chain') && (
        <div className="party-game-footer-actions" style={{ justifyContent: 'center', marginTop: '8px' }}>
          <button
            type="button"
            className="game-room-secondary-button"
            onClick={() => {
              if (gameId === 'rps') socket?.emit('party:rps:leave', { matchId: rpsState?.id });
              if (gameId === 'connect-four') socket?.emit('party:c4:leave', { matchId: c4State?.id });
              if (gameId === 'word-chain') socket?.emit('party:clash:leave', { matchId: clash?.id });
              if (sessionId) {
                void apiRequest(`/api/games/sessions/${sessionId}/resign`, {
                  method: 'POST',
                  token: session.token,
                }).catch(() => {});
              }
              onNotify('You resigned from the match.');
              onBack();
            }}
          >
            Resign
          </button>
        </div>
      )}
    </section>
  );
}
