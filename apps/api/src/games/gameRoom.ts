import { randomUUID } from 'node:crypto';
import type { PublicUserSummary } from '../domain/types.js';
import { GameSessionModel, UserModel } from '../models/mongoose.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';

export const GAME_ENTRY_FEE = 10;
export const GAME_CHALLENGE_TTL_MS = 5 * 60_000;

export type GameType =
  | 'tic-tac-toe'
  | 'bingo'
  | 'rps'
  | 'connect-four'
  | 'letter-clash'
  | 'emoji-trivia';
export type BingoSize = 5 | 8;
export type GameMetric = 'wins' | 'points';
export type GameVisibility = 'direct' | 'open';
export type GameSessionStatus =
  | 'pending'
  | 'choosing_player'
  | 'setting_up'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'expired';
export type TicTacToeMark = 'X' | 'O' | null;

export interface GameSessionRecord {
  id: string;
  gameType: GameType;
  bingoSize?: BingoSize;
  initiatorId: string;
  targetId?: string;
  visibility: GameVisibility;
  status: GameSessionStatus;
  declinedBy: string[];
  acceptedBy?: string;
  participants: string[];
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  board: TicTacToeMark[];
  bingoBoards?: Record<string, number[]>;
  calledNumbers?: number[];
  readyPlayerIds?: string[];
  currentTurnId?: string;
  starterId?: string;
  startedAt?: string;
  winnerId?: string;
  result?: 'win' | 'draw';
  moveCount: number;
  version: number;
}

export interface GameChallengeView {
  id: string;
  gameType: GameType;
  bingoSize?: BingoSize;
  visibility: GameVisibility;
  status: GameSessionStatus;
  targetId?: string;
  expiresAt: string;
  createdAt: string;
  challenger: Pick<
    PublicUserSummary,
    'id' | 'username' | 'avatarUrl' | 'avatarCrop' | 'role'
  >;
}

export interface GameSessionView {
  id: string;
  gameType: GameType;
  bingoSize?: BingoSize;
  status: GameSessionStatus;
  board: TicTacToeMark[];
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
    Pick<
      PublicUserSummary,
      'id' | 'username' | 'avatarUrl' | 'avatarCrop' | 'role'
    >
  >;
  viewerMark: 'X' | 'O';
}

export interface GameLeaderboardEntry {
  rank: number;
  score: number;
  wins: number;
  points: number;
  user: PublicUserSummary;
}

interface GameStats {
  overallWins: number;
  overallPoints: number;
  overallGames: number;
  overallDraws: number;
  ticTacToeWins: number;
  ticTacToePoints: number;
  ticTacToeGames: number;
  ticTacToeDraws: number;
  bingoWins: number;
  bingoPoints: number;
  bingoGames: number;
  bingoDraws: number;
}

const EMPTY_STATS: GameStats = {
  overallWins: 0,
  overallPoints: 0,
  overallGames: 0,
  overallDraws: 0,
  ticTacToeWins: 0,
  ticTacToePoints: 0,
  ticTacToeGames: 0,
  ticTacToeDraws: 0,
  bingoWins: 0,
  bingoPoints: 0,
  bingoGames: 0,
  bingoDraws: 0,
};

const ACTIVE_STATUSES: GameSessionStatus[] = [
  'pending',
  'choosing_player',
  'setting_up',
  'active',
];
const LISTED_GAME_STATUSES: GameSessionStatus[] = [
  ...ACTIVE_STATUSES,
  'completed',
];

const WINNING_LINES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const BINGO_LETTERS: Record<BingoSize, string[]> = {
  5: ['B', 'I', 'N', 'G', 'O'],
  8: ['B', 'I', 'N', 'G', 'O', 'O', 'M', 'G'],
};

function getCompletedBingoLines(
  board: number[],
  calledNumbers: Set<number>,
  size: BingoSize,
): number {
  const lines: number[][] = [];
  for (let row = 0; row < size; row += 1) {
    lines.push(
      Array.from({ length: size }, (_, column) => row * size + column),
    );
  }
  for (let column = 0; column < size; column += 1) {
    lines.push(Array.from({ length: size }, (_, row) => row * size + column));
  }
  lines.push(Array.from({ length: size }, (_, index) => index * size + index));
  lines.push(
    Array.from(
      { length: size },
      (_, index) => index * size + (size - index - 1),
    ),
  );
  return lines.filter((line) =>
    line.every((cell) => {
      const number = board[cell];
      return number !== undefined && calledNumbers.has(number);
    }),
  ).length;
}

function isValidBingoBoard(board: number[], size: BingoSize): boolean {
  const total = size * size;
  return (
    board.length === total &&
    board.every(
      (number) => Number.isInteger(number) && number >= 1 && number <= total,
    ) &&
    new Set(board).size === total
  );
}

export class GameRoomError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

function isGameUserAllowed(userId: string): boolean {
  const user = dataStore.getUserById(userId);
  return Boolean(user && user.role !== 'GUEST' && user.status !== 'banned');
}

function compactProfile(userId: string) {
  const user = dataStore.getUserById(userId);
  if (!user || user.status === 'banned' || user.role === 'GUEST') return null;
  const summary = toPublicUser(user);
  return {
    id: summary.id,
    username: summary.username,
    avatarUrl: summary.avatarUrl,
    avatarCrop: summary.avatarCrop,
    role: summary.role,
  };
}

function assertCanChallenge(initiatorId: string, targetId?: string): void {
  if (!isGameUserAllowed(initiatorId)) {
    throw new GameRoomError('A registered account is required to play', 403);
  }
  if (!targetId) return;
  if (targetId === initiatorId) {
    throw new GameRoomError('You cannot challenge yourself', 400);
  }
  if (!isGameUserAllowed(targetId)) {
    throw new GameRoomError('That player is not available for games', 404);
  }
  if (dataStore.areUsersIgnoring(initiatorId, targetId)) {
    throw new GameRoomError('That player is not available for games', 404);
  }
}

function toChallengeView(record: GameSessionRecord): GameChallengeView {
  const challenger = compactProfile(record.initiatorId);
  if (!challenger) {
    throw new GameRoomError('The challenger is no longer available', 404);
  }
  return {
    id: record.id,
    gameType: record.gameType,
    ...(record.bingoSize ? { bingoSize: record.bingoSize } : {}),
    visibility: record.visibility,
    status: record.status,
    ...(record.targetId ? { targetId: record.targetId } : {}),
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    challenger,
  };
}

