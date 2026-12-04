import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { PermissionMatrixEntry, Role } from './domain/types.js';
import { dataStore } from './store/dataStore.js';

const app = createApp();
let originalPermissionMatrix: PermissionMatrixEntry[] = [];

async function setGuestPrivateMessagesAllowed(allowed: boolean) {
  const matrix: PermissionMatrixEntry[] = dataStore
    .getPermissionMatrix()
    .map((entry) => {
      const allowedRoles: Role[] = entry.allowedRoles.filter(
        (role) => role !== 'GUEST',
      );
      return { ...entry, allowedRoles };
    });
  const privateMessages = matrix.find((entry) => entry.key === 'pm:access');
  if (!privateMessages) throw new Error('Private messaging permission missing');
  if (allowed) privateMessages.allowedRoles.push('GUEST');
    const owner = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    if (owner.status !== 200) throw new Error('Could not authenticate owner');
    const saved = await request(app)
      .put('/api/moderation/config/permissions')
      .set('Authorization', `Bearer ${owner.body.token as string}`)
      .send({
        entries: matrix.map(({ key, allowedRoles }) => ({ key, allowedRoles })),
      });
    if (saved.status !== 200) {
      throw new Error(`Could not save permission matrix: ${saved.status}`);
    }
}

describe('guest private messaging permission', () => {
  beforeAll(async () => {
    await dataStore.init(false);
    originalPermissionMatrix = structuredClone(dataStore.getPermissionMatrix());
  });

  afterAll(async () => {
    await dataStore.updatePermissionMatrix(originalPermissionMatrix);
  });

  it('denies guest inbox access while the permission is unchecked', async () => {
    await setGuestPrivateMessagesAllowed(false);
    const guest = await request(app)
      .post('/api/auth/guest')
      .send({
        nickname: 'Guest Denied',
        ageRange: '25-34',
        gender: 'PREFER_NOT_TO_SAY',
      });

    expect(guest.status).toBe(200);
    const inbox = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${guest.body.token as string}`);
    expect(inbox.status).toBe(403);
  });

  it('allows guests to send and receive messages when the permission is checked', async () => {
    await setGuestPrivateMessagesAllowed(true);
    const suffix = Date.now().toString().slice(-8);
    const account = await request(app)
      .post('/api/auth/register')
      .send({
        username: `guestpm${suffix}`,
        email: `guestpm${suffix}@example.test`,
        password: 'StrongPass123',
        ageRange: '25-34',
        gender: 'PREFER_NOT_TO_SAY',
      });
    expect(account.status).toBe(201);

    const guest = await request(app)
      .post('/api/auth/guest')
      .send({
        nickname: 'Guest Allowed',
        ageRange: '25-34',
        gender: 'PREFER_NOT_TO_SAY',
      });
    expect(guest.status).toBe(200);
    expect(guest.body.permissions).toContain('pm:access');

    const sent = await request(app)
      .post(`/api/pm/conversations/${account.body.user.id as string}/messages`)
      .set('Authorization', `Bearer ${guest.body.token as string}`)
      .send({ text: 'Hello from a permitted guest' });
    expect(sent.status).toBe(201);
    expect(sent.body.message.senderId).toBe(guest.body.user.id);

    const accountInbox = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${account.body.token as string}`);
    expect(accountInbox.status).toBe(200);
    expect(accountInbox.body.conversations[0].peer.id).toBe(guest.body.user.id);

    const guestInbox = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${guest.body.token as string}`);
    expect(guestInbox.status).toBe(200);
    expect(guestInbox.body.conversations[0].peer.id).toBe(account.body.user.id);

    const reply = await request(app)
      .post(`/api/pm/conversations/${guest.body.user.id as string}/messages`)
      .set('Authorization', `Bearer ${account.body.token as string}`)
      .send({ text: 'Reply to the permitted guest' });
    expect(reply.status).toBe(201);

    const guestThread = await request(app)
      .get(
        `/api/pm/conversations/${account.body.user.id as string}/messages`,
      )
      .set('Authorization', `Bearer ${guest.body.token as string}`);
    expect(guestThread.status).toBe(200);
    expect(guestThread.body.messages.at(-1).text).toBe(
      'Reply to the permitted guest',
    );
  });
});
