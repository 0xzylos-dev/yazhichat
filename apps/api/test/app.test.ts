import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp, isAllowedOrigin } from '../src/app.js';
import {
  createSeedPublicMessages,
  createSeedUsers,
} from '../src/store/seedData.js';

describe('CORS origin policy', () => {
  const allowedOrigins = new Set([
    'https://yazhichat.pages.dev',
    'https://yazhichat.in',
  ]);

  it('allows both the Pages and custom domain origins', () => {
    expect(isAllowedOrigin('https://yazhichat.pages.dev', allowedOrigins)).toBe(
      true,
    );
    expect(isAllowedOrigin('https://yazhichat.in', allowedOrigins)).toBe(true);
  });

  it('rejects origins that are not configured', () => {
    expect(isAllowedOrigin('https://other.example', allowedOrigins)).toBe(
      false,
    );
  });
});

describe('avatar ring verification seed data', () => {
  it('creates users and lounge messages for each ring color group', () => {
    const users = createSeedUsers();
    const demoUsers = users.filter((user) =>
      user.id.startsWith('usr_avatar_test_') && !user.id.includes('_vip_'),
    );
    const messages = createSeedPublicMessages(users).filter((message) =>
      message.id.startsWith('pub_seed_avatar_ring_'),
    );

    expect(demoUsers.map((user) => user.gender)).toEqual([
      'MAN',
      'MAN',
      'WOMAN',
      'WOMAN',
      'NON_BINARY',
      'PREFER_NOT_TO_SAY',
    ]);
    expect(messages.map((message) => message.senderId)).toEqual(
      demoUsers.map((user) => user.id),
    );
    expect(messages.map((message) => message.senderGender)).toEqual(
      demoUsers.map((user) => user.gender),
    );
  });
});

describe('health endpoints', () => {
  afterEach(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it('reports liveness independently of database availability', async () => {
    const response = await request(createApp()).get('/api/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('reports not-ready until MongoDB is connected', async () => {
    const response = await request(createApp()).get('/api/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'not_ready',
      checks: { database: 'disconnected' },
    });
  });
});
