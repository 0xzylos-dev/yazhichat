import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { dataStore } from '../store/dataStore.js';

export type RpsChoice = 'rock' | 'paper' | 'scissors';
export type ConnectFourCell = 0 | 1 | 2;

const MAX_DUEL_MATCHES = 50;
const PARTY_ROOM = 'party-games';

interface PlayerRef {
  id: string;
  username: string;
}

interface WyrPrompt {
  id: string;
  a: string;
  b: string;
}

const WYR_DECK: ReadonlyArray<WyrPrompt> = [
  { id: 'w1', a: 'Always be 10 min early', b: 'Always be 10 min late' },
  { id: 'w2', a: 'Unlimited coffee forever', b: 'Unlimited snacks forever' },
  { id: 'w3', a: 'Speak every language', b: 'Play every instrument' },
  { id: 'w4', a: 'Live by the ocean', b: 'Live in the mountains' },
  { id: 'w5', a: 'Travel to the past', b: 'Travel to the future' },
  { id: 'w6', a: 'Read minds for a day', b: 'Be invisible for a day' },
  { id: 'w7', a: 'No music for a month', b: 'No movies for a month' },
  { id: 'w8', a: 'Text only forever', b: 'Voice notes only forever' },
  { id: 'w9', a: 'Night owl life', b: 'Early bird life' },
  { id: 'w10', a: 'Instant teleportation', b: 'Ability to fly' },
  { id: 'w11', a: 'Cold rainy evenings', b: 'Warm sunny mornings' },
  { id: 'w12', a: 'Master chef skills', b: 'World-class gaming skills' },
];

interface TriviaPrompt {
  id: string;
  clues: string;
  hint: string;
  options: readonly [string, string, string, string];
  answerIndex: number;
}

const TRIVIA_DECK: ReadonlyArray<TriviaPrompt> = [
  {
    id: 't1',
    clues: '🦁👑',
    hint: 'Animated Movie',
    options: ['Jungle Book', 'The Lion King', 'Madagascar', 'Tarzan'],
    answerIndex: 1,
  },
  {
    id: 't2',
    clues: '⚡👓🧙',
    hint: 'Movie Series',
    options: ['Lord of the Rings', 'Narnia', 'Harry Potter', 'Percy Jackson'],
    answerIndex: 2,
  },
  {
    id: 't3',
    clues: '🚢🧊💔',
    hint: 'Classic Film',
    options: ['Titanic', 'Poseidon', 'Inception', 'Pearl Harbor'],
    answerIndex: 0,
  },
  {
    id: 't4',
    clues: '🕷️🧑🏙️',
    hint: 'Superhero',
    options: ['Batman', 'Iron Man', 'Spider-Man', 'Ant-Man'],
    answerIndex: 2,
  },
  {
    id: 't5',
    clues: '🦖🏞️🚙',
    hint: 'Sci-Fi Movie',
    options: ['King Kong', 'Jurassic Park', 'Godzilla', 'Avatar'],
    answerIndex: 1,
  },
  {
    id: 't6',
    clues: '🤡🎈🌧️',
    hint: 'Thriller',
    options: ['Joker', 'It', 'The Mask', 'Scream'],
    answerIndex: 1,
  },
  {
    id: 't7',
    clues: '🤖🌱🚀',
    hint: 'Pixar Movie',
    options: ['Up', 'Big Hero 6', 'WALL-E', 'Inside Out'],
    answerIndex: 2,
  },
  {
    id: 't8',
    clues: '🎸💀🌺',
    hint: 'Pixar Movie',
    options: ['Coco', 'Encanto', 'Soul', 'Moana'],
    answerIndex: 0,
  },
  {
    id: 't9',
    clues: '🦈🏖️🎶',
    hint: 'Thriller Film',
    options: ['The Meg', 'Jaws', 'Deep Blue Sea', 'Find Nemo'],
    answerIndex: 1,
  },
  {
    id: 't10',
    clues: '❄️👸⛄',
    hint: 'Animated Movie',
    options: ['Tangled', 'Brave', 'Frozen', 'Mulan'],
    answerIndex: 2,
  },
];

