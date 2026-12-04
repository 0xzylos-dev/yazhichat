import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { dataStore } from './store/dataStore.js';
import { publicRoom } from './realtime/publicRoom.js';

const app = createApp();

async function login(username: string): Promise<string> {
  const response = await request(app)
    .post('/api/auth/login')
    .send({
      identifier: username,
      password: username === 'zylos' ? '1234567890' : 'YazhiDemo!2026',
    });
  expect(response.status).toBe(200);
  return response.body.token as string;
}

describe('support queries and role revert', () => {
  let ownerToken: string;
  let adminToken: string;
  let moderatorToken: string;
  let senderToken: string;

  beforeAll(async () => {
    await dataStore.init(false);
    publicRoom.seed(dataStore.listUsers());
    [ownerToken, adminToken, moderatorToken, senderToken] = await Promise.all([
      login('zylos'),
      login('soren'),
      login('lyra'),
      login('mira'),
    ]);
  });

  it("restores a staff member's previous non-staff role and routes private queries", async () => {
    const sender = dataStore
      .listUsers()
      .find((user) => user.username === 'mira');
    if (!sender) throw new Error('Expected the seeded sender account');

    const originalRole = sender.role;
    const originalGender = sender.gender;
    const originalPreviousRole = sender.previousNonStaffRole;
    try {
      await dataStore.updateUser(sender.id, (user) => {
        user.role = 'PREMIUM';
        user.gender = 'MAN';
        delete user.previousNonStaffRole;
      });

      const promoted = await request(app)
        .post(`/api/moderation/users/${sender.id}/role`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'PATROL' });
      expect(promoted.status).toBe(200);
      expect(dataStore.getUserById(sender.id)?.previousNonStaffRole).toBe(
        'PREMIUM',
      );

      const reverted = await request(app)
        .post(`/api/moderation/users/${sender.id}/role`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ role: 'REVERT' });
      expect(reverted.status).toBe(200);
      expect(reverted.body.user.role).toBe('PREMIUM');
      expect(
        dataStore.getUserById(sender.id)?.previousNonStaffRole,
      ).toBeUndefined();
    } finally {
      await dataStore.updateUser(sender.id, (user) => {
        user.role = originalRole;
        if (originalGender === undefined) delete user.gender;
        else user.gender = originalGender;
        if (originalPreviousRole === undefined) {
          delete user.previousNonStaffRole;
        } else {
          user.previousNonStaffRole = originalPreviousRole;
        }
      });
    }

    const created = await request(app)
      .post('/api/queries')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        subject: 'Account settings question',
        message: 'How can I change my profile settings?',
      });
    expect(created.status).toBe(201);
    const queryId = created.body.query.id as string;

    const ownerUnread = await request(app)
      .get('/api/queries/unread-count')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerUnread.body.count).toBe(1);

    const senderInbox = await request(app)
      .get('/api/queries/mine')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(senderInbox.status).toBe(200);
    expect(senderInbox.body.queries).toContainEqual(
      expect.objectContaining({ id: queryId }),
    );

    const senderAdminInbox = await request(app)
      .get('/api/queries/inbox')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(senderAdminInbox.status).toBe(403);

    const moderatorInbox = await request(app)
      .get('/api/queries/inbox')
      .set('Authorization', `Bearer ${moderatorToken}`);
    expect(moderatorInbox.status).toBe(403);

    const adminInbox = await request(app)
      .get('/api/queries/inbox')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminInbox.status).toBe(200);
    expect(adminInbox.body.queries).toContainEqual(
      expect.objectContaining({ id: queryId }),
    );
    expect(
      (
        await request(app)
          .get('/api/queries/unread-count')
          .set('Authorization', `Bearer ${adminToken}`)
      ).body.count,
    ).toBe(1);

    const adminOwnQueries = await request(app)
      .get('/api/queries/mine')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOwnQueries.body.queries).not.toContainEqual(
      expect.objectContaining({ id: queryId }),
    );

    const senderReply = await request(app)
      .post(`/api/queries/${queryId}/replies`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ content: 'I would like to add more information.' });
    expect(senderReply.status).toBe(403);

    const adminReply = await request(app)
      .post(`/api/queries/${queryId}/replies`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ content: 'Open your profile page and choose Edit profile.' });
    expect(adminReply.status).toBe(200);
    const adminUnreadAfterReply = await request(app)
      .get('/api/queries/unread-count')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminUnreadAfterReply.body.count).toBe(0);

    const senderAfterReply = await request(app)
      .get('/api/queries/mine')
      .set('Authorization', `Bearer ${senderToken}`);
    const answeredQuery = (
      senderAfterReply.body.queries as Array<{
        id: string;
        status: string;
        replies: Array<{ content: string; authorRole: string }>;
      }>
    ).find((query) => query.id === queryId);
    expect(answeredQuery?.status).toBe('answered');
    expect(answeredQuery?.replies).toContainEqual(
      expect.objectContaining({
        content: 'Open your profile page and choose Edit profile.',
        authorRole: 'ADMIN',
      }),
    );
    expect(
      (
        await request(app)
          .get('/api/queries/unread-count')
          .set('Authorization', `Bearer ${senderToken}`)
      ).body.count,
    ).toBe(1);

    const readReplies = await request(app)
      .post('/api/queries/read-replies')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(readReplies.status).toBe(200);
    const senderUnreadAfterRead = await request(app)
      .get('/api/queries/unread-count')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(senderUnreadAfterRead.body.count).toBe(0);
  });
});