function toRecord(
  value: Record<string, unknown> & { _id: unknown },
): GameSessionRecord {
  const gameType: GameType =
    value.gameType === 'bingo' ||
    value.gameType === 'rps' ||
    value.gameType === 'connect-four' ||
    value.gameType === 'letter-clash'
      ? value.gameType
      : 'tic-tac-toe';
  const rawBingoBoards = value.bingoBoards;
  const bingoBoards =
    rawBingoBoards &&
    typeof rawBingoBoards === 'object' &&
    !Array.isArray(rawBingoBoards)
      ? (rawBingoBoards as Record<string, number[]>)
      : {};
  return {
    ...(value as unknown as GameSessionRecord),
    id: String(value._id),
    gameType,
    ...(gameType === 'bingo'
      ? {
          bingoSize: value.bingoSize === 8 ? 8 : 5,
          bingoBoards,
          calledNumbers: Array.isArray(value.calledNumbers)
            ? (value.calledNumbers as number[])
            : [],
          readyPlayerIds: Array.isArray(value.readyPlayerIds)
            ? (value.readyPlayerIds as string[])
            : [],
        }
      : {}),
    board: Array.isArray(value.board)
      ? (value.board as TicTacToeMark[])
      : Array<TicTacToeMark>(9).fill(null),
    declinedBy: Array.isArray(value.declinedBy)
      ? (value.declinedBy as string[])
      : [],
    participants: Array.isArray(value.participants)
      ? (value.participants as string[])
      : [],
  };
}

function getWinner(board: TicTacToeMark[]): TicTacToeMark {
  for (const [first, second, third] of WINNING_LINES) {
    const mark = board[first];
    if (mark && mark === board[second] && mark === board[third]) return mark;
  }
  return null;
}

function leaderboardFields(
  gameType: 'overall' | GameType,
  metric: GameMetric,
): {
  scoreField: keyof GameStats;
  winsField: keyof GameStats;
  pointsField: keyof GameStats;
} {
  const prefix =
    gameType === 'overall'
      ? 'overall'
      : gameType === 'tic-tac-toe'
        ? 'ticTacToe'
        : 'bingo';
  return {
    scoreField:
      `${prefix}${metric === 'wins' ? 'Wins' : 'Points'}` as keyof GameStats,
    winsField: `${prefix}Wins` as keyof GameStats,
    pointsField: `${prefix}Points` as keyof GameStats,
  };
}

export class GameRoomService {
  private readonly sessions = new Map<string, GameSessionRecord>();
  private readonly stats = new Map<string, GameStats>();
  private memoryQueue: Promise<void> = Promise.resolve();