interface RpsMatch {
  id: string;
  players: [PlayerRef, PlayerRef];
  scores: [number, number];
  round: number;
  choices: Partial<Record<string, RpsChoice>>;
  lastResult: {
    round: number;
    p1Choice: RpsChoice;
    p2Choice: RpsChoice;
    winnerId: string | null;
  } | null;
  winnerId: string | null;
  updatedAt: number;
}

interface C4Match {
  id: string;
  players: [PlayerRef, PlayerRef];
  board: ConnectFourCell[]; // 6 rows * 7 cols = 42
  turnId: string;
  winnerId: string | null;
  draw: boolean;
  updatedAt: number;
}

interface PartySocket extends Socket {
  data: {
    session?: { sub: string; isGuest?: boolean };
  };
}

class PartyGamesState {
  // Would You Rather
  private wyrIndex = 0;
  private wyrVotes = new Map<string, 'a' | 'b'>();

  // Word Chain
  private chainWord = 'chat';
  private chainLastPlayerId: string | null = null;
  private chainLastUsername: string | null = null;
  private chainUsed = new Set<string>(['chat']);
  private chainStreak = 0;

  // Emoji Trivia
  private triviaIndex = 0;
  private triviaAnsweredBy = new Set<string>();
  private triviaScores = new Map<string, { username: string; score: number }>();

  // 1v1 queues & matches
  private rpsQueue: PlayerRef | null = null;
  private rpsMatches = new Map<string, RpsMatch>();
  private c4Queue: PlayerRef | null = null;
  private c4Matches = new Map<string, C4Match>();

  private getPlayer(userId: string): PlayerRef {
    const user = dataStore.getUserById(userId);
    return { id: userId, username: user?.username ?? 'Player' };
  }

  getWyrSnapshot() {
    const prompt = WYR_DECK[this.wyrIndex % WYR_DECK.length]!;
    let countA = 0;
    let countB = 0;
    for (const v of this.wyrVotes.values()) {
      if (v === 'a') countA += 1;
      else countB += 1;
    }
    return {
      id: prompt.id,
      a: prompt.a,
      b: prompt.b,
      countA,
      countB,
      total: countA + countB,
    };
  }

  voteWyr(userId: string, option: 'a' | 'b') {
    if (this.wyrVotes.size > 200 && !this.wyrVotes.has(userId)) {
      this.wyrVotes.clear();
    }
    this.wyrVotes.set(userId, option);
    return this.getWyrSnapshot();
  }

  nextWyr() {
    this.wyrIndex = (this.wyrIndex + 1) % WYR_DECK.length;
    this.wyrVotes.clear();
    return this.getWyrSnapshot();
  }

  getChainSnapshot() {
    return {
      word: this.chainWord,
      requiredLetter: this.chainWord.slice(-1).toUpperCase(),
      lastPlayerId: this.chainLastPlayerId,
      lastUsername: this.chainLastUsername,
      streak: this.chainStreak,
      recent: Array.from(this.chainUsed).slice(-8),
    };
  }

  submitChainWord(userId: string, rawWord: string) {
    const word = rawWord.trim().toLowerCase().replace(/[^a-z]/g, '');
    if (word.length < 2 || word.length > 24) {
      return { ok: false as const, error: 'Use a word with 2–24 letters.' };
    }
    const required = this.chainWord.slice(-1);
    if (word[0] !== required) {
      return {
        ok: false as const,
        error: `Word must start with "${required.toUpperCase()}".`,
      };
    }
    if (this.chainUsed.has(word)) {
      return { ok: false as const, error: 'That word was already used!' };
    }
    if (this.chainUsed.size > 150) {
      this.chainUsed.clear();
    }
    const player = this.getPlayer(userId);
    this.chainWord = word;
    this.chainLastPlayerId = player.id;
    this.chainLastUsername = player.username;
    this.chainUsed.add(word);
    this.chainStreak += 1;
    return { ok: true as const, state: this.getChainSnapshot() };
  }

