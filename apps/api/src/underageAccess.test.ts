import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { config } from './config.js';
import { verifySessionToken } from './domain/security.js';
import {
  createSignedDeviceCookie,
  hashDeviceIdentifier,
  readSignedDeviceCookie,
  resolveDeviceHash,
} from './domain/underage.js';
import { dataStore } from './store/dataStore.js';

const app = createApp();

describe('Underage access controls', () => {
  beforeAll(async () => {
    await dataStore.init(false);
  });

  it('requires age and gender at registration and guest access', async () => {
    const suffix = Date.now().toString().slice(-8);
    const registration = await request(app)
      .post('/api/auth/register')
      .send({
        username: `age${suffix}`,
        email: `agecheck${suffix}@example.test`,
        password: 'StrongPass123',
        ageRange: '25-34',
        gender: 'NON_BINARY',
      });

    expect(registration.status).toBe(201);
    expect(registration.body.user.ageRange).toBe('25-34');
    expect(registration.body.user.gender).toBe('NON_BINARY');
    expect(registration.body.user.username).toBe(`age${suffix}`);
    expect(registration.body.user.streakDays).toBe(0);
    expect(registration.body.user).not.toHaveProperty('displayName');
    const tokenPayload = verifySessionToken(
      registration.body.token as string,
    );
    const cookieHeader = registration.headers['set-cookie']?.[0];
    const deviceId = readSignedDeviceCookie(
      cookieHeader,
      config.SESSION_SECRET,
    );
    expect(tokenPayload?.deviceHash).toBe(
      hashDeviceIdentifier(deviceId ?? undefined),
    );
    expect(tokenPayload?.deviceHash).toEqual(expect.any(String));

    const deviceBlockLookup = vi.spyOn(
      dataStore,
      'getActiveUnderageDeviceBlock',
    );
    try {
      const authenticatedRequest = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${registration.body.token as string}`);
      expect(authenticatedRequest.status).toBe(200);
      expect(deviceBlockLookup).toHaveBeenCalledWith(
        tokenPayload?.deviceHash,
      );
    } finally {
      deviceBlockLookup.mockRestore();
    }

    const missingDemographics = await request(app)
      .post('/api/auth/guest')
      .send({ nickname: 'Missing details' });
    expect(missingDemographics.status).toBe(400);

    const guest = await request(app)
      .post('/api/auth/guest')
      .send({
        nickname: 'Adult guest',
        ageRange: '18-24',
        gender: 'PREFER_NOT_TO_SAY',
      });
    expect(guest.status).toBe(200);
    expect(guest.body.user.username).toBe('Adult guest');
    expect(guest.body.user).not.toHaveProperty('displayName');
    expect(guest.body.user.ageRange).toBe('18-24');
    expect(guest.body.user.gender).toBe('PREFER_NOT_TO_SAY');

    const guestMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${guest.body.token as string}`);
    expect(guestMe.body.user.ageRange).toBe('18-24');
    expect(guestMe.body.user.gender).toBe('PREFER_NOT_TO_SAY');
  });

  it('allows internal spaces in registered usernames but rejects edge spaces', async () => {
    const suffix = Date.now().toString().slice(-8);
    const registration = await request(app)
      .post('/api/auth/register')
      .send({
        username: `New User${suffix}`,
        email: `spaced${suffix}@example.test`,
        password: 'StrongPass123',
        ageRange: '25-34',
        gender: 'NON_BINARY',
      });

    expect(registration.status).toBe(201);
    expect(registration.body.user.username).toBe(`new user${suffix}`);

    for (const [edgeSpacedUsername, emailPrefix] of [
      [` Leading${suffix}`, 'leading'],
      [`Trailing${suffix} `, 'trailing'],
    ]) {
      const invalid = await request(app)
        .post('/api/auth/register')
        .send({
          username: edgeSpacedUsername,
          email: `${emailPrefix}${suffix}@example.test`,
          password: 'StrongPass123',
          ageRange: '25-34',
          gender: 'NON_BINARY',
        });

      expect(invalid.status).toBe(400);
    }
  });

  it('rejects tampered signed device cookies', () => {
    const secret = 'test-secret-for-underage-cookie';
    const issued = createSignedDeviceCookie(secret);
    const signature = issued.cookieValue.slice(issued.deviceId.length + 1);
    const tamperedSignature = `${signature.startsWith('a') ? 'b' : 'a'}${signature.slice(1)}`;

    expect(
      readSignedDeviceCookie(
        `yazhichat_device=${issued.cookieValue}`,
        secret,
      ),
    ).toBe(issued.deviceId);
    expect(
      readSignedDeviceCookie(
        `yazhichat_device=${issued.deviceId}.${tamperedSignature}`,
        secret,
      ),
    ).toBeNull();
  });

  it('resolves the signed session device identity when the cookie is unavailable', () => {
    const secret = 'test-secret-for-underage-cookie';
    const deviceHash = 'a'.repeat(64);

    expect(resolveDeviceHash(undefined, secret, deviceHash)).toBe(deviceHash);
    expect(resolveDeviceHash(undefined, secret)).toBeNull();
  });

  it('permanently blocks a confirmed underage device until owner restoration', async () => {
    const underageAgent = request.agent(app);
    const ownerAgent = request.agent(app);
    const confirmation = await underageAgent
      .post('/api/auth/underage-block')
      .send({ source: 'guest', confirmed: true });

    expect(confirmation.status).toBe(403);
    expect(confirmation.body.status).toBe('underage_banned');
    expect(confirmation.body.permanent).toBe(true);
    expect(confirmation.headers['set-cookie']?.[0]).toContain('HttpOnly');

    const blockedGuest = await underageAgent
      .post('/api/auth/guest')
      .set('X-Device-ID', '22222222-2222-4222-8222-222222222222')
      .send({
        nickname: 'Underage guest',
        ageRange: '18-24',
        gender: 'WOMAN',
      });
    expect(blockedGuest.status).toBe(403);
    expect(blockedGuest.body.status).toBe('underage_banned');

    const blockedRegistration = await underageAgent
      .post('/api/auth/register')
      .send({
        username: 'blockedadult',
        email: 'blockedadult@example.test',
        password: 'StrongPass123',
        ageRange: '18-24',
        gender: 'WOMAN',
      });
    expect(blockedRegistration.status).toBe(403);
    expect(blockedRegistration.body.status).toBe('underage_banned');

    const blockedApi = await underageAgent.get('/api/health/live');
    expect(blockedApi.status).toBe(403);
    expect(blockedApi.body.status).toBe('underage_banned');

    const ownerLogin = await ownerAgent
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = ownerLogin.body.token as string;
    const blocks = await ownerAgent
      .get('/api/moderation/underage-blocks')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blocks.status).toBe(200);
    const block = blocks.body.blocks[0] as {
      id: string;
      source: string;
      createdAt: string;
    };
    expect(block.source).toBe('guest');
    expect(blocks.body.blocks[0]).not.toHaveProperty('deviceHash');

    const restored = await ownerAgent
      .post(`/api/moderation/underage-blocks/${block.id}/restore`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(restored.status).toBe(200);

    const accessCheck = await underageAgent.get('/api/auth/access-check');
    expect(accessCheck.status).toBe(200);
    expect(accessCheck.body.access).toBe('allowed');

    const restoredGuest = await underageAgent
      .post('/api/auth/guest')
      .send({
        nickname: 'Restored guest',
        ageRange: '18-24',
        gender: 'WOMAN',
      });
    expect(restoredGuest.status).toBe(200);
  });
});
