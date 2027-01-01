import request from 'supertest';
import type { Server } from 'socket.io';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { config } from './config.js';
import { resetMediaUploadLimiterForTests } from './routes/chat.js';
import {
  PrivateConversationModel,
  PrivateMessageModel,
  PublicMessageModel,
} from './models/mongoose.js';
import { getLevelProgress } from './domain/levels.js';
import { verifySessionToken } from './domain/security.js';
import {
  DEFAULT_PERMISSION_MATRIX,
  getPermissionsForRole,
  hasPermission,
  mergePermissionMatrixWithDefaults,
} from './domain/permissions.js';
import { AUTHORITY_LEVEL } from './domain/types.js';
import {
  getMillisecondsUntilPublicLoungeMidnight,
  getPublicLoungeDateKey,
} from './realtime/loungeDay.js';
import {
  isLikeEligibleMessage,
  PublicRoomState,
  publicRoom,
} from './realtime/publicRoom.js';
import {
  DataStore,
  dataStore,
  createUserPersistenceUpdate,
  mergeAchievementsWithDefaults,
  toPublicUser,
} from './store/dataStore.js';
import {
  createSeedPublicMessages,
  createSeedUsers,
  SEED_ACHIEVEMENTS,
} from './store/seedData.js';

const app = createApp();