  resetChain() {
    this.chainWord = 'yazhi';
    this.chainLastPlayerId = null;
    this.chainLastUsername = null;
    this.chainUsed = new Set(['yazhi']);
    this.chainStreak = 0;
    return this.getChainSnapshot();
  }

  getTriviaSnapshot() {
    const prompt = TRIVIA_DECK[this.triviaIndex % TRIVIA_DECK.length]!;
    const leaderboard = Array.from(this.triviaScores.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
    return {
      id: prompt.id,
      clues: prompt.clues,
      hint: prompt.hint,
      options: prompt.options,
      answeredCount: this.triviaAnsweredBy.size,
      leaderboard,
    };
  }

  answerTrivia(userId: string, optionIndex: number) {
    const prompt = TRIVIA_DECK[this.triviaIndex % TRIVIA_DECK.length]!;
    if (this.triviaAnsweredBy.has(userId)) {
      return { ok: false as const, error: 'You already answered this one.' };
    }
    this.triviaAnsweredBy.add(userId);
    const correct = optionIndex === prompt.answerIndex;
    if (correct) {
      const player = this.getPlayer(userId);
      const existing = this.triviaScores.get(userId);
      this.triviaScores.set(userId, {
        username: player.username,
        score: (existing?.score ?? 0) + 1,
      });
      if (this.triviaScores.size > 100) {
        const top = Array.from(this.triviaScores.entries())
          .sort((a, b) => b[1].score - a[1].score)
          .slice(0, 50);
        this.triviaScores = new Map(top);
      }
    }
    return {
      ok: true as const,
      correct,
      correctIndex: prompt.answerIndex,
      state: this.getTriviaSnapshot(),
    };
  }

  nextTrivia() {
    this.triviaIndex = (this.triviaIndex + 1) % TRIVIA_DECK.length;
    this.triviaAnsweredBy.clear();
    return this.getTriviaSnapshot();
  }

  private pruneMatches() {
    const cutoff = Date.now() - 10 * 60_000;
    for (const [id, m] of this.rpsMatches) {
      if (m.updatedAt < cutoff) this.rpsMatches.delete(id);
    }
    for (const [id, m] of this.c4Matches) {
      if (m.updatedAt < cutoff) this.c4Matches.delete(id);
    }
  }

  joinRps(userId: string): { matched: RpsMatch } | { waiting: true } {
    this.pruneMatches();
    const player = this.getPlayer(userId);
    for (const match of this.rpsMatches.values()) {
      if (!match.winnerId && match.players.some((p) => p.id === userId)) {
        return { matched: match };
      }
    }
    if (this.rpsQueue && this.rpsQueue.id !== userId) {
      if (this.rpsMatches.size >= MAX_DUEL_MATCHES) {
        const oldest = this.rpsMatches.keys().next().value;
        if (oldest) this.rpsMatches.delete(oldest);
      }
      const match: RpsMatch = {
        id: `rps_${randomUUID().slice(0, 8)}`,
        players: [this.rpsQueue, player],
        scores: [0, 0],
        round: 1,
        choices: {},
        lastResult: null,
        winnerId: null,
        updatedAt: Date.now(),
      };
      this.rpsQueue = null;
      this.rpsMatches.set(match.id, match);
      return { matched: match };
    }
    this.rpsQueue = player;
    return { waiting: true };
  }

  leaveRps(userId: string, matchId?: string): RpsMatch | null {
    if (this.rpsQueue?.id === userId) this.rpsQueue = null;
    if (matchId) {
      const m = this.rpsMatches.get(matchId);
      if (m && m.players.some((p) => p.id === userId)) {
        this.rpsMatches.delete(matchId);
        return m;
      }
    }
    return null;
  }

  playRps(userId: string, matchId: string, choice: RpsChoice): RpsMatch | null {
    const match = this.rpsMatches.get(matchId);
    if (!match || match.winnerId) return null;
    if (!match.players.some((p) => p.id === userId)) return null;
    if (match.choices[userId]) return match;
    match.choices[userId] = choice;
    match.updatedAt = Date.now();
    const [p1, p2] = match.players;
    const c1 = match.choices[p1.id];
    const c2 = match.choices[p2.id];
    if (c1 && c2) {
      let winnerId: string | null = null;
      if (c1 !== c2) {
        const p1Wins =
          (c1 === 'rock' && c2 === 'scissors') ||
          (c1 === 'paper' && c2 === 'rock') ||
          (c1 === 'scissors' && c2 === 'paper');
        winnerId = p1Wins ? p1.id : p2.id;
        if (p1Wins) match.scores[0] += 1;
        else match.scores[1] += 1;
      }
      match.lastResult = { round: match.round, p1Choice: c1, p2Choice: c2, winnerId };
      match.choices = {};
      if (match.round >= 10 && match.scores[0] !== match.scores[1]) {
        match.winnerId = match.scores[0] > match.scores[1] ? p1.id : p2.id;
      } else {
        match.round += 1;
      }
    }
    return match;
  }

  joinC4(userId: string): { matched: C4Match } | { waiting: true } {
    this.pruneMatches();
    const player = this.getPlayer(userId);
    for (const match of this.c4Matches.values()) {
      if (
        !match.winnerId &&
        !match.draw &&
        match.players.some((p) => p.id === userId)
      ) {
        return { matched: match };
      }
    }
    if (this.c4Queue && this.c4Queue.id !== userId) {
      if (this.c4Matches.size >= MAX_DUEL_MATCHES) {
        const oldest = this.c4Matches.keys().next().value;
        if (oldest) this.c4Matches.delete(oldest);
      }
      const match: C4Match = {
        id: `c4_${randomUUID().slice(0, 8)}`,
        players: [this.c4Queue, player],
        board: Array<ConnectFourCell>(42).fill(0),
        turnId: this.c4Queue.id,
        winnerId: null,
        draw: false,
        updatedAt: Date.now(),
      };
      this.c4Queue = null;
      this.c4Matches.set(match.id, match);
      return { matched: match };
    }
    this.c4Queue = player;
    return { waiting: true };
  }

  leaveC4(userId: string, matchId?: string): C4Match | null {
    if (this.c4Queue?.id === userId) this.c4Queue = null;
    if (matchId) {
      const m = this.c4Matches.get(matchId);
      if (m && m.players.some((p) => p.id === userId)) {
        this.c4Matches.delete(matchId);
        return m;
      }
    }
    return null;
  }

  dropC4(userId: string, matchId: string, col: number): C4Match | null {
    const match = this.c4Matches.get(matchId);
    if (!match || match.winnerId || match.draw) return null;
    if (match.turnId !== userId || col < 0 || col > 6) return null;
    const playerIdx = match.players.findIndex((p) => p.id === userId);
    if (playerIdx < 0) return null;
    const token: ConnectFourCell = playerIdx === 0 ? 1 : 2;
    let placedRow = -1;
    for (let row = 5; row >= 0; row -= 1) {
      if (match.board[row * 7 + col] === 0) {
        match.board[row * 7 + col] = token;
        placedRow = row;
        break;
      }
    }
    if (placedRow === -1) return null;
    match.updatedAt = Date.now();
    if (checkC4Win(match.board, placedRow, col, token)) {
      match.winnerId = userId;
    } else if (match.board.every((c) => c !== 0)) {
      match.draw = true;
    } else {
      match.turnId = match.players[playerIdx === 0 ? 1 : 0].id;
    }
    return match;
  }

  cleanupUser(userId: string) {
    if (this.rpsQueue?.id === userId) this.rpsQueue = null;
    if (this.c4Queue?.id === userId) this.c4Queue = null;
  }
}

function checkC4Win(
  board: ConnectFourCell[],
  row: number,
  col: number,
  token: ConnectFourCell,
): boolean {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ] as const;
  for (const [dr, dc] of dirs) {
    let count = 1;
    for (const sign of [1, -1] as const) {
      for (let step = 1; step < 4; step += 1) {
        const r = row + dr * step * sign;
        const c = col + dc * step * sign;
        if (r < 0 || r >= 6 || c < 0 || c >= 7) break;
        if (board[r * 7 + c] === token) count += 1;
        else break;
      }
    }
    if (count >= 4) return true;
  }
  return false;
}

