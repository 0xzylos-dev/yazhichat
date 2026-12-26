import { describe, expect, it } from 'vitest';
import { buildMediaPoolBreakdown } from './mediaPoolBreakdown.js';

describe('buildMediaPoolBreakdown', () => {
  it('uses live object sizes and separates owned and untracked storage', () => {
    const breakdown = buildMediaPoolBreakdown(
      [
        { objectKey: 'profile-bgm/alice/track.mp3', sizeBytes: 40 },
        { objectKey: 'public-chat/alice/photo.jpg', sizeBytes: 25 },
        { objectKey: 'unmatched/video.mp4', sizeBytes: 15 },
      ],
      [
        {
          id: 'bgm',
          ownerId: 'user-1',
          ownerUsername: 'alice',
          objectKey: 'profile-bgm/alice/track.mp3',
          url: '',
          mediaType: 'bgm',
          sizeBytes: 900,
          status: 'active',
          createdAt: '',
        },
        {
          id: 'photo',
          ownerId: 'user-1',
          ownerUsername: 'alice',
          objectKey: 'public-chat/alice/photo.jpg',
          url: '',
          mediaType: 'public_chat',
          sizeBytes: 800,
          mimeType: 'image/jpeg',
          status: 'active',
          createdAt: '',
        },
      ],
      [],
      '2026-12-26T00:00:00.000Z',
    );

    expect(breakdown.totalBytes).toBe(80);
    expect(breakdown.objectCount).toBe(3);
    expect(breakdown.untrackedBytes).toBe(15);
    expect(breakdown.untrackedObjectCount).toBe(1);
    expect(breakdown.byUser).toEqual([
      { userId: 'user-1', username: 'alice', bytes: 65, objectCount: 2 },
    ]);
    expect(
      breakdown.byType.find((item) => item.category === 'Chat images'),
    ).toEqual({ category: 'Chat images', bytes: 25, objectCount: 1 });
    expect(
      breakdown.byType.find((item) => item.category === 'Other video'),
    ).toEqual({ category: 'Other video', bytes: 15, objectCount: 1 });
  });

  it('attributes staff application audio to its submission owner', () => {
    const breakdown = buildMediaPoolBreakdown(
      [{ objectKey: 'private/staff-applications/audio-1.mp3', sizeBytes: 32 }],
      [],
      [
        {
          id: 'application-1',
          userId: 'user-2',
          username: 'bob',
          role: 'DJ',
          audioId: 'audio-1',
          audioKey: 'private/staff-applications/audio-1.mp3',
          mimeType: 'audio/mpeg',
          sizeBytes: 64,
          durationSeconds: 4,
          status: 'pending',
          submittedAt: '',
        },
      ],
      '2026-12-26T00:00:00.000Z',
    );

    expect(breakdown.untrackedBytes).toBe(0);
    expect(breakdown.byUser).toEqual([
      { userId: 'user-2', username: 'bob', bytes: 32, objectCount: 1 },
    ]);
    expect(
      breakdown.byType.find(
        (item) => item.category === 'Staff application audio (private)',
      ),
    ).toEqual({
      category: 'Staff application audio (private)',
      bytes: 32,
      objectCount: 1,
    });
  });
});