  private async withMemoryLock<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.memoryQueue;
    let release!: () => void;
    this.memoryQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }

  private isMongo(): boolean {
    return dataStore.getStorageMode() === 'mongodb';
  }

  private async syncGoldBalance(
    userId: string,
    balance: number,
    earnedTotal: number,
  ): Promise<void> {
    try {
      await dataStore.applyGameGoldBalance(userId, balance, earnedTotal);
    } catch (error) {
      console.error(
        `Game Gold balance cache update failed for ${userId}:`,
        error,
      );
    }
  }

  private async assertNoActiveGame(
    userIds: string[],
    allowedGameId?: string,
  ): Promise<void> {
    if (this.isMongo()) {
      const users = await UserModel.find({ _id: { $in: userIds } })
        .select('+activeGameId')
        .lean();
      if (
        users.some(
          (user) => user.activeGameId && user.activeGameId !== allowedGameId,
        )
      ) {
        throw new GameRoomError('A player is already in a game', 409);
      }
      const query = GameSessionModel.findOne({
        participants: { $in: userIds },
        status: { $in: ['setting_up', 'active'] },
      });
      if (await query.lean()) {
        throw new GameRoomError('A player is already in a game', 409);
      }
      return;
    }

    for (const game of this.sessions.values()) {
      if (
        (game.status === 'setting_up' || game.status === 'active') &&
        game.participants.some((id) => userIds.includes(id))
      ) {
        throw new GameRoomError('A player is already in a game', 409);
      }
    }
  }

  async createChallenge(
    initiatorId: string,
    visibility: GameVisibility,
    targetId?: string,
    gameType: GameType = 'tic-tac-toe',
    bingoSize?: BingoSize,
  ): Promise<{ challenge: GameChallengeView; gold: number }> {
    if (
      (gameType === 'bingo' && bingoSize !== 5 && bingoSize !== 8) ||
      (gameType !== 'bingo' && bingoSize !== undefined)
    ) {
      throw new GameRoomError('Choose a valid game and board size', 400);
    }
    if (visibility === 'direct' && !targetId) {
      throw new GameRoomError('Choose a player to challenge', 400);
    }
    if (visibility === 'open' && targetId) {
      throw new GameRoomError('Open challenges do not have a target', 400);
    }
    assertCanChallenge(initiatorId, targetId);

    const createdAt = new Date();
    const record: GameSessionRecord = {
      id: `game_${randomUUID()}`,
      gameType,
      ...(gameType === 'bingo' ? { bingoSize: bingoSize ?? 5 } : {}),
      initiatorId,
      ...(targetId ? { targetId } : {}),
      visibility,
      status: 'pending',
      declinedBy: [],
      participants: [initiatorId],
      expiresAt: new Date(
        createdAt.getTime() + GAME_CHALLENGE_TTL_MS,
      ).toISOString(),
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
      board: Array<TicTacToeMark>(9).fill(null),
      ...(gameType === 'bingo'
        ? { bingoBoards: {}, calledNumbers: [], readyPlayerIds: [] }
        : {}),
      moveCount: 0,
      version: 0,
    };

    const execute = async (): Promise<{
      gold: number;
      earnedTotal: number;
    }> => {
      const context = dataStore.getGameGoldContext(initiatorId);
      if (!context) throw new GameRoomError('Account not found', 404);
      if (context.balance < GAME_ENTRY_FEE) {
        throw new GameRoomError('You need 10 Gold to create a game', 409);
      }
      await this.assertNoActiveGame([initiatorId]);

      if (this.isMongo()) {
        const currentChallenge = await GameSessionModel.findOne({
          initiatorId,
          status: { $in: ACTIVE_STATUSES },
        }).lean();
        if (currentChallenge) {
          throw new GameRoomError(
            'Finish or cancel your current game challenge first',
            409,
          );
        }
        const debit = await UserModel.findOneAndUpdate(
          {
            _id: initiatorId,
            gold: { $gte: GAME_ENTRY_FEE },
            activeGameId: { $in: [null, record.id] },
          },
          {
            $inc: { gold: -GAME_ENTRY_FEE },
            $set: {
              activeGameId: record.id,
              gameFeeReservedId: record.id,
              goldEarnedTotal: context.earnedTotal,
            },
          },
          { new: true },
        ).lean();
        if (!debit) {
          const currentUser = await UserModel.findById(initiatorId)
            .select('+activeGameId')
            .lean();
          if (currentUser?.activeGameId) {
            throw new GameRoomError(
              'Finish or cancel your current game challenge first',
              409,
            );
          }
          throw new GameRoomError('You need 10 Gold to create a game', 409);
        }
        try {
          await GameSessionModel.create({ ...record, _id: record.id });
        } catch (error) {
          const rollback = await UserModel.findOneAndUpdate(
            {
              _id: initiatorId,
              activeGameId: record.id,
              gameFeeReservedId: record.id,
            },
            {
              $inc: { gold: GAME_ENTRY_FEE },
              $unset: { activeGameId: 1, gameFeeReservedId: 1 },
            },
            { new: true },
          ).lean();
          if (rollback) {
            await this.syncGoldBalance(
              initiatorId,
              rollback.gold,
              context.earnedTotal,
            );
          }
          throw error;
        }
        return { gold: debit.gold, earnedTotal: context.earnedTotal };
      }

      if (
        Array.from(this.sessions.values()).some(
          (game) =>
            game.initiatorId === initiatorId &&
            ACTIVE_STATUSES.includes(game.status),
        )
      ) {
        throw new GameRoomError(
          'Finish or cancel your current game challenge first',
          409,
        );
      }
      this.sessions.set(record.id, record);
      const gold = context.balance - GAME_ENTRY_FEE;
      await this.syncGoldBalance(initiatorId, gold, context.earnedTotal);
      return { gold, earnedTotal: context.earnedTotal };
    };

    const result = await this.withMemoryLock(execute);
    if (this.isMongo()) {
      await this.syncGoldBalance(initiatorId, result.gold, result.earnedTotal);
    }
    return { challenge: toChallengeView(record), gold: result.gold };
  }

  async listInbox(userId: string): Promise<GameChallengeView[]> {
    const now = new Date().toISOString();
    let records: GameSessionRecord[];
    if (this.isMongo()) {
      const docs = await GameSessionModel.find({
        status: 'pending',
        expiresAt: { $gt: now },
        initiatorId: { $ne: userId },
        declinedBy: { $ne: userId },
        $or: [{ visibility: 'open' }, { targetId: userId }],
      })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
      records = docs.map((doc) =>
        toRecord(doc as unknown as Record<string, unknown> & { _id: unknown }),
      );
    } else {
      records = Array.from(this.sessions.values())
        .filter(
          (game) =>
            game.status === 'pending' &&
            game.expiresAt > now &&
            game.initiatorId !== userId &&
            !game.declinedBy.includes(userId) &&
            (game.visibility === 'open' || game.targetId === userId),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 20);
    }
    return records
      .map((record) => {
        try {
          return toChallengeView(record);
        } catch {
          return null;
        }
      })
      .filter((record): record is GameChallengeView => record !== null);
  }

  async listMine(userId: string): Promise<GameSessionRecord[]> {
    if (this.isMongo()) {
      const docs = await GameSessionModel.find({
        status: { $in: LISTED_GAME_STATUSES },
        $or: [{ initiatorId: userId }, { participants: userId }],
      })
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean();
      return docs.map((doc) =>
        toRecord(doc as unknown as Record<string, unknown> & { _id: unknown }),
      );
    }
    return Array.from(this.sessions.values())
      .filter(
        (game) =>
          LISTED_GAME_STATUSES.includes(game.status) &&
          (game.initiatorId === userId || game.participants.includes(userId)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 20);
  }

  async acceptChallenge(
    gameId: string,
    userId: string,
  ): Promise<GameSessionRecord> {
    if (!isGameUserAllowed(userId)) {
      throw new GameRoomError('A registered account is required to play', 403);
    }
    const now = new Date().toISOString();

    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          status: 'pending',
          expiresAt: { $gt: now },
          initiatorId: { $ne: userId },
          declinedBy: { $ne: userId },
          $or: [{ visibility: 'open' }, { targetId: userId }],
        }).lean();
        if (!doc) {
          throw new GameRoomError(
            'This game challenge is no longer available',
            409,
          );
        }
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        assertCanChallenge(current.initiatorId, userId);
        await this.assertNoActiveGame([current.initiatorId, userId], gameId);
        const targetLock = await UserModel.updateOne(
          {
            _id: userId,
            activeGameId: null,
          },
          { $set: { activeGameId: gameId } },
        );
        if (targetLock.matchedCount !== 1) {
          throw new GameRoomError('A player is already in a game', 409);
        }
        const isBingo = current.gameType === 'bingo';
        const result = await GameSessionModel.findOneAndUpdate(
          {
            _id: gameId,
            status: 'pending',
            version: current.version,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              status: isBingo ? 'setting_up' : 'active',
              acceptedBy: userId,
              participants: [current.initiatorId, userId],
              board: Array<TicTacToeMark>(9).fill(null),
              ...(isBingo
                ? {
                    bingoBoards: {
                      [current.initiatorId]: [],
                      [userId]: [],
                    },
                    calledNumbers: [],
                    readyPlayerIds: [],
                    currentTurnId: null,
                  }
                : {
                    currentTurnId: current.initiatorId,
                    starterId: current.initiatorId,
                    startedAt: now,
                  }),
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { new: true },
        ).lean();
        if (!result) {
          await UserModel.updateOne(
            { _id: userId, activeGameId: gameId },
            { $unset: { activeGameId: 1 } },
          );
          throw new GameRoomError(
            'Another player accepted this challenge first',
            409,
          );
        }
        return toRecord(
          result as unknown as Record<string, unknown> & { _id: unknown },
        );
      });
    }

    const execute = async (): Promise<GameSessionRecord> => {
      await this.assertNoActiveGame([userId]);
      const current = this.sessions.get(gameId);
      if (
        !current ||
        current.status !== 'pending' ||
        current.expiresAt <= now ||
        current.initiatorId === userId ||
        current.declinedBy.includes(userId) ||
        (current.visibility === 'direct' && current.targetId !== userId)
      ) {
        throw new GameRoomError(
          'This game challenge is no longer available',
          409,
        );
      }
      assertCanChallenge(current.initiatorId, userId);
      await this.assertNoActiveGame([current.initiatorId, userId]);
      const isBingo = current.gameType === 'bingo';
      const updated: GameSessionRecord = {
        ...current,
        status: isBingo ? 'setting_up' : 'active',
        acceptedBy: userId,
        participants: [current.initiatorId, userId],
        board: Array<TicTacToeMark>(9).fill(null),
        ...(isBingo
          ? {
              bingoBoards: {
                [current.initiatorId]: [],
                [userId]: [],
              },
              calledNumbers: [],
              readyPlayerIds: [],
            }
          : {
              currentTurnId: current.initiatorId,
              starterId: current.initiatorId,
              startedAt: now,
            }),
        updatedAt: now,
        version: current.version + 1,
      };
      this.sessions.set(gameId, updated);
      return updated;
    };

    return this.withMemoryLock(execute);
  }

  async denyChallenge(
    gameId: string,
    userId: string,
  ): Promise<{ challenge: GameSessionRecord; direct: boolean }> {
    const now = new Date().toISOString();
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          status: 'pending',
          expiresAt: { $gt: now },
          initiatorId: { $ne: userId },
          declinedBy: { $ne: userId },
          $or: [{ visibility: 'open' }, { targetId: userId }],
        }).lean();
        if (!doc) {
          throw new GameRoomError(
            'This game challenge is no longer available',
            409,
          );
        }
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        const direct = current.visibility === 'direct';
        const updatedStatus: GameSessionStatus = direct
          ? 'choosing_player'
          : 'pending';
        const updated = await GameSessionModel.findOneAndUpdate(
          {
            _id: gameId,
            status: 'pending',
            version: current.version,
            expiresAt: { $gt: now },
          },
          {
            $addToSet: { declinedBy: userId },
            $set: { status: updatedStatus, updatedAt: now },
            $inc: { version: 1 },
          },
          { new: true },
        ).lean();
        if (!updated) {
          throw new GameRoomError(
            'This game challenge has already changed',
            409,
          );
        }
        return {
          challenge: toRecord(
            updated as unknown as Record<string, unknown> & { _id: unknown },
          ),
          direct,
        };
      });
    }

    const execute = async () => {
      const current = this.sessions.get(gameId);
      if (
        !current ||
        current.status !== 'pending' ||
        current.expiresAt <= now ||
        current.initiatorId === userId ||
        current.declinedBy.includes(userId) ||
        (current.visibility === 'direct' && current.targetId !== userId)
      ) {
        throw new GameRoomError(
          'This game challenge is no longer available',
          409,
        );
      }
      const direct = current.visibility === 'direct';
      const updated: GameSessionRecord = {
        ...current,
        status: direct ? 'choosing_player' : 'pending',
        declinedBy: [...current.declinedBy, userId],
        updatedAt: now,
        version: current.version + 1,
      };
      this.sessions.set(gameId, updated);
      return { challenge: updated, direct };
    };
    return this.withMemoryLock(execute);
  }

  async retargetChallenge(
    gameId: string,
    userId: string,
    visibility: GameVisibility,
    targetId?: string,
  ): Promise<GameSessionRecord> {
    if (visibility === 'direct' && !targetId) {
      throw new GameRoomError('Choose a player to challenge', 400);
    }
    if (visibility === 'open' && targetId) {
      throw new GameRoomError('Open challenges do not have a target', 400);
    }
    assertCanChallenge(userId, targetId);
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const expiresAt = new Date(
      nowDate.getTime() + GAME_CHALLENGE_TTL_MS,
    ).toISOString();

    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          initiatorId: userId,
          status: 'choosing_player',
          expiresAt: { $gt: now },
        }).lean();
        if (!doc) {
          throw new GameRoomError(
            'This challenge is no longer waiting for another player',
            409,
          );
        }
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        if (targetId && current.declinedBy.includes(targetId)) {
          throw new GameRoomError(
            'Choose a player who has not declined this challenge',
            409,
          );
        }
        const updated = await GameSessionModel.findOneAndUpdate(
          {
            _id: gameId,
            initiatorId: userId,
            status: 'choosing_player',
            version: current.version,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              visibility,
              targetId: targetId ?? null,
              status: 'pending',
              expiresAt,
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { new: true },
        ).lean();
        if (!updated) {
          throw new GameRoomError('Challenge update failed', 409);
        }
        return toRecord(
          updated as unknown as Record<string, unknown> & { _id: unknown },
        );
      });
    }

    const execute = async () => {
      const current = this.sessions.get(gameId);
      if (
        !current ||
        current.initiatorId !== userId ||
        current.status !== 'choosing_player'
      ) {
        throw new GameRoomError(
          'This challenge is no longer waiting for another player',
          409,
        );
      }
      if (current.expiresAt <= now) {
        throw new GameRoomError('This challenge has expired', 409);
      }
      if (targetId && current.declinedBy.includes(targetId)) {
        throw new GameRoomError(
          'Choose a player who has not declined this challenge',
          409,
        );
      }
      const updated: GameSessionRecord = {
        ...current,
        visibility,
        ...(targetId ? { targetId } : {}),
        status: 'pending',
        expiresAt,
        updatedAt: now,
        version: current.version + 1,
      };
      if (visibility === 'open') delete updated.targetId;
      this.sessions.set(gameId, updated);
      return updated;
    };
    return this.withMemoryLock(execute);
  }

  private async refundChallenge(
    record: GameSessionRecord,
    terminalStatus: 'cancelled' | 'expired',
  ): Promise<GameSessionRecord> {
    const now = new Date().toISOString();
    if (this.isMongo()) {
      const updated = await GameSessionModel.findOneAndUpdate(
        {
          _id: record.id,
          initiatorId: record.initiatorId,
          status: { $in: ['pending', 'choosing_player'] },
        },
        {
          $set: { status: terminalStatus, updatedAt: now },
          $inc: { version: 1 },
        },
        { new: true },
      ).lean();
      if (!updated) {
        throw new GameRoomError('Challenge is no longer refundable', 409);
      }
      const context = dataStore.getGameGoldContext(record.initiatorId);
      const refund = await UserModel.findOneAndUpdate(
        {
          _id: record.initiatorId,
          activeGameId: record.id,
          gameFeeReservedId: record.id,
        },
        {
          $inc: { gold: GAME_ENTRY_FEE },
          $unset: { activeGameId: 1, gameFeeReservedId: 1 },
          ...(context
            ? { $set: { goldEarnedTotal: context.earnedTotal } }
            : {}),
        },
        { new: true },
      ).lean();
      if (!refund) {
        throw new GameRoomError(
          'Challenge closed; its Gold refund is being reconciled',
          503,
        );
      }
      await this.syncGoldBalance(
        record.initiatorId,
        refund.gold,
        context?.earnedTotal ?? refund.gold,
      );
      return toRecord(
        updated as unknown as Record<string, unknown> & { _id: unknown },
      );
    }

    const current = this.sessions.get(record.id);
    if (!current || !['pending', 'choosing_player'].includes(current.status)) {
      throw new GameRoomError('Challenge is no longer refundable', 409);
    }
    const context = dataStore.getGameGoldContext(current.initiatorId);
    if (!context) throw new GameRoomError('Account not found', 404);
    const updated: GameSessionRecord = {
      ...current,
      status: terminalStatus,
      updatedAt: now,
      version: current.version + 1,
    };
    this.sessions.set(record.id, updated);
    await this.syncGoldBalance(
      current.initiatorId,
      context.balance + GAME_ENTRY_FEE,
      context.earnedTotal,
    );
    return updated;
  }

  async cancelChallenge(
    gameId: string,
    userId: string,
  ): Promise<GameSessionRecord> {
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          initiatorId: userId,
          status: { $in: ['pending', 'choosing_player'] },
        }).lean();
        if (!doc) {
          throw new GameRoomError('Challenge is no longer refundable', 409);
        }
        return this.refundChallenge(
          toRecord(
            doc as unknown as Record<string, unknown> & { _id: unknown },
          ),
          'cancelled',
        );
      });
    }
    return this.withMemoryLock(async () => {
      const game = this.sessions.get(gameId);
      if (
        !game ||
        game.initiatorId !== userId ||
        !['pending', 'choosing_player'].includes(game.status)
      ) {
        throw new GameRoomError('Challenge is no longer refundable', 409);
      }
      return this.refundChallenge(game, 'cancelled');
    });
  }

  async expireChallenges(): Promise<GameSessionRecord[]> {
    const now = new Date().toISOString();
    let expired: GameSessionRecord[];
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const docs = await GameSessionModel.find({
          status: { $in: ['pending', 'choosing_player'] },
          expiresAt: { $lte: now },
        })
          .sort({ expiresAt: 1 })
          .limit(100)
          .lean();
        expired = [];
        for (const doc of docs) {
          const record = toRecord(
            doc as unknown as Record<string, unknown> & { _id: unknown },
          );
          try {
            expired.push(await this.refundChallenge(record, 'expired'));
          } catch (error) {
            if (!(error instanceof GameRoomError && error.statusCode === 409)) {
              throw error;
            }
          }
        }
        return expired;
      });
    }

    return this.withMemoryLock(async () => {
      const overdue = Array.from(this.sessions.values()).filter(
        (game) =>
          ['pending', 'choosing_player'].includes(game.status) &&
          game.expiresAt <= now,
      );
      const results: GameSessionRecord[] = [];
      for (const game of overdue) {
        results.push(await this.refundChallenge(game, 'expired'));
      }
      return results;
    });
  }

  async reconcileMongoState(): Promise<void> {
    if (!this.isMongo()) return;
    await this.withMemoryLock(async () => {
      const users = await UserModel.find({
        $or: [
          { activeGameId: { $exists: true } },
          { gameFeeReservedId: { $exists: true } },
        ],
      })
        .select('+activeGameId +gameFeeReservedId')
        .lean();

      for (const user of users) {
        const gameId = user.gameFeeReservedId ?? user.activeGameId;
        if (!gameId) continue;
        const doc = await GameSessionModel.findById(gameId).lean();
        const game = doc
          ? toRecord(
              doc as unknown as Record<string, unknown> & { _id: unknown },
            )
          : null;

        if (
          user.gameFeeReservedId === gameId &&
          (!game || game.status === 'cancelled' || game.status === 'expired')
        ) {
          const context = dataStore.getGameGoldContext(String(user._id));
          const refund = await UserModel.findOneAndUpdate(
            { _id: user._id, gameFeeReservedId: gameId },
            {
              $inc: { gold: GAME_ENTRY_FEE },
              $unset: { activeGameId: 1, gameFeeReservedId: 1 },
              ...(context
                ? { $set: { goldEarnedTotal: context.earnedTotal } }
                : {}),
            },
            { new: true },
          ).lean();
          if (refund) {
            await this.syncGoldBalance(
              String(user._id),
              refund.gold,
              context?.earnedTotal ?? refund.gold,
            );
          }
          continue;
        }

        if (
          !game ||
          game.status === 'completed' ||
          game.status === 'cancelled' ||
          game.status === 'expired'
        ) {
          await UserModel.updateOne(
            { _id: user._id, activeGameId: gameId },
            { $unset: { activeGameId: 1, gameFeeReservedId: 1 } },
          );
          continue;
        }

        if (
          (game.status === 'pending' || game.status === 'choosing_player') &&
          game.initiatorId !== String(user._id)
        ) {
          await UserModel.updateOne(
            { _id: user._id, activeGameId: gameId },
            { $unset: { activeGameId: 1 } },
          );
          continue;
        }

        if (
          (game.status === 'setting_up' || game.status === 'active') &&
          user.gameFeeReservedId === gameId
        ) {
          await UserModel.updateOne(
            { _id: user._id, gameFeeReservedId: gameId },
            { $unset: { gameFeeReservedId: 1 } },
          );
        }
      }
    });
  }

  async getSession(gameId: string, userId: string): Promise<GameSessionView> {
    let record: GameSessionRecord | undefined;
    if (this.isMongo()) {
      const doc = await GameSessionModel.findById(gameId).lean();
      if (doc) {
        record = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
      }
    } else {
      record = this.sessions.get(gameId);
    }
    if (
      !record ||
      !record.participants.includes(userId) ||
      (record.status !== 'setting_up' &&
        record.status !== 'active' &&
        record.status !== 'completed')
    ) {
      throw new GameRoomError('Game not found', 404);
    }
    const players = record.participants
      .map((id) => compactProfile(id))
      .filter(
        (profile): profile is NonNullable<typeof profile> => profile !== null,
      );
    const playerIndex = record.participants.indexOf(userId);
    const bingoBoards =
      record.bingoBoards && record.bingoBoards[userId]
        ? { [userId]: record.bingoBoards[userId] }
        : undefined;
    return {
      id: record.id,
      gameType: record.gameType,
      ...(record.bingoSize ? { bingoSize: record.bingoSize } : {}),
      status: record.status,
      board: record.board,
      ...(record.bingoBoards
        ? {
            bingoBoards,
            calledNumbers: record.calledNumbers ?? [],
            readyPlayerIds: record.readyPlayerIds ?? [],
            completedLineCounts: {
              [userId]: getCompletedBingoLines(
                record.bingoBoards![userId] ?? [],
                new Set(record.calledNumbers ?? []),
                record.bingoSize ?? 5,
              ),
            },
            bingoLetters: BINGO_LETTERS[record.bingoSize ?? 5],
            ...(record.startedAt ? { startedAt: record.startedAt } : {}),
            ...(record.starterId ? { starterId: record.starterId } : {}),
          }
        : {}),
      ...(record.currentTurnId ? { currentTurnId: record.currentTurnId } : {}),
      ...(record.winnerId ? { winnerId: record.winnerId } : {}),
      ...(record.result ? { result: record.result } : {}),
      moveCount: record.moveCount,
      expiresAt: record.expiresAt,
      players,
      viewerMark: playerIndex === 0 ? 'X' : 'O',
    };
  }

  async makeMove(
    gameId: string,
    userId: string,
    cell: number,
  ): Promise<GameSessionRecord> {
    if (!Number.isInteger(cell) || cell < 0 || cell > 63) {
      throw new GameRoomError('Choose a valid square', 400);
    }
    let existing: GameSessionRecord | undefined;
    if (this.isMongo()) {
      const doc = await GameSessionModel.findById(gameId).lean();
      if (doc) {
        existing = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
      }
    } else {
      existing = this.sessions.get(gameId);
    }
    if (existing?.gameType === 'bingo') {
      if (this.isMongo()) return this.makeBingoMove(existing, userId, cell);
      return this.withMemoryLock(async () => {
        const current = this.sessions.get(gameId);
        if (!current) throw new GameRoomError('Game is not active', 409);
        return this.makeBingoMove(current, userId, cell);
      });
    }
    if (cell > 8) throw new GameRoomError('Choose a valid square', 400);
    const now = new Date().toISOString();
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          status: 'active',
          participants: userId,
        }).lean();
        if (!doc) throw new GameRoomError('Game is not active', 409);
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        if (current.currentTurnId !== userId) {
          throw new GameRoomError('Wait for your turn', 409);
        }
        if (current.board[cell] !== null) {
          throw new GameRoomError('That square is already taken', 409);
        }
        const board = [...current.board];
        board[cell] = current.participants[0] === userId ? 'X' : 'O';
        const winnerMark = getWinner(board);
        const isDraw = !winnerMark && board.every((mark) => mark !== null);
        const winnerId = winnerMark
          ? current.participants[winnerMark === 'X' ? 0 : 1]
          : undefined;
        const status = winnerMark || isDraw ? 'completed' : 'active';
        const nextTurnId =
          status === 'active'
            ? current.participants.find((participant) => participant !== userId)
            : undefined;
        const updated = await GameSessionModel.findOneAndUpdate(
          {
            _id: gameId,
            status: 'active',
            currentTurnId: userId,
            version: current.version,
          },
          {
            $set: {
              board,
              status,
              currentTurnId: nextTurnId ?? null,
              winnerId: winnerId ?? null,
              result: winnerMark ? 'win' : isDraw ? 'draw' : null,
              moveCount: current.moveCount + 1,
              updatedAt: now,
              version: current.version + 1,
            },
          },
          { new: true },
        ).lean();
        if (!updated) {
          throw new GameRoomError(
            'The board changed; refresh and try again',
            409,
          );
        }
        if (status === 'completed') {
          await UserModel.updateMany(
            {
              _id: { $in: current.participants },
              activeGameId: gameId,
            },
            { $unset: { activeGameId: 1, gameFeeReservedId: 1 } },
          );
        }
        return toRecord(
          updated as unknown as Record<string, unknown> & { _id: unknown },
        );
      });
    }

    const execute = async (): Promise<GameSessionRecord> => {
      const current = this.sessions.get(gameId);
      if (!current || current.status !== 'active') {
        throw new GameRoomError('Game is not active', 409);
      }
      if (current.currentTurnId !== userId) {
        throw new GameRoomError('Wait for your turn', 409);
      }
      if (current.board[cell] !== null) {
        throw new GameRoomError('That square is already taken', 409);
      }
      const board = [...current.board];
      board[cell] = current.participants[0] === userId ? 'X' : 'O';
      const winnerMark = getWinner(board);
      const isDraw = !winnerMark && board.every((mark) => mark !== null);
      const winnerId = winnerMark
        ? current.participants[winnerMark === 'X' ? 0 : 1]
        : undefined;
      const status = winnerMark || isDraw ? 'completed' : 'active';
      const nextTurnId =
        status === 'active'
          ? current.participants.find((participant) => participant !== userId)
          : undefined;
      const next: GameSessionRecord = {
        ...current,
        board,
        status,
        ...(nextTurnId ? { currentTurnId: nextTurnId } : {}),
        ...(winnerId ? { winnerId } : {}),
        ...(winnerMark || isDraw
          ? { result: winnerMark ? 'win' : 'draw' }
          : {}),
        moveCount: current.moveCount + 1,
        updatedAt: now,
        version: current.version + 1,
      };
      this.sessions.set(gameId, next);
      if (status === 'completed') this.recordResultInMemory(next);
      return next;
    };
    return this.withMemoryLock(execute);
  }

  async readyBingoBoard(
    gameId: string,
    userId: string,
    board: number[],
  ): Promise<GameSessionRecord> {
    const now = new Date().toISOString();
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          gameType: 'bingo',
          status: 'setting_up',
          participants: userId,
        }).lean();
        if (!doc) throw new GameRoomError('Bingo setup is not available', 409);
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        const size = current.bingoSize ?? 5;
        if (!isValidBingoBoard(board, size)) {
          throw new GameRoomError(
            'Complete the board with unique valid numbers',
            400,
          );
        }
        if (current.readyPlayerIds?.includes(userId)) {
          throw new GameRoomError('Your board is already ready', 409);
        }
        const updated = await GameSessionModel.findOneAndUpdate(
          {
            _id: gameId,
            gameType: 'bingo',
            status: 'setting_up',
            participants: userId,
            readyPlayerIds: { $ne: userId },
          },
          {
            $set: { [`bingoBoards.${userId}`]: board, updatedAt: now },
            $addToSet: { readyPlayerIds: userId },
            $inc: { version: 1 },
          },
          { new: true },
        ).lean();
        if (!updated) {
          throw new GameRoomError(
            'The board changed; refresh and try again',
            409,
          );
        }
        let record = toRecord(
          updated as unknown as Record<string, unknown> & { _id: unknown },
        );
        if (record.readyPlayerIds?.length === 2) {
          const starter =
            record.participants[
              Math.floor(Math.random() * record.participants.length)
            ];
          const started = await GameSessionModel.findOneAndUpdate(
            {
              _id: gameId,
              status: 'setting_up',
              version: record.version,
              readyPlayerIds: { $size: 2 },
            },
            {
              $set: {
                status: 'active',
                currentTurnId: starter,
                starterId: starter,
                startedAt: now,
                updatedAt: now,
              },
              $inc: { version: 1 },
            },
            { new: true },
          ).lean();
          if (started) {
            record = toRecord(
              started as unknown as Record<string, unknown> & { _id: unknown },
            );
          } else {
            const latest = await GameSessionModel.findById(gameId).lean();
            if (latest) {
              record = toRecord(
                latest as unknown as Record<string, unknown> & { _id: unknown },
              );
            }
          }
        }
        return record;
      });
    }

    return this.withMemoryLock(async () => {
      const current = this.sessions.get(gameId);
      if (
        !current ||
        current.gameType !== 'bingo' ||
        current.status !== 'setting_up' ||
        !current.participants.includes(userId)
      ) {
        throw new GameRoomError('Bingo setup is not available', 409);
      }
      const size = current.bingoSize ?? 5;
      if (!isValidBingoBoard(board, size)) {
        throw new GameRoomError(
          'Complete the board with unique valid numbers',
          400,
        );
      }
      if (current.readyPlayerIds?.includes(userId)) {
        throw new GameRoomError('Your board is already ready', 409);
      }
      const readyPlayerIds = [...(current.readyPlayerIds ?? []), userId];
      const starter =
        readyPlayerIds.length === 2
          ? current.participants[
              Math.floor(Math.random() * current.participants.length)
            ]
          : undefined;
      const updated: GameSessionRecord = {
        ...current,
        bingoBoards: { ...(current.bingoBoards ?? {}), [userId]: board },
        readyPlayerIds,
        ...(starter
          ? {
              status: 'active',
              currentTurnId: starter,
              starterId: starter,
              startedAt: now,
            }
          : {}),
        updatedAt: now,
        version: current.version + 1,
      };
      this.sessions.set(gameId, updated);
      return updated;
    });
  }

  private async makeBingoMove(
    current: GameSessionRecord,
    userId: string,
    cell: number,
  ): Promise<GameSessionRecord> {
    if (current.status !== 'active') {
      throw new GameRoomError('Game is not active', 409);
    }
    if (current.currentTurnId !== userId) {
      throw new GameRoomError('Wait for your turn', 409);
    }
    const size = current.bingoSize ?? 5;
    if (cell >= size * size)
      throw new GameRoomError('Choose a valid square', 400);
    const board = current.bingoBoards?.[userId] ?? [];
    if (board.length !== size * size) {
      throw new GameRoomError('Both players must finish setup first', 409);
    }
    const number = board[cell];
    if (number === undefined) {
      throw new GameRoomError('Choose a valid square', 400);
    }
    const calledNumbers = [...(current.calledNumbers ?? [])];
    if (calledNumbers.includes(number)) {
      throw new GameRoomError('That number has already been called', 409);
    }
    calledNumbers.push(number);
    const called = new Set(calledNumbers);
    const lineCounts = Object.fromEntries(
      current.participants.map((playerId) => [
        playerId,
        getCompletedBingoLines(
          current.bingoBoards?.[playerId] ?? [],
          called,
          size,
        ),
      ]),
    );
    const completedPlayers = current.participants.filter(
      (playerId) => (lineCounts[playerId] ?? 0) >= size,
    );
    const isDraw = completedPlayers.length > 1;
    const winnerId = isDraw ? undefined : completedPlayers[0];
    const status: GameSessionStatus = completedPlayers.length
      ? 'completed'
      : 'active';
    const nextTurnId =
      status === 'active'
        ? current.participants.find((participant) => participant !== userId)
        : undefined;
    const updateData = {
      calledNumbers,
      status,
      currentTurnId: nextTurnId ?? null,
      winnerId: winnerId ?? null,
      result: winnerId ? 'win' : isDraw ? 'draw' : null,
      moveCount: current.moveCount + 1,
      updatedAt: new Date().toISOString(),
      version: current.version + 1,
    };

    if (this.isMongo()) {
      const updated = await GameSessionModel.findOneAndUpdate(
        {
          _id: current.id,
          gameType: 'bingo',
          status: 'active',
          currentTurnId: userId,
          version: current.version,
        },
        { $set: updateData },
        { new: true },
      ).lean();
      if (!updated) {
        throw new GameRoomError(
          'The board changed; refresh and try again',
          409,
        );
      }
      if (status === 'completed') {
        await UserModel.updateMany(
          { _id: { $in: current.participants }, activeGameId: current.id },
          { $unset: { activeGameId: 1, gameFeeReservedId: 1 } },
        );
      }
      return toRecord(
        updated as unknown as Record<string, unknown> & { _id: unknown },
      );
    }

    const updated: GameSessionRecord = {
      ...current,
      calledNumbers,
      status,
      ...(nextTurnId ? { currentTurnId: nextTurnId } : {}),
      ...(winnerId ? { winnerId } : {}),
      ...(completedPlayers.length ? { result: isDraw ? 'draw' : 'win' } : {}),
      moveCount: current.moveCount + 1,
      updatedAt: updateData.updatedAt,
      version: current.version + 1,
    };
    this.sessions.set(current.id, updated);
    if (status === 'completed') this.recordResultInMemory(updated);
    return updated;
  }

  private recordResultInMemory(game: GameSessionRecord): void {
    const prefix =
      game.gameType === 'tic-tac-toe'
        ? 'ticTacToe'
        : game.gameType === 'bingo'
          ? 'bingo'
          : null;
    for (const userId of game.participants) {
      const stats = this.stats.get(userId) ?? { ...EMPTY_STATS };
      const isDraw = game.result === 'draw';
      const isWinner = game.winnerId === userId;
      const points = isDraw ? 1 : isWinner ? 3 : 0;
      stats.overallGames += 1;
      stats.overallPoints += points;
      if (prefix) {
        stats[`${prefix}Games`] += 1;
        stats[`${prefix}Points`] += points;
      }
      if (isDraw) {
        stats.overallDraws += 1;
        if (prefix) stats[`${prefix}Draws`] += 1;
      } else if (isWinner) {
        stats.overallWins += 1;
        if (prefix) stats[`${prefix}Wins`] += 1;
      }
      this.stats.set(userId, stats);
    }
  }

  async resignSession(
    gameId: string,
    userId: string,
  ): Promise<GameSessionRecord> {
    const now = new Date().toISOString();
    if (this.isMongo()) {
      return this.withMemoryLock(async () => {
        const doc = await GameSessionModel.findOne({
          _id: gameId,
          participants: userId,
          status: { $in: ['setting_up', 'active'] },
        }).lean();
        if (!doc) {
          throw new GameRoomError('Active game not found', 404);
        }
        const current = toRecord(
          doc as unknown as Record<string, unknown> & { _id: unknown },
        );
        const winnerId = current.participants.find((id) => id !== userId);
        const updated = await GameSessionModel.findOneAndUpdate(
          { _id: gameId, status: { $in: ['setting_up', 'active'] } },
          {
            $set: {
              status: 'completed',
              result: 'win',
              ...(winnerId ? { winnerId } : {}),
              updatedAt: now,
            },
            $inc: { version: 1 },
          },
          { new: true },
        ).lean();
        if (!updated) {
          throw new GameRoomError('Game has already ended', 409);
        }
        await UserModel.updateMany(
          { _id: { $in: current.participants }, activeGameId: gameId },
          { $unset: { activeGameId: 1, gameFeeReservedId: 1 } },
        );
        return toRecord(
          updated as unknown as Record<string, unknown> & { _id: unknown },
        );
      });
    }

    return this.withMemoryLock(async () => {
      const current = this.sessions.get(gameId);
      if (
        !current ||
        !current.participants.includes(userId) ||
        (current.status !== 'setting_up' && current.status !== 'active')
      ) {
        throw new GameRoomError('Active game not found', 404);
      }
      const winnerId = current.participants.find((id) => id !== userId);
      const updated: GameSessionRecord = {
        ...current,
        status: 'completed',
        result: 'win',
        ...(winnerId ? { winnerId } : {}),
        updatedAt: now,
        version: current.version + 1,
      };
      this.sessions.set(gameId, updated);
      this.recordResultInMemory(updated);
      return updated;
    });
  }

  async getLeaderboard(
    gameType: 'overall' | GameType,
    metric: GameMetric,
  ): Promise<GameLeaderboardEntry[]> {
    const fields = leaderboardFields(gameType, metric);
    let rows: Array<{ userId: string; stats: GameStats }>;
    if (this.isMongo()) {
      const isWin = { $eq: ['$winnerId', '$participants'] };
      const isDraw = { $eq: ['$result', 'draw'] };
      const isBingo = { $eq: ['$gameType', 'bingo'] };
      const points = {
        $cond: [isDraw, 1, { $cond: [isWin, 3, 0] }],
      };
      const docs = await GameSessionModel.aggregate([
        { $match: { status: 'completed' } },
        { $unwind: '$participants' },
        {
          $group: {
            _id: '$participants',
            overallWins: { $sum: { $cond: [isWin, 1, 0] } },
            overallPoints: { $sum: points },
            overallGames: { $sum: 1 },
            overallDraws: { $sum: { $cond: [isDraw, 1, 0] } },
            ticTacToeWins: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$gameType', 'tic-tac-toe'] }, isWin] },
                  1,
                  0,
                ],
              },
            },
            ticTacToePoints: {
              $sum: {
                $cond: [{ $eq: ['$gameType', 'tic-tac-toe'] }, points, 0],
              },
            },
            ticTacToeGames: {
              $sum: { $cond: [{ $eq: ['$gameType', 'tic-tac-toe'] }, 1, 0] },
            },
            ticTacToeDraws: {
              $sum: {
                $cond: [
                  {
                    $and: [{ $eq: ['$gameType', 'tic-tac-toe'] }, isDraw],
                  },
                  1,
                  0,
                ],
              },
            },
            bingoWins: {
              $sum: {
                $cond: [{ $and: [isBingo, isWin] }, 1, 0],
              },
            },
            bingoPoints: {
              $sum: { $cond: [isBingo, points, 0] },
            },
            bingoGames: { $sum: { $cond: [isBingo, 1, 0] } },
            bingoDraws: {
              $sum: {
                $cond: [{ $and: [isBingo, isDraw] }, 1, 0],
              },
            },
          },
        },
        { $match: { [fields.scoreField]: { $gt: 0 } } },
        { $sort: { [fields.scoreField]: -1, _id: 1 } },
        { $limit: 100 },
      ]);
      rows = docs.map((doc) => ({
        userId: String(doc._id),
        stats: { ...EMPTY_STATS, ...doc } as GameStats,
      }));
    } else {
      rows = Array.from(this.stats.entries())
        .filter(([, stats]) => stats[fields.scoreField] > 0)
        .sort(
          ([aId, a], [bId, b]) =>
            b[fields.scoreField] - a[fields.scoreField] ||
            aId.localeCompare(bId),
        )
        .slice(0, 100)
        .map(([userId, stats]) => ({ userId, stats }));
    }

    const entries: GameLeaderboardEntry[] = [];
    for (const row of rows) {
      const user = dataStore.getUserById(row.userId);
      if (!user || user.role === 'GUEST' || user.status === 'banned') continue;
      const summary = toPublicUser(user);
      entries.push({
        rank: entries.length + 1,
        score: row.stats[fields.scoreField],
        wins: row.stats[fields.winsField],
        points: row.stats[fields.pointsField],
        user: summary,
      });
    }
    return entries;
  }

  async findRecord(gameId: string): Promise<GameSessionRecord | null> {
    if (this.isMongo()) {
      const doc = await GameSessionModel.findById(gameId).lean();
      return doc
        ? toRecord(doc as unknown as Record<string, unknown> & { _id: unknown })
        : null;
    }
    return this.sessions.get(gameId) ?? null;
  }
}

export const gameRoomService = new GameRoomService();
