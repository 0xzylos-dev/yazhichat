import { Router, type Response } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { SlidingWindowLimiter } from '../domain/security.js';
import { publicRoom } from '../realtime/publicRoom.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';
import {
  GAME_ENTRY_FEE,
  GameRoomError,
  gameRoomService,
} from '../games/gameRoom.js';

const challengeLimiter = new SlidingWindowLimiter();
const challengeSchema = z
  .object({
    gameType: z.enum([
      'tic-tac-toe',
      'bingo',
      'rps',
      'connect-four',
      'letter-clash',
    ]),
    bingoSize: z.union([z.literal(5), z.literal(8)]).optional(),
    visibility: z.enum(['direct', 'open']),
    targetId: z.string().min(1).max(100).optional(),
  })
  .refine((challenge) => {
    const targetIsValid =
      (challenge.visibility === 'direct' && Boolean(challenge.targetId)) ||
      (challenge.visibility === 'open' && !challenge.targetId);
    const sizeIsValid =
      challenge.gameType !== 'bingo' || challenge.bingoSize !== undefined;
    return targetIsValid && sizeIsValid;
  }, 'Choose a player or open the challenge to everyone');
const leaderboardSchema = z.object({
  game: z
    .enum([
      'overall',
      'tic-tac-toe',
      'bingo',
      'rps',
      'connect-four',
      'letter-clash',
      'emoji-trivia',
    ])
    .default('overall'),
  metric: z.enum(['wins', 'points']).default('wins'),
});
const moveSchema = z.object({
  cell: z.number().int().min(0).max(63),
});
const bingoBoardSchema = z.object({
  board: z.array(z.number().int()).max(64),
});