const partyState = new PartyGamesState();

export function sanitizeRpsForViewer(match: RpsMatch, viewerId: string) {
  return {
    id: match.id,
    players: match.players,
    scores: match.scores,
    round: match.round,
    myChoice: match.choices[viewerId] ?? null,
    opponentReady: match.players.some(
      (p) => p.id !== viewerId && Boolean(match.choices[p.id]),
    ),
    lastResult: match.lastResult,
    winnerId: match.winnerId,
  };
}

export function attachPartyGamesSocket(io: Server, socket: PartySocket): void {
  const getUserId = () => socket.data.session?.sub ?? null;

  socket.on('party:join', () => {
    void socket.join(PARTY_ROOM);
    socket.emit('party:wyr:state', partyState.getWyrSnapshot());
    socket.emit('party:chain:state', partyState.getChainSnapshot());
    socket.emit('party:trivia:state', partyState.getTriviaSnapshot());
  });

  socket.on('party:leave', () => {
    void socket.leave(PARTY_ROOM);
  });

  // Would You Rather
  socket.on('party:wyr:vote', (raw: { option?: string }) => {
    const userId = getUserId();
    if (!userId || (raw?.option !== 'a' && raw?.option !== 'b')) return;
    io.to(PARTY_ROOM).emit(
      'party:wyr:state',
      partyState.voteWyr(userId, raw.option),
    );
  });

  socket.on('party:wyr:next', () => {
    if (!getUserId()) return;
    io.to(PARTY_ROOM).emit('party:wyr:state', partyState.nextWyr());
  });

  // Word Chain
  socket.on(
    'party:chain:submit',
    (
      raw: { word?: string },
      ack?: (res: { ok: boolean; error?: string }) => void,
    ) => {
      const userId = getUserId();
      if (!userId || typeof raw?.word !== 'string') return;
      const result = partyState.submitChainWord(userId, raw.word);
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      io.to(PARTY_ROOM).emit('party:chain:state', result.state);
      ack?.({ ok: true });
    },
  );

  socket.on('party:chain:reset', () => {
    if (!getUserId()) return;
    io.to(PARTY_ROOM).emit('party:chain:state', partyState.resetChain());
  });

  // Emoji Trivia
  socket.on(
    'party:trivia:answer',
    (
      raw: { optionIndex?: number },
      ack?: (res: {
        ok: boolean;
        correct?: boolean;
        correctIndex?: number;
        error?: string;
      }) => void,
    ) => {
      const userId = getUserId();
      if (!userId || typeof raw?.optionIndex !== 'number') return;
      const result = partyState.answerTrivia(userId, raw.optionIndex);
      if (!result.ok) {
        ack?.({ ok: false, error: result.error });
        return;
      }
      io.to(PARTY_ROOM).emit('party:trivia:state', result.state);
      ack?.({
        ok: true,
        correct: result.correct,
        correctIndex: result.correctIndex,
      });
    },
  );

  socket.on('party:trivia:next', () => {
    if (!getUserId()) return;
    io.to(PARTY_ROOM).emit('party:trivia:state', partyState.nextTrivia());
  });

  // Rock Paper Scissors (1v1)
  socket.on('party:rps:join', () => {
    const userId = getUserId();
    if (!userId) return;
    const res = partyState.joinRps(userId);
    if ('waiting' in res) {
      socket.emit('party:rps:waiting');
      return;
    }
    for (const p of res.matched.players) {
      io.to(`user:${p.id}`).emit(
        'party:rps:state',
        sanitizeRpsForViewer(res.matched, p.id),
      );
    }
  });

  socket.on('party:rps:move', (raw: { matchId?: string; choice?: string }) => {
    const userId = getUserId();
    if (
      !userId ||
      typeof raw?.matchId !== 'string' ||
      (raw.choice !== 'rock' &&
        raw.choice !== 'paper' &&
        raw.choice !== 'scissors')
    ) {
      return;
    }
    const updated = partyState.playRps(userId, raw.matchId, raw.choice);
    if (!updated) return;
    for (const p of updated.players) {
      io.to(`user:${p.id}`).emit(
        'party:rps:state',
        sanitizeRpsForViewer(updated, p.id),
      );
    }
  });

  socket.on('party:rps:leave', (raw?: { matchId?: string }) => {
    const userId = getUserId();
    if (!userId) return;
    const left = partyState.leaveRps(userId, raw?.matchId);
    if (left) {
      for (const p of left.players) {
        if (p.id !== userId) io.to(`user:${p.id}`).emit('party:rps:closed');
      }
    }
  });

  // Connect 4 (1v1)
  socket.on('party:c4:join', () => {
    const userId = getUserId();
    if (!userId) return;
    const res = partyState.joinC4(userId);
    if ('waiting' in res) {
      socket.emit('party:c4:waiting');
      return;
    }
    for (const p of res.matched.players) {
      io.to(`user:${p.id}`).emit('party:c4:state', res.matched);
    }
  });

  socket.on('party:c4:drop', (raw: { matchId?: string; col?: number }) => {
    const userId = getUserId();
    if (
      !userId ||
      typeof raw?.matchId !== 'string' ||
      typeof raw.col !== 'number'
    ) {
      return;
    }
    const updated = partyState.dropC4(userId, raw.matchId, raw.col);
    if (!updated) return;
    for (const p of updated.players) {
      io.to(`user:${p.id}`).emit('party:c4:state', updated);
    }
  });

  socket.on('party:c4:leave', (raw?: { matchId?: string }) => {
    const userId = getUserId();
    if (!userId) return;
    const left = partyState.leaveC4(userId, raw?.matchId);
    if (left) {
      for (const p of left.players) {
        if (p.id !== userId) io.to(`user:${p.id}`).emit('party:c4:closed');
      }
    }
  });

  socket.on('disconnect', () => {
    const userId = getUserId();
    if (userId) partyState.cleanupUser(userId);
  });

  attachLetterClashSocket(io, socket);
}