describe('YazhiChat API architecture & permissions', () => {
  beforeEach(() => resetMediaUploadLimiterForTests());
  beforeAll(async () => {
    await dataStore.init(false);
    publicRoom.seed(dataStore.listUsers());
  });

  it('applies last-seen privacy only to owner and staff accounts', () => {
    const target = dataStore.getUserById('usr_reg_1');
    const viewer = dataStore.getUserById('usr_reg_2');
    if (!target || !viewer) {
      throw new Error('Expected seeded registered users');
    }

    const legacyPrivateTarget = {
      ...target,
      profilePrivacy: {
        showAge: target.profilePrivacy?.showAge ?? true,
        showGender: target.profilePrivacy?.showGender ?? true,
        showLocation: target.profilePrivacy?.showLocation ?? true,
        showFriends: target.profilePrivacy?.showFriends ?? true,
        showGifts: target.profilePrivacy?.showGifts ?? true,
        showLastSeen: false,
      },
    };

    expect(
      toPublicUser(legacyPrivateTarget, viewer.id, viewer.role).lastActiveAt,
    ).toBe(target.lastActiveAt);
    expect(
      toPublicUser(legacyPrivateTarget, viewer.id, 'OWNER').lastActiveAt,
    ).toBe(target.lastActiveAt);
    const privateStaffTarget = {
      ...legacyPrivateTarget,
      role: 'ADMIN' as const,
    };
    expect(
      toPublicUser(privateStaffTarget, viewer.id, viewer.role).lastActiveAt,
    ).toBe('');
    expect(
      toPublicUser(privateStaffTarget, viewer.id, 'OWNER').lastActiveAt,
    ).toBe(target.lastActiveAt);
    const visibleStaffTarget = {
      ...privateStaffTarget,
      profilePrivacy: {
        ...privateStaffTarget.profilePrivacy,
        showLastSeen: true,
      },
    };
    expect(
      toPublicUser(visibleStaffTarget, viewer.id, viewer.role).lastActiveAt,
    ).toBe(target.lastActiveAt);

    const privateOwnerTarget = {
      ...legacyPrivateTarget,
      role: 'OWNER' as const,
    };
    expect(
      toPublicUser(privateOwnerTarget, viewer.id, viewer.role).lastActiveAt,
    ).toBe('');
    expect(
      toPublicUser(privateOwnerTarget, privateOwnerTarget.id, 'OWNER')
        .lastActiveAt,
    ).toBe('');
    const visibleOwnerTarget = {
      ...privateOwnerTarget,
      profilePrivacy: {
        ...privateOwnerTarget.profilePrivacy,
        showLastSeen: true,
      },
    };
    expect(
      toPublicUser(visibleOwnerTarget, viewer.id, viewer.role).lastActiveAt,
    ).toBe(target.lastActiveAt);
    expect(
      toPublicUser(legacyPrivateTarget, viewer.id, 'GUEST').lastActiveAt,
    ).toBe('');
  });

  it('keeps an initial gold deposit from granting earned-gold achievements', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    await isolatedStore.updateUser('usr_owner', (owner) => {
      owner.gold = 1_000_000;
      owner.goldEarnedTotal = 0;
      owner.goldEarnedToday = 0;
      owner.goldMessageEarnedToday = 0;
      owner.validMessages = 0;
      owner.experiencePoints = 0;
      owner.rankingPoints = 0;
      owner.likesReceived = 0;
      owner.profileLikesReceived = 0;
      owner.gifsShared = 0;
      owner.streakDays = 0;
      owner.unlockedAchievements = [];
    });

    const owner = isolatedStore.getUserById('usr_owner');
    expect(owner).toBeDefined();
    expect(getLevelProgress(owner?.experiencePoints ?? 0).level).toBe(0);
    expect(owner?.unlockedAchievements).not.toContain('gold_250');
    expect(owner?.unlockedAchievements).not.toContain('gold_1000');
    expect(owner?.unlockedAchievements).not.toContain('gold_5000');
    expect(owner?.unlockedAchievements).not.toContain('gold_10000');
  });

  it('merges new default achievements without losing saved customizations', () => {
    const baseAchievement = SEED_ACHIEVEMENTS.find(
      (achievement) => achievement.id === 'likes_25',
    );
    if (!baseAchievement) {
      throw new Error('Expected the default likes_25 achievement');
    }
    const customizedDefault = {
      ...baseAchievement,
      title: 'Customized applause',
    };
    const customAchievement = {
      ...baseAchievement,
      id: 'custom_achievement',
      title: 'Custom achievement',
    };
    const retiredAchievement = {
      ...baseAchievement,
      id: 'likes_50',
      title: 'Temporary combined-like milestone',
    };

    const merged = mergeAchievementsWithDefaults([
      customizedDefault,
      customAchievement,
      retiredAchievement,
    ]);

    expect(merged).toHaveLength(SEED_ACHIEVEMENTS.length + 1);
    expect(merged.find(({ id }) => id === customizedDefault.id)?.title).toBe(
      'Customized applause',
    );
    expect(merged.find(({ id }) => id === customAchievement.id)).toEqual(
      customAchievement,
    );
    expect(merged.some(({ id }) => id === retiredAchievement.id)).toBe(false);
    expect(merged.map(({ id }) => id)).toEqual(
      expect.arrayContaining(SEED_ACHIEVEMENTS.map(({ id }) => id)),
    );
  });

  it('unsets optional profile media fields from MongoDB when removed', () => {
    const user = createSeedUsers()[0];
    if (!user) throw new Error('Expected a seeded user');
    delete user.bgm;
    delete user.avatarCrop;

    const { update } = createUserPersistenceUpdate(user);

    expect(update.$unset?.bgm).toBe(1);
    expect(update.$set).not.toHaveProperty('bgm');
    expect(update.$unset?.avatarCrop).toBe(1);
    expect(update.$set).not.toHaveProperty('avatarCrop');
  });

  it('migrates saved permission matrices for Patrol and kick permissions', () => {
    const savedMatrix = DEFAULT_PERMISSION_MATRIX.filter(
      (entry) => entry.key !== 'moderation:kick',
    ).map((entry) => ({
      ...entry,
      allowedRoles: entry.allowedRoles.filter((role) => role !== 'PATROL'),
    }));
    const merged = mergePermissionMatrixWithDefaults(savedMatrix);
    const reportsPermission = merged.find(
      (entry) => entry.key === 'moderation:reports',
    );
    const mutePermission = merged.find(
      (entry) => entry.key === 'moderation:mute',
    );
    const kickPermission = merged.find(
      (entry) => entry.key === 'moderation:kick',
    );
    const warnPermission = merged.find(
      (entry) => entry.key === 'moderation:warn',
    );

    expect(reportsPermission?.allowedRoles).toContain('PATROL');
    expect(mutePermission?.allowedRoles).toContain('PATROL');
    expect(warnPermission?.allowedRoles).toEqual([
      'OWNER',
      'ADMIN',
      'MODERATOR',
    ]);
    expect(kickPermission?.allowedRoles).toEqual([
      'OWNER',
      'ADMIN',
      'MODERATOR',
    ]);
  });

  it('orders the new membership ranks below Patrol and migrates Ranked permissions', () => {
    expect(AUTHORITY_LEVEL.PATROL).toBeGreaterThan(AUTHORITY_LEVEL.PREMIUM);
    expect(AUTHORITY_LEVEL.PATROL).toBeGreaterThan(AUTHORITY_LEVEL.RJ);
    expect(AUTHORITY_LEVEL.RJ).toBe(AUTHORITY_LEVEL.DJ);
    expect(AUTHORITY_LEVEL.DJ).toBeGreaterThan(AUTHORITY_LEVEL.PREMIUM);
    expect(AUTHORITY_LEVEL.PREMIUM).toBeGreaterThan(
      AUTHORITY_LEVEL.YAZHI_SHARKS,
    );
    expect(AUTHORITY_LEVEL.YAZHI_SHARKS).toBeGreaterThan(
      AUTHORITY_LEVEL.YAZHI_QUEENS,
    );
    expect(AUTHORITY_LEVEL.YAZHI_QUEENS).toBeGreaterThan(AUTHORITY_LEVEL.VIP);
    expect(AUTHORITY_LEVEL.VIP).toBeGreaterThan(AUTHORITY_LEVEL.RANKED);
    expect(AUTHORITY_LEVEL.RANKED).toBeGreaterThan(AUTHORITY_LEVEL.REGISTERED);
    expect(AUTHORITY_LEVEL.REGISTERED).toBeGreaterThan(AUTHORITY_LEVEL.GUEST);

    const savedMatrix = DEFAULT_PERMISSION_MATRIX.map((entry) => ({
      ...entry,
      allowedRoles: entry.allowedRoles.filter(
        (role) =>
          !['PREMIUM', 'YAZHI_SHARKS', 'YAZHI_QUEENS', 'VIP'].includes(role),
      ),
    }));
    const merged = mergePermissionMatrixWithDefaults(savedMatrix);
    const chatPermission = merged.find(
      (entry) => entry.key === 'public_chat:send',
    );
    const moderationPermission = merged.find(
      (entry) => entry.key === 'moderation:reports',
    );

    expect(chatPermission?.allowedRoles).toContain('PREMIUM');
    expect(chatPermission?.allowedRoles).toContain('YAZHI_SHARKS');
    expect(chatPermission?.allowedRoles).toContain('YAZHI_QUEENS');
    expect(chatPermission?.allowedRoles).toContain('VIP');
    expect(moderationPermission?.allowedRoles).not.toContain('PREMIUM');
  });

  it('seeds two test users for each new rank badge', () => {
    const badgeTestUsers = createSeedUsers().filter((user) =>
      user.id.startsWith('usr_avatar_test_'),
    );

    for (const role of [
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
    ] as const) {
      expect(badgeTestUsers.filter((user) => user.role === role)).toHaveLength(
        2,
      );
    }
  });

  it('seeds three Main Lounge messages for every badge rank', () => {
    const users = createSeedUsers();
    const messages = createSeedPublicMessages(users);
    const roles = [
      'OWNER',
      'ADMIN',
      'MODERATOR',
      'PATROL',
      'RJ',
      'DJ',
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
      'RANKED',
      'REGISTERED',
      'GUEST',
    ] as const;

    expect(messages).toHaveLength(roles.length * 3);
    for (const role of roles) {
      expect(users.some((user) => user.role === role)).toBe(true);
      expect(
        messages.filter((message) => message.senderRole === role),
      ).toHaveLength(3);
    }
    expect(
      messages.every((message) =>
        users.some(
          (user) =>
            user.id === message.senderId && user.role === message.senderRole,
        ),
      ),
    ).toBe(true);
  });

  it('seeds Radio Jacky as the RJ FM-control test user', () => {
    const rjUser = createSeedUsers().find((user) => user.id === 'usr_rj_test');

    expect(rjUser).toMatchObject({
      username: 'rj_jacky',
      role: 'RJ',
    });
  });

  describe('female account voice verification', () => {
    it('requires an active challenge, restricts review to owner/admin, and removes audio after approval', async () => {
      const suffix = Date.now().toString(36);
      const registration = await request(app)
        .post('/api/auth/register')
        .send({
          username: `voice${suffix}`,
          email: `voice-${suffix}@example.test`,
          password: 'voice-check-password',
          ageRange: '25-34',
          gender: 'WOMAN',
        });
      expect(registration.status).toBe(201);
      expect(registration.body.user.femaleVerificationStatus).toBe(
        'unverified',
      );
      const userToken = registration.body.token as string;

      const deniedList = await request(app)
        .get('/api/verification/pending')
        .set('Authorization', `Bearer ${userToken}`);
      expect(deniedList.status).toBe(403);

      const challenge = await request(app)
        .post('/api/verification/challenge')
        .set('Authorization', `Bearer ${userToken}`);
      expect(challenge.status).toBe(200);
      expect(challenge.body.phrase).toContain('My code is');
      expect(challenge.body.language).toBe('en');

      const tamilChallenge = await request(app)
        .post('/api/verification/challenge')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ language: 'ta' });
      expect(tamilChallenge.status).toBe(200);
      expect(tamilChallenge.body.language).toBe('ta');
      expect(tamilChallenge.body.phrase).toContain('என் குறியீடு');
      expect(tamilChallenge.body.challengeId).toBe(challenge.body.challengeId);

      const invalidChallenge = await request(app)
        .post('/api/verification/submission')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          challengeId: '00000000-0000-4000-8000-000000000000',
          audioBase64: 'a'.repeat(1_000),
          mimeType: 'audio/webm',
        });
      expect(invalidChallenge.status).toBe(400);

      const audio = Buffer.alloc(4_096, 0);
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).copy(audio);
      const submission = await request(app)
        .post('/api/verification/submission')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          challengeId: tamilChallenge.body.challengeId,
          audioBase64: audio.toString('base64'),
          mimeType: 'audio/webm',
        });
      expect(submission.status).toBe(201);
      expect(submission.body.status).toBe('pending');
      expect(
        dataStore.getUserById(registration.body.user.id)
          ?.femaleVerificationStatus,
      ).toBe('pending');

      const reusedChallenge = await request(app)
        .post('/api/verification/submission')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          challengeId: tamilChallenge.body.challengeId,
          audioBase64: audio.toString('base64'),
          mimeType: 'audio/webm',
        });
      expect(reusedChallenge.status).toBe(409);

      const ownerLogin = await request(app).post('/api/auth/login').send({
        identifier: 'zylos@gmail.com',
        password: '1234567890',
      });
      expect(ownerLogin.status).toBe(200);
      const ownerToken = ownerLogin.body.token as string;
      const pending = await request(app)
        .get('/api/verification/pending')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(pending.status).toBe(200);
      expect(pending.body.submissions).toHaveLength(1);
      expect(pending.body.submissions[0].audioBase64).toBe(
        audio.toString('base64'),
      );

      const submissionId = pending.body.submissions[0].id as string;
      const selfReview = await request(app)
        .post(`/api/verification/${submissionId}/review`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ decision: 'approve' });
      expect(selfReview.status).toBe(403);

      const reviewed = await request(app)
        .post(`/api/verification/${submissionId}/review`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ decision: 'approve', note: 'Challenge completed.' });
      expect(reviewed.status).toBe(200);
      expect(reviewed.body.status).toBe('verified');
      expect(reviewed.body.submission).not.toHaveProperty('audioBase64');

      const status = await request(app)
        .get('/api/verification/me')
        .set('Authorization', `Bearer ${userToken}`);
      expect(status.body.status).toBe('verified');
      expect(
        dataStore
          .listPendingFemaleVoiceVerificationSubmissions()
          .some((item) => item.id === submissionId),
      ).toBe(false);
    });
  });

  it('seeds a DJ account and DJ Main Lounge messages', () => {
    const djUser = createSeedUsers().find((user) => user.id === 'usr_dj_test');
    const djMessages = createSeedPublicMessages(createSeedUsers()).filter(
      (message) => message.senderRole === 'DJ',
    );

    expect(djUser).toMatchObject({
      username: 'dj_test',
      role: 'DJ',
    });
    expect(djMessages).toHaveLength(3);
    expect(djMessages.some((message) => message.text.includes('DJ'))).toBe(
      true,
    );
  });

  it('limits RJ permissions to FM control and ordinary public chat', () => {
    const rjPermissions = getPermissionsForRole('RJ');
    const djPermissions = getPermissionsForRole('DJ');
    const rjOnlySavedMatrix = DEFAULT_PERMISSION_MATRIX.map((entry) => ({
      ...entry,
      allowedRoles: entry.allowedRoles.filter((role) => role !== 'DJ'),
    }));
    const migratedPermissions =
      mergePermissionMatrixWithDefaults(rjOnlySavedMatrix);

    expect(hasPermission('RJ', 'fm:control')).toBe(true);
    expect(hasPermission('DJ', 'fm:control')).toBe(true);
    expect(djPermissions).toEqual(rjPermissions);
    for (const entry of migratedPermissions) {
      expect(entry.allowedRoles.includes('DJ')).toBe(
        entry.allowedRoles.includes('RJ'),
      );
    }
    expect(rjPermissions).toContain('public_chat:send');
    expect(rjPermissions).toContain('public_chat:delete_own');
    expect(rjPermissions).not.toContain('moderation:reports');
    expect(rjPermissions).not.toContain('moderation:mute');
    expect(rjPermissions).not.toContain('staff:manage_moderators');
    expect(rjPermissions).not.toContain('staff:manage_admins');
    expect(rjPermissions).not.toContain('bgm:manage');
  });

  it('lets RJ manage the shared FM station while members can only listen', async () => {
    const login = async (identifier: string) => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password: 'YazhiDemo!2026' });
      expect(response.status).toBe(200);
      return response.body.token as string;
    };
    const [rjToken, memberToken] = await Promise.all([
      login('rj_jacky'),
      login('mira'),
    ]);

    const station = {
      streamUrl: 'https://radio.example.com/live.mp3',
      title: 'Yazhi FM',
      artist: 'Radio Jacky',
    };
    const memberView = await request(app)
      .get('/api/fm')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(memberView.status).toBe(200);
    expect(memberView.body.canControl).toBe(false);

    const memberUpdate = await request(app)
      .put('/api/fm')
      .set('Authorization', `Bearer ${memberToken}`)
      .send(station);
    expect(memberUpdate.status).toBe(403);

    const rjUpdate = await request(app)
      .put('/api/fm')
      .set('Authorization', `Bearer ${rjToken}`)
      .send(station);
    expect(rjUpdate.status).toBe(200);
    expect(rjUpdate.body.station).toMatchObject(station);

    const refreshedMemberView = await request(app)
      .get('/api/fm')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(refreshedMemberView.body.station).toMatchObject(station);

    const invalidUrl = await request(app)
      .put('/api/fm')
      .set('Authorization', `Bearer ${rjToken}`)
      .send({ ...station, streamUrl: 'javascript:alert(1)' });
    expect(invalidUrl.status).toBe(400);

    const cleared = await request(app)
      .put('/api/fm')
      .set('Authorization', `Bearer ${rjToken}`)
      .send({ streamUrl: '', title: '', artist: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.station).toMatchObject({
      streamUrl: '',
      title: '',
      artist: '',
    });
  });

  it('migrates legacy Kings and Wolfs permissions to Sharks', () => {
    for (const legacyRole of ['YAZHI_KINGS', 'YAZHI_WOLFS'] as const) {
      const legacyMatrix = DEFAULT_PERMISSION_MATRIX.map((entry) => ({
        ...entry,
        allowedRoles: entry.allowedRoles.map((role) =>
          role === 'YAZHI_SHARKS'
            ? (legacyRole as unknown as typeof role)
            : role,
        ),
      }));

      const merged = mergePermissionMatrixWithDefaults(legacyMatrix);
      const storedRoles = merged.flatMap((entry) => entry.allowedRoles);

      expect(storedRoles).toContain('YAZHI_SHARKS');
      expect(storedRoles).not.toContain('YAZHI_WOLFS');
      expect(storedRoles).not.toContain('YAZHI_KINGS');
    }
  });

  it('uses the requested cumulative like milestones and reward amounts', () => {
    const likeAchievements = dataStore
      .getAchievements()
      .filter((achievement) => achievement.category === 'likes');
    expect(
      likeAchievements.map(({ target, goldBonus }) => [target, goldBonus]),
    ).toEqual([
      [25, 10],
      [100, 40],
      [500, 100],
      [1000, 150],
      [10000, 500],
    ]);
    const profileLikeAchievements = dataStore
      .getAchievements()
      .filter((achievement) => achievement.category === 'profileLikes');
    expect(
      profileLikeAchievements.map(({ target, goldBonus, metric }) => [
        target,
        goldBonus,
        metric,
      ]),
    ).toEqual([
      [25, 20, 'profileLikesReceived'],
      [50, 40, 'profileLikesReceived'],
      [100, 60, 'profileLikesReceived'],
      [150, 80, 'profileLikesReceived'],
      [200, 100, 'profileLikesReceived'],
      [250, 120, 'profileLikesReceived'],
      [300, 140, 'profileLikesReceived'],
      [350, 160, 'profileLikesReceived'],
      [400, 180, 'profileLikesReceived'],
      [450, 200, 'profileLikesReceived'],
      [500, 220, 'profileLikesReceived'],
    ]);

    const messageAchievements = dataStore
      .getAchievements()
      .filter((achievement) => achievement.category === 'messages');
    expect(messageAchievements.map(({ target }) => target)).toEqual([
      100, 1000, 5000,
    ]);
    expect(
      messageAchievements.every((achievement) =>
        achievement.description.toLowerCase().includes('cumulative'),
      ),
    ).toBe(true);
  });

  it('unlocks profile-like achievements without changing Main Lounge likes', async () => {
    const target = dataStore.getUserById('usr_reg_1')!;
    const original = structuredClone(target);

    try {
      await dataStore.updateUser(target.id, (user) => {
        user.likesReceived = 77;
        user.profileLikesReceived = 24;
        user.unlockedAchievements = user.unlockedAchievements.filter(
          (id) => !id.startsWith('profile_likes_'),
        );
        user.profileLikedByIds = (user.profileLikedByIds ?? []).filter(
          (id) => id !== 'usr_owner',
        );
      });

      const added = await dataStore.addProfileLike('usr_owner', target.id);
      expect(added).toMatchObject({ added: true, profileLikesReceived: 25 });
      expect(dataStore.getUserById(target.id)?.likesReceived).toBe(77);
      expect(dataStore.getUserById(target.id)?.unlockedAchievements).toContain(
        'profile_likes_25',
      );

      const removed = await dataStore.removeProfileLike('usr_owner', target.id);
      expect(removed).toMatchObject({
        removed: true,
        profileLikesReceived: 24,
      });
      expect(dataStore.getUserById(target.id)?.likesReceived).toBe(77);
    } finally {
      await dataStore.updateUser(target.id, (user) =>
        Object.assign(user, original),
      );
    }
  });

  it('allows likes only on media messages and supports like revocation', () => {
    const room = new PublicRoomState();
    const message = room.appendMessage({
      senderId: 'sender',
      senderUsername: 'sender',
      senderRole: 'REGISTERED',
      senderTier: 'BRONZE',
      senderAvatarUrl: '',
      text: '',
      mentions: [],
      attachments: [{ kind: 'image', url: '/media/image.png' }],
    });
    const textMessage = room.appendMessage({
      senderId: 'sender',
      senderUsername: 'sender',
      senderRole: 'REGISTERED',
      senderTier: 'BRONZE',
      senderAvatarUrl: '',
      text: 'Just text',
      mentions: [],
      attachments: [],
    });

    expect(isLikeEligibleMessage(message)).toBe(true);
    expect(isLikeEligibleMessage(textMessage)).toBe(false);
    expect(room.toggleLike(textMessage.id, 'liker')).toBeNull();
    expect(room.toggleLike(message.id, 'liker')?.liked).toBe(true);
    expect(room.toggleLike(message.id, 'liker')?.liked).toBe(false);
  });

  it('responds with live health and public RAM chat bootstrap', async () => {
    const live = await request(app).get('/api/health/live');
    expect(live.status).toBe(200);
    expect(live.body.status).toBe('ok');

    const boot = await request(app).get('/api/chat/bootstrap');
    expect(boot.status).toBe(200);
    expect(boot.body.bufferCapacity).toBe(500);
    expect(Array.isArray(boot.body.messages)).toBe(true);
    expect(boot.body.messages.length).toBeGreaterThan(0);
    const stickers = boot.body.stickers as Array<{
      pack: string;
      url: string;
    }>;
    expect(
      [...new Set(stickers.map((sticker) => sticker.pack))].slice(0, 4),
    ).toEqual([
      'Sticker Pack 0',
      'Sticker Pack 1',
      'Sticker Pack 2',
      'Nocturne',
    ]);
    expect(
      stickers.filter((sticker) => sticker.pack === 'Sticker Pack 0'),
    ).toHaveLength(70);
    expect(
      stickers.find((sticker) => sticker.pack === 'Sticker Pack 0')?.url,
    ).toBe('/stickers/stickerpack0/001.webp');
    expect(
      stickers.filter((sticker) => sticker.pack === 'Sticker Pack 1'),
    ).toHaveLength(120);
    expect(
      stickers.filter((sticker) => sticker.pack === 'Sticker Pack 2'),
    ).toHaveLength(120);
    const nocturneStickerUrl = stickers.find(
      (sticker) => sticker.pack === 'Nocturne',
    )?.url;
    expect(nocturneStickerUrl).toBeDefined();
    expect(
      decodeURIComponent(nocturneStickerUrl?.split(',')[1] ?? ''),
    ).toContain('fill="#29243a"');
  });

  it('syncs notification history between authenticated sessions of one account', async () => {
    const login = async (identifier: string, password: string) => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body.token as string;
    };
    const [firstSession, secondSession, otherAccount] = await Promise.all([
      login('mira', 'YazhiDemo!2026'),
      login('mira', 'YazhiDemo!2026'),
      login('zylos', '1234567890'),
    ]);
    const notification = {
      id: `cross-session-${Date.now()}`,
      text: 'You received a profile like.',
      kind: 'info',
      createdAt: new Date().toISOString(),
      read: false,
      opened: false,
      category: 'profile_like',
    };

    const saved = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${firstSession}`)
      .send({ notifications: [notification] });
    expect(saved.status).toBe(200);
    expect(saved.body.notifications).toContainEqual(notification);

    const sameAccountHistory = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${secondSession}`)
      .send({ notifications: [] });
    expect(sameAccountHistory.status).toBe(200);
    expect(sameAccountHistory.body.notifications).toContainEqual(notification);

    const updated = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${secondSession}`)
      .send({
        notifications: [
          {
            ...notification,
            read: true,
            opened: true,
            openedAt: new Date().toISOString(),
          },
        ],
      });
    expect(updated.status).toBe(200);
    expect(updated.body.notifications[0]).toMatchObject({
      read: true,
      opened: true,
    });

    const persistedState = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${firstSession}`)
      .send({ notifications: [notification] });
    expect(persistedState.body.notifications[0]).toMatchObject({
      read: true,
      opened: true,
    });

    const otherAccountHistory = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${otherAccount}`)
      .send({ notifications: [] });
    expect(otherAccountHistory.status).toBe(200);
    expect(otherAccountHistory.body.notifications).toEqual([]);
  });

  it('does not persist guest notification history', async () => {
    const guest = await request(app).post('/api/auth/guest').send({
      nickname: 'Guest Notifications',
      ageRange: '25-34',
      gender: 'PREFER_NOT_TO_SAY',
    });
    expect(guest.status).toBe(200);
    const summary = await request(app)
      .get('/api/notifications/summary')
      .set('Authorization', `Bearer ${guest.body.token as string}`);
    expect(summary.body).toEqual({
      communityUnread: { friends_wall: 0, news: 0 },
      rewardNotifications: { unseenCount: 0, unclaimedCount: 0 },
      queryUnreadCount: 0,
    });
    const notification = {
      id: `guest-notification-${Date.now()}`,
      text: 'Temporary guest notification',
      kind: 'info',
      createdAt: new Date().toISOString(),
      read: false,
      opened: false,
      category: 'private_message',
    };
    const synced = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${guest.body.token as string}`)
      .send({ notifications: [notification] });
    expect(synced.status).toBe(200);
    expect(synced.body.notifications).toEqual([notification]);
    const guestHistory = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${guest.body.token as string}`)
      .send({ notifications: [] });
    expect(guestHistory.body.notifications).toEqual([]);
    expect(dataStore.getTotalUnreadPmCount(guest.body.user.id as string)).toBe(
      0,
    );
  });

  it('removes expired guest conversations so they cannot leave unread badges', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    const guestId = 'guest_expiring_pm_test';
    const guestSummary = toPublicUser(isolatedStore.getUserById('usr_reg_1')!);
    isolatedStore.registerGuestSession({
      ...guestSummary,
      id: guestId,
      username: 'Expired guest',
      role: 'GUEST',
    });
    const unreadBefore = isolatedStore.getTotalUnreadPmCount('usr_ranked');
    isolatedStore.createRealtimePrivateMessage(
      guestId,
      'usr_ranked',
      'Message from guest',
      [],
      undefined,
      'guest-expiry-message',
    );
    expect(isolatedStore.getTotalUnreadPmCount('usr_ranked')).toBe(
      unreadBefore + 1,
    );

    const removed = await isolatedStore.cleanupExpiredGuestSessions(
      Date.now() + 13 * 60 * 60 * 1000,
    );
    expect(removed.removedConversations).toContainEqual({
      recipientId: 'usr_ranked',
      guestId,
    });
    expect(removed.expiredGuestIds).toContain(guestId);
    expect(isolatedStore.getTotalUnreadPmCount('usr_ranked')).toBe(
      unreadBefore,
    );
    expect(
      isolatedStore
        .listConversationsForUser('usr_ranked')
        .some((conversation) => conversation.peer.id === guestId),
    ).toBe(false);
  });

  it('clears a deleted account notification history and private-message unread count', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    const notification = {
      id: 'deleted-account-notification',
      text: 'Account notification',
      kind: 'info' as const,
      createdAt: new Date().toISOString(),
      read: false,
      opened: false,
      category: 'general' as const,
    };
    await isolatedStore.syncUserNotifications('usr_reg_1', [notification]);
    const unreadBefore = isolatedStore.getTotalUnreadPmCount('usr_ranked');
    isolatedStore.createRealtimePrivateMessage(
      'usr_reg_1',
      'usr_ranked',
      'Message from soon-deleted account',
      [],
      undefined,
      'deleted-account-message',
    );
    expect(isolatedStore.getTotalUnreadPmCount('usr_ranked')).toBe(
      unreadBefore + 1,
    );

    expect(await isolatedStore.deleteUserAccount('usr_reg_1')).toBe(true);
    expect(await isolatedStore.syncUserNotifications('usr_reg_1', [])).toEqual(
      [],
    );
    expect(isolatedStore.getTotalUnreadPmCount('usr_ranked')).toBe(
      unreadBefore,
    );
  });

  it('enforces rolling 500-message RAM buffer limit', () => {
    for (let i = 0; i < 515; i += 1) {
      publicRoom.appendMessage({
        senderId: 'usr_reg_1',
        senderUsername: 'mira',
        senderRole: 'REGISTERED',
        senderTier: 'SILVER',
        senderAvatarUrl: '',
        text: `Test buffer msg ${i}`,
        mentions: [],
        attachments: [],
      });
    }
    expect(publicRoom.getMessages().length).toBe(500);
  });

  it('clears live lounge messages when the room resets', () => {
    const room = new PublicRoomState();
    room.appendMessage({
      senderId: 'sender',
      senderUsername: 'sender',
      senderRole: 'REGISTERED',
      senderTier: 'BRONZE',
      senderAvatarUrl: '',
      text: 'Today only',
      mentions: [],
      attachments: [],
    });

    room.resetMessages();

    expect(room.getMessages()).toEqual([]);
  });

  it('uses Asia/Kolkata midnight for the public lounge reset boundary', () => {
    expect(getPublicLoungeDateKey(new Date('2025-01-01T18:29:59.999Z'))).toBe(
      '2025-01-01',
    );
    expect(getPublicLoungeDateKey(new Date('2025-01-01T18:30:00.000Z'))).toBe(
      '2025-01-02',
    );
    expect(
      getMillisecondsUntilPublicLoungeMidnight(
        new Date('2025-01-01T18:29:59.000Z'),
      ),
    ).toBe(1_000);
  });

  it('authenticates default owner zylos@gmail.com by email or username', async () => {
    const loginEmail = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    expect(loginEmail.status).toBe(200);
    expect(loginEmail.body.user.username).toBe('zylos');
    expect(loginEmail.body.user.email).toBe('zylos@gmail.com');
    expect(loginEmail.body.user.role).toBe('OWNER');
    expect(
      verifySessionToken(loginEmail.body.token as string)?.deviceHash,
    ).toEqual(expect.any(String));

    const loginUsername = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    expect(loginUsername.status).toBe(200);
    expect(loginUsername.body.user.role).toBe('OWNER');

    const archiveSpy = vi.spyOn(dataStore, 'archivePublicMessage');
    try {
      const sendRes = await request(app)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${loginEmail.body.token as string}`)
        .send({ text: 'Hello @kaito from REST fallback!' });
      expect(sendRes.status).toBe(201);
      expect(sendRes.body.message.senderUsername).toBe('zylos');
      expect(sendRes.body.message.mentions.length).toBe(1);
      expect(archiveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: sendRes.body.message.id }),
      );
    } finally {
      archiveSpy.mockRestore();
    }
  });

  it('rate limits repeated login failures by IP and account identifier', async () => {
    const loginApp = createApp();
    const identifier = `login-limit-${Date.now()}`;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(loginApp)
        .post('/api/auth/login')
        .send({ identifier, password: 'incorrect-password' });
      expect(response.status).toBe(401);
    }

    const limited = await request(loginApp)
      .post('/api/auth/login')
      .send({ identifier, password: 'incorrect-password' });
    expect(limited.status).toBe(429);
  });

  it('stores GIPHY message metadata and cached media previews', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const sent = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        giphyId: 'yazhichatGif123',
        gifPreviewUrl:
          'https://media.giphy.com/media/yazhichatGif123/giphy.gif',
        gifTitle: 'A friendly wave',
        gifAttribution: 'GIPHY Artist',
        gifAttributionUrl: 'https://giphy.com/channel/test-artist',
      });

    expect(sent.status).toBe(201);
    expect(sent.body.message.attachments[0]).toMatchObject({
      kind: 'gif',
      url: '',
      provider: 'giphy',
      providerId: 'yazhichatGif123',
      previewUrl: 'https://media.giphy.com/media/yazhichatGif123/giphy.gif',
      title: 'A friendly wave',
      attribution: 'GIPHY Artist',
      attributionUrl: 'https://giphy.com/channel/test-artist',
    });

    const stickerSent = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Hi there',
        giphyStickerId: 'yazhichatSticker123',
        stickerPreviewUrl:
          'https://media.giphy.com/media/yazhichatSticker123/giphy.gif',
        stickerTitle: 'A friendly sticker',
        stickerAttribution: 'GIPHY Artist',
        stickerAttributionUrl: 'https://giphy.com/channel/test-artist',
        stickerPosition: 3,
      });
    expect(stickerSent.status).toBe(201);
    expect(stickerSent.body.message.attachments[0]).toMatchObject({
      kind: 'sticker',
      url: '',
      provider: 'giphy',
      providerId: 'yazhichatSticker123',
      previewUrl: 'https://media.giphy.com/media/yazhichatSticker123/giphy.gif',
      title: 'A friendly sticker',
      attribution: 'GIPHY Artist',
      attributionUrl: 'https://giphy.com/channel/test-artist',
      position: 3,
    });

    const multipleStickers = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Hi  there',
        stickers: [
          { stickerId: 'stk_yazhi_spark', position: 3 },
          {
            giphyStickerId: 'secondSticker456',
            previewUrl:
              'https://media.giphy.com/media/secondSticker456/giphy.gif',
            position: 4,
          },
        ],
      });
    expect(multipleStickers.status).toBe(201);
    expect(multipleStickers.body.message.attachments).toHaveLength(2);
    expect(multipleStickers.body.message.attachments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stickerId: 'stk_yazhi_spark', position: 3 }),
        expect.objectContaining({
          providerId: 'secondSticker456',
          previewUrl:
            'https://media.giphy.com/media/secondSticker456/giphy.gif',
          position: 4,
        }),
      ]),
    );

    const manyStickers = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        stickers: Array.from({ length: 11 }, (_, index) => ({
          giphyStickerId: `sticker${index}`,
          position: 0,
        })),
      });
    expect(manyStickers.status).toBe(201);
    expect(manyStickers.body.message.attachments).toHaveLength(11);

    const privateSent = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: '',
        attachment: {
          kind: 'gif',
          url: '',
          provider: 'giphy',
          providerId: 'privateGif789',
          previewUrl: 'https://media.giphy.com/media/privateGif789/giphy.gif',
          title: 'A private hello',
          attribution: 'GIPHY Artist',
        },
      });
    expect(privateSent.status).toBe(201);
    expect(privateSent.body.message.attachments[0]).toMatchObject({
      kind: 'gif',
      url: '',
      provider: 'giphy',
      providerId: 'privateGif789',
      previewUrl: 'https://media.giphy.com/media/privateGif789/giphy.gif',
      attribution: 'GIPHY Artist',
    });

    const unsafePrivateAttachment = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: '',
        attachment: { kind: 'link', url: 'javascript:alert(1)' },
      });
    expect(unsafePrivateAttachment.status).toBe(400);

    const unsafePrivatePreview = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: '',
        attachment: {
          kind: 'link',
          url: 'https://example.com/',
          previewUrl: 'data:text/html,<script>alert(1)</script>',
        },
      });
    expect(unsafePrivatePreview.status).toBe(400);

    const privateStickerSent = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Hello friend',
        attachment: {
          kind: 'sticker',
          url: '',
          provider: 'giphy',
          providerId: 'privateSticker789',
          previewUrl:
            'https://media.giphy.com/media/privateSticker789/giphy.gif',
          title: 'A private sticker',
          attribution: 'GIPHY Artist',
          position: 5,
        },
      });
    expect(privateStickerSent.status).toBe(201);
    expect(privateStickerSent.body.message.attachments[0]).toMatchObject({
      kind: 'sticker',
      url: '',
      provider: 'giphy',
      providerId: 'privateSticker789',
      previewUrl: 'https://media.giphy.com/media/privateSticker789/giphy.gif',
      attribution: 'GIPHY Artist',
      position: 5,
    });

    const privateMultipleStickers = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        text: 'Hi  there',
        stickers: [
          {
            kind: 'sticker',
            url: 'https://example.com/nocturne.png',
            stickerId: 'stk_yazhi_spark',
            position: 3,
          },
          {
            kind: 'sticker',
            url: '',
            provider: 'giphy',
            providerId: 'secondPrivateSticker456',
            position: 4,
          },
        ],
      });
    expect(privateMultipleStickers.status).toBe(201);
    expect(privateMultipleStickers.body.message.attachments).toHaveLength(2);
    expect(privateMultipleStickers.body.message.attachments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stickerId: 'stk_yazhi_spark', position: 3 }),
        expect.objectContaining({
          providerId: 'secondPrivateSticker456',
          position: 4,
        }),
      ]),
    );

    const privateManyStickers = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        stickers: Array.from({ length: 11 }, (_, index) => ({
          kind: 'sticker',
          url: '',
          provider: 'giphy',
          providerId: `privateSticker${index}`,
          position: 0,
        })),
      });
    expect(privateManyStickers.status).toBe(201);
    expect(privateManyStickers.body.message.attachments).toHaveLength(11);

    const insecureAttribution = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        giphyId: 'anotherGif456',
        gifAttributionUrl: 'http://giphy.com/channel/test-artist',
      });
    expect(insecureAttribution.status).toBe(400);

    const insecureStickerAttribution = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        giphyStickerId: 'anotherSticker456',
        stickerAttributionUrl: 'http://giphy.com/channel/test-artist',
      });
    expect(insecureStickerAttribution.status).toBe(400);

    const externalPreviewUrl = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({
        giphyId: 'anotherGif456',
        gifPreviewUrl: 'https://example.com/not-giphy.gif',
      });
    expect(externalPreviewUrl.status).toBe(400);
  });

  it('allows GIF sends beyond the user tier daily allowance', async () => {
    const user = dataStore.getUserById('usr_reg_1');
    if (!user) throw new Error('Expected the seeded registered user');
    const original = structuredClone(user);
    const today = new Date().toISOString().slice(0, 10);
    const tierGifRewardCap = dataStore.getTierAllowance('BRONZE').gifsPerDay;

    try {
      await dataStore.updateUser(user.id, (account) => {
        account.rewardTier = 'BRONZE';
        account.gifsLastDate = today;
        account.gifsSharedToday = tierGifRewardCap;
      });
      const login = await request(app)
        .post('/api/auth/login')
        .send({ identifier: user.username, password: 'YazhiDemo!2026' });
      expect(login.status).toBe(200);

      const sent = await request(app)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${login.body.token as string}`)
        .send({ giphyId: 'unlimitedGif987' });

      expect(sent.status).toBe(201);
      expect(dataStore.getUserById(user.id)?.gifsSharedToday).toBe(
        tierGifRewardCap + 1,
      );
    } finally {
      await dataStore.updateUser(user.id, (account) =>
        Object.assign(account, original),
      );
    }
  });

  it('archives sticker-only and GIF-only public messages', async () => {
    const makeMessage = (attachment: { kind: string; providerId: string }) =>
      new PublicMessageModel({
        _id: `media-only-${attachment.kind}`,
        loungeDate: '2026-12-02',
        senderId: 'usr_reg_1',
        senderUsername: 'mira',
        senderRole: 'REGISTERED',
        senderTier: 'BRONZE',
        text: '',
        mentions: [],
        attachments: [attachment],
        likes: 0,
        likedBy: [],
        createdAt: '2026-12-02T00:00:00.000Z',
      });

    await expect(
      makeMessage({ kind: 'sticker', providerId: 'sticker-test' }).validate(),
    ).resolves.toBeUndefined();
    await expect(
      makeMessage({ kind: 'gif', providerId: 'gif-test' }).validate(),
    ).resolves.toBeUndefined();
    await expect(
      new PublicMessageModel({
        _id: 'empty-public-message',
        loungeDate: '2026-12-02',
        senderId: 'usr_reg_1',
        senderUsername: 'mira',
        senderRole: 'REGISTERED',
        senderTier: 'BRONZE',
        text: '',
        mentions: [],
        attachments: [],
        likes: 0,
        likedBy: [],
        createdAt: '2026-12-02T00:00:00.000Z',
      }).validate(),
    ).rejects.toMatchObject({
      errors: { text: expect.anything() },
    });
  });

  it('supports friend requests, acceptance, and removing friends', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const memberLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const ownerToken = ownerLogin.body.token as string;
    const ownerId = ownerLogin.body.user.id as string;
    const memberToken = memberLogin.body.token as string;
    const memberId = memberLogin.body.user.id as string;

    const unauthorized = await request(app).get('/api/users/friends');
    expect(unauthorized.status).toBe(401);

    const sent = await request(app)
      .post(`/api/users/friends/requests/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(sent.status).toBe(201);
    expect(sent.body.status).toBe('sent');

    const incoming = await request(app)
      .get('/api/users/friends')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(incoming.body.incomingRequests[0].id).toBe(ownerId);

    const accepted = await request(app)
      .post(`/api/users/friends/requests/${ownerId}/accept`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(accepted.status).toBe(200);

    const friends = await request(app)
      .get('/api/users/friends')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(friends.body.friends[0].id).toBe(memberId);

    const removed = await request(app)
      .delete(`/api/users/friends/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(removed.status).toBe(200);
    expect(removed.body.status).toBe('removed');
  });

  it('removes persisted friend requests whose database key is legacy', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    await isolatedStore.sendFriendRequest('usr_owner', 'usr_reg_2');
    const request = isolatedStore.listFriendRequests('usr_owner').outgoing[0];
    if (!request) throw new Error('Expected the friend request to be stored');

    const storedRequests = Reflect.get(isolatedStore, 'friendRequests');
    if (!(storedRequests instanceof Map)) {
      throw new Error('Expected the friend request map to be available');
    }
    storedRequests.delete(request.id);
    storedRequests.set('legacy_friend_request_key', request);

    expect(
      await isolatedStore.deleteFriendRequest('usr_owner', 'usr_reg_2'),
    ).toBe(true);
    expect(isolatedStore.listFriendRequests('usr_owner').outgoing).toHaveLength(
      0,
    );
  });

  it('notifies both users when friend requests change', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const memberLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const ownerToken = ownerLogin.body.token as string;
    const ownerId = ownerLogin.body.user.id as string;
    const memberToken = memberLogin.body.token as string;
    const memberId = memberLogin.body.user.id as string;
    const emit = vi.fn();
    const io = {
      to: vi.fn(() => ({ emit })),
      in: vi.fn(() => ({ disconnectSockets: vi.fn() })),
    } as unknown as Server;
    const realtimeApp = createApp(io);

    const sent = await request(realtimeApp)
      .post(`/api/users/friends/requests/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(sent.status).toBe(201);
    expect(io.to).toHaveBeenCalledWith(`user:${ownerId}`);
    expect(io.to).toHaveBeenCalledWith(`user:${memberId}`);
    expect(emit).toHaveBeenCalledWith('friends:updated');

    const accepted = await request(realtimeApp)
      .post(`/api/users/friends/requests/${ownerId}/accept`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(accepted.status).toBe(200);
    expect(emit).toHaveBeenCalledWith(
      'friend:accepted',
      expect.objectContaining({
        username: memberLogin.body.user.username,
        profile: expect.objectContaining({ id: memberId }),
      }),
    );

    await request(realtimeApp)
      .delete(`/api/users/friends/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    await request(realtimeApp)
      .post(`/api/users/friends/requests/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const rejected = await request(realtimeApp)
      .delete(`/api/users/friends/requests/${ownerId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(rejected.status).toBe(200);
    expect(emit).toHaveBeenCalledWith(
      'friend:rejected',
      expect.objectContaining({
        username: memberLogin.body.user.username,
        profile: expect.objectContaining({ id: memberId }),
      }),
    );
  });

  it('stores optional public age range and gender fields on profiles', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const userId = login.body.user.id as string;

    const updated = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: '25-34', gender: 'NON_BINARY' });
    expect(updated.status).toBe(200);
    expect(updated.body.user.ageRange).toBe('25-34');
    expect(updated.body.user.gender).toBe('NON_BINARY');

    const directory = await request(app).get('/api/users');
    const publicUser = directory.body.users.find(
      (user: { id: string }) => user.id === userId,
    );
    expect(publicUser.ageRange).toBe('25-34');
    expect(publicUser.gender).toBe('NON_BINARY');

    const invalid = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: '25' });
    expect(invalid.status).toBe(400);

    const under18 = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: '13-17' });
    expect(under18.status).toBe(400);

    const newAgeRange = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: '45-49' });
    expect(newAgeRange.status).toBe(200);
    expect(newAgeRange.body.user.ageRange).toBe('45-49');

    const seniorRange = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: '50+' });
    expect(seniorRange.status).toBe(200);
    expect(seniorRange.body.user.ageRange).toBe('50+');

    const cleared = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ ageRange: null, gender: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.user.ageRange).toBeUndefined();
    expect(cleared.body.user.gender).toBeUndefined();
  });

  it('loads account preferences and enforces profile privacy and ignore settings', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const memberLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const ownerToken = ownerLogin.body.token as string;
    const memberToken = memberLogin.body.token as string;
    const ownerId = ownerLogin.body.user.id as string;
    const memberId = memberLogin.body.user.id as string;

    expect(ownerLogin.body.preferences.privateChatEnabled).toBe(true);
    expect(ownerLogin.body.preferences.loginMethod).toBe('USERNAME_OR_EMAIL');
    expect(ownerLogin.body.preferences.chatSounds).toBe(true);
    expect(ownerLogin.body.preferences.usernameSounds).toBe(true);
    expect(ownerLogin.body.preferences.mainLoungeReplySounds).toBe(true);
    expect(ownerLogin.body.permissions).toContain('privacy:last_seen');
    expect(memberLogin.body.permissions).not.toContain('privacy:last_seen');

    const memberLastSeenChange = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ profilePrivacy: { showLastSeen: false } });
    expect(memberLastSeenChange.status).toBe(403);

    const emailOnly = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ preferences: { loginMethod: 'EMAIL' } });
    expect(emailOnly.status).toBe(200);
    const usernameLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    expect(usernameLogin.status).toBe(401);
    const emailLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    expect(emailLogin.status).toBe(200);

    const privateChatDisabled = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          privateChatEnabled: false,
          chatSounds: false,
          privateSounds: false,
          notificationSounds: false,
          usernameSounds: false,
          callSounds: false,
          mainLoungeReplySounds: false,
        },
      });
    expect(privateChatDisabled.status).toBe(200);
    expect(privateChatDisabled.body.preferences.callSounds).toBe(false);
    expect(privateChatDisabled.body.preferences.mainLoungeReplySounds).toBe(
      false,
    );
    const blockedPrivateMessage = await request(app)
      .post(`/api/pm/conversations/${memberId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ text: 'This should be blocked by private-chat preferences' });
    expect(blockedPrivateMessage.status).toBe(403);

    const restoredPreferences = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loginMethod: 'USERNAME_OR_EMAIL',
          privateChatEnabled: true,
          chatSounds: true,
          privateSounds: true,
          notificationSounds: true,
          usernameSounds: true,
          callSounds: true,
          mainLoungeReplySounds: true,
        },
      });
    expect(restoredPreferences.status).toBe(200);
    expect(restoredPreferences.body.preferences.mainLoungeReplySounds).toBe(
      true,
    );

    const chatDisplayPreferences = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loungeUsernameColor: 'gradient:plum',
          loungeUsernameFont: 'cinzel',
          loungeUsernameAppearance: 'sharp_bold_italic',
          loungeUsernameGradientScale: 125,
          loungeUsernameGradientColorSpacing: 100,
          loungeMessageColor: 'neon:cyan',
          loungeMessageFont: 'archivo_black',
          loungeMessageAppearance: 'italic',
          loungeMessageGradientScale: 85,
          loungeMessageGradientColorSpacing: 250,
        },
      });
    expect(chatDisplayPreferences.status).toBe(200);
    expect(chatDisplayPreferences.body.preferences).toMatchObject({
      loungeUsernameColor: 'gradient:plum',
      loungeUsernameFont: 'cinzel',
      loungeUsernameAppearance: 'sharp_bold_italic',
      loungeUsernameGradientScale: 125,
      loungeUsernameGradientColorSpacing: 100,
      loungeMessageColor: 'neon:cyan',
      loungeMessageFont: 'archivo_black',
      loungeMessageAppearance: 'italic',
      loungeMessageGradientScale: 85,
      loungeMessageGradientColorSpacing: 250,
    });
    const publicUsers = await request(app).get('/api/users');
    const publicOwner = publicUsers.body.users.find(
      (user: { id: string }) => user.id === ownerId,
    );
    expect(publicOwner.chatDisplay).toEqual({
      usernameColor: 'gradient:plum',
      usernameFont: 'cinzel',
      usernameAppearance: 'sharp_bold_italic',
      usernameGradientScale: 125,
      usernameGradientColorSpacing: 100,
      messageColor: 'neon:cyan',
      messageFont: 'archivo_black',
      messageAppearance: 'italic',
      messageGradientScale: 85,
      messageGradientColorSpacing: 250,
    });
    expect(publicOwner.preferences).toBeUndefined();
    const refreshedOwnerSession = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(refreshedOwnerSession.body.preferences).toMatchObject({
      loungeUsernameColor: 'gradient:plum',
      loungeUsernameFont: 'cinzel',
      loungeUsernameAppearance: 'sharp_bold_italic',
      loungeUsernameGradientScale: 125,
      loungeUsernameGradientColorSpacing: 100,
      loungeMessageColor: 'neon:cyan',
      loungeMessageFont: 'archivo_black',
      loungeMessageAppearance: 'italic',
      loungeMessageGradientScale: 85,
      loungeMessageGradientColorSpacing: 250,
    });
    expect(refreshedOwnerSession.body.user.chatDisplay).toEqual(
      publicOwner.chatDisplay,
    );

    const invalidChatDisplayPreferences = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ preferences: { loungeUsernameColor: 'blue' } });
    expect(invalidChatDisplayPreferences.status).toBe(400);

    const invalidChatDisplayGradient = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loungeUsernameColor: 'gradient:untrusted',
        },
      });
    expect(invalidChatDisplayGradient.status).toBe(400);

    const invalidChatDisplayGradientScale = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loungeUsernameGradientScale: 151,
        },
      });
    expect(invalidChatDisplayGradientScale.status).toBe(400);

    const invalidChatDisplayColorSpacing = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loungeUsernameGradientColorSpacing: 75,
        },
      });
    expect(invalidChatDisplayColorSpacing.status).toBe(400);

    const resetChatDisplayPreferences = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        preferences: {
          loungeUsernameColor: '#182b43',
          loungeUsernameFont: 'default',
          loungeMessageColor: '#182b43',
          loungeMessageFont: 'default',
        },
      });
    expect(resetChatDisplayPreferences.status).toBe(200);

    const friendsOnly = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ childSafety: { privateMessagesFromFriendsOnly: true } });
    expect(friendsOnly.status).toBe(200);
    const blockedByChildSafety = await request(app)
      .post(`/api/pm/conversations/${memberId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ text: 'This should be blocked until friendship is accepted' });
    expect(blockedByChildSafety.status).toBe(403);

    const privateProfile = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        ageRange: '25-34',
        gender: 'NON_BINARY',
        relationship: 'ENGAGED',
        bio: 'a'.repeat(1000),
        country: 'Testland',
        language: 'English',
        profilePrivacy: {
          showAge: false,
          showGender: false,
          showLocation: false,
          showFriends: false,
          showGifts: false,
          showLastSeen: false,
        },
      });
    expect(privateProfile.status).toBe(200);
    expect(privateProfile.body.user.bio).toHaveLength(1000);
    expect(typeof privateProfile.body.user.lastActiveAt).toBe('string');
    expect(privateProfile.body.user.lastActiveAt).toBe('');

    const publicProfile = await request(app)
      .get(`/api/users/${ownerId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(publicProfile.body.user.ageRange).toBeUndefined();
    expect(publicProfile.body.user.gender).toBeUndefined();
    expect(publicProfile.body.user.country).toBeUndefined();
    expect(publicProfile.body.user.language).toBeUndefined();
    expect(publicProfile.body.user.relationship).toBe('ENGAGED');
    expect(publicProfile.body.user.lastActiveAt).toBe('');

    const hiddenFriends = await request(app)
      .get(`/api/users/${ownerId}/friends`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(hiddenFriends.body.hidden).toBe(true);
    expect(hiddenFriends.body.friends).toEqual([]);

    const ignored = await request(app)
      .post(`/api/users/me/ignores/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ignored.status).toBe(200);

    const ignoredMention = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ text: 'Hello @zylos' });
    expect(ignoredMention.status).toBe(201);
    expect(ignoredMention.body.message.mentions).not.toContainEqual(
      expect.objectContaining({ userId: ownerId }),
    );

    const ignoredPrivateMessage = await request(app)
      .post(`/api/pm/conversations/${ownerId}/messages`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ text: 'This contact should be blocked' });
    expect(ignoredPrivateMessage.status).toBe(404);

    const blockedRequest = await request(app)
      .post(`/api/users/friends/requests/${ownerId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(blockedRequest.status).toBe(403);

    const unignored = await request(app)
      .delete(`/api/users/me/ignores/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(unignored.status).toBe(200);

    const restoredProfile = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        bio: '',
        ageRange: null,
        gender: null,
        relationship: null,
        country: null,
        language: null,
        childSafety: { privateMessagesFromFriendsOnly: false },
        profilePrivacy: {
          showAge: true,
          showGender: true,
          showLocation: true,
          showFriends: true,
          showGifts: true,
        },
      });
    expect(restoredProfile.status).toBe(200);
  });

  it('protects staff accounts and routes reports only to higher authority', async () => {
    const login = async (identifier: string, password = 'YazhiDemo!2026') => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body as {
        token: string;
        user: { id: string; role: string };
      };
    };
    const [owner, admin, moderator, member] = await Promise.all([
      login('zylos', '1234567890'),
      login('soren'),
      login('lyra'),
      login('mira'),
    ]);

    const submitReport = async (targetUserId: string) =>
      request(app)
        .post('/api/moderation/reports')
        .set('Authorization', `Bearer ${member.token}`)
        .send({
          targetUserId,
          category: 'harassment',
          reason: 'Repeatedly targeting other lounge members',
        });

    const ownerReport = await submitReport(owner.user.id);
    expect(ownerReport.status).toBe(403);

    const adminReport = await submitReport(admin.user.id);
    const moderatorReport = await submitReport(moderator.user.id);
    const memberReport = await submitReport(member.user.id);
    expect(adminReport.status).toBe(201);
    expect(moderatorReport.status).toBe(201);
    expect(memberReport.status).toBe(201);
    expect(memberReport.body.report.reporterProfile).toMatchObject({
      userId: member.user.id,
      isProfileAvailable: true,
    });
    expect(memberReport.body.report.targetProfile).toMatchObject({
      userId: member.user.id,
      isProfileAvailable: true,
    });

    const getReports = async (token: string) => {
      const response = await request(app)
        .get('/api/moderation/overview')
        .set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(200);
      return (response.body.reports as Array<{ id: string }>).map(
        (report) => report.id,
      );
    };
    const [ownerReports, adminReports, moderatorReports] = await Promise.all([
      getReports(owner.token),
      getReports(admin.token),
      getReports(moderator.token),
    ]);

    expect(ownerReports).toContain(adminReport.body.report.id);
    expect(ownerReports).toContain(moderatorReport.body.report.id);
    expect(ownerReports).toContain(memberReport.body.report.id);
    expect(adminReports).not.toContain(adminReport.body.report.id);
    expect(adminReports).toContain(moderatorReport.body.report.id);
    expect(adminReports).toContain(memberReport.body.report.id);
    expect(moderatorReports).not.toContain(adminReport.body.report.id);
    expect(moderatorReports).not.toContain(moderatorReport.body.report.id);
    expect(moderatorReports).toContain(memberReport.body.report.id);

    const lowerAuthorityResolution = await request(app)
      .patch(`/api/moderation/reports/${adminReport.body.report.id}`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ status: 'dismissed', dismissReason: 'duplicate' });
    expect(lowerAuthorityResolution.status).toBe(403);

    const dismissalWithoutReason = await request(app)
      .patch(`/api/moderation/reports/${adminReport.body.report.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'dismissed' });
    expect(dismissalWithoutReason.status).toBe(400);

    const higherAuthorityResolution = await request(app)
      .patch(`/api/moderation/reports/${adminReport.body.report.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'resolved' });
    expect(higherAuthorityResolution.status).toBe(200);

    const reportToDismiss = await submitReport('usr_ranked');
    const dismissal = await request(app)
      .patch(`/api/moderation/reports/${reportToDismiss.body.report.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        status: 'dismissed',
        dismissReason: 'insufficient_context',
        customNote: 'The report did not include enough context.',
      });
    expect(dismissal.status).toBe(200);
    expect(dismissal.body.report).toMatchObject({
      status: 'dismissed',
      resolutionNote:
        'Not enough information to verify — The report did not include enough context.',
    });

    const inboxReports = await request(app)
      .get('/api/moderation/reports')
      .set('Authorization', `Bearer ${moderator.token}`);
    expect(inboxReports.status).toBe(200);
    expect(
      (inboxReports.body.reports as Array<{ id: string }>).map(
        (report) => report.id,
      ),
    ).toContain(memberReport.body.report.id);

    const reporterHistory = await request(app)
      .get('/api/moderation/my-reports')
      .set('Authorization', `Bearer ${member.token}`);
    expect(reporterHistory.status).toBe(200);
    const resolvedReport = (
      reporterHistory.body.reports as Array<{
        id: string;
        actionHistory: Array<{
          action: string;
          actorUsername: string;
          actorProfile?: { userId: string };
        }>;
      }>
    ).find((report) => report.id === adminReport.body.report.id);
    expect(resolvedReport?.actionHistory).toContainEqual(
      expect.objectContaining({
        action: 'resolved',
        actorUsername: 'zylos',
        actorProfile: expect.objectContaining({ userId: 'usr_owner' }),
      }),
    );

    const memberBeforeKick = dataStore.getUserById(member.user.id);
    const previousKickedUntil = memberBeforeKick?.kickedUntil;
    const previousRestrictionReason = memberBeforeKick?.restrictionReason;
    const kickMember = await request(app)
      .post(`/api/moderation/users/${member.user.id}/kick`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({
        reason: 'Repeated targeted harassment',
        durationMinutes: 5,
        resolveReport: true,
        reportId: memberReport.body.report.id,
      });
    expect(kickMember.status).toBe(200);
    expect(Date.parse(kickMember.body.kickedUntil)).toBeGreaterThan(Date.now());

    const memberInboxAfterKick = await request(app)
      .get('/api/moderation/my-reports')
      .set('Authorization', `Bearer ${member.token}`);
    expect(memberInboxAfterKick.status).toBe(403);

    const reportsAfterKick = await request(app)
      .get('/api/moderation/reports?includeResolved=true')
      .set('Authorization', `Bearer ${owner.token}`);
    const kickedReport = (
      reportsAfterKick.body.reports as Array<{
        id: string;
        status: string;
        actionHistory: Array<{
          action: string;
          actorUsername: string;
          actorProfile?: { userId: string; avatarUrl?: string };
          targetProfile?: { userId: string; avatarUrl?: string };
        }>;
      }>
    ).find((report) => report.id === memberReport.body.report.id);
    expect(kickedReport?.status).toBe('resolved');
    expect(kickedReport?.actionHistory).toContainEqual(
      expect.objectContaining({
        action: 'kicked',
        actorUsername: 'lyra',
        actorProfile: expect.objectContaining({ userId: 'usr_mod' }),
        targetProfile: expect.objectContaining({ userId: member.user.id }),
      }),
    );

    await dataStore.updateUser(member.user.id, (user) => {
      if (previousKickedUntil) user.kickedUntil = previousKickedUntil;
      else delete user.kickedUntil;
      if (previousRestrictionReason) {
        user.restrictionReason = previousRestrictionReason;
      } else {
        delete user.restrictionReason;
      }
    });

    const moderatorBan = await request(app)
      .post(`/api/moderation/users/${member.user.id}/ban`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ reason: 'Authority cap verification' });
    expect(moderatorBan.status).toBe(403);

    const roleTarget = dataStore.getUserById(member.user.id);
    if (!roleTarget) throw new Error('Expected the registered test user');
    const originalRole = roleTarget.role;
    const originalGender = roleTarget.gender;
    const previousNonStaffRole = roleTarget.previousNonStaffRole;
    try {
      await dataStore.updateUser(roleTarget.id, (user) => {
        user.gender = 'WOMAN';
        user.role = 'REGISTERED';
      });

      const adminRoleChange = await request(app)
        .post(`/api/moderation/users/${roleTarget.id}/role`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ role: 'PATROL' });
      expect(adminRoleChange.status).toBe(403);

      const sharksForWoman = await request(app)
        .post(`/api/moderation/users/${roleTarget.id}/role`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ role: 'YAZHI_SHARKS' });
      expect(sharksForWoman.status).toBe(400);

      const assignQueens = await request(app)
        .post(`/api/moderation/users/${roleTarget.id}/role`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ role: 'YAZHI_QUEENS' });
      expect(assignQueens.status).toBe(200);

      const changeGender = await request(app)
        .patch('/api/users/me/profile')
        .set('Authorization', `Bearer ${member.token}`)
        .send({ gender: 'MAN' });
      expect(changeGender.status).toBe(200);
      expect(changeGender.body.user).toMatchObject({
        gender: 'MAN',
        role: 'REGISTERED',
      });

      await dataStore.updateUser(roleTarget.id, (user) => {
        user.gender = 'MAN';
        user.role = 'PREMIUM';
        delete user.previousNonStaffRole;
      });
      const queensForMan = await request(app)
        .post(`/api/moderation/users/${roleTarget.id}/role`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ role: 'YAZHI_QUEENS' });
      expect(queensForMan.status).toBe(400);

      const assignSharks = await request(app)
        .post(`/api/moderation/users/${roleTarget.id}/role`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ role: 'YAZHI_SHARKS' });
      expect(assignSharks.status).toBe(200);
    } finally {
      const restored = await dataStore.updateUser(roleTarget.id, (user) => {
        user.role = originalRole;
        if (previousNonStaffRole === undefined) {
          delete user.previousNonStaffRole;
        } else {
          user.previousNonStaffRole = previousNonStaffRole;
        }
        if (originalGender === undefined) delete user.gender;
        else user.gender = originalGender;
      });
      if (restored) publicRoom.updatePresenceUser(restored);
    }

    const makeMemberPatrol = await request(app)
      .post(`/api/moderation/users/${member.user.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'PATROL', reason: 'Temporary patrol test' });
    expect(makeMemberPatrol.status).toBe(200);

    const patrolReport = await request(app)
      .post('/api/moderation/reports')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        targetUserId: 'usr_ranked',
        category: 'spam',
        reason: 'Repeated spam in the public lounge',
      });
    expect(patrolReport.status).toBe(201);

    const patrolResolve = await request(app)
      .patch(`/api/moderation/reports/${patrolReport.body.report.id}`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ status: 'resolved' });
    expect(patrolResolve.status).toBe(403);

    const patrolMute = await request(app)
      .post('/api/moderation/users/usr_ranked/mute')
      .set('Authorization', `Bearer ${member.token}`)
      .send({
        minutes: 10,
        reason: 'Temporary patrol moderation test',
        reportId: patrolReport.body.report.id,
      });
    expect(patrolMute.status).toBe(200);

    const patrolUnmute = await request(app)
      .post('/api/moderation/users/usr_ranked/unmute')
      .set('Authorization', `Bearer ${member.token}`);
    expect(patrolUnmute.status).toBe(403);

    const restoreRankedStatus = await request(app)
      .post('/api/moderation/users/usr_ranked/unmute')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(restoreRankedStatus.status).toBe(200);

    const restoreMemberRole = await request(app)
      .post(`/api/moderation/users/${member.user.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: member.user.role, reason: 'Restore test account role' });
    expect(restoreMemberRole.status).toBe(200);

    for (const [token, staffId] of [
      [member.token, owner.user.id],
      [owner.token, admin.user.id],
      [member.token, moderator.user.id],
    ]) {
      const ignoredStaff = await request(app)
        .post(`/api/users/me/ignores/${staffId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(ignoredStaff.status).toBe(403);
    }
  });

  it('limits username and chat-style edits to authorized staff', async () => {
    const [ownerLogin, adminLogin, moderatorLogin, memberLogin] =
      await Promise.all([
        request(app)
          .post('/api/auth/login')
          .send({ identifier: 'zylos', password: '1234567890' }),
        request(app)
          .post('/api/auth/login')
          .send({ identifier: 'soren', password: 'YazhiDemo!2026' }),
        request(app)
          .post('/api/auth/login')
          .send({ identifier: 'lyra', password: 'YazhiDemo!2026' }),
        request(app)
          .post('/api/auth/login')
          .send({ identifier: 'mira', password: 'YazhiDemo!2026' }),
      ]);
    const ownerToken = ownerLogin.body.token as string;
    const adminToken = adminLogin.body.token as string;
    const moderatorToken = moderatorLogin.body.token as string;
    const memberId = memberLogin.body.user.id as string;
    const ownerId = ownerLogin.body.user.id as string;
    const member = dataStore.getUserById(memberId);
    const rankedUser = dataStore.getUserById('usr_ranked');
    if (!member || !rankedUser) {
      throw new Error('Expected seeded member and ranked users');
    }

    const originalMemberUsername = member.username;
    const originalMemberPreferences = { ...member.preferences };
    const originalRankedRole = rankedUser.role;
    try {
      const updated = await request(app)
        .patch(`/api/moderation/users/${memberId}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          username: 'Mira Chat Editor',
          chatDisplay: {
            usernameColor: '#123456',
            usernameFont: 'serif',
            messageColor: '#abcdef',
            messageFont: 'monospace',
          },
        });
      expect(updated.status).toBe(200);
      expect(updated.body.user).toMatchObject({
        username: 'Mira Chat Editor',
        chatDisplay: {
          usernameColor: '#123456',
          usernameFont: 'serif',
          messageColor: '#abcdef',
          messageFont: 'monospace',
        },
      });
      expect(dataStore.getUserById(memberId)?.preferences).toMatchObject({
        loungeUsernameColor: '#123456',
        loungeUsernameFont: 'serif',
        loungeMessageColor: '#abcdef',
        loungeMessageFont: 'monospace',
      });

      const sameNameStyleUpdate = await request(app)
        .patch(`/api/moderation/users/${memberId}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          username: 'mIrA cHaT eDiToR',
          chatDisplay: {
            usernameColor: 'gradient:plum',
            usernameAppearance: 'sharp_bold_italic',
            messageColor: 'neon:cyan',
            messageAppearance: 'italic',
          },
        });
      expect(sameNameStyleUpdate.status).toBe(200);
      expect(sameNameStyleUpdate.body.user).toMatchObject({
        username: 'mIrA cHaT eDiToR',
        chatDisplay: {
          usernameColor: 'gradient:plum',
          usernameAppearance: 'sharp_bold_italic',
          messageColor: 'neon:cyan',
          messageAppearance: 'italic',
        },
      });

      const duplicateName = await request(app)
        .patch(`/api/moderation/users/${memberId}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ username: 'zylos' });
      expect(duplicateName.status).toBe(409);

      const invalidName = await request(app)
        .patch(`/api/moderation/users/${memberId}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ username: ' Invalid ' });
      expect(invalidName.status).toBe(400);

      const ownerProtected = await request(app)
        .patch(`/api/moderation/users/${ownerId}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ username: 'zylos_edited' });
      expect(ownerProtected.status).toBe(403);

      await dataStore.updateUser(rankedUser.id, (user) => {
        user.role = 'ADMIN';
      });
      const otherAdminProtected = await request(app)
        .patch(`/api/moderation/users/${rankedUser.id}/identity`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ username: 'ranked_edited' });
      expect(otherAdminProtected.status).toBe(403);

      const moderatorDenied = await request(app)
        .patch(`/api/moderation/users/${memberId}/identity`)
        .set('Authorization', `Bearer ${moderatorToken}`)
        .send({ username: 'Moderator Rename' });
      expect(moderatorDenied.status).toBe(403);

      const ownerAllowed = await request(app)
        .patch(`/api/moderation/users/${rankedUser.id}/identity`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ username: rankedUser.username });
      expect(ownerAllowed.status).toBe(200);
    } finally {
      const restoredMember = await dataStore.updateUser(memberId, (user) => {
        user.username = originalMemberUsername;
        user.preferences = originalMemberPreferences;
      });
      const restoredRankedUser = await dataStore.updateUser(
        rankedUser.id,
        (user) => {
          user.role = originalRankedRole;
        },
      );
      if (restoredMember) publicRoom.updatePresenceUser(restoredMember);
      if (restoredRankedUser) publicRoom.updatePresenceUser(restoredRankedUser);
    }
  });

  it('allows reports without optional moderator details', async () => {
    const reporterLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    expect(reporterLogin.status).toBe(200);
    expect(ownerLogin.status).toBe(200);

    for (const submission of [
      { category: 'other' },
      { category: 'spam', reason: '' },
    ]) {
      const report = await request(app)
        .post('/api/moderation/reports')
        .set('Authorization', `Bearer ${reporterLogin.body.token as string}`)
        .send({ targetUserId: 'usr_ranked', ...submission });

      expect(report.status).toBe(201);
      expect(report.body.report.reason).toBe('No additional details provided');

      const resolved = await request(app)
        .patch(`/api/moderation/reports/${report.body.report.id}`)
        .set('Authorization', `Bearer ${ownerLogin.body.token as string}`)
        .send({ status: 'resolved' });
      expect(resolved.status).toBe(200);
    }
  });

  it('preserves reported chat attachments and excludes attachment placeholders', async () => {
    const reporterLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const targetLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'soren', password: 'YazhiDemo!2026' });
    expect(reporterLogin.status).toBe(200);
    expect(targetLogin.status).toBe(200);

    const attachments = [
      {
        kind: 'gif' as const,
        url: 'https://media.giphy.com/media/report-test/giphy.gif',
        provider: 'giphy' as const,
        providerId: 'report-test',
      },
    ];
    const message = publicRoom.appendMessage({
      senderId: targetLogin.body.user.id as string,
      senderUsername: 'soren',
      senderRole: 'ADMIN',
      senderTier: 'BRONZE',
      senderAvatarUrl: '',
      text: 'Reported GIF content',
      mentions: [],
      attachments,
    });

    try {
      const report = await request(app)
        .post('/api/moderation/reports')
        .set('Authorization', `Bearer ${reporterLogin.body.token as string}`)
        .send({
          targetUserId: targetLogin.body.user.id,
          messageId: message.id,
          category: 'spam',
          reason: 'The attached GIF is inappropriate',
        });

      expect(report.status).toBe(201);
      expect(report.body.report).toMatchObject({
        messageExcerpt: 'Reported GIF content',
        attachments,
      });

      const storedReport = dataStore
        .listReports()
        .find((item) => item.id === report.body.report.id);
      if (!storedReport) throw new Error('Expected the new report to persist');
      storedReport.attachments = [];
      storedReport.messageExcerpt = 'Reported GIF content [gif]';

      const ownerLogin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'zylos', password: '1234567890' });
      const inbox = await request(app)
        .get('/api/moderation/reports')
        .set('Authorization', `Bearer ${ownerLogin.body.token as string}`);
      const enrichedReport = (
        inbox.body.reports as Array<{
          id: string;
          messageExcerpt?: string;
          attachments: typeof attachments;
        }>
      ).find((item) => item.id === report.body.report.id);

      expect(enrichedReport).toMatchObject({
        messageExcerpt: 'Reported GIF content',
        attachments,
      });
    } finally {
      publicRoom.deleteMessage(message.id);
    }
  });

  it('audits profile warnings and enforces warning authority', async () => {
    const login = async (identifier: string, password = 'YazhiDemo!2026') => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body as {
        token: string;
        user: { id: string; role: string };
      };
    };
    const [owner, moderator, member] = await Promise.all([
      login('zylos', '1234567890'),
      login('lyra'),
      login('mira'),
    ]);

    const warning = await request(app)
      .post('/api/moderation/users/usr_ranked/warn')
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({
        category: 'inappropriate_avatar',
        note: 'Please replace the image with one that follows the rules.',
      });
    expect(warning.status).toBe(201);
    expect(warning.body.warning).toMatchObject({
      targetUserId: 'usr_ranked',
      category: 'inappropriate_avatar',
      categoryLabel: 'Inappropriate avatar or profile image',
      note: 'Please replace the image with one that follows the rules.',
      actorProfile: { userId: 'usr_mod' },
      targetProfile: { userId: 'usr_ranked' },
    });

    const invalidWarning = await request(app)
      .post('/api/moderation/users/usr_ranked/warn')
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ category: 'unknown_reason' });
    expect(invalidWarning.status).toBe(400);

    const memberWarning = await request(app)
      .post('/api/moderation/users/usr_ranked/warn')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ category: 'spam_flooding' });
    expect(memberWarning.status).toBe(403);

    const higherAuthorityWarning = await request(app)
      .post(`/api/moderation/users/${owner.user.id}/warn`)
      .set('Authorization', `Bearer ${moderator.token}`)
      .send({ category: 'other' });
    expect(higherAuthorityWarning.status).toBe(403);

    const overview = await request(app)
      .get('/api/moderation/overview')
      .set('Authorization', `Bearer ${moderator.token}`);
    expect(overview.status).toBe(200);
    expect(overview.body.auditEvents).toContainEqual(
      expect.objectContaining({
        action: 'USER_WARNED',
        targetId: 'usr_ranked',
        reason:
          'Inappropriate avatar or profile image: Please replace the image with one that follows the rules.',
      }),
    );
  });

  it('awards XP per accepted message and counts short sticker shares as valid chatters', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const userId = login.body.user.id as string;
    const before = login.body.user.experiencePoints as number;
    const beforeValidMessages = login.body.user.validMessages as number;
    const rankedBefore = await dataStore.getRankedLeaderboard('weekly');
    const rankedScoreBefore =
      rankedBefore.find((entry) => entry.user.id === userId)?.score ?? 0;

    const publicMessage = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'hi' });
    expect(publicMessage.status).toBe(201);

    const privateMessage = await request(app)
      .post('/api/pm/conversations/usr_reg_1/messages')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'pm' });
    expect(privateMessage.status).toBe(201);

    const shortStickerMessage = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'x', giphyStickerId: 'short-valid-sticker' });
    expect(shortStickerMessage.status).toBe(201);

    const qualifyingTextMessage = await request(app)
      .post('/api/chat/public-messages')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'abcdef' });
    expect(qualifyingTextMessage.status).toBe(201);

    const updated = await request(app)
      .get(`/api/users/${userId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(updated.body.user.experiencePoints).toBe(before + 4);
    expect(updated.body.user.validMessages).toBe(beforeValidMessages + 2);

    const xpLeaderboard = await request(app).get(
      '/api/leaderboards?category=xp&period=all_time',
    );
    expect(
      xpLeaderboard.body.entries.find(
        (entry: { user: { id: string } }) => entry.user.id === userId,
      ).score,
    ).toBe(before + 4);
    const rankedAfter = await request(app).get(
      '/api/leaderboards?category=ranked&period=weekly',
    );
    expect(rankedAfter.status).toBe(200);
    const rankedScoreAfter =
      rankedAfter.body.entries.find(
        (entry: { user: { id: string } }) => entry.user.id === userId,
      )?.score ?? 0;
    expect(rankedScoreAfter - rankedScoreBefore).toBeCloseTo(0.44, 2);
  });

  it('pays gift and podium bonuses into the following period only once', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-06T12:00:00.000Z'));
    const ledger = new DataStore();

    try {
      await ledger.init(false);
      const sender = ledger.getUserById('usr_owner')!;
      const recipient = ledger.getUserById('usr_reg_1')!;
      const chatter = ledger.getUserById('usr_reg_2')!;
      const gift = ledger
        .listGiftCatalog()
        .find((item) => item.id === 'smiley-emoji')!;

      const chatterStart = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-06T12:00:00.000Z'),
      );
      const chatterStartScore =
        chatterStart.find((entry) => entry.user.id === chatter.id)?.score ?? 0;
      for (let message = 0; message < 101; message += 1) {
        await ledger.updateUser(chatter.id, (user) => {
          user.validMessages += 1;
          user.experiencePoints += 1;
        });
      }
      const chatterAfter = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-06T12:00:00.000Z'),
      );
      expect(
        (chatterAfter.find((entry) => entry.user.id === chatter.id)?.score ??
          0) - chatterStartScore,
      ).toBe(22);

      await ledger.updateUser(recipient.id, (user) => {
        user.streakDays = 3;
        user.dailyCheckinDate = '2025-01-06';
        user.dailyCheckinDates = ['2025-01-04', '2025-01-05', '2025-01-06'];
      });
      const weeklyStart = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-06T12:00:00.000Z'),
      );
      const initialWeeklyScore =
        weeklyStart.find((entry) => entry.user.id === recipient.id)?.score ?? 0;
      expect(initialWeeklyScore).toBe(1.65);
      await ledger.sendGift(sender.id, recipient.id, gift);
      const weeklyEnd = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-12T23:59:00.000Z'),
      );
      expect(
        weeklyEnd.find((entry) => entry.user.id === recipient.id)?.score,
      ).toBe(initialWeeklyScore + 1.65);

      const nextWeek = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-13T00:00:00.000Z'),
      );
      const recipientNextWeekScore =
        nextWeek.find((entry) => entry.user.id === recipient.id)?.score ?? 0;
      expect(recipientNextWeekScore).toBeGreaterThanOrEqual(
        initialWeeklyScore + gift.price * 0.1,
      );
      const repeatedNextWeek = await ledger.getRankedLeaderboard(
        'weekly',
        new Date('2025-01-13T00:00:00.000Z'),
      );
      expect(
        repeatedNextWeek.find((entry) => entry.user.id === recipient.id)?.score,
      ).toBe(recipientNextWeekScore);

      vi.setSystemTime(new Date('2025-02-01T12:00:00.000Z'));
      const monthlyStart = await ledger.getRankedLeaderboard(
        'monthly',
        new Date('2025-02-01T00:00:00.000Z'),
      );
      const initialMonthlyScore =
        monthlyStart.find((entry) => entry.user.id === recipient.id)?.score ??
        0;
      await ledger.sendGift(sender.id, recipient.id, gift);
      const monthEnd = await ledger.getRankedLeaderboard(
        'monthly',
        new Date('2025-02-28T23:59:00.000Z'),
      );
      expect(
        monthEnd.find((entry) => entry.user.id === recipient.id)?.score,
      ).toBe(initialMonthlyScore);

      const nextMonth = await ledger.getRankedLeaderboard(
        'monthly',
        new Date('2025-03-01T00:00:00.000Z'),
      );
      expect(
        nextMonth.find((entry) => entry.user.id === recipient.id)?.score,
      ).toBeGreaterThanOrEqual(initialMonthlyScore + gift.price * 0.1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('calculates Overall from reverse ranks among registered accounts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-06T12:00:00.000Z'));
    const ledger = new DataStore();

    try {
      await ledger.init(false);
      const owner = ledger.getUserById('usr_owner')!;
      const firstMember = ledger.getUserById('usr_reg_1')!;
      const secondMember = ledger.getUserById('usr_reg_2')!;
      const eligibleIds = new Set([owner.id, firstMember.id, secondMember.id]);

      for (const user of ledger.listUsers()) {
        if (!eligibleIds.has(user.id)) {
          await ledger.updateUser(user.id, (account) => {
            account.role = 'GUEST';
            account.gold = 10_000_000;
            account.likesReceived = 10_000;
          });
        }
      }

      const checkins = [
        ['2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10'],
        ['2025-01-06', '2025-01-07', '2025-01-08'],
        ['2025-01-06'],
      ];
      const metrics = [
        { gold: 1_000_000, likes: 100, xp: 5_000, valid: 10_000 },
        { gold: 100_000, likes: 50, xp: 3_000, valid: 6_000 },
        { gold: 10_000, likes: 10, xp: 1_000, valid: 3_000 },
      ];
      for (const [index, user] of [
        owner,
        firstMember,
        secondMember,
      ].entries()) {
        const dates = checkins[index]!;
        await ledger.updateUser(user.id, (account) => {
          account.gold = metrics[index]!.gold;
          account.likesReceived = metrics[index]!.likes;
          account.experiencePoints = metrics[index]!.xp;
          account.validMessages = metrics[index]!.valid;
          account.dailyCheckinDates = dates;
          account.dailyCheckinDate = dates[dates.length - 1];
          account.streakDays = dates.length;
        });
      }

      await ledger.updateUser(firstMember.id, (account) => {
        account.gold = 1_000;
      });
      const gift = ledger
        .listGiftCatalog()
        .find((item) => item.id === 'smiley-emoji')!;
      for (let count = 0; count < 3; count += 1) {
        await ledger.sendGift(firstMember.id, owner.id, gift);
      }

      const referenceDate = new Date('2025-01-10T12:00:00.000Z');
      const weekly = await ledger.getLeaderboard(
        'overall',
        'weekly',
        referenceDate,
      );
      const monthly = await ledger.getLeaderboard(
        'overall',
        'monthly',
        referenceDate,
      );
      const allTime = await ledger.getLeaderboard(
        'overall',
        'all_time',
        referenceDate,
      );

      expect(weekly.find((entry) => entry.user.id === owner.id)?.score).toBe(
        5.2,
      );
      expect(monthly.find((entry) => entry.user.id === owner.id)?.score).toBe(
        7.8,
      );
      expect(allTime.find((entry) => entry.user.id === owner.id)?.score).toBe(
        19.2,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses cumulative level thresholds and ranks by level', async () => {
    expect(getLevelProgress(0)).toEqual({
      level: 0,
      xpProgress: 0,
      xpRequired: 10,
    });
    expect(getLevelProgress(9).level).toBe(0);
    expect(getLevelProgress(10)).toEqual({
      level: 1,
      xpProgress: 0,
      xpRequired: 35,
    });
    expect(getLevelProgress(44)).toEqual({
      level: 1,
      xpProgress: 34,
      xpRequired: 35,
    });
    expect(getLevelProgress(45)).toEqual({
      level: 2,
      xpProgress: 0,
      xpRequired: 70,
    });
    expect(getLevelProgress(114)).toEqual({
      level: 2,
      xpProgress: 69,
      xpRequired: 70,
    });
    expect(getLevelProgress(115)).toEqual({
      level: 3,
      xpProgress: 0,
      xpRequired: 140,
    });
    expect(getLevelProgress(255).level).toBe(4);

    const first = dataStore.getUserById('usr_owner')!;
    const second = dataStore.getUserById('usr_reg_1')!;
    const firstOriginal = structuredClone(first);
    const secondOriginal = structuredClone(second);
    try {
      await dataStore.updateUser(first.id, (user) => {
        user.experiencePoints = 45;
      });
      await dataStore.updateUser(second.id, (user) => {
        user.experiencePoints = 10;
      });
      const entries = await dataStore.getLeaderboard('level', 'all_time');
      expect(entries.find((entry) => entry.user.id === first.id)?.score).toBe(
        2,
      );
      expect(entries.find((entry) => entry.user.id === second.id)?.score).toBe(
        1,
      );
      expect(
        entries.findIndex((entry) => entry.user.id === first.id),
      ).toBeLessThan(entries.findIndex((entry) => entry.user.id === second.id));

      const defaultLevelPeriod = await request(app).get(
        '/api/leaderboards?category=level',
      );
      expect(defaultLevelPeriod.body.period).toBe('all_time');
      const weeklyLevelPeriod = await request(app).get(
        '/api/leaderboards?category=level&period=weekly',
      );
      expect(weeklyLevelPeriod.status).toBe(400);
    } finally {
      await dataStore.updateUser(first.id, (user) =>
        Object.assign(user, firstOriginal),
      );
      await dataStore.updateUser(second.id, (user) =>
        Object.assign(user, secondOriginal),
      );
    }
  });

  it('reports newly reached levels for public and private message XP', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    await isolatedStore.updateUser('usr_owner', (user) => {
      user.experiencePoints = 9;
    });

    await expect(
      isolatedStore.recordPublicMessageStats('usr_owner', {
        isValidMessage: false,
        goldAward: 0,
      }),
    ).resolves.toBe(1);
    await expect(
      isolatedStore.recordPublicMessageStats('usr_owner', {
        isValidMessage: false,
        goldAward: 0,
      }),
    ).resolves.toBeNull();

    await isolatedStore.updateUser('usr_owner', (user) => {
      user.experiencePoints = 9;
    });
    const privateMessage = isolatedStore.createRealtimePrivateMessage(
      'usr_owner',
      'usr_reg_1',
      'Level up test',
      [],
      undefined,
      '4cf8d51a-2d2a-4f41-a599-1b8c0ce0d671',
    );
    expect(privateMessage.reachedLevel).toBe(1);
    expect(
      isolatedStore.createRealtimePrivateMessage(
        'usr_owner',
        'usr_reg_1',
        'Level up test',
        [],
        undefined,
        '4cf8d51a-2d2a-4f41-a599-1b8c0ce0d671',
      ).reachedLevel,
    ).toBeNull();
  });

  it('tracks lifetime Gold and enforces the daily valid-message Gold cap', async () => {
    const user = dataStore.getUserById('usr_reg_1')!;
    const original = structuredClone(user);
    const rewardConfig = dataStore.getRewardConfig();
    const originalMessageCap = rewardConfig.dailyMessageGoldCap;

    try {
      rewardConfig.dailyMessageGoldCap = 4;
      await dataStore.updateUser(user.id, (account) => {
        account.goldEarnedToday = 0;
        account.goldMessageEarnedToday = 0;
        account.goldLastEarnedDate = new Date().toISOString().slice(0, 10);
      });
      const startingBalance = user.gold;
      const startingEarned = user.goldEarnedTotal ?? user.gold;

      expect(
        await dataStore.awardBoundedGold(user.id, 2, { isMessageReward: true }),
      ).toEqual({ awarded: 2, capped: false });
      expect(
        await dataStore.awardBoundedGold(user.id, 2, { isMessageReward: true }),
      ).toEqual({ awarded: 2, capped: false });
      expect(
        await dataStore.awardBoundedGold(user.id, 2, { isMessageReward: true }),
      ).toEqual({ awarded: 0, capped: true });

      expect(user.gold).toBe(startingBalance + 4);
      expect(user.goldEarnedTotal).toBe(startingEarned + 4);
      expect(user.goldMessageEarnedToday).toBe(4);
      const weeklyGold = (
        await dataStore.getLeaderboard('gold', 'weekly')
      ).find((entry) => entry.user.id === user.id);
      expect(weeklyGold).toMatchObject({
        score: user.gold,
        goldEarnedTotal: startingEarned + 4,
      });
    } finally {
      rewardConfig.dailyMessageGoldCap = originalMessageCap;
      await dataStore.updateUser(user.id, (account) =>
        Object.assign(account, original),
      );
    }
  });

  it('transfers at least 1,000 Gold directly and preserves lifetime-earned totals', async () => {
    const sender = dataStore.getUserById('usr_owner')!;
    const recipient = dataStore.getUserById('usr_reg_1')!;
    const senderOriginal = structuredClone(sender);
    const recipientOriginal = structuredClone(recipient);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: sender.username, password: '1234567890' });
    const token = login.body.token as string;
    const senderGoldBefore = sender.gold;
    const recipientGoldBefore = recipient.gold;
    const senderEarnedBefore = sender.goldEarnedTotal ?? sender.gold;
    const recipientEarnedBefore = recipient.goldEarnedTotal ?? recipient.gold;
    const emit = vi.fn();
    const io = {
      to: vi.fn(() => ({ emit })),
      in: vi.fn(() => ({ disconnectSockets: vi.fn() })),
    } as unknown as Server;
    const realtimeApp = createApp(io);

    try {
      const tooSmall = await request(app)
        .post('/api/users/me/gold/transfer')
        .set('Authorization', `Bearer ${token}`)
        .send({ recipientId: recipient.id, amount: 999 });
      expect(tooSmall.status).toBe(400);

      const selfTransfer = await request(app)
        .post('/api/users/me/gold/transfer')
        .set('Authorization', `Bearer ${token}`)
        .send({ recipientId: sender.id, amount: 1000 });
      expect(selfTransfer.status).toBe(400);

      const transfer = await request(realtimeApp)
        .post('/api/users/me/gold/transfer')
        .set('Authorization', `Bearer ${token}`)
        .send({ recipientId: recipient.id, amount: 1000 });
      expect(transfer.status).toBe(201);
      expect(io.to).toHaveBeenCalledWith(`user:${recipient.id}`);
      expect(emit).toHaveBeenCalledWith(
        'notification:gold_received',
        expect.objectContaining({
          amount: 1000,
          sender: expect.objectContaining({ id: sender.id }),
        }),
      );
      expect(transfer.body.sender.gold).toBe(senderGoldBefore - 1000);
      expect(transfer.body.recipient.gold).toBe(recipientGoldBefore + 1000);
      expect(sender.goldEarnedTotal).toBe(senderEarnedBefore);
      expect(recipient.goldEarnedTotal).toBe(recipientEarnedBefore);
    } finally {
      await dataStore.updateUser(sender.id, (user) =>
        Object.assign(user, senderOriginal),
      );
      await dataStore.updateUser(recipient.id, (user) =>
        Object.assign(user, recipientOriginal),
      );
    }
  });

  it('allows one profile like per member, rejects self-likes, and ranks total likes all-time', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const likerId = login.body.user.id as string;
    const target = dataStore.getUserById('usr_reg_1')!;
    const original = structuredClone(target);
    const likesBefore = target.likesReceived;
    const profileLikesBefore = target.profileLikesReceived ?? 0;

    try {
      const selfLike = await request(app)
        .post(`/api/users/${likerId}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(selfLike.status).toBe(400);
      const selfUnlike = await request(app)
        .delete(`/api/users/${likerId}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(selfUnlike.status).toBe(400);

      const firstLike = await request(app)
        .post(`/api/users/${target.id}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(firstLike.body).toMatchObject({
        liked: true,
        added: true,
        profileLikesReceived: profileLikesBefore + 1,
      });

      const repeatedLike = await request(app)
        .post(`/api/users/${target.id}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(repeatedLike.body).toMatchObject({
        liked: true,
        added: false,
        profileLikesReceived: profileLikesBefore + 1,
      });

      const profile = await request(app)
        .get(`/api/users/${target.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(profile.body.viewerHasLiked).toBe(true);
      expect(profile.body.user).toMatchObject({
        likesReceived: likesBefore,
        profileLikesReceived: profileLikesBefore + 1,
      });

      const likesLeaderboard = await request(app).get(
        '/api/leaderboards?category=likes',
      );
      expect(likesLeaderboard.body.period).toBe('all_time');
      expect(
        likesLeaderboard.body.entries.find(
          (entry: { user: { id: string } }) => entry.user.id === target.id,
        ).score,
      ).toBe(likesBefore);
      const weeklyLikesLeaderboard = await request(app).get(
        '/api/leaderboards?category=likes&period=weekly',
      );
      expect(weeklyLikesLeaderboard.status).toBe(400);

      const revokedLike = await request(app)
        .delete(`/api/users/${target.id}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(revokedLike.body).toMatchObject({
        liked: false,
        removed: true,
        profileLikesReceived: profileLikesBefore,
      });

      const repeatedUnlike = await request(app)
        .delete(`/api/users/${target.id}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(repeatedUnlike.body).toMatchObject({
        liked: false,
        removed: false,
        profileLikesReceived: profileLikesBefore,
      });

      const unlikedProfile = await request(app)
        .get(`/api/users/${target.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(unlikedProfile.body.viewerHasLiked).toBe(false);

      const restoredLike = await request(app)
        .post(`/api/users/${target.id}/like`)
        .set('Authorization', `Bearer ${token}`);
      expect(restoredLike.body).toMatchObject({
        liked: true,
        added: true,
        profileLikesReceived: profileLikesBefore + 1,
      });
    } finally {
      await dataStore.updateUser(target.id, (user) => {
        Object.assign(user, original);
      });
    }
  });

  it('sends priced gifts, enforces profile visibility, and manages custom catalog items', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const memberLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'mira', password: 'YazhiDemo!2026' });
    const ownerToken = ownerLogin.body.token as string;
    const memberToken = memberLogin.body.token as string;
    const memberId = memberLogin.body.user.id as string;

    const catalog = await request(app).get('/api/gifts/catalog');
    expect(catalog.status).toBe(200);
    expect(catalog.body.catalog).toHaveLength(50);
    expect(
      catalog.body.catalog.find(
        (item: { id: string }) => item.id === 'eternal-blue-diamond',
      ).price,
    ).toBe(500);
    expect(
      catalog.body.catalog.find(
        (item: { id: string }) => item.id === 'luxury-yacht',
      ).price,
    ).toBe(485);

    const custom = await request(app)
      .post('/api/gifts/catalog')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Test Gift',
        emoji: '🎁',
        description: 'A custom test gift',
        tier: 1,
        price: 5,
      });
    expect(custom.status).toBe(201);
    expect(custom.body.item.isCustom).toBe(true);

    const hidden = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ preferences: { showGiftsOnProfile: false } });
    expect(hidden.status).toBe(200);

    const ownerGold = ownerLogin.body.user.gold as number;
    const ownerEarnedGold = dataStore.getUserById(
      ownerLogin.body.user.id as string,
    )?.goldEarnedTotal;
    const selfGift = await request(app)
      .post('/api/gifts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        recipientId: ownerLogin.body.user.id as string,
        giftId: 'smiley-emoji',
      });
    expect(selfGift.status).toBe(400);

    const sent = await request(app)
      .post('/api/gifts/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ recipientId: memberId, giftId: 'smiley-emoji' });
    expect(sent.status).toBe(201);
    expect(sent.body.sender.gold).toBe(ownerGold - 25);

    const goldLeaderboard = await request(app).get(
      '/api/leaderboards?category=gold&period=all_time',
    );
    const ownerGoldEntry = goldLeaderboard.body.entries.find(
      (entry: { user: { id: string } }) =>
        entry.user.id === (ownerLogin.body.user.id as string),
    );
    expect(ownerGoldEntry.currentGold).toBe(ownerGold - 25);
    expect(ownerGoldEntry.user.gold).toBe(ownerGold - 25);
    expect(ownerGoldEntry.goldEarnedTotal).toBe(ownerEarnedGold);

    const giftsLeaderboard = await request(app).get(
      '/api/leaderboards?category=gifts&period=all_time',
    );
    expect(giftsLeaderboard.status).toBe(200);
    expect(
      giftsLeaderboard.body.entries.find(
        (entry: { user: { id: string } }) => entry.user.id === memberId,
      ).score,
    ).toBe(1);
    const defaultPeriodGiftsLeaderboard = await request(app).get(
      '/api/leaderboards?category=gifts',
    );
    expect(defaultPeriodGiftsLeaderboard.body.period).toBe('all_time');
    const weeklyGiftsLeaderboard = await request(app).get(
      '/api/leaderboards?category=gifts&period=weekly',
    );
    expect(weeklyGiftsLeaderboard.status).toBe(400);

    const privateHistory = await request(app)
      .get(`/api/gifts/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(privateHistory.body.hidden).toBe(true);
    expect(privateHistory.body.gifts).toHaveLength(0);

    const ownerHistory = await request(app)
      .get(`/api/gifts/${memberId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(ownerHistory.body.hidden).toBe(false);
    expect(ownerHistory.body.gifts[0].giftName).toBe('Smiley Emoji');

    const unhidden = await request(app)
      .patch('/api/users/me/profile')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ preferences: { showGiftsOnProfile: true } });
    expect(unhidden.status).toBe(200);
    const publicHistory = await request(app)
      .get(`/api/gifts/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(publicHistory.body.gifts).toHaveLength(1);

    const removed = await request(app)
      .delete(`/api/gifts/catalog/${custom.body.item.id as string}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(removed.status).toBe(200);
  });

  it('ranks streaks by bounded consecutive check-ins and shows current streak separately', async () => {
    const member = dataStore.getUserById('usr_reg_1')!;
    const original = structuredClone(member);
    const dateKeys = [
      '2023-01-01',
      '2023-01-02',
      '2023-01-03',
      '2023-01-04',
      '2023-01-05',
      '2023-01-06',
      '2023-01-07',
      '2024-05-30',
      '2024-05-31',
      '2024-06-01',
      '2024-06-02',
      '2024-06-03',
      '2024-06-04',
      '2024-06-06',
      '2024-06-07',
    ];

    try {
      await dataStore.updateUser(member.id, (user) => {
        user.dailyCheckinDates = dateKeys;
        user.dailyCheckinDate = '2024-06-05';
        user.streakDays = 9;
      });

      const weekly = (
        await dataStore.getLeaderboard(
          'streak',
          'weekly',
          new Date('2024-06-05T12:00:00Z'),
        )
      ).find((entry) => entry.user.id === member.id);
      const monthly = (
        await dataStore.getLeaderboard(
          'streak',
          'monthly',
          new Date('2024-06-05T12:00:00Z'),
        )
      ).find((entry) => entry.user.id === member.id);
      const allTime = (
        await dataStore.getLeaderboard(
          'streak',
          'all_time',
          new Date('2024-06-05T12:00:00Z'),
        )
      ).find((entry) => entry.user.id === member.id);

      expect(weekly).toMatchObject({ score: 3, currentStreak: 9 });
      expect(monthly).toMatchObject({ score: 5, currentStreak: 9 });
      expect(allTime).toMatchObject({ score: 7, currentStreak: 9 });
    } finally {
      await dataStore.updateUser(member.id, (user) => {
        Object.assign(user, original);
      });
    }
  });

  it('starts a new current streak after a missed check-in day and records the date', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const user = dataStore.getUserById(login.body.user.id as string)!;
    const original = structuredClone(user);

    try {
      await dataStore.updateUser(user.id, (account) => {
        account.dailyCheckinDate = '2020-01-01';
        account.dailyCheckinDates = [];
        account.streakDays = 12;
      });

      const response = await request(app)
        .post('/api/rewards/daily-checkin')
        .set('Authorization', `Bearer ${token}`)
        .send();

      expect(response.status).toBe(200);
      expect(response.body.streakDays).toBe(1);
      expect(dataStore.getUserById(user.id)?.dailyCheckinDates).toContain(
        new Date().toISOString().slice(0, 10),
      );
    } finally {
      await dataStore.updateUser(user.id, (account) => {
        Object.assign(account, original);
      });
    }
  });

  it('reports zero current streak before the first daily check-in', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const user = dataStore.getUserById(login.body.user.id as string)!;
    const original = structuredClone(user);

    try {
      await dataStore.updateUser(user.id, (account) => {
        account.streakDays = 1;
        delete account.dailyCheckinDate;
        account.dailyCheckinDates = [];
      });

      const overview = await request(app)
        .get('/api/rewards/overview?timeZone=Asia%2FKolkata')
        .set('Authorization', `Bearer ${token}`);

      expect(overview.status).toBe(200);
      expect(overview.body.user.streakDays).toBe(0);
      expect(overview.body.isStreakInterrupted).toBe(false);
    } finally {
      await dataStore.updateUser(user.id, (account) => {
        Object.assign(account, original);
      });
    }
  });

  it('tracks unseen reward notifications and claims achievement Gold once', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const user = dataStore.getUserById(login.body.user.id as string)!;
    const original = structuredClone(user);
    const today = new Date().toISOString().slice(0, 10);
    const bronzeCap = dataStore.getTierAllowance('BRONZE').dailyGoldCap;

    try {
      await dataStore.updateUser(user.id, (account) => {
        account.gold = 50;
        account.goldEarnedTotal = 50;
        account.goldEarnedToday = bronzeCap;
        account.goldLastEarnedDate = today;
        account.rankingPoints = 0;
        account.rewardTier = 'BRONZE';
        account.likesReceived = 25;
        account.gifsShared = 0;
        account.validMessages = 0;
        account.streakDays = 1;
        account.unlockedAchievements = [];
        account.claimedAchievementIds = [];
        account.seenAchievementIds = [];
      });

      const beforeView = await request(app)
        .get('/api/rewards/notifications')
        .set('Authorization', `Bearer ${token}`);
      expect(beforeView.body).toEqual({ unseenCount: 1, unclaimedCount: 1 });

      const viewed = await request(app)
        .post('/api/rewards/notifications/viewed')
        .set('Authorization', `Bearer ${token}`);
      expect(viewed.body).toEqual({ unseenCount: 0, unclaimedCount: 1 });

      const claim = await request(app)
        .post('/api/rewards/achievements/likes_25/claim')
        .set('Authorization', `Bearer ${token}`);
      expect(claim.status).toBe(200);
      expect(claim.body.awardedGold).toBe(10);
      expect(claim.body.user.gold).toBe(60);
      expect(dataStore.getUserById(user.id)?.goldEarnedToday).toBe(bronzeCap);

      const afterClaim = await request(app)
        .get('/api/rewards/notifications')
        .set('Authorization', `Bearer ${token}`);
      expect(afterClaim.body).toEqual({ unseenCount: 0, unclaimedCount: 0 });

      const duplicateClaim = await request(app)
        .post('/api/rewards/achievements/likes_25/claim')
        .set('Authorization', `Bearer ${token}`);
      expect(duplicateClaim.status).toBe(409);
    } finally {
      await dataStore.updateUser(user.id, (account) => {
        Object.assign(account, original);
      });
    }
  });

  it('accepts safe background URLs and uploads only matching supported media', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lqkAAAAASUVORK5CYII=',
      'base64',
    );

    const unsafeUrl = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: 'http://example.com/background.gif', type: 'image' });
    expect(unsafeUrl.status).toBe(400);

    const safeUrl = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: '  https://example.com/background.gif  ', type: 'image' });
    expect(safeUrl.status).toBe(200);
    expect(safeUrl.body.user.profileBackgroundUrl).toContain('https://');

    const bgmUrl = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Direct Track',
        artist: 'Test Artist',
        url: '  https://cdn.example.com/track.mp3  ',
        sizeBytes: 1_000_000,
        durationSec: 165,
      });
    expect(bgmUrl.status).toBe(200);
    expect(bgmUrl.body.user.bgm.url).toBe('https://cdn.example.com/track.mp3');

    const invalidBgmUrl = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Invalid Track',
        artist: 'Test Artist',
        url: 'http://cdn.example.com/track.mp3',
        sizeBytes: 1_000_000,
        durationSec: 165,
      });
    expect(invalidBgmUrl.status).toBe(400);

    const missingBgmUrl = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Missing Source',
        artist: 'Test Artist',
        sizeBytes: 1_000_000,
        durationSec: 165,
      });
    expect(missingBgmUrl.status).toBe(400);

    const themeBeforeUpload = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ theme: 'ocean' });
    expect(themeBeforeUpload.status).toBe(200);

    const mismatch = await request(app)
      .post('/api/users/me/background/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/jpeg')
      .send(png);
    expect(mismatch.status).toBe(415);

    const oversizedUpload = await request(app)
      .post('/api/users/me/background/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .send(Buffer.alloc(3 * 1024 * 1024 + 1));
    expect(oversizedUpload.status).toBe(413);
    expect(oversizedUpload.body.error).toContain('3 MB');

    const upload = await request(app)
      .post('/api/users/me/background/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .send(png);
    expect(upload.status).toBe(200);
    expect(upload.body.user.profileBackgroundType).toBe('image');
    expect(upload.body.user.profileBackgroundTheme).toBeUndefined();
    const uploadedBackgroundUrl = upload.body.user
      .profileBackgroundUrl as string;
    const storedBackground = await request(app).get(uploadedBackgroundUrl);
    expect(storedBackground.status).toBe(200);
    expect(storedBackground.headers['content-type']).toContain('image/png');

    const selectedTheme = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ theme: 'ocean' });
    expect(selectedTheme.status).toBe(200);
    expect(selectedTheme.body.user.profileBackgroundTheme).toBe('ocean');
    expect(selectedTheme.body.user.profileBackgroundUrl).toBeUndefined();
    const replacedBackground = await request(app).get(uploadedBackgroundUrl);
    expect(replacedBackground.status).toBe(404);

    const defaultTheme = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ theme: null });
    expect(defaultTheme.status).toBe(200);
    expect(defaultTheme.body.user.profileBackgroundTheme).toBeUndefined();

    const cleared = await request(app)
      .patch('/api/users/me/background')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.user.profileBackgroundUrl).toBeUndefined();
    const deletedBackground = await request(app).get(uploadedBackgroundUrl);
    expect(deletedBackground.status).toBe(404);
  });

  it('stores, serves, and replaces local profile avatar uploads', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const originalAvatar = login.body.user.avatarUrl as string;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lqkAAAAASUVORK5CYII=',
      'base64',
    );

    const savedRewardConfig = dataStore.getRewardConfig();
    await dataStore.updateRewardConfig({
      ...savedRewardConfig,
      maxAvatarBytes: 512_000,
    });
    try {
      const avatarAboveLegacyLimit = Buffer.alloc(1024 * 1024 + 1);
      png.copy(avatarAboveLegacyLimit);
      const allowedByTwoMbLimit = await request(app)
        .post('/api/users/me/avatar/upload')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(avatarAboveLegacyLimit);
      expect(allowedByTwoMbLimit.status).toBe(200);
    } finally {
      await dataStore.updateRewardConfig(savedRewardConfig);
    }

    const oversizedAvatar = Buffer.alloc(2 * 1024 * 1024 + 1);
    png.copy(oversizedAvatar);
    const tooLarge = await request(app)
      .post('/api/users/me/avatar/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .send(oversizedAvatar);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error).toContain('2 MB');

    const invalidCrop = await request(app)
      .post('/api/users/me/avatar/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .set('X-Avatar-Crop', JSON.stringify({ x: 2, y: 0, zoom: 1 }))
      .send(png);
    expect(invalidCrop.status).toBe(400);

    const avatarCrop = { x: 0.25, y: -0.2, zoom: 1.8 };
    const uploaded = await request(app)
      .post('/api/users/me/avatar/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .set('X-Avatar-Crop', JSON.stringify(avatarCrop))
      .send(png);
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.user.avatarCrop).toEqual(avatarCrop);
    const avatarUrl = uploaded.body.user.avatarUrl as string;

    if (avatarUrl.startsWith('/api/users/avatar/')) {
      const served = await request(app).get(avatarUrl);
      expect(served.status).toBe(200);
      expect(served.headers['content-type']).toContain('image/png');
      expect(served.body).toEqual(png);
    } else {
      expect(avatarUrl).toMatch(/^https:\/\//);
    }

    const restored = await request(app)
      .post('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarUrl: originalAvatar, sizeBytes: 180_000 });
    expect(restored.status).toBe(200);
    expect(restored.body.user.avatarUrl).toBe(originalAvatar);
    expect(restored.body.user.avatarCrop).toEqual({ x: 0, y: 0, zoom: 1 });

    const secondUpload = await request(app)
      .post('/api/users/me/avatar/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'image/png')
      .send(png);
    expect(secondUpload.status).toBe(200);
    const removedAvatarUrl = secondUpload.body.user.avatarUrl as string;

    const removed = await request(app)
      .delete('/api/users/me/avatar')
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.user.avatarUrl).toBe('');
    expect(removed.body.user.avatarCrop).toBeUndefined();
    if (removedAvatarUrl.startsWith('/api/users/avatar/')) {
      const missingAvatar = await request(app).get(removedAvatarUrl);
      expect(missingAvatar.status).toBe(404);
    }
  });

  it('uploads and shares authenticated images without accepting mismatched file types', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    const token = login.body.token as string;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lqkAAAAASUVORK5CYII=',
      'base64',
    );
    let mediaId: string | undefined;
    let boundaryMediaId: string | undefined;
    let feedBoundaryMediaId: string | undefined;
    let messageId: string | undefined;

    try {
      const maxSizeImage = Buffer.alloc(5 * 1024 * 1024);
      png.copy(maxSizeImage);
      const withinLimit = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(maxSizeImage);
      expect(withinLimit.status).toBe(201);
      boundaryMediaId = withinLimit.body.attachment.id as string;

      const oversizedImage = Buffer.alloc(5 * 1024 * 1024 + 1);
      png.copy(oversizedImage);
      const tooLargeImage = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(oversizedImage);
      expect(tooLargeImage.status).toBe(413);
      expect(tooLargeImage.body.error).toContain('5 MB');

      const maxFeedImage = Buffer.alloc(2 * 1024 * 1024);
      png.copy(maxFeedImage);
      const feedWithinLimit = await request(app)
        .post('/api/chat/media?purpose=community-feed')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(maxFeedImage);
      expect(feedWithinLimit.status).toBe(201);
      feedBoundaryMediaId = feedWithinLimit.body.attachment.id as string;

      const oversizedFeedImage = Buffer.alloc(2 * 1024 * 1024 + 1);
      png.copy(oversizedFeedImage);
      const tooLargeFeedImage = await request(app)
        .post('/api/chat/media?purpose=community-feed')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(oversizedFeedImage);
      expect(tooLargeFeedImage.status).toBe(413);
      expect(tooLargeFeedImage.body.error).toContain('2 MB');
      const feedImageChatShare = await request(app)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: '', mediaIds: [feedBoundaryMediaId] });
      expect(feedImageChatShare.status).toBe(403);

      const unauthenticatedUpload = await request(app)
        .post('/api/chat/media')
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .send(png);
      expect(unauthenticatedUpload.status).toBe(401);

      const mismatchedUpload = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/jpeg')
        .send(png);
      expect(mismatchedUpload.status).toBe(415);

      const upload = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .set('X-File-Name', encodeURIComponent('test.png'))
        .send(png);
      expect(upload.status).toBe(201);
      expect(upload.body.attachment.title).toBe('test.png');
      mediaId = upload.body.attachment.id as string;

      const fetchedImage = await request(app).get(
        upload.body.attachment.url as string,
      );
      expect(fetchedImage.status).toBe(200);
      expect(fetchedImage.headers['content-type']).toContain('image/png');
      expect(Buffer.from(fetchedImage.body).equals(png)).toBe(true);

      const shared = await request(app)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: '', mediaIds: [mediaId] });
      expect(shared.status).toBe(201);
      expect(shared.body.message.attachments[0].url).toBe(
        upload.body.attachment.url,
      );
      messageId = shared.body.message.id as string;

      const deleteShared = await request(app)
        .delete(`/api/chat/media/${mediaId}`)
        .set('Authorization', `Bearer ${token}`);
      expect(deleteShared.status).toBe(409);

      expect(publicRoom.deleteMessage(messageId)).not.toBeNull();
      messageId = undefined;
      const retainedImage = await request(app).get(
        upload.body.attachment.url as string,
      );
      expect(retainedImage.status).toBe(200);
      expect(Buffer.from(retainedImage.body).equals(png)).toBe(true);
    } finally {
      if (messageId) publicRoom.deleteMessage(messageId);
      if (mediaId) {
        await request(app)
          .delete(`/api/chat/media/${mediaId}`)
          .set('Authorization', `Bearer ${token}`);
      }
      if (boundaryMediaId) {
        await request(app)
          .delete(`/api/chat/media/${boundaryMediaId}`)
          .set('Authorization', `Bearer ${token}`);
      }
      if (feedBoundaryMediaId) {
        await request(app)
          .delete(`/api/chat/media/${feedBoundaryMediaId}`)
          .set('Authorization', `Bearer ${token}`);
      }
    }
  });

  it('enforces chat audio duration and video size limits', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    const token = login.body.token as string;
    const makeWav = (seconds: number) => {
      const audio = Buffer.alloc(44 + seconds * 16000);
      audio.write('RIFF', 0);
      audio.writeUInt32LE(audio.length - 8, 4);
      audio.write('WAVEfmt ', 8);
      audio.writeUInt32LE(16, 16);
      audio.writeUInt16LE(1, 20);
      audio.writeUInt16LE(1, 22);
      audio.writeUInt32LE(8000, 24);
      audio.writeUInt32LE(16000, 28);
      audio.writeUInt16LE(2, 32);
      audio.writeUInt16LE(16, 34);
      audio.write('data', 36);
      audio.writeUInt32LE(audio.length - 44, 40);
      return audio;
    };
    const audio = makeWav(1);
    const mov = Buffer.alloc(16);
    mov.writeUInt32BE(mov.length, 0);
    mov.write('ftyp', 4, 'ascii');
    mov.write('qt  ', 8, 'ascii');
    mov.write('qt  ', 12, 'ascii');
    const mediaIds: string[] = [];
    let messageId: string | undefined;

    try {
      const oversizedAudio = makeWav(121);
      const tooLargeAudio = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/wav')
        .send(oversizedAudio);
      expect(tooLargeAudio.status).toBe(400);
      expect(tooLargeAudio.body.error).toContain('2 minutes');

      const oversizedVideo = Buffer.alloc(7.5 * 1024 * 1024 + 1);
      mov.copy(oversizedVideo);
      const tooLargeVideo = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'video/quicktime')
        .send(oversizedVideo);
      expect(tooLargeVideo.status).toBe(413);

      const uploadedAudio = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'audio/wav')
        .set('X-File-Name', encodeURIComponent('track.mp3'))
        .send(audio);
      expect(uploadedAudio.status).toBe(201);
      expect(uploadedAudio.body.attachment.mimeType).toBe('audio/wav');
      mediaIds.push(uploadedAudio.body.attachment.id as string);

      const servedAudio = await request(app).get(
        uploadedAudio.body.attachment.url as string,
      );
      expect(servedAudio.status).toBe(200);
      expect(servedAudio.headers['content-type']).toContain('audio/wav');
      expect(Buffer.from(servedAudio.body).equals(audio)).toBe(true);

      const partialAudio = await request(app)
        .get(uploadedAudio.body.attachment.url as string)
        .set('Range', 'bytes=2-5');
      expect(partialAudio.status).toBe(206);
      expect(partialAudio.headers['accept-ranges']).toBe('bytes');
      expect(partialAudio.headers['content-range']).toBe(
        `bytes 2-5/${audio.length}`,
      );
      expect(Buffer.from(partialAudio.body).equals(audio.subarray(2, 6))).toBe(
        true,
      );

      const unsatisfiableAudioRange = await request(app)
        .get(uploadedAudio.body.attachment.url as string)
        .set('Range', `bytes=${audio.length}-`);
      expect(unsatisfiableAudioRange.status).toBe(416);
      expect(unsatisfiableAudioRange.headers['content-range']).toBe(
        `bytes */${audio.length}`,
      );

      const uploadedVideo = await request(app)
        .post('/api/chat/media')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'video/quicktime')
        .set('X-File-Name', encodeURIComponent('clip.mov'))
        .send(mov);
      expect(uploadedVideo.status).toBe(201);
      expect(uploadedVideo.body.attachment.mimeType).toBe('video/quicktime');
      mediaIds.push(uploadedVideo.body.attachment.id as string);

      const shared = await request(app)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: '', mediaIds: [mediaIds[0], mediaIds[1]] });
      expect(shared.status).toBe(201);
      expect(shared.body.message.attachments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'audio', mimeType: 'audio/wav' }),
          expect.objectContaining({
            kind: 'video',
            mimeType: 'video/quicktime',
          }),
        ]),
      );
      messageId = shared.body.message.id as string;
    } finally {
      if (messageId) publicRoom.deleteMessage(messageId);
      for (const mediaId of mediaIds) {
        await request(app)
          .delete(`/api/chat/media/${mediaId}`)
          .set('Authorization', `Bearer ${token}`);
      }
    }
  });

  it('validates YouTube search queries and reports missing API configuration', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    const token = login.body.token as string;

    const shortQuery = await request(app)
      .get('/api/chat/youtube-search?q=a')
      .set('Authorization', `Bearer ${token}`);
    expect(shortQuery.status).toBe(400);

    if (!config.YOUTUBE_KEY) {
      const missingKey = await request(app)
        .get('/api/chat/youtube-search?q=ambient+music')
        .set('Authorization', `Bearer ${token}`);
      expect(missingKey.status).toBe(503);
    }
  });

  it('searches YouTube server-side and returns only safe video fields', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    const token = login.body.token as string;
    const originalKey = config.YOUTUBE_KEY;
    config.YOUTUBE_KEY = 'test-youtube-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            items: [
              {
                id: { videoId: 'abcdefghijk' },
                snippet: {
                  title: 'Ambient Mix',
                  channelTitle: 'Yazhi Audio',
                  thumbnails: {
                    medium: {
                      url: 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg',
                    },
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );

    try {
      const search = await request(app)
        .get('/api/chat/youtube-search?q=ambient+music')
        .set('Authorization', `Bearer ${token}`);
      expect(search.status).toBe(200);
      expect(search.body.items).toEqual([
        {
          videoId: 'abcdefghijk',
          title: 'Ambient Mix',
          channelTitle: 'Yazhi Audio',
          thumbnailUrl: 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg',
        },
      ]);
      const cachedSearch = await request(app)
        .get('/api/chat/youtube-search?q=  AMBIENT   MUSIC ')
        .set('Authorization', `Bearer ${token}`);
      expect(cachedSearch.status).toBe(200);
      expect(cachedSearch.body.items).toEqual(search.body.items);
      for (let index = 0; index < 10; index += 1) {
        const additionalSearch = await request(app)
          .get(
            `/api/chat/youtube-search?q=${encodeURIComponent(`unique unlimited query ${Date.now()} ${index}`)}`,
          )
          .set('Authorization', `Bearer ${token}`);
        expect(additionalSearch.status).toBe(200);
      }
      expect(fetchMock).toHaveBeenCalledTimes(11);
      const requestUrl = fetchMock.mock.calls[0]?.[0];
      expect(requestUrl).toBeInstanceOf(URL);
      if (requestUrl instanceof URL) {
        expect(requestUrl.searchParams.get('key')).toBe('test-youtube-key');
        expect(requestUrl.searchParams.get('q')).toBe('ambient music');
      }
    } finally {
      config.YOUTUBE_KEY = originalKey;
      fetchMock.mockRestore();
    }
  });

  it('keeps YouTube playlist entries per user and deduplicates shared metadata', async () => {
    const login = async (identifier: string, password = 'YazhiDemo!2026') => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body.token as string;
    };
    const miraToken = await login('mira');
    const ownerToken = await login('zylos', '1234567890');
    const mira = dataStore.getUserByUsername('mira');
    const owner = dataStore.getUserByUsername('zylos');
    if (!mira || !owner) throw new Error('Expected seeded playlist users');
    const originalMiraPlaylist = structuredClone(mira.youtubePlaylist ?? []);
    const originalOwnerPlaylist = structuredClone(owner.youtubePlaylist ?? []);
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const requestUrl =
          input instanceof URL ? input : new URL(String(input));
        const videoId = new URL(
          requestUrl.searchParams.get('url') ?? '',
        ).searchParams.get('v');
        return new Response(
          JSON.stringify({
            title: `Song ${videoId}`,
            author_name: 'Playlist Artist',
            thumbnail_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      });

    try {
      await dataStore.updateUser(mira.id, (user) => {
        user.youtubePlaylist = [];
      });
      await dataStore.updateUser(owner.id, (user) => {
        user.youtubePlaylist = [];
      });

      const firstAdd = await request(app)
        .post('/api/chat/youtube-playlist')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({
          url: 'https://youtu.be/playlist001',
          displayName: 'Road trip mix',
        });
      expect(firstAdd.status).toBe(200);
      expect(firstAdd.body.items).toEqual([
        expect.objectContaining({
          videoId: 'playlist001',
          title: 'Song playlist001',
          displayName: 'Road trip mix',
          thumbnailUrl: 'https://i.ytimg.com/vi/playlist001/hqdefault.jpg',
        }),
      ]);

      const duplicateAdd = await request(app)
        .post('/api/chat/youtube-playlist')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ url: 'https://www.youtube.com/watch?v=playlist001' });
      expect(duplicateAdd.status).toBe(200);
      expect(duplicateAdd.body.added).toBe(false);
      expect(duplicateAdd.body.items).toHaveLength(1);

      const secondUserAdd = await request(app)
        .post('/api/chat/youtube-playlist')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ url: 'https://youtu.be/playlist001' });
      expect(secondUserAdd.status).toBe(200);
      expect(secondUserAdd.body.items).toHaveLength(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const secondVideoAdd = await request(app)
        .post('/api/chat/youtube-playlist')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ url: 'https://youtu.be/playlist002' });
      expect(secondVideoAdd.status).toBe(200);

      const mainLoungeAdd = await request(app)
        .post('/api/chat/youtube-playlist?scope=main-lounge')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ url: 'https://youtu.be/mainlist001' });
      expect(mainLoungeAdd.status).toBe(200);
      expect(mainLoungeAdd.body.added).toBe(true);

      const sharedPlaylist = await request(app)
        .get('/api/chat/youtube-playlist?scope=main-lounge')
        .set('Authorization', `Bearer ${miraToken}`);
      expect(sharedPlaylist.status).toBe(200);
      expect(sharedPlaylist.body.items).toEqual([
        expect.objectContaining({
          videoId: 'mainlist001',
          displayName: 'Song mainlist001',
        }),
      ]);

      const unauthorizedEdit = await request(app)
        .patch('/api/chat/youtube-playlist/mainlist001?scope=main-lounge')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ displayName: 'Changed by member' });
      expect(unauthorizedEdit.status).toBe(403);

      const ownerEdit = await request(app)
        .patch('/api/chat/youtube-playlist/mainlist001?scope=main-lounge')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ displayName: 'Lounge favorite' });
      expect(ownerEdit.status).toBe(200);
      expect(ownerEdit.body.items[0].displayName).toBe('Lounge favorite');

      const ownerRemove = await request(app)
        .delete('/api/chat/youtube-playlist/mainlist001?scope=main-lounge')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(ownerRemove.status).toBe(200);

      const reorder = await request(app)
        .patch('/api/chat/youtube-playlist/order')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ videoIds: ['playlist002', 'playlist001'] });
      expect(reorder.status).toBe(200);
      expect(
        reorder.body.items.map((item: { videoId: string }) => item.videoId),
      ).toEqual(['playlist002', 'playlist001']);

      await dataStore.updateUser(mira.id, (user) => {
        user.youtubePlaylist = Array.from({ length: 50 }, (_, index) => ({
          videoId: `${index.toString().padStart(8, '0')}abc`,
          displayName: `Entry ${index}`,
          addedAt: new Date().toISOString(),
        }));
      });
      const overFiftyAdd = await request(app)
        .post('/api/chat/youtube-playlist')
        .set('Authorization', `Bearer ${miraToken}`)
        .send({ url: 'https://youtu.be/playlist003' });
      expect(overFiftyAdd.status).toBe(200);
      expect(overFiftyAdd.body.items).toHaveLength(51);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    } finally {
      await dataStore.removeMainLoungeYouTubePlaylistEntry('mainlist001');
      await dataStore.updateUser(mira.id, (user) => {
        user.youtubePlaylist = originalMiraPlaylist;
      });
      await dataStore.updateUser(owner.id, (user) => {
        user.youtubePlaylist = originalOwnerPlaylist;
      });
      fetchMock.mockRestore();
    }
  });

  it('supports community posts and restricts News publishing to staff', async () => {
    const login = async (identifier: string, password = 'YazhiDemo!2026') => {
      const response = await request(app)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body.token as string;
    };
    const memberToken = await login('mira');
    const ownerToken = await login('zylos', '1234567890');
    const moderatorToken = await login('lyra');
    const adminToken = await login('soren');
    const owner = dataStore.getUserByUsername('zylos');
    const member = dataStore.getUserByUsername('mira');
    if (!owner || !member) throw new Error('Expected seeded feed test users');
    await dataStore.sendFriendRequest(owner.id, member.id);
    await dataStore.acceptFriendRequest(member.id, owner.id);

    const wallPost = await request(app)
      .post('/api/community/friends-wall')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ content: 'A message for the community' });
    expect(wallPost.status).toBe(201);
    expect(wallPost.body.post.feed).toBe('friends_wall');
    expect(wallPost.body.post.showReactionDetails).toBe(true);
    expect(wallPost.body.post.authorAvatarUrl).toBe(member.avatarUrl);
    const wallPostId = wallPost.body.post.id as string;
    const forbiddenWallEdit = await request(app)
      .patch(`/api/community/friends-wall/${wallPostId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'Someone else edited this post.' });
    expect(forbiddenWallEdit.status).toBe(403);
    const wallEdit = await request(app)
      .patch(`/api/community/friends-wall/${wallPostId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ content: 'Edited wall post content' });
    expect(wallEdit.status).toBe(200);
    expect(wallEdit.body.post.content).toBe('Edited wall post content');

    const privateWall = await request(app)
      .get('/api/community/friends-wall')
      .set('Authorization', `Bearer ${moderatorToken}`);
    expect(
      privateWall.body.posts.some(
        (post: { content: string }) =>
          post.content === 'A message for the community',
      ),
    ).toBe(false);

    const ownerUnread = await request(app)
      .get('/api/community/unread')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ownerUnread.body.counts.friends_wall).toBe(1);

    const wall = await request(app)
      .get('/api/community/friends-wall')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(wall.body.posts[0].content).toBe('Edited wall post content');
    const wallReaction = await request(app)
      .post(`/api/community/friends-wall/${wallPostId}/reactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reaction: 'fire' });
    expect(wallReaction.status).toBe(200);
    expect(wallReaction.body.post.reactionCounts.fire).toBe(1);
    expect(wallReaction.body.post.reactions[0].avatarUrl).toBe(owner.avatarUrl);
    const wallComment = await request(app)
      .post(`/api/community/friends-wall/${wallPostId}/comments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ content: 'Nice wall post!' });
    expect(wallComment.status).toBe(200);
    expect(wallComment.body.post.comments).toHaveLength(1);
    expect(wallComment.body.post.comments[0].avatarUrl).toBe(owner.avatarUrl);
    const blockedWallReaction = await request(app)
      .post(`/api/community/friends-wall/${wallPostId}/reactions`)
      .set('Authorization', `Bearer ${moderatorToken}`)
      .send({ reaction: 'like' });
    expect(blockedWallReaction.status).toBe(404);
    await request(app)
      .post('/api/community/friends-wall/read')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ readThroughAt: wall.body.readThroughAt });

    const unreadAfterRead = await request(app)
      .get('/api/community/unread')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(unreadAfterRead.body.counts.friends_wall).toBe(0);

    const memberNews = await request(app)
      .post('/api/community/news')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ title: 'Community update', content: 'Not allowed' });
    expect(memberNews.status).toBe(403);

    const publishedNewsIds: string[] = [];
    for (const token of [ownerToken, moderatorToken, adminToken]) {
      const isOfficial = token !== moderatorToken;
      const news = await request(app)
        .post('/api/community/news')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Community update',
          content: 'Official update',
          ...(token === moderatorToken ? { isOfficial: false } : {}),
        });
      expect(news.status).toBe(201);
      expect(news.body.post.isOfficial).toBe(isOfficial);
      if (isOfficial) {
        expect(news.body.post.authorUsername).toBe('yazhichat');
        expect(news.body.post.authorId).toBe('yazhichat-team');
        expect(news.body.post.authorAvatarUrl).toBeUndefined();
      } else {
        expect(news.body.post.authorUsername).not.toBe('yazhichat');
      }
      publishedNewsIds.push(news.body.post.id as string);
    }

    const memberUnread = await request(app)
      .get('/api/community/unread')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(memberUnread.body.counts.news).toBe(3);
    expect(memberUnread.body.counts.friends_wall).toBe(0);

    const firstPostId = publishedNewsIds[0];
    if (!firstPostId) throw new Error('Expected a published News post');
    const forbiddenNewsEdit = await request(app)
      .patch(`/api/community/news/${firstPostId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        title: 'Unauthorized edit',
        content: 'A member cannot edit staff news.',
      });
    expect(forbiddenNewsEdit.status).toBe(403);
    const newsEdit = await request(app)
      .patch(`/api/community/news/${firstPostId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Edited community update',
        content: 'Edited official update',
      });
    expect(newsEdit.status).toBe(200);
    expect(newsEdit.body.post.title).toBe('Edited community update');
    expect(newsEdit.body.post.content).toBe('Edited official update');

    const memberReaction = await request(app)
      .post(`/api/community/news/${firstPostId}/reactions`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ reaction: 'like' });
    expect(memberReaction.status).toBe(200);
    expect(memberReaction.body.post.reactionCounts.like).toBe(1);
    expect(memberReaction.body.post.viewerReaction).toBe('like');
    const toggledReaction = await request(app)
      .post(`/api/community/news/${firstPostId}/reactions`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ reaction: 'like' });
    expect(toggledReaction.body.post.reactionCounts.like).toBe(0);
    expect(toggledReaction.body.post.viewerReaction).toBeNull();
    await request(app)
      .post(`/api/community/news/${firstPostId}/reactions`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ reaction: 'like' });

    const memberComment = await request(app)
      .post(`/api/community/news/${firstPostId}/comments`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ content: 'Thanks for the update!' });
    expect(memberComment.status).toBe(200);
    expect(memberComment.body.post.comments).toHaveLength(1);

    const hiddenDetailsPost = await request(app)
      .post('/api/community/news')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Private reaction details',
        content: 'Counts remain public.',
        allowComments: false,
        showReactionDetails: false,
      });
    expect(hiddenDetailsPost.status).toBe(201);
    const hiddenDetailsPostId = hiddenDetailsPost.body.post.id as string;
    const hiddenPostReaction = await request(app)
      .post(`/api/community/news/${hiddenDetailsPostId}/reactions`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ reaction: 'fire' });
    expect(hiddenPostReaction.status).toBe(200);
    expect(hiddenPostReaction.body.post.reactions).toHaveLength(0);
    expect(hiddenPostReaction.body.post.reactionCounts.fire).toBe(1);

    const disabledComment = await request(app)
      .post(`/api/community/news/${hiddenDetailsPostId}/comments`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ content: 'This should be blocked.' });
    expect(disabledComment.status).toBe(403);

    const guest = await request(app).post('/api/auth/guest').send({
      nickname: 'Guest reader',
      ageRange: '18-24',
      gender: 'PREFER_NOT_TO_SAY',
    });
    expect(guest.status).toBe(200);
    expect(guest.body.user.ageRange).toBe('18-24');
    expect(guest.body.user.gender).toBe('PREFER_NOT_TO_SAY');
    const guestToken = guest.body.token as string;
    const guestMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(guestMe.body.user.ageRange).toBe('18-24');
    expect(guestMe.body.user.gender).toBe('PREFER_NOT_TO_SAY');
    const guestNews = await request(app)
      .get('/api/community/news')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(guestNews.status).toBe(200);
    const guestWall = await request(app)
      .get('/api/community/friends-wall')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(guestWall.status).toBe(403);
    expect(
      guestNews.body.posts.find(
        (post: { id: string }) => post.id === firstPostId,
      ).comments,
    ).toHaveLength(1);
    expect(
      guestNews.body.posts.find(
        (post: { id: string }) => post.id === firstPostId,
      ).reactions[0].username,
    ).toBe('mira');
    const guestHiddenPost = guestNews.body.posts.find(
      (post: { id: string }) => post.id === hiddenDetailsPostId,
    );
    expect(guestHiddenPost.reactions).toHaveLength(0);
    expect(guestHiddenPost.reactionCounts.fire).toBe(1);

    const guestReaction = await request(app)
      .post(`/api/community/news/${firstPostId}/reactions`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ reaction: 'heart' });
    expect(guestReaction.status).toBe(200);
    const guestComment = await request(app)
      .post(`/api/community/news/${firstPostId}/comments`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ content: 'A guest can join the discussion.' });
    expect(guestComment.status).toBe(200);
  });

  it('emits Friends Wall and News publication notices with safe author data', async () => {
    const emit = vi.fn();
    const emitAll = vi.fn();
    const io = {
      to: vi.fn(() => ({ emit, except: () => ({ emit }) })),
      in: vi.fn(() => ({ disconnectSockets: vi.fn() })),
      emit: emitAll,
    } as unknown as Server;
    const realtimeApp = createApp(io);
    const login = async (identifier: string, password = 'YazhiDemo!2026') => {
      const response = await request(realtimeApp)
        .post('/api/auth/login')
        .send({ identifier, password });
      expect(response.status).toBe(200);
      return response.body as { token: string; user: { id: string } };
    };
    const member = await login('mira');
    const owner = await login('zylos', '1234567890');

    const wall = await request(realtimeApp)
      .post('/api/community/friends-wall')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ content: 'A new friends wall post' });
    expect(wall.status).toBe(201);
    expect(emit).toHaveBeenCalledWith(
      'community:wall_published',
      expect.objectContaining({
        authorId: member.user.id,
        authorUsername: 'mira',
        authorProfile: expect.objectContaining({
          userId: member.user.id,
          username: 'mira',
        }),
        contentPreview: 'A new friends wall post',
      }),
    );

    const news = await request(realtimeApp)
      .post('/api/community/news')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'A YazhiChat update', content: 'An official update' });
    expect(news.status).toBe(201);
    expect(emit).toHaveBeenCalledWith(
      'community:news_published',
      expect.objectContaining({
        authorUsername: 'yazhichat',
        title: 'A YazhiChat update',
        isOfficial: true,
        brandLogo: true,
      }),
    );
    const publication = emit.mock.calls.find(
      ([event]) => event === 'community:news_published',
    )?.[1] as Record<string, unknown> | undefined;
    expect(publication).not.toHaveProperty('authorId');
    expect(publication).not.toHaveProperty('authorProfile');

    const ownerMessage = await request(realtimeApp)
      .post('/api/community/owner-message')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ message: 'Hello everyone 👋' });
    expect(ownerMessage.status).toBe(201);
    expect(emitAll).toHaveBeenCalledWith(
      'notification:owner_message',
      expect.objectContaining({
        message: 'Hello everyone 👋',
        sentAt: expect.any(String),
      }),
    );

    const rejectedBroadcast = await request(realtimeApp)
      .post('/api/community/owner-message')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ message: 'Only the owner can send this' });
    expect(rejectedBroadcast.status).toBe(403);
  });

  it('attaches validated public images to news posts', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'zylos@gmail.com', password: '1234567890' });
    const token = login.body.token as string;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lqkAAAAASUVORK5CYII=',
      'base64',
    );
    let mediaId: string | undefined;

    try {
      const upload = await request(app)
        .post('/api/chat/media?purpose=community-feed')
        .set('Authorization', `Bearer ${token}`)
        .set('Content-Type', 'application/octet-stream')
        .set('X-File-Type', 'image/png')
        .set('X-File-Name', encodeURIComponent('broadcast.png'))
        .send(png);
      expect(upload.status).toBe(201);
      mediaId = upload.body.attachment.id as string;

      const multipleImages = await request(app)
        .post('/api/community/news')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Multiple images',
          content: 'Only one image is allowed.',
          imageIds: [mediaId, mediaId],
        });
      expect(multipleImages.status).toBe(400);

      const adminLogin = await request(app)
        .post('/api/auth/login')
        .send({ identifier: 'soren', password: 'YazhiDemo!2026' });
      const unauthorizedAttachment = await request(app)
        .post('/api/community/news')
        .set('Authorization', `Bearer ${adminLogin.body.token as string}`)
        .send({
          title: 'Reused image',
          content: 'Another staff member must not attach this upload.',
          imageIds: [mediaId],
        });
      expect(unauthorizedAttachment.status).toBe(400);

      const news = await request(app)
        .post('/api/community/news')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Image announcement',
          content: 'This image should be publicly available.',
          imageIds: [mediaId],
        });
      expect(news.status).toBe(201);
      expect(news.body.post.images).toEqual([
        {
          id: mediaId,
          url: upload.body.attachment.url,
          title: 'broadcast.png',
          mimeType: 'image/png',
        },
      ]);

      const wallPost = await request(app)
        .post('/api/community/friends-wall')
        .set('Authorization', `Bearer ${token}`)
        .send({
          content: 'A wall post with an image',
          imageIds: [mediaId],
          allowComments: false,
          showReactionDetails: false,
        });
      expect(wallPost.status).toBe(201);
      expect(wallPost.body.post.images).toHaveLength(1);
      expect(wallPost.body.post.allowComments).toBe(false);
      expect(wallPost.body.post.showReactionDetails).toBe(false);

      const guest = await request(app).post('/api/auth/guest').send({
        nickname: 'Image viewer',
        ageRange: '18-24',
        gender: 'PREFER_NOT_TO_SAY',
      });
      const guestNews = await request(app)
        .get('/api/community/news')
        .set('Authorization', `Bearer ${guest.body.token as string}`);
      expect(guestNews.body.posts[0].images[0].url).toBe(
        upload.body.attachment.url,
      );
    } finally {
      if (mediaId) {
        await request(app)
          .delete(`/api/chat/media/${mediaId}`)
          .set('Authorization', `Bearer ${token}`);
      }
    }
  });

  it('blocks Guest from PMs, BGM, and moderation endpoints', async () => {
    const guestRes = await request(app).post('/api/auth/guest').send({
      nickname: 'Tester',
      ageRange: '18-24',
      gender: 'PREFER_NOT_TO_SAY',
    });
    expect(guestRes.status).toBe(200);
    const guestToken = guestRes.body.token as string;

    const pmRes = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(pmRes.status).toBe(403);

    const modRes = await request(app)
      .get('/api/moderation/overview')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(modRes.status).toBe(403);
  });

  it('lets senders delete only their own private messages for both participants', async () => {
    const [senderLogin, recipientLogin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ username: 'kaito', password: 'YazhiDemo!2026' }),
      request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' }),
    ]);
    expect(senderLogin.status).toBe(200);
    expect(recipientLogin.status).toBe(200);
    const senderToken = senderLogin.body.token as string;
    const recipientToken = recipientLogin.body.token as string;
    const unreadBefore = dataStore.getTotalUnreadPmCount('usr_reg_1');
    const olderMessage = await dataStore.addPrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Older message for deletion test',
      [],
    );
    const message = await dataStore.addPrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Latest message for deletion test',
      [],
    );
    expect(dataStore.getTotalUnreadPmCount('usr_reg_1')).toBe(unreadBefore + 2);

    const recipientDelete = await request(app)
      .delete(`/api/pm/conversations/usr_ranked/messages/${message.message.id}`)
      .set('Authorization', `Bearer ${recipientToken}`);
    expect(recipientDelete.status).toBe(404);
    expect(
      dataStore
        .getConversationMessages('usr_ranked', 'usr_reg_1')
        .some((item) => item.id === message.message.id),
    ).toBe(true);

    const senderDelete = await request(app)
      .delete(`/api/pm/conversations/usr_reg_1/messages/${message.message.id}`)
      .set('Authorization', `Bearer ${senderToken}`);
    expect(senderDelete.status).toBe(200);
    expect(senderDelete.body.ok).toBe(true);
    expect(dataStore.getTotalUnreadPmCount('usr_reg_1')).toBe(unreadBefore + 1);
    expect(
      dataStore
        .getConversationMessages('usr_ranked', 'usr_reg_1')
        .some((item) => item.id === message.message.id),
    ).toBe(false);

    const senderInbox = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(
      senderInbox.body.conversations.find(
        (item: { peer: { id: string } }) => item.peer.id === 'usr_reg_1',
      ).lastMessageText,
    ).toBe(olderMessage.message.text);

    const olderDelete = await request(app)
      .delete(
        `/api/pm/conversations/usr_reg_1/messages/${olderMessage.message.id}`,
      )
      .set('Authorization', `Bearer ${senderToken}`);
    expect(olderDelete.status).toBe(200);
    expect(dataStore.getTotalUnreadPmCount('usr_reg_1')).toBe(unreadBefore);
  });

  it('enforces strict authority hierarchy (Moderator cannot mute Admin or Owner)', async () => {
    const modLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'lyra', password: 'YazhiDemo!2026' });
    expect(modLogin.status).toBe(200);
    const modToken = modLogin.body.token as string;

    const muteAdmin = await request(app)
      .post('/api/moderation/users/usr_admin/mute')
      .set('Authorization', `Bearer ${modToken}`)
      .send({ minutes: 10, reason: 'Attempt escalation' });
    expect(muteAdmin.status).toBe(403);

    const siteSettings = await request(app)
      .put('/api/moderation/config/site')
      .set('Authorization', `Bearer ${modToken}`)
      .send({
        roomName: 'Hacked',
        roomTopic: 'No',
        guestChatEnabled: false,
        slowModeSeconds: 0,
        maxMessageLength: 500,
        allowExternalMediaUrls: true,
        allowYouTubeEmbeds: true,
        maintenanceMode: false,
      });
    expect(siteSettings.status).toBe(403);
  });

  it('preserves unread private messages beyond the visible 100-message window', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'kaito', password: 'YazhiDemo!2026' });
    expect(login.status).toBe(200);

    for (let i = 0; i < 105; i += 1) {
      await dataStore.addPrivateMessage(
        'usr_ranked',
        'usr_reg_1',
        `PM #${i}`,
        [],
      );
    }
    const msgs = dataStore.getConversationMessages('usr_ranked', 'usr_reg_1');
    expect(
      msgs.filter((message) => message.text.startsWith('PM #')),
    ).toHaveLength(105);
    expect(msgs[msgs.length - 1]?.text).toBe('PM #104');
  });

  it('deduplicates realtime private sends and delivery acknowledgements', () => {
    const unreadBefore = dataStore.getTotalUnreadPmCount('usr_reg_1');
    const first = dataStore.createRealtimePrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Realtime delivery',
      [],
      undefined,
      'test-client-message-id',
    );
    const retry = dataStore.createRealtimePrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Realtime delivery',
      [],
      undefined,
      'test-client-message-id',
    );
    expect(retry.message.id).toBe(first.message.id);
    expect(dataStore.getTotalUnreadPmCount('usr_reg_1')).toBe(unreadBefore + 1);
    expect(
      dataStore.acknowledgePrivateMessageDelivery(
        first.message.id,
        'usr_reg_1',
      ),
    ).toMatchObject({ senderId: 'usr_ranked' });
    expect(
      dataStore.acknowledgePrivateMessageDelivery(
        first.message.id,
        'usr_reg_1',
      ),
    ).toBeNull();
  });

  it('queues online PM persistence without waiting for MongoDB', () => {
    const isolatedStore = new DataStore();
    (isolatedStore as unknown as { mode: 'mongodb' }).mode = 'mongodb';
    const scheduleFlush = vi
      .spyOn(
        isolatedStore as unknown as { schedulePrivateMessageFlush: () => void },
        'schedulePrivateMessageFlush',
      )
      .mockImplementation(() => {});

    const result = isolatedStore.createRealtimePrivateMessage(
      'sender',
      'recipient',
      'Deliver before persistence',
      [],
      undefined,
      'online-client-id',
    );

    expect(result.queued).toBe(true);
    expect(isolatedStore.getPrivateMessagePersistenceQueueLength()).toBe(1);
    expect(scheduleFlush).toHaveBeenCalledOnce();
  });

  it('marks private messages seen with a shared read timestamp', async () => {
    const { message } = await dataStore.addPrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Read receipt test',
      [],
    );

    const readAt = await dataStore.markConversationRead(
      'usr_reg_1',
      'usr_ranked',
    );

    expect(readAt).toBeTruthy();
    expect(
      dataStore
        .getConversationMessages('usr_reg_1', 'usr_ranked')
        .find((item) => item.id === message.id)?.readAt,
    ).toBe(readAt);
    expect(
      dataStore
        .getConversationMessages('usr_reg_1', 'usr_ranked')
        .filter((item) => item.recipientId === 'usr_reg_1' && !item.readAt),
    ).toHaveLength(0);
  });

  it('waits for MongoDB read-state writes before completing a read transition', async () => {
    const isolatedStore = new DataStore();
    await isolatedStore.init(false);
    await isolatedStore.addPrivateMessage(
      'usr_ranked',
      'usr_reg_1',
      'Mongo read transition test',
      [],
    );
    (isolatedStore as unknown as { mode: 'mongodb' }).mode = 'mongodb';

    let releaseWrites!: () => void;
    const writesPending = new Promise<void>((resolve) => {
      releaseWrites = resolve;
    });
    const updateResult = {
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
      upsertedCount: 0,
      upsertedId: null,
    };
    const conversationQuery = PrivateConversationModel.updateOne({}, {});
    const messageQuery = PrivateMessageModel.updateMany({}, {});
    const conversationWrite = vi
      .spyOn(PrivateConversationModel, 'updateOne')
      .mockReturnValue(conversationQuery);
    const messageWrite = vi
      .spyOn(PrivateMessageModel, 'updateMany')
      .mockReturnValue(messageQuery);
    const conversationExec = vi
      .spyOn(conversationQuery, 'exec')
      .mockImplementation(async () => {
        await writesPending;
        return updateResult;
      });
    const messageExec = vi
      .spyOn(messageQuery, 'exec')
      .mockImplementation(async () => {
        await writesPending;
        return updateResult;
      });

    try {
      let completed = false;
      const readTransition = isolatedStore
        .markConversationRead('usr_reg_1', 'usr_ranked')
        .then((readAt) => {
          completed = true;
          return readAt;
        });

      await vi.waitFor(() => {
        expect(conversationExec).toHaveBeenCalledOnce();
        expect(messageExec).toHaveBeenCalledOnce();
      });
      expect(completed).toBe(false);

      releaseWrites();
      expect(await readTransition).toBeTruthy();
    } finally {
      releaseWrites();
      conversationWrite.mockRestore();
      messageWrite.mockRestore();
      conversationExec.mockRestore();
      messageExec.mockRestore();
    }
  });

  it('requires Ranked+ eligibility for profile BGM and does not count external links', async () => {
    const regLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'mira', password: 'YazhiDemo!2026' });
    const regToken = regLogin.body.token as string;

    const regBgm = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${regToken}`)
      .send({ title: 'Track', artist: 'Me', sizeBytes: 1_000_000 });
    expect(regBgm.status).toBe(403);

    const rankedLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'kaito', password: 'YazhiDemo!2026' });
    const rankedToken = rankedLogin.body.token as string;

    const linkedBgm = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${rankedToken}`)
      .send({
        title: 'External track',
        artist: 'Me',
        url: 'https://cdn.example.com/huge.mp3',
        sizeBytes: 5 * 1024 * 1024,
      });
    expect(linkedBgm.status).toBe(200);
    expect(linkedBgm.body.user.bgm.sizeBytes).toBe(0);
  });

  it('stores, serves, and removes uploaded profile audio', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'zylos', password: '1234567890' });
    const token = login.body.token as string;
    const directTrack = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Remote Track',
        artist: 'Test Artist',
        url: 'https://cdn.example.com/remote.mp3',
        durationSec: 30,
      });
    expect(directTrack.status).toBe(200);
    expect(directTrack.body.user.bgm.url).toBe(
      'https://cdn.example.com/remote.mp3',
    );
    expect(directTrack.body.user.bgm.sizeBytes).toBe(0);
    const remoteMetadata = dataStore.listOwnerMediaMetadata(
      login.body.user.id as string,
      'bgm',
    )[0];
    expect(remoteMetadata).toBeDefined();

    const mp3Header = Buffer.from([
      0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
    ]);

    const invalidType = await request(app)
      .post('/api/users/me/bgm/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'audio/wav')
      .set('X-BGM-Title', 'Local Track')
      .set('X-BGM-Artist', 'Test Artist')
      .set('X-BGM-Duration', '15')
      .send(mp3Header);
    expect(invalidType.status).toBe(415);

    const oversizedAudio = Buffer.alloc(3 * 1024 * 1024 + 1);
    mp3Header.copy(oversizedAudio);
    const tooLarge = await request(app)
      .post('/api/users/me/bgm/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'audio/mpeg')
      .set('X-BGM-Title', 'Local%20Track')
      .set('X-BGM-Artist', 'Test%20Artist')
      .set('X-BGM-Duration', '15')
      .send(oversizedAudio);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.body.error).toContain('3 MB');

    const uploaded = await request(app)
      .post('/api/users/me/bgm/upload')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Type', 'audio/mpeg')
      .set('X-BGM-Title', 'Local%20Track')
      .set('X-BGM-Artist', 'Test%20Artist')
      .set('X-BGM-Duration', '15')
      .send(mp3Header);
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.user.bgm.title).toBe('Local Track');
    expect(dataStore.getMediaMetadataById(remoteMetadata!.id)).toBeUndefined();
    expect(
      dataStore.listOwnerMediaMetadata(login.body.user.id, 'bgm'),
    ).toHaveLength(1);

    const audioUrl = uploaded.body.user.bgm.url as string;
    if (audioUrl.startsWith('/api/users/bgm/')) {
      const served = await request(app).get(audioUrl);
      expect(served.status).toBe(200);
      expect(served.headers['content-type']).toContain('audio/mpeg');
      expect(served.body).toEqual(mp3Header);
    }

    const localMetadata = dataStore.listOwnerMediaMetadata(
      login.body.user.id,
      'bgm',
    )[0];
    expect(localMetadata).toBeDefined();
    const replacedByUrl = await request(app)
      .post('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Replacement Track',
        artist: 'Test Artist',
        url: 'https://cdn.example.com/replacement.mp3',
        durationSec: 45,
      });
    expect(replacedByUrl.status).toBe(200);
    expect(replacedByUrl.body.user.bgm.url).toBe(
      'https://cdn.example.com/replacement.mp3',
    );
    expect(dataStore.getMediaMetadataById(localMetadata!.id)).toBeUndefined();
    expect(
      dataStore.listOwnerMediaMetadata(login.body.user.id, 'bgm'),
    ).toHaveLength(1);
    if (audioUrl.startsWith('/api/users/bgm/')) {
      expect((await request(app).get(audioUrl)).status).toBe(404);
    }

    const removed = await request(app)
      .delete('/api/users/me/bgm')
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.user.bgm).toBeUndefined();
  });

  it('revokes all active sessions when requested', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'zylos', password: '1234567890' });
    const token = login.body.token as string;

    const revoked = await request(app)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${token}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.status).toBe('sessions_revoked');

    const staleSession = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(staleSession.status).toBe(401);
  });

  it('does not enforce legacy ignores against owner or staff accounts', async () => {
    const owner = dataStore.getUserByUsername('zylos');
    const admin = dataStore.getUserByUsername('soren');
    const moderator = dataStore.getUserByUsername('lyra');
    const member = dataStore.getUserByUsername('mira');
    if (!owner || !admin || !moderator || !member) {
      throw new Error('Expected seeded owner, staff, and member accounts');
    }

    const originalMemberIgnores = [...(member.ignoredUserIds ?? [])];
    const originalModeratorIgnores = [...(moderator.ignoredUserIds ?? [])];

    try {
      await dataStore.updateUser(member.id, (user) => {
        user.ignoredUserIds = [owner.id, admin.id, moderator.id];
      });

      expect(dataStore.areUsersIgnoring(member.id, owner.id)).toBe(false);
      expect(dataStore.areUsersIgnoring(member.id, admin.id)).toBe(false);
      expect(dataStore.areUsersIgnoring(member.id, moderator.id)).toBe(false);

      await dataStore.updateUser(moderator.id, (user) => {
        user.ignoredUserIds = [member.id];
      });
      expect(dataStore.areUsersIgnoring(moderator.id, member.id)).toBe(true);
    } finally {
      await dataStore.updateUser(member.id, (user) => {
        user.ignoredUserIds = originalMemberIgnores;
      });
      await dataStore.updateUser(moderator.id, (user) => {
        user.ignoredUserIds = originalModeratorIgnores;
      });
    }
  });

  it('limits maintenance access to staff with the owner-issued secret', async () => {
    const maintenanceApp = createApp();
    const originalSettings = structuredClone(dataStore.getSiteSettings());
    const ownerLogin = await request(maintenanceApp)
      .post('/api/auth/login')
      .send({ username: 'zylos', password: '1234567890' });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = ownerLogin.body.token as string;

    try {
      const enableWithoutSecret = await request(maintenanceApp)
        .put('/api/moderation/config/site')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...originalSettings, maintenanceMode: true });
      expect(enableWithoutSecret.status).toBe(400);

      const savedSecret = await request(maintenanceApp)
        .put('/api/moderation/config/staff-room-secret')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ secretPassword: 'YazhiStaffSecret2026' });
      expect(savedSecret.status).toBe(200);
      expect(savedSecret.body).toEqual({ configured: true });

      const configured = await request(maintenanceApp)
        .get('/api/moderation/config/staff-room-secret')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(configured.body).toEqual({ configured: true });

      const regularAccount = await request(maintenanceApp)
        .post('/api/auth/staff-room-login')
        .send({
          username: 'mira',
          accountPassword: 'YazhiDemo!2026',
          secretPassword: 'YazhiStaffSecret2026',
        });
      expect(regularAccount.status).toBe(401);

      const enableMaintenance = await request(maintenanceApp)
        .put('/api/moderation/config/site')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ ...originalSettings, maintenanceMode: true });
      expect(enableMaintenance.status).toBe(200);

      const ordinaryStaffLogin = await request(maintenanceApp)
        .post('/api/auth/login')
        .send({ username: 'lyra', password: 'YazhiDemo!2026' });
      expect(ordinaryStaffLogin.status).toBe(200);
      const ordinaryStaffRoom = await request(maintenanceApp)
        .get('/api/chat/staff-room')
        .set(
          'Authorization',
          `Bearer ${ordinaryStaffLogin.body.token as string}`,
        );
      expect(ordinaryStaffRoom.status).toBe(503);

      const wrongSecret = await request(maintenanceApp)
        .post('/api/auth/staff-room-login')
        .send({
          username: 'lyra',
          accountPassword: 'YazhiDemo!2026',
          secretPassword: 'not-the-owner-secret',
        });
      expect(wrongSecret.status).toBe(401);

      const staffLogin = await request(maintenanceApp)
        .post('/api/auth/staff-room-login')
        .send({
          username: 'lyra',
          accountPassword: 'YazhiDemo!2026',
          secretPassword: 'YazhiStaffSecret2026',
        });
      expect(staffLogin.status).toBe(200);
      expect(staffLogin.body.staffRoomAccess).toBe(true);
      expect(staffLogin.body.permissions).toContain('moderation:reports');

      const staffToken = staffLogin.body.token as string;
      const bootstrap = await request(maintenanceApp)
        .get('/api/chat/bootstrap')
        .expect(200);
      expect(bootstrap.body.messages).toEqual([]);
      expect(bootstrap.body.siteSettings.maintenanceMode).toBe(true);

      const postedMessage = await request(maintenanceApp)
        .post('/api/chat/staff-room/messages')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ text: 'Staff coordination check' });
      expect(postedMessage.status).toBe(201);
      expect(postedMessage.body.message.senderUsername).toBe('lyra');

      const history = await request(maintenanceApp)
        .get('/api/chat/staff-room')
        .set('Authorization', `Bearer ${staffToken}`);
      expect(history.status).toBe(200);
      expect(history.body.messages).toContainEqual(postedMessage.body.message);

      const publicMessage = await request(maintenanceApp)
        .post('/api/chat/public-messages')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ text: 'Public chat must stay closed' });
      expect(publicMessage.status).toBe(503);
    } finally {
      await dataStore.updateSiteSettings(originalSettings);
    }
  });

  it('deletes a private conversation and its messages for both participants', async () => {
    const [senderLogin, peerLogin] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ username: 'kaito', password: 'YazhiDemo!2026' }),
      request(app)
        .post('/api/auth/login')
        .send({ username: 'mira', password: 'YazhiDemo!2026' }),
    ]);
    expect(senderLogin.status).toBe(200);
    expect(peerLogin.status).toBe(200);
    const senderToken = senderLogin.body.token as string;
    const peerToken = peerLogin.body.token as string;

    const senderInboxBefore = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${senderToken}`);
    const peerInboxBefore = await request(app)
      .get('/api/pm/conversations')
      .set('Authorization', `Bearer ${peerToken}`);
    expect(
      senderInboxBefore.body.conversations.some(
        (conversation: { peer: { id: string } }) =>
          conversation.peer.id === 'usr_reg_1',
      ),
    ).toBe(true);
    expect(
      peerInboxBefore.body.conversations.some(
        (conversation: { peer: { id: string } }) =>
          conversation.peer.id === 'usr_ranked',
      ),
    ).toBe(true);

    const deleted = await request(app)
      .delete('/api/pm/conversations/usr_reg_1')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(deleted.status).toBe(200);
    expect(
      dataStore.getConversationMessages('usr_ranked', 'usr_reg_1'),
    ).toEqual([]);

    const [senderInboxAfter, peerInboxAfter] = await Promise.all([
      request(app)
        .get('/api/pm/conversations')
        .set('Authorization', `Bearer ${senderToken}`),
      request(app)
        .get('/api/pm/conversations')
        .set('Authorization', `Bearer ${peerToken}`),
    ]);
    expect(
      senderInboxAfter.body.conversations.some(
        (conversation: { peer: { id: string } }) =>
          conversation.peer.id === 'usr_reg_1',
      ),
    ).toBe(false);
    expect(
      peerInboxAfter.body.conversations.some(
        (conversation: { peer: { id: string } }) =>
          conversation.peer.id === 'usr_ranked',
      ),
    ).toBe(false);
  });
});
