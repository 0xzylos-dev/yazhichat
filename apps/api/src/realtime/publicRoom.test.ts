import { describe, expect, it } from 'vitest';
import { PublicRoomState } from './publicRoom.js';

describe('public lounge mentions', () => {
  it('matches exact multi-word guest usernames without matching prefixes', () => {
    const room = new PublicRoomState();
    const mentions = room.extractValidMentions(
      'Hello @Adult Guest! Not @Adult Guest2.',
      [{ id: 'guest-1', username: 'Adult Guest' }],
    );

    expect(mentions).toEqual([
      { userId: 'guest-1', username: 'Adult Guest' },
    ]);
  });
});