/* --------------------------------------------------------------------------
 * Letter Clash (1v1 dictionary word duel with lag-fair per-device timing)
 * -------------------------------------------------------------------------- */
interface ClashSubmission {
  word: string;
  elapsedMs: number;
  valid: boolean;
}

interface ClashMatch {
  id: string;
  players: [PlayerRef, PlayerRef];
  scores: [number, number];
  round: number;
  phase: 'picking' | 'solving' | 'round_result' | 'completed';
  picks: Partial<Record<string, string>>;
  letters: [string, string] | null;
  submissions: Partial<Record<string, ClashSubmission>>;
  lastRoundWinnerId: string | null;
  lastRoundNote: string | null;
  winnerId: string | null;
  updatedAt: number;
}

const clashQueueRef: { current: PlayerRef | null } = { current: null };
const clashMatches = new Map<string, ClashMatch>();
const dictionaryCache = new Map<string, boolean>();

async function isRealEnglishWord(word: string): Promise<boolean> {
  const clean = word.trim().toLowerCase();
  if (!/^[a-z]{2,24}$/.test(clean)) return false;
  const cached = dictionaryCache.get(clean);
  if (cached !== undefined) return cached;
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`,
      { signal: AbortSignal.timeout(3_000) },
    );
    const valid = res.ok;
    if (dictionaryCache.size > 500) dictionaryCache.clear();
    dictionaryCache.set(clean, valid);
    return valid;
  } catch {
    // Graceful fallback if external dictionary API is unreachable/slow
    const looksValid = clean.length >= 3 && /[aeiouy]/.test(clean);
    return looksValid;
  }
}

function sanitizeClashForViewer(match: ClashMatch, viewerId: string) {
  return {
    id: match.id,
    players: match.players,
    scores: match.scores,
    round: match.round,
    phase: match.phase,
    myPick: match.picks[viewerId] ?? null,
    opponentPicked: match.players.some(
      (p) => p.id !== viewerId && Boolean(match.picks[p.id]),
    ),
    letters: match.letters,
    mySubmission: match.submissions[viewerId] ?? null,
    opponentSubmitted: match.players.some(
      (p) => p.id !== viewerId && Boolean(match.submissions[p.id]),
    ),
    lastRoundWinnerId: match.lastRoundWinnerId,
    lastRoundNote: match.lastRoundNote,
    winnerId: match.winnerId,
  };
}

function emitClashState(io: Server, match: ClashMatch) {
  for (const p of match.players) {
    io.to(`user:${p.id}`).emit(
      'party:clash:state',
      sanitizeClashForViewer(match, p.id),
    );
  }
}

export function attachLetterClashSocket(io: Server, socket: PartySocket): void {
  const getUserId = () => socket.data.session?.sub ?? null;

  socket.on('party:clash:join', () => {
    const userId = getUserId();
    if (!userId) return;
    const user = dataStore.getUserById(userId);
    const player: PlayerRef = { id: userId, username: user?.username ?? 'Player' };

    for (const m of clashMatches.values()) {
      if (!m.winnerId && m.players.some((p) => p.id === userId)) {
        emitClashState(io, m);
        return;
      }
    }

    if (clashQueueRef.current && clashQueueRef.current.id !== userId) {
      if (clashMatches.size >= MAX_DUEL_MATCHES) {
        const oldest = clashMatches.keys().next().value;
        if (oldest) clashMatches.delete(oldest);
      }
      const match: ClashMatch = {
        id: `clash_${randomUUID().slice(0, 8)}`,
        players: [clashQueueRef.current, player],
        scores: [0, 0],
        round: 1,
        phase: 'picking',
        picks: {},
        letters: null,
        submissions: {},
        lastRoundWinnerId: null,
        lastRoundNote: null,
        winnerId: null,
        updatedAt: Date.now(),
      };
      clashQueueRef.current = null;
      clashMatches.set(match.id, match);
      emitClashState(io, match);
      return;
    }

    clashQueueRef.current = player;
    socket.emit('party:clash:waiting');
  });

  socket.on(
    'party:clash:pick',
    (raw: { matchId?: string; letter?: string }) => {
      const userId = getUserId();
      if (!userId || typeof raw?.matchId !== 'string') return;
      const match = clashMatches.get(raw.matchId);
      if (!match || match.phase !== 'picking') return;
      const letter = (raw.letter ?? '').trim().toUpperCase();
      if (!/^[A-Z]$/.test(letter)) return;
      if (!match.players.some((p) => p.id === userId)) return;
      match.picks[userId] = letter;
      match.updatedAt = Date.now();
      const [p1, p2] = match.players;
      if (match.picks[p1.id] && match.picks[p2.id]) {
        match.letters = [match.picks[p1.id]!, match.picks[p2.id]!];
        match.phase = 'solving';
        match.submissions = {};
      }
      emitClashState(io, match);
    },
  );

  socket.on(
    'party:clash:submit',
    async (
      raw: { matchId?: string; word?: string; elapsedMs?: number },
      ack?: (res: { ok: boolean; error?: string; valid?: boolean }) => void,
    ) => {
      const userId = getUserId();
      if (!userId || typeof raw?.matchId !== 'string') return;
      const match = clashMatches.get(raw.matchId);
      if (!match || match.phase !== 'solving' || !match.letters) return;
      if (!match.players.some((p) => p.id === userId)) return;
      if (match.submissions[userId]) return;

      const word = (raw.word ?? '').trim().toLowerCase();
      const [l1, l2] = match.letters;
      // Clamp client-reported elapsedMs so it cannot be spoofed below 250ms or above 25s
      const elapsedMs = Math.max(
        250,
        Math.min(25_000, Math.round(Number(raw.elapsedMs) || 20_000)),
      );

      let valid = false;
      if (word.length > 0) {
        const hasBoth =
          word.includes(l1.toLowerCase()) && word.includes(l2.toLowerCase());
        valid = hasBoth ? await isRealEnglishWord(word) : false;
      }

      match.submissions[userId] = { word, elapsedMs, valid };
      match.updatedAt = Date.now();
      ack?.({ ok: true, valid });

      const [p1, p2] = match.players;
      const s1 = match.submissions[p1.id];
      const s2 = match.submissions[p2.id];
      if (s1 && s2) {
        let winnerId: string | null = null;
        let note = 'Both invalid — no point awarded.';
        if (s1.valid && !s2.valid) {
          winnerId = p1.id;
          match.scores[0] += 1;
          note = `${p1.username} won with "${s1.word}" (${(s1.elapsedMs / 1000).toFixed(2)}s)!`;
        } else if (s2.valid && !s1.valid) {
          winnerId = p2.id;
          match.scores[1] += 1;
          note = `${p2.username} won with "${s2.word}" (${(s2.elapsedMs / 1000).toFixed(2)}s)!`;
        } else if (s1.valid && s2.valid) {
          if (s1.elapsedMs <= s2.elapsedMs) {
            winnerId = p1.id;
            match.scores[0] += 1;
            note = `${p1.username} was faster: "${s1.word}" (${(s1.elapsedMs / 1000).toFixed(2)}s vs ${(s2.elapsedMs / 1000).toFixed(2)}s)!`;
          } else {
            winnerId = p2.id;
            match.scores[1] += 1;
            note = `${p2.username} was faster: "${s2.word}" (${(s2.elapsedMs / 1000).toFixed(2)}s vs ${(s1.elapsedMs / 1000).toFixed(2)}s)!`;
          }
        }
        match.lastRoundWinnerId = winnerId;
        match.lastRoundNote = note;
        if (match.round >= 10 && match.scores[0] !== match.scores[1]) {
          match.winnerId = match.scores[0] > match.scores[1] ? p1.id : p2.id;
          match.phase = 'completed';
        } else {
          match.phase = 'round_result';
        }
      }
      emitClashState(io, match);
    },
  );

  socket.on('party:clash:next', (raw: { matchId?: string }) => {
    const userId = getUserId();
    if (!userId || typeof raw?.matchId !== 'string') return;
    const match = clashMatches.get(raw.matchId);
    if (!match || match.phase !== 'round_result') return;
    if (!match.players.some((p) => p.id === userId)) return;
    match.round += 1;
    match.phase = 'picking';
    match.picks = {};
    match.letters = null;
    match.submissions = {};
    match.updatedAt = Date.now();
    emitClashState(io, match);
  });

  socket.on('party:clash:leave', (raw?: { matchId?: string }) => {
    const userId = getUserId();
    if (!userId) return;
    if (clashQueueRef.current?.id === userId) clashQueueRef.current = null;
    if (raw?.matchId) {
      const m = clashMatches.get(raw.matchId);
      if (m && m.players.some((p) => p.id === userId)) {
        clashMatches.delete(raw.matchId);
        for (const p of m.players) {
          if (p.id !== userId) io.to(`user:${p.id}`).emit('party:clash:closed');
        }
      }
    }
  });
}
