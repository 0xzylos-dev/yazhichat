import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { signSessionToken } from '../domain/security.js';
import type { UserRecord } from '../domain/types.js';
import { dataStore } from '../store/dataStore.js';
import { GameRoomError, GameRoomService } from './gameRoom.js';

async function createTestUser(
  gold = 100,
  role: UserRecord['role'] = 'REGISTERED',
): Promise<UserRecord> {
  const template = dataStore.getUserById('usr_reg_1');
  if (!template) throw new Error('Registered user fixture is missing');
  const id = `game_test_${randomUUID()}`;
  return dataStore.createUser({
    ...template,
    id,
    username: `game_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    email: `${id}@example.invalid`,
    role,
    status: 'active',
    gold,
    goldEarnedTotal: gold,
  });
}

describe('Game Room service', () => {
  const app = createApp();

  beforeAll(async () => {
    await dataStore.init(false);
  });

  it('charges once for a challenge and refunds an explicit cancellation', async () => {
    const service = new GameRoomService();
    const initiator = await createTestUser();
    const target = await createTestUser();
    const startingGold = initiator.gold;

    const { challenge, gold } = await service.createChallenge(
      initiator.id,
      'direct',
      target.id,
    );

    expect(gold).toBe(startingGold - 10);
    expect(dataStore.getUserById(initiator.id)?.gold).toBe(startingGold - 10);
    expect(challenge.targetId).toBe(target.id);

    await service.cancelChallenge(challenge.id, initiator.id);

    expect(dataStore.getUserById(initiator.id)?.gold).toBe(startingGold);
  });

  it('reuses the paid challenge after denial and scores a completed match', async () => {
    const service = new GameRoomService();
    const initiator = await createTestUser();
    const firstTarget = await createTestUser();
    const nextTarget = await createTestUser();
    const startingGold = initiator.gold;
    const { challenge } = await service.createChallenge(
      initiator.id,
      'direct',
      firstTarget.id,
    );

    const denial = await service.denyChallenge(challenge.id, firstTarget.id);
    expect(denial.challenge.status).toBe('choosing_player');

    await service.retargetChallenge(
      challenge.id,
      initiator.id,
      'direct',
      nextTarget.id,
    );
    expect(dataStore.getUserById(initiator.id)?.gold).toBe(startingGold - 10);

    await service.acceptChallenge(challenge.id, nextTarget.id);
    await service.makeMove(challenge.id, initiator.id, 0);
    await service.makeMove(challenge.id, nextTarget.id, 3);
    await service.makeMove(challenge.id, initiator.id, 1);
    await service.makeMove(challenge.id, nextTarget.id, 4);
    const completed = await service.makeMove(challenge.id, initiator.id, 2);

    expect(completed.status).toBe('completed');
    expect(completed.winnerId).toBe(initiator.id);
    expect(await service.listMine(nextTarget.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: challenge.id, status: 'completed' }),
      ]),
    );
    const leaderboard = await service.getLeaderboard('tic-tac-toe', 'points');
    expect(
      leaderboard.find((entry) => entry.user.id === initiator.id),
    ).toMatchObject({ wins: 1, points: 3, score: 3 });
  });

  it('allows only one player to accept an open challenge', async () => {
    const service = new GameRoomService();
    const initiator = await createTestUser();
    const firstPlayer = await createTestUser();
    const secondPlayer = await createTestUser();
    const { challenge } = await service.createChallenge(initiator.id, 'open');

    const outcomes = await Promise.allSettled([
      service.acceptChallenge(challenge.id, firstPlayer.id),
      service.acceptChallenge(challenge.id, secondPlayer.id),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = outcomes.find(
      (outcome): outcome is PromiseRejectedResult =>
        outcome.status === 'rejected',
    );
    expect(rejected?.reason).toBeInstanceOf(GameRoomError);
  });

  it('sets up both Bingo boards, alternates calls, and draws on simultaneous completion', async () => {
    const service = new GameRoomService();
    const initiator = await createTestUser();
    const opponent = await createTestUser();
    const { challenge } = await service.createChallenge(
      initiator.id,
      'direct',
      opponent.id,
      'bingo',
      5,
    );

    await service.acceptChallenge(challenge.id, opponent.id);
    expect(await service.getSession(challenge.id, initiator.id)).toMatchObject({
      status: 'setting_up',
      gameType: 'bingo',
      bingoSize: 5,
    });
    await expect(
      service.makeMove(challenge.id, initiator.id, 0),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      service.readyBingoBoard(
        challenge.id,
        initiator.id,
        Array.from({ length: 25 }, (_, index) => index + 1).fill(1),
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    const board = Array.from({ length: 25 }, (_, index) => index + 1);
    const waiting = await service.readyBingoBoard(
      challenge.id,
      initiator.id,
      board,
    );
    expect(waiting.status).toBe('setting_up');
    expect(
      Object.keys(
        (await service.getSession(challenge.id, initiator.id)).bingoBoards ??
          {},
      ),
    ).toEqual([initiator.id]);

    const started = await service.readyBingoBoard(
      challenge.id,
      opponent.id,
      board,
    );
    expect(started.status).toBe('active');
    expect([initiator.id, opponent.id]).toContain(started.starterId);
    expect(
      Object.keys(
        (await service.getSession(challenge.id, initiator.id)).bingoBoards ??
          {},
      ),
    ).toEqual([initiator.id]);

    let current = started;
    while (current.status === 'active') {
      const currentPlayer = current.currentTurnId!;
      const nextCell = board.findIndex(
        (number) => !current.calledNumbers?.includes(number),
      );
      current = await service.makeMove(challenge.id, currentPlayer, nextCell);
    }

    expect(current.status).toBe('completed');
    expect(current.result).toBe('draw');
    expect(
      (await service.getSession(challenge.id, initiator.id)).calledNumbers,
    ).toHaveLength(current.moveCount);
  });

  it('requires an 8 by 8 board for an 8 by 8 Bingo challenge', async () => {
    const service = new GameRoomService();
    const initiator = await createTestUser();
    const opponent = await createTestUser();
    const { challenge } = await service.createChallenge(
      initiator.id,
      'direct',
      opponent.id,
      'bingo',
      8,
    );
    await service.acceptChallenge(challenge.id, opponent.id);

    await expect(
      service.readyBingoBoard(
        challenge.id,
        initiator.id,
        Array.from({ length: 25 }, (_, index) => index + 1),
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects guests and users without enough Gold without charging them', async () => {
    const service = new GameRoomService();
    const guest = await createTestUser(100, 'GUEST');
    const poorPlayer = await createTestUser(9);

    await expect(
      service.createChallenge(guest.id, 'open'),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      service.createChallenge(poorPlayer.id, 'open'),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(dataStore.getUserById(poorPlayer.id)?.gold).toBe(9);
  });

  it('creates and cancels a challenge through the authenticated API', async () => {
    const initiator = await createTestUser();
    const target = await createTestUser();
    const token = signSessionToken({
      sub: initiator.id,
      username: initiator.username,
      role: initiator.role,
      isGuest: false,
      authVersion: initiator.authVersion,
    });
    const startingGold = initiator.gold;

    const created = await request(app)
      .post('/api/games/challenges')
      .set('Authorization', `Bearer ${token}`)
      .send({
        gameType: 'tic-tac-toe',
        visibility: 'direct',
        targetId: target.id,
      })
      .expect(201);

    expect(created.body.challenge.targetId).toBe(target.id);
    expect(created.body.user.gold).toBe(startingGold - 10);

    await request(app)
      .post(`/api/games/challenges/${created.body.challenge.id}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('cancelled');
        expect(body.user.gold).toBe(startingGold);
      });

    const guestToken = signSessionToken({
      sub: `guest_${randomUUID()}`,
      username: 'Game Guest',
      role: 'GUEST',
      isGuest: true,
    });
    await request(app)
      .post('/api/games/challenges')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ gameType: 'tic-tac-toe', visibility: 'open' })
      .expect(403);
  });

  it('requires and accepts a Bingo board size in challenge requests', async () => {
    const initiator = await createTestUser();
    const token = signSessionToken({
      sub: initiator.id,
      username: initiator.username,
      role: initiator.role,
      isGuest: false,
      authVersion: initiator.authVersion,
    });

    await request(app)
      .post('/api/games/challenges')
      .set('Authorization', `Bearer ${token}`)
      .send({ gameType: 'bingo', visibility: 'open' })
      .expect(400);

    const created = await request(app)
      .post('/api/games/challenges')
      .set('Authorization', `Bearer ${token}`)
      .send({ gameType: 'bingo', bingoSize: 8, visibility: 'open' })
      .expect(201);
    expect(created.body.challenge).toMatchObject({
      gameType: 'bingo',
      bingoSize: 8,
    });
  });
});
