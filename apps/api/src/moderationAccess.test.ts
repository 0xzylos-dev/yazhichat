import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { signSessionToken } from './domain/security.js';
import { UserModel } from './models/mongoose.js';
import { publicRoom } from './realtime/publicRoom.js';
import { processPublicMessageSend } from './realtime/publicSend.js';
import {
  createUserPersistenceUpdate,
  dataStore,
  toPublicUser,
} from './store/dataStore.js';

const app = createApp();

describe('temporary moderation access', () => {
  beforeAll(async () => {
    await dataStore.init(false);
    publicRoom.seed(dataStore.listUsers());
  });

  it('preserves mixed-case usernames in the Mongo user schema', () => {
    const user = new UserModel({ username: 'MiRa Chat' });
    expect(user.username).toBe('MiRa Chat');
  });

  it('registers the protected R2 storage breakdown endpoint', async () => {
    const response = await request(app).get(
      '/api/moderation/owner/media-pool/breakdown',
    );

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Authentication required');
  });

  it('moderates active guest sessions and enforces chat mutes server-side', async () => {
    const owner = dataStore.getUserById('usr_owner');
    const seedUser = dataStore.getUserById('usr_reg_1');
    if (!owner || !seedUser) throw new Error('Expected seeded users to exist');
    const token = signSessionToken({
      sub: owner.id,
      username: owner.username,
      role: owner.role,
      isGuest: false,
      authVersion: owner.authVersion ?? 0,
    });
    const guestId = `guest_moderation_${Date.now()}`;
    dataStore.registerGuestSession({
      ...toPublicUser(seedUser),
      id: guestId,
      username: 'Moderated guest',
      role: 'GUEST',
      status: 'active',
    });

    const response = await request(app)
      .post(`/api/moderation/guests/${guestId}/mute`)
      .set('Authorization', `Bearer ${token}`)
      .send({ minutes: 5, reason: 'Disruptive public chat behavior' });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('muted');
    expect(dataStore.getGuestSummaryById(guestId)?.mutedUntil).toBeTruthy();

    const sendResult = await processPublicMessageSend(
      {} as never,
      {
        userId: guestId,
        username: 'Moderated guest',
        role: 'GUEST',
        isGuest: true,
      },
      { text: 'This should be blocked' },
    );
    expect(sendResult).toMatchObject({
      ok: false,
      status: 403,
      error: 'Disruptive public chat behavior',
    });
  });

  it('rejects a banned guest session on authenticated requests', async () => {
    const owner = dataStore.getUserById('usr_owner');
    const seedUser = dataStore.getUserById('usr_reg_1');
    if (!owner || !seedUser) throw new Error('Expected seeded users to exist');
    const ownerToken = signSessionToken({
      sub: owner.id,
      username: owner.username,
      role: owner.role,
      isGuest: false,
      authVersion: owner.authVersion ?? 0,
    });
    const guestId = `guest_ban_test_${Date.now()}`;
    dataStore.registerGuestSession({
      ...toPublicUser(seedUser),
      id: guestId,
      username: 'Banned guest',
      role: 'GUEST',
      status: 'active',
    });
    const guestToken = signSessionToken({
      sub: guestId,
      username: 'Banned guest',
      role: 'GUEST',
      isGuest: true,
    });

    const ban = await request(app)
      .post(`/api/moderation/guests/${guestId}/ban`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Repeated harmful behavior' });
    expect(ban.status).toBe(200);
    expect(dataStore.getGuestSummaryById(guestId)?.status).toBe('banned');

    const denied = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toContain('suspended');
  });

  it('keeps guest moderation behind existing staff permissions', async () => {
    const member = dataStore.getUserById('usr_reg_1');
    const seedUser = dataStore.getUserById('usr_ranked');
    if (!member || !seedUser) throw new Error('Expected seeded users to exist');
    const memberToken = signSessionToken({
      sub: member.id,
      username: member.username,
      role: member.role,
      isGuest: false,
      authVersion: member.authVersion ?? 0,
    });
    const guestId = `guest_permission_test_${Date.now()}`;
    dataStore.registerGuestSession({
      ...toPublicUser(seedUser),
      id: guestId,
      username: 'Unmoderated guest',
      role: 'GUEST',
      status: 'active',
    });

    const response = await request(app)
      .post(`/api/moderation/guests/${guestId}/mute`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ minutes: 5, reason: 'Attempted unauthorized moderation' });

    expect(response.status).toBe(403);
    expect(dataStore.getGuestSummaryById(guestId)?.status).toBe('active');
  });

  it('keeps deletion timestamps out of ordinary user persistence updates', () => {
    const user = dataStore.getUserByUsername('mira');
    if (!user) throw new Error('Expected the login user to exist');
    const scheduled = {
      ...user,
      deletionRequestedAt: '2026-01-01T00:00:00.000Z',
      deletionScheduledAt: '2026-01-08T00:00:00.000Z',
    };
    const persistence = createUserPersistenceUpdate(scheduled);
    expect(persistence.update.$set).not.toHaveProperty('deletionRequestedAt');
    expect(persistence.update.$set).not.toHaveProperty('deletionScheduledAt');
    expect(persistence.update.$unset).not.toHaveProperty('deletionRequestedAt');
    expect(persistence.update.$unset).not.toHaveProperty('deletionScheduledAt');
  });

  it('blocks restricted login and expires restriction status at the deadline', async () => {
    const user = dataStore.getUserByUsername('mira');
    if (!user) throw new Error('Expected the login user to exist');
    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
    });
    const original = {
      status: user.status,
      restrictedUntil: user.restrictedUntil,
      restrictionReason: user.restrictionReason,
    };

    try {
      const restrictedUntil = new Date(Date.now() + 60_000).toISOString();
      await dataStore.updateUser(user.id, (current) => {
        current.status = 'restricted';
        current.restrictedUntil = restrictedUntil;
        current.restrictionReason = 'Temporary policy review';
      });

      const deniedLogin = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' });
      expect(deniedLogin.status).toBe(403);
      expect(deniedLogin.body).toMatchObject({
        status: 'restricted',
        restrictedUntil,
        reason: 'Temporary policy review',
      });

      const deniedSession = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(deniedSession.status).toBe(403);
      expect(deniedSession.body.status).toBe('restricted');

      const expiredUser = await dataStore.updateUser(user.id, (current) => {
        current.restrictedUntil = new Date(Date.now() - 1000).toISOString();
      });
      if (!expiredUser)
        throw new Error('Expected the restricted user to exist');
      expect(toPublicUser(expiredUser).status).toBe('active');

      const restoredLogin = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' });
      expect(restoredLogin.status).toBe(200);
      expect(restoredLogin.body.user.status).toBe('active');
    } finally {
      await dataStore.updateUser(user.id, (current) => {
        current.status = original.status;
        if (original.restrictedUntil) {
          current.restrictedUntil = original.restrictedUntil;
        } else {
          delete current.restrictedUntil;
        }
        if (original.restrictionReason) {
          current.restrictionReason = original.restrictionReason;
        } else {
          delete current.restrictionReason;
        }
      });
    }
  });

  it('rejects private messages while the sender is muted', async () => {
    const user = dataStore.getUserByUsername('mira');
    if (!user) throw new Error('Expected the login user to exist');
    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
    });
    const original = {
      status: user.status,
      mutedUntil: user.mutedUntil,
      restrictionReason: user.restrictionReason,
    };

    try {
      await dataStore.updateUser(user.id, (current) => {
        current.status = 'muted';
        current.mutedUntil = new Date(Date.now() + 60_000).toISOString();
        current.restrictionReason = 'Temporary mute';
      });

      const response = await request(app)
        .post('/api/pm/conversations/usr_ranked/messages')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: 'This should be blocked' });
      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Temporary mute');
    } finally {
      await dataStore.updateUser(user.id, (current) => {
        current.status = original.status;
        if (original.mutedUntil) {
          current.mutedUntil = original.mutedUntil;
        } else {
          delete current.mutedUntil;
        }
        if (original.restrictionReason) {
          current.restrictionReason = original.restrictionReason;
        } else {
          delete current.restrictionReason;
        }
      });
    }
  });

  it('restores moderation actions independently', async () => {
    const target = dataStore.getUserByUsername('mira');
    const owner = dataStore.getUserById('usr_owner');
    if (!target || !owner) throw new Error('Expected seeded users to exist');
    const token = signSessionToken({
      sub: owner.id,
      username: owner.username,
      role: owner.role,
      isGuest: false,
      authVersion: owner.authVersion ?? 0,
    });
    const original = {
      status: target.status,
      mutedUntil: target.mutedUntil,
      restrictedUntil: target.restrictedUntil,
      kickedUntil: target.kickedUntil,
      restrictionReason: target.restrictionReason,
    };

    try {
      const mutedUntil = new Date(Date.now() + 60_000).toISOString();
      const restrictedUntil = new Date(Date.now() + 120_000).toISOString();
      const kickedUntil = new Date(Date.now() + 180_000).toISOString();
      await dataStore.updateUser(target.id, (current) => {
        current.status = 'restricted';
        current.mutedUntil = mutedUntil;
        current.restrictedUntil = restrictedUntil;
        current.kickedUntil = kickedUntil;
        current.restrictionReason = 'Independent action test';
      });

      const unmuted = await request(app)
        .post(`/api/moderation/users/${target.id}/unmute`)
        .set('Authorization', `Bearer ${token}`);
      expect(unmuted.status).toBe(200);
      expect(unmuted.body.user).toMatchObject({
        status: 'restricted',
        restrictedUntil,
        kickedUntil,
      });
      expect(unmuted.body.user.mutedUntil).toBeUndefined();

      const unrestricted = await request(app)
        .post(`/api/moderation/users/${target.id}/unrestrict`)
        .set('Authorization', `Bearer ${token}`);
      expect(unrestricted.status).toBe(200);
      expect(unrestricted.body.user.status).toBe('active');
      expect(unrestricted.body.user.kickedUntil).toBe(kickedUntil);

      const unkicked = await request(app)
        .post(`/api/moderation/users/${target.id}/unkick`)
        .set('Authorization', `Bearer ${token}`);
      expect(unkicked.status).toBe(200);
      expect(unkicked.body.user.kickedUntil).toBeUndefined();
      const restoredLogin = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' });
      expect(restoredLogin.status).toBe(200);

      await dataStore.updateUser(target.id, (current) => {
        current.status = 'restricted';
        current.mutedUntil = mutedUntil;
        current.restrictedUntil = restrictedUntil;
        current.kickedUntil = kickedUntil;
      });
      const banned = await request(app)
        .post(`/api/moderation/users/${target.id}/ban`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Ban supersedes earlier temporary actions' });
      expect(banned.status).toBe(200);
      expect(banned.body.user).toMatchObject({ status: 'banned' });
      expect(banned.body.user.mutedUntil).toBeUndefined();
      expect(banned.body.user.restrictedUntil).toBeUndefined();
      expect(banned.body.user.kickedUntil).toBeUndefined();

      const unbanned = await request(app)
        .post(`/api/moderation/users/${target.id}/unban`)
        .set('Authorization', `Bearer ${token}`);
      expect(unbanned.status).toBe(200);
      expect(unbanned.body.user.status).toBe('active');
      expect(unbanned.body.user.mutedUntil).toBeUndefined();
      expect(unbanned.body.user.restrictedUntil).toBeUndefined();
      expect(unbanned.body.user.kickedUntil).toBeUndefined();
      const unbannedLogin = await request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' });
      expect(unbannedLogin.status).toBe(200);
    } finally {
      await dataStore.updateUser(target.id, (current) => {
        current.status = original.status;
        if (original.mutedUntil) current.mutedUntil = original.mutedUntil;
        else delete current.mutedUntil;
        if (original.restrictedUntil) {
          current.restrictedUntil = original.restrictedUntil;
        } else delete current.restrictedUntil;
        if (original.kickedUntil) current.kickedUntil = original.kickedUntil;
        else delete current.kickedUntil;
        if (original.restrictionReason) {
          current.restrictionReason = original.restrictionReason;
        } else delete current.restrictionReason;
      });
    }
  });

  it('unsets cleared moderation and optional profile media fields in MongoDB updates', () => {
    const user = dataStore.getUserByUsername('mira');
    if (!user) throw new Error('Expected the login user to exist');
    const restoredUser = { ...user };
    delete restoredUser.mutedUntil;
    delete restoredUser.restrictedUntil;
    delete restoredUser.kickedUntil;
    delete restoredUser.restrictionReason;

    const operation = createUserPersistenceUpdate(restoredUser);
    expect(operation.update.$unset).toEqual({
      mutedUntil: 1,
      restrictedUntil: 1,
      kickedUntil: 1,
      restrictionReason: 1,
      bgm: 1,
      avatarCrop: 1,
    });
  });

  it('schedules account deletion for seven days and allows cancellation', async () => {
    const user = dataStore.getUserByUsername('mira');
    if (!user) throw new Error('Expected the login user to exist');
    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      role: user.role,
      isGuest: false,
      authVersion: user.authVersion ?? 0,
    });
    const original = {
      deletionRequestedAt: user.deletionRequestedAt,
      deletionScheduledAt: user.deletionScheduledAt,
    };

    try {
      await dataStore.updateUser(user.id, (current) => {
        delete current.deletionRequestedAt;
        delete current.deletionScheduledAt;
      });
      const response = await request(app)
        .delete('/api/users/me/account')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'YazhiDemo!2026',
          confirmation: 'DELETE',
        });
      expect(response.status).toBe(200);
      expect(response.body.status).toBe('scheduled');
      const requestedAt = Date.parse(response.body.user.deletionRequestedAt);
      const scheduledAt = Date.parse(response.body.user.deletionScheduledAt);
      expect(scheduledAt - requestedAt).toBe(7 * 24 * 60 * 60 * 1000);

      const cancelled = await request(app)
        .post('/api/users/me/account/cancel-deletion')
        .set('Authorization', `Bearer ${token}`);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.status).toBe('cancelled');
      expect(cancelled.body.user.deletionScheduledAt).toBeUndefined();
    } finally {
      await dataStore.updateUser(user.id, (current) => {
        if (original.deletionRequestedAt) {
          current.deletionRequestedAt = original.deletionRequestedAt;
        } else delete current.deletionRequestedAt;
        if (original.deletionScheduledAt) {
          current.deletionScheduledAt = original.deletionScheduledAt;
        } else delete current.deletionScheduledAt;
      });
    }
  });
});
