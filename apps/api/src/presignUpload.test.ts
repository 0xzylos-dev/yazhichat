import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { dataStore } from './store/dataStore.js';
import {
  signUploadCommitToken,
  verifyUploadCommitToken,
} from './storage/mediaStorage.js';

describe('Presigned R2 upload endpoints & fallback', async () => {
  process.env.STORAGE_MODE = 'memory';
  await dataStore.init(false);
  const app = createApp();

  async function registerAndLogin(username: string, email: string) {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/register')
      .send({
        username,
        email,
        password: 'password123',
        ageRange: '25-34',
        gender: 'WOMAN',
        confirmAdult: true,
      })
      .expect(201);
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ identifier: email, password: 'password123' })
      .expect(200);
    return {
      agent,
      token: loginRes.body.token as string,
      userId: loginRes.body.user.id as string,
    };
  }

  it('returns proxy fallback for valid chat media presign and enforces validation rules', async () => {
    const { agent, token } = await registerAndLogin(
      'presign_chat_user',
      'presign_chat@example.com',
    );

    const validRes = await agent
      .post('/api/chat/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mimeType: 'image/webp',
        sizeBytes: 120_000,
        purpose: 'public-chat',
      })
      .expect(200);
    expect(validRes.body).toEqual({ mode: 'proxy' });

    await agent
      .post('/api/chat/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mimeType: 'application/x-msdownload',
        sizeBytes: 1024,
      })
      .expect(415);

    await agent
      .post('/api/chat/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mimeType: 'audio/mpeg',
        sizeBytes: 100_000,
        purpose: 'community-feed',
      })
      .expect(415);

    await agent
      .post('/api/chat/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mimeType: 'image/png',
        sizeBytes: 5 * 1024 * 1024 + 1,
        purpose: 'public-chat',
      })
      .expect(413);
  });

  it('verifies signed commit tokens and prevents cross-user or tampered commits', async () => {
    const userA = await registerAndLogin(
      'presign_owner_a',
      'presign_a@example.com',
    );
    const userB = await registerAndLogin(
      'presign_owner_b',
      'presign_b@example.com',
    );

    const commitToken = signUploadCommitToken({
      id: 'med_presign_test_1',
      ownerId: userA.userId,
      scope: 'public_chat',
      objectKey: 'public-chat/med_presign_test_1.webp',
      publicUrl: 'https://cdn.example.com/public-chat/med_presign_test_1.webp',
      mimeType: 'image/webp',
      sizeBytes: 42_000,
    });

    expect(verifyUploadCommitToken(commitToken)?.ownerId).toBe(userA.userId);
    expect(verifyUploadCommitToken(`${commitToken}tamper`)).toBeNull();

    // User B cannot commit User A's upload token
    await userB.agent
      .post('/api/chat/media/commit')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ commitToken, title: 'photo.webp' })
      .expect(400);

    // User A can commit their own signed upload token
    const commitRes = await userA.agent
      .post('/api/chat/media/commit')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ commitToken, title: 'photo.webp' })
      .expect(201);
    expect(commitRes.body.attachment).toEqual({
      id: 'med_presign_test_1',
      url: 'https://cdn.example.com/public-chat/med_presign_test_1.webp',
      title: 'photo.webp',
      mimeType: 'image/webp',
      sizeBytes: 42_000,
    });
  });

  it('enforces user media permissions and commits avatar updates via /me/media/commit', async () => {
    const { agent, token, userId } = await registerAndLogin(
      'presign_profile_u',
      'presign_profile@example.com',
    );

    // Registered user can presign avatar (proxy fallback when R2 is unset)
    const avatarPresign = await agent
      .post('/api/users/me/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mediaType: 'avatar',
        mimeType: 'image/png',
        sizeBytes: 250_000,
      })
      .expect(200);
    expect(avatarPresign.body).toEqual({ mode: 'proxy' });

    // Registered user cannot presign BGM (requires Ranked+)
    await agent
      .post('/api/users/me/media/presign')
      .set('Authorization', `Bearer ${token}`)
      .send({
        mediaType: 'bgm',
        mimeType: 'audio/mpeg',
        sizeBytes: 500_000,
      })
      .expect(403);

    // Valid avatar commit updates user profile
    const avatarToken = signUploadCommitToken({
      id: 'av_presign_test_1',
      ownerId: userId,
      scope: 'avatar',
      objectKey: 'profile-avatars/av_presign_test_1.png',
      publicUrl:
        'https://cdn.example.com/profile-avatars/av_presign_test_1.png',
      mimeType: 'image/png',
      sizeBytes: 250_000,
    });

    const commitRes = await agent
      .post('/api/users/me/media/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({ commitToken: avatarToken })
      .expect(200);
    expect(commitRes.body.user.avatarUrl).toBe(
      'https://cdn.example.com/profile-avatars/av_presign_test_1.png',
    );
  });
});
