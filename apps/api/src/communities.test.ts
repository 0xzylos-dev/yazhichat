import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { signSessionToken } from './domain/security.js';
import type { UserRecord } from './domain/types.js';
import type { Server } from 'socket.io';
import { dataStore } from './store/dataStore.js';
import {
  checkAdultEligibility,
  communityRoomEngine,
} from './realtime/communityRoom.js';

describe('Communities – Lounges & Secret Confessions', () => {
  it('enforces 18+ eligibility for Adults Only lounge', () => {
    expect(checkAdultEligibility({ age: 17 })).toEqual({
      eligible: false,
      reason: 'You must be 18 or older to enter the Adults Only lounge.',
    });
    expect(checkAdultEligibility({ age: 18 })).toEqual({ eligible: true });
    expect(checkAdultEligibility({ age: 25 })).toEqual({ eligible: true });
  });

  it('maintains independent presence per community room', async () => {
    await communityRoomEngine.joinSocket('adults_only', 'sock_1', {
      id: 'u1',
      username: 'Alice',
      role: 'REGISTERED',
    });
    await communityRoomEngine.joinSocket('late_night_thoughts', 'sock_2', {
      id: 'u2',
      username: 'Bob',
      role: 'REGISTERED',
    });

    expect(
      communityRoomEngine.getOnlineUsers('adults_only').map((u) => u.id),
    ).toEqual(['u1']);
    expect(
      communityRoomEngine
        .getOnlineUsers('late_night_thoughts')
        .map((u) => u.id),
    ).toEqual(['u2']);

    communityRoomEngine.leaveSocket('adults_only', 'sock_1');
    expect(communityRoomEngine.getOnlineUsers('adults_only')).toEqual([]);
    expect(
      communityRoomEngine
        .getOnlineUsers('late_night_thoughts')
        .map((u) => u.id),
    ).toEqual(['u2']);

    communityRoomEngine.leaveSocket('late_night_thoughts', 'sock_2');
  });

  it('only allows owner/admin-authorized deletion in community lounges', async () => {
    const message = await communityRoomEngine.appendMessage(
      'late_night_thoughts',
      {
        authorId: 'message_author',
        authorUsername: 'Message Author',
        authorRole: 'REGISTERED',
        text: 'Keep this unless an owner or admin removes it.',
      },
    );

    expect(
      await communityRoomEngine.deleteMessage(
        'late_night_thoughts',
        message.id,
        false,
      ),
    ).toBe(false);
    expect(
      await communityRoomEngine.deleteMessage(
        'late_night_thoughts',
        message.id,
        true,
      ),
    ).toBe(true);
  });

  it('supports anonymous confessions, count-only reactions, and anonymous comments', async () => {
    await dataStore.init(false);
    const app = createApp();
    const owner = dataStore.getUserByEmail('zylos@gmail.com')!;
    const token = signSessionToken({
      sub: owner.id,
      username: owner.username,
      role: owner.role,
      authVersion: owner.authVersion ?? 0,
      isGuest: false,
    });

    const createRes = await request(app)
      .post('/api/communities/confessions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        content: 'I secretly love 2 AM ramen.',
        isAnonymous: true,
      });
    expect(createRes.status).toBe(201);
    const confession = createRes.body.confession;
    expect(confession.isAnonymous).toBe(true);
    expect(confession.author).toEqual({
      id: null,
      username: 'Anonymous',
      avatarUrl: null,
      role: null,
      isAnonymous: true,
    });

    const targetRes = await request(app)
      .get(`/api/communities/confessions/${confession.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(targetRes.status).toBe(200);
    expect(targetRes.body.confession.id).toBe(confession.id);

    const reactRes = await request(app)
      .post(`/api/communities/confessions/${confession.id}/react`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reaction: 'heart' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.reactionCounts.heart).toBe(1);
    expect(reactRes.body.myReactions).toEqual(['heart']);
    expect(reactRes.body.reactors).toBeUndefined();

    const commentRes = await request(app)
      .post(`/api/communities/confessions/${confession.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Same here!' });
    expect(commentRes.status).toBe(201);
    expect(commentRes.body.comment.author).toEqual({
      id: null,
      username: 'Anonymous',
      avatarUrl: null,
      isAnonymous: true,
    });
  });

  it('notifies confession owners and comment authors without exposing identities', async () => {
    await dataStore.init(false);
    const template = dataStore.getUserById('usr_reg_1');
    if (!template) throw new Error('Registered user fixture is missing');
    const authorSuffix = randomUUID();
    const commenterSuffix = randomUUID();
    const author = await dataStore.createUser({
      ...template,
      id: `confession_author_${authorSuffix}`,
      username: `confession_author_${authorSuffix.slice(0, 8)}`,
      email: `confession_author_${authorSuffix}@example.invalid`,
    });
    const commenter = await dataStore.createUser({
      ...template,
      id: `confession_commenter_${commenterSuffix}`,
      username: `confession_commenter_${commenterSuffix.slice(0, 8)}`,
      email: `confession_commenter_${commenterSuffix}@example.invalid`,
    });
    const tokenFor = (user: UserRecord) =>
      signSessionToken({
        sub: user.id,
        username: user.username,
        role: user.role,
        authVersion: user.authVersion ?? 0,
        isGuest: false,
      });
    const emit = vi.fn();
    const ioTo = vi.fn(() => ({ emit }));
    const app = createApp({ to: ioTo } as unknown as Server);

    const confessionRes = await request(app)
      .post('/api/communities/confessions')
      .set('Authorization', `Bearer ${tokenFor(author)}`)
      .send({ content: 'A private thought.', isAnonymous: true });
    expect(confessionRes.status).toBe(201);
    const confessionId = confessionRes.body.confession.id as string;

    const commentRes = await request(app)
      .post(`/api/communities/confessions/${confessionId}/comments`)
      .set('Authorization', `Bearer ${tokenFor(commenter)}`)
      .send({ content: 'I understand.' });
    expect(commentRes.status).toBe(201);
    const commentId = commentRes.body.comment.id as string;
    expect(commentRes.body.comment.author.username).toBe('Anonymous');

    const authorNotifications = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${tokenFor(author)}`)
      .send({ notifications: [] });
    const receivedComment = authorNotifications.body.notifications.find(
      (item: { category: string }) => item.category === 'confession',
    );
    expect(receivedComment).toMatchObject({
      text: 'Someone commented on your confession.',
      targetPage: 'rooms',
      targetConfessionId: confessionId,
    });
    expect(receivedComment).not.toHaveProperty('profiles');
    expect(JSON.stringify(receivedComment)).not.toContain(commenter.username);
    expect(ioTo).toHaveBeenLastCalledWith(`user:${author.id}`);
    expect(emit).toHaveBeenNthCalledWith(
      1,
      'notification:confession',
      expect.objectContaining({
        text: 'Someone commented on your confession.',
        targetConfessionId: confessionId,
      }),
    );
    const emittedCommentNotice = emit.mock.calls[0]?.[1] as
      | Record<string, unknown>
      | undefined;
    expect(emittedCommentNotice).not.toHaveProperty('profiles');
    expect(JSON.stringify(emittedCommentNotice)).not.toContain(
      commenter.username,
    );

    const replyRes = await request(app)
      .post(`/api/communities/confessions/${confessionId}/comments`)
      .set('Authorization', `Bearer ${tokenFor(author)}`)
      .send({ content: 'Thank you for sharing.', parentCommentId: commentId });
    expect(replyRes.status).toBe(201);

    const commenterNotifications = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${tokenFor(commenter)}`)
      .send({ notifications: [] });
    const receivedReply = commenterNotifications.body.notifications.find(
      (item: { category: string }) => item.category === 'confession',
    );
    expect(receivedReply).toMatchObject({
      text: 'The confession author replied to your comment.',
      targetPage: 'rooms',
      targetConfessionId: confessionId,
    });
    expect(receivedReply).not.toHaveProperty('profiles');
    expect(JSON.stringify(receivedReply)).not.toContain(author.username);
    expect(ioTo).toHaveBeenLastCalledWith(`user:${commenter.id}`);

    const updatedAuthorNotifications = await request(app)
      .post('/api/notifications/sync')
      .set('Authorization', `Bearer ${tokenFor(author)}`)
      .send({ notifications: [] });
    expect(
      updatedAuthorNotifications.body.notifications.filter(
        (item: { category: string }) => item.category === 'confession',
      ),
    ).toHaveLength(1);
  });
});