function handleGameError(error: unknown, res: Response): void {
  if (error instanceof GameRoomError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  console.error('Game Room request failed:', error);
  res.status(500).json({ error: 'Game Room request failed' });
}

function requirePlayer(
  req: AuthenticatedRequest,
  res: Response,
): string | null {
  const auth = req.auth!;
  if (auth.isGuest) {
    res.status(403).json({ error: 'Game Room requires a registered account' });
    return null;
  }
  return auth.sub;
}

function emitChallenge(
  io: Server,
  challenge: Awaited<
    ReturnType<typeof gameRoomService.createChallenge>
  >['challenge'],
): void {
  if (challenge.visibility === 'direct' && challenge.targetId) {
    io.to(`user:${challenge.targetId}`).emit('games:challenge', challenge);
    return;
  }
  for (const onlineUser of publicRoom.listOnlineUsers()) {
    if (onlineUser.userId !== challenge.challenger.id && !onlineUser.isGuest) {
      io.to(`user:${onlineUser.userId}`).emit('games:challenge', challenge);
    }
  }
}

export function createGamesRouter(io: Server): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/challenges/inbox', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    res.json({ challenges: await gameRoomService.listInbox(userId) });
  });

  router.get('/challenges/mine', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    const games = await gameRoomService.listMine(userId);
    res.json({
      games: games.map((game) => {
        const initiatorUser = game.initiatorId;
        const player = game.acceptedBy;
        const opponentId =
          game.participants.find((participantId) => participantId !== userId) ??
          game.targetId;
        const opponent = opponentId ? dataStore.getUserById(opponentId) : null;
        return {
          id: game.id,
          gameType: game.gameType,
          ...(game.bingoSize ? { bingoSize: game.bingoSize } : {}),
          visibility: game.visibility,
          status: game.status,
          ...(game.targetId ? { targetId: game.targetId } : {}),
          ...(game.acceptedBy ? { acceptedBy: game.acceptedBy } : {}),
          ...(opponent && opponent.status !== 'banned'
            ? { opponentUsername: opponent.username }
            : {}),
          ...(game.currentTurnId ? { currentTurnId: game.currentTurnId } : {}),
          expiresAt: game.expiresAt,
          initiatorId: initiatorUser,
          ...(player ? { acceptedById: player } : {}),
        };
      }),
    });
  });

  router.get('/leaderboard', async (req: AuthenticatedRequest, res) => {
    if (!requirePlayer(req, res)) return;
    const parsed = leaderboardSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Game Room leaderboard filters' });
      return;
    }
    const entries = await gameRoomService.getLeaderboard(
      parsed.data.game,
      parsed.data.metric,
    );
    res.json({ ...parsed.data, entries });
  });

  router.post('/challenges', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    if (!challengeLimiter.consume(userId, 5, 60_000)) {
      res
        .status(429)
        .json({ error: 'Too many game challenges. Try again soon.' });
      return;
    }
    const parsed = challengeSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'Choose a player or open the challenge to everyone' });
      return;
    }
    try {
      const { challenge, gold } = await gameRoomService.createChallenge(
        userId,
        parsed.data.visibility,
        parsed.data.targetId,
        parsed.data.gameType,
        parsed.data.bingoSize,
      );
      emitChallenge(io, challenge);
      io.to(`user:${userId}`).emit('games:challenge_updated', {
        id: challenge.id,
        status: challenge.status,
      });
      io.to(`user:${userId}`).emit('games:gold_updated', { gold });
      const user = dataStore.getUserById(userId);
      if (!user) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      res.status(201).json({
        challenge,
        user: toPublicUser(user),
        gold,
        fee: GAME_ENTRY_FEE,
      });
    } catch (error) {
      handleGameError(error, res);
    }
  });

  router.post(
    '/challenges/:id/accept',
    async (req: AuthenticatedRequest, res) => {
      const userId = requirePlayer(req, res);
      if (!userId) return;
      try {
        const game = await gameRoomService.acceptChallenge(
          String(req.params.id),
          userId,
        );
        for (const participantId of game.participants) {
          io.to(`user:${participantId}`).emit('games:session_updated', {
            gameId: game.id,
          });
        }
        io.emit('games:challenge_closed', { id: game.id });
        res.json({
          game: await gameRoomService.getSession(game.id, userId),
          initiatorId: game.initiatorId,
        });
      } catch (error) {
        handleGameError(error, res);
      }
    },
  );

  router.post(
    '/challenges/:id/deny',
    async (req: AuthenticatedRequest, res) => {
      const userId = requirePlayer(req, res);
      if (!userId) return;
      try {
        const result = await gameRoomService.denyChallenge(
          String(req.params.id),
          userId,
        );
        io.to(`user:${result.challenge.initiatorId}`).emit(
          result.direct
            ? 'games:challenge_retarget'
            : 'games:challenge_declined',
          { id: result.challenge.id, status: result.challenge.status },
        );
        res.json({
          status: result.direct ? 'choosing_player' : 'declined',
        });
      } catch (error) {
        handleGameError(error, res);
      }
    },
  );

  router.post(
    '/challenges/:id/retarget',
    async (req: AuthenticatedRequest, res) => {
      const userId = requirePlayer(req, res);
      if (!userId) return;
      const parsed = challengeSchema.safeParse({
        ...req.body,
        gameType: 'tic-tac-toe',
      });
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: 'Choose a player or open the challenge to everyone' });
        return;
      }
      try {
        const game = await gameRoomService.retargetChallenge(
          String(req.params.id),
          userId,
          parsed.data.visibility,
          parsed.data.targetId,
        );
        const user = dataStore.getUserById(userId);
        if (!user) {
          res.status(404).json({ error: 'Account not found' });
          return;
        }
        const challenger = toPublicUser(user);
        const challenge = {
          id: game.id,
          gameType: game.gameType,
          ...(game.bingoSize ? { bingoSize: game.bingoSize } : {}),
          visibility: game.visibility,
          status: game.status,
          ...(game.targetId ? { targetId: game.targetId } : {}),
          expiresAt: game.expiresAt,
          createdAt: game.createdAt,
          challenger: {
            id: challenger.id,
            username: challenger.username,
            avatarUrl: challenger.avatarUrl,
            avatarCrop: challenger.avatarCrop,
            role: challenger.role,
          },
        };
        emitChallenge(io, challenge);
        io.to(`user:${userId}`).emit('games:challenge_updated', {
          id: game.id,
          status: game.status,
        });
        res.json({ challenge });
      } catch (error) {
        handleGameError(error, res);
      }
    },
  );

  router.post(
    '/challenges/:id/cancel',
    async (req: AuthenticatedRequest, res) => {
      const userId = requirePlayer(req, res);
      if (!userId) return;
      try {
        const game = await gameRoomService.cancelChallenge(
          String(req.params.id),
          userId,
        );
        io.emit('games:challenge_closed', { id: game.id });
        const user = dataStore.getUserById(userId);
        if (!user) {
          res.status(404).json({ error: 'Account not found' });
          return;
        }
        io.to(`user:${userId}`).emit('games:gold_updated', {
          gold: user.gold,
        });
        res.json({ status: game.status, user: toPublicUser(user) });
      } catch (error) {
        handleGameError(error, res);
      }
    },
  );

  router.get('/sessions/:id', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    try {
      res.json({
        game: await gameRoomService.getSession(String(req.params.id), userId),
      });
    } catch (error) {
      handleGameError(error, res);
    }
  });

  router.post('/sessions/:id/ready', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    const parsed = bingoBoardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Submit a valid Bingo board' });
      return;
    }
    try {
      const game = await gameRoomService.readyBingoBoard(
        String(req.params.id),
        userId,
        parsed.data.board,
      );
      for (const participantId of game.participants) {
        io.to(`user:${participantId}`).emit('games:session_updated', {
          gameId: game.id,
        });
      }
      res.json({
        game: await gameRoomService.getSession(game.id, userId),
      });
    } catch (error) {
      handleGameError(error, res);
    }
  });

  router.post('/sessions/:id/moves', async (req: AuthenticatedRequest, res) => {
    const userId = requirePlayer(req, res);
    if (!userId) return;
    const parsed = moveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Choose a valid square' });
      return;
    }
    try {
      const game = await gameRoomService.makeMove(
        String(req.params.id),
        userId,
        parsed.data.cell,
      );
      for (const participantId of game.participants) {
        io.to(`user:${participantId}`).emit('games:session_updated', {
          gameId: game.id,
        });
      }
      res.json({
        game: await gameRoomService.getSession(game.id, userId),
      });
    } catch (error) {
      handleGameError(error, res);
    }
  });

  router.post(
    '/sessions/:id/resign',
    async (req: AuthenticatedRequest, res) => {
      const userId = requirePlayer(req, res);
      if (!userId) return;
      try {
        const game = await gameRoomService.resignSession(
          String(req.params.id),
          userId,
        );
        for (const participantId of game.participants) {
          io.to(`user:${participantId}`).emit('games:session_updated', {
            gameId: game.id,
          });
        }
        res.json({
          game: await gameRoomService.getSession(game.id, userId),
        });
      } catch (error) {
        handleGameError(error, res);
      }
    },
  );

  return router;
}
