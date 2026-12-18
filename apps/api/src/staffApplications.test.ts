import request from 'supertest';
import type { Server } from 'socket.io';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { signSessionToken } from './domain/security.js';
import { dataStore } from './store/dataStore.js';
import { deletePrivateStaffApplicationAudio } from './storage/mediaStorage.js';

function recordingWav(seconds: number): Buffer {
  const dataBytes = seconds * 16_000;
  const audio = Buffer.alloc(44 + dataBytes);
  audio.write('RIFF', 0);
  audio.writeUInt32LE(36 + dataBytes, 4);
  audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(8_000, 24);
  audio.writeUInt32LE(16_000, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write('data', 36);
  audio.writeUInt32LE(dataBytes, 40);
  return audio;
}

const applicationEvents: Array<{
  room: string;
  event: string;
  payload: unknown;
}> = [];
const app = createApp({
  to: (room: string) => ({
    emit: (event: string, payload: unknown) => {
      applicationEvents.push({ room, event, payload });
      return true;
    },
  }),
  emit: () => true,
  in: () => ({ socketsLeave: () => undefined }),
} as unknown as Server);

function tokenFor(userId: string): string {
  const user = dataStore.getUserById(userId);
  if (!user) throw new Error(`Missing seeded user ${userId}`);
  return signSessionToken({
    sub: user.id,
    username: user.username,
    role: user.role,
    isGuest: false,
    authVersion: user.authVersion ?? 0,
  });
}

describe('Staff applications', () => {
  beforeAll(async () => {
    await dataStore.init(false);
  });

  it('keeps recordings private and lets only the owner review without changing the user role', async () => {
    const originalSettings = structuredClone(dataStore.getSiteSettings());
    expect(originalSettings.staffApplicationsEnabled).toBe(false);
    const ownerToken = tokenFor('usr_owner');
    const adminToken = tokenFor('usr_admin');
    const applicantToken = tokenFor('usr_reg_1');
    const guestToken = signSessionToken({
      sub: 'guest_staff_application_test',
      username: 'Guest',
      role: 'GUEST',
      isGuest: true,
    });
    let applicationId: string | undefined;

    try {
      const settings = {
        ...originalSettings,
        staffApplicationsEnabled: true,
        staffApplicationVacancies: {
          ADMIN: 0,
          MODERATOR: 1,
          PATROL: 0,
          RJ: 0,
          DJ: 0,
        },
      };
      const ownerUpdate = await request(app)
        .put('/api/moderation/config/site')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(settings);
      expect(ownerUpdate.status).toBe(200);

      const adminUpdate = await request(app)
        .put('/api/moderation/config/site')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...settings,
          staffApplicationsEnabled: false,
        });
      expect(adminUpdate.status).toBe(403);

      const ownerSubmission = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/webm')
        .set('X-Staff-Role', 'MODERATOR')
        .set('X-Recording-Duration', '2')
        .send(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
      expect(ownerSubmission.status).toBe(403);

      const guestSubmission = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${guestToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/webm')
        .set('X-Staff-Role', 'MODERATOR')
        .set('X-Recording-Duration', '2')
        .send(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
      expect(guestSubmission.status).toBe(403);

      const noVacancy = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/wav')
        .set('X-Staff-Role', 'DJ')
        .set('X-Recording-Duration', '2')
        .send(recordingWav(2));
      expect(noVacancy.status).toBe(409);

      const audio = recordingWav(2);
      const submission = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/wav')
        .set('X-Staff-Role', 'MODERATOR')
        .set('X-Recording-Duration', '2')
        .send(audio);
      expect(submission.status).toBe(201);
      applicationId = submission.body.application.id as string;
      expect(
        applicationEvents.some(
          (event) =>
            event.room === 'user:usr_owner' &&
            event.event === 'staff-application:received',
        ),
      ).toBe(true);

      const applicantAudio = await request(app)
        .get(`/api/staff-applications/${applicationId}/audio`)
        .set('Authorization', `Bearer ${applicantToken}`);
      expect(applicantAudio.status).toBe(403);

      const ownerInbox = await request(app)
        .get('/api/staff-applications')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(ownerInbox.status).toBe(200);
      expect(ownerInbox.body.applications[0].status).toBe('pending');
      expect(ownerInbox.body.applications[0].applicant.id).toBe('usr_reg_1');

      const ownerAudio = await request(app)
        .get(`/api/staff-applications/${applicationId}/audio`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(ownerAudio.status).toBe(200);
      expect(ownerAudio.headers['content-type']).toContain('audio/wav');
      expect(ownerAudio.body).toEqual(audio);

      const review = await request(app)
        .post(`/api/staff-applications/${applicationId}/review`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ decision: 'approved', note: 'Approved for manual role setup' });
      expect(review.status).toBe(400);

      const greenZone = await request(app)
        .post(`/api/staff-applications/${applicationId}/review`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ decision: 'green_zone', note: 'Strong candidate' });
      expect(greenZone.status).toBe(200);
      expect(greenZone.body.application.status).toBe('green_zone');
      expect(dataStore.getUserById('usr_reg_1')?.role).toBe('REGISTERED');

      const mine = await request(app)
        .get('/api/staff-applications/mine')
        .set('Authorization', `Bearer ${applicantToken}`);
      expect(mine.body.application.status).toBe('green_zone');

      const waitingList = await request(app)
        .post(`/api/staff-applications/${applicationId}/review`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ decision: 'waiting_list', note: '' });
      expect(waitingList.status).toBe(200);
      expect(waitingList.body.application.status).toBe('waiting_list');

      const reject = await request(app)
        .post(`/api/staff-applications/${applicationId}/review`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ decision: 'rejected', note: '' });
      expect(reject.status).toBe(200);
      expect(reject.body.application.status).toBe('rejected');
      expect(dataStore.getUserById('usr_reg_1')?.role).toBe('REGISTERED');

      const archive = await request(app)
        .delete(`/api/staff-applications/${applicationId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(archive.status).toBe(409);
    } finally {
      if (applicationId) {
        const submission = dataStore.getStaffApplicationSubmission(applicationId);
        if (submission) {
          await deletePrivateStaffApplicationAudio(
            submission.audioId,
            submission.audioKey,
            'audio/wav',
          );
          await dataStore.deleteStaffApplicationSubmission(applicationId);
        }
      }
      await dataStore.updateSiteSettings(originalSettings);
    }
  });

  it('rejects recordings that exceed the duration or size limits', async () => {
    const originalSettings = structuredClone(dataStore.getSiteSettings());
    const applicantToken = tokenFor('usr_reg_2');
    try {
      await dataStore.updateSiteSettings({
        ...originalSettings,
        staffApplicationsEnabled: true,
        staffApplicationVacancies: {
          ...originalSettings.staffApplicationVacancies,
          RJ: 2,
        },
      });

      const audio = Buffer.concat([
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
        Buffer.alloc(1024),
      ]);
      const tooLong = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/webm')
        .set('X-Staff-Role', 'RJ')
        .set('X-Recording-Duration', '121')
        .send(audio);
      expect(tooLong.status).toBe(400);

      const oversized = Buffer.alloc(10 * 1024 * 1024 + 1);
      const tooLarge = await request(app)
        .post('/api/staff-applications')
        .set('Authorization', `Bearer ${applicantToken}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/webm')
        .set('X-Staff-Role', 'RJ')
        .set('X-Recording-Duration', '2')
        .send(oversized);
      expect(tooLarge.status).toBe(413);
    } finally {
      await dataStore.updateSiteSettings(originalSettings);
    }
  });
});
