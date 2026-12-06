import { describe, expect, it } from 'vitest';
import { PublicRoomState } from './publicRoom.js';

describe('public lounge mentions', () => {
  it('matches exact multi-word usernames without matching shorter prefixes', () => {
    const room = new PublicRoomState();
    const mentions = room.extractValidMentions(
      'Hello @Adult Guest! Not @Adult Guest2.',
      [
        { id: 'adult-guest', username: 'Adult Guest' },
        { id: 'adult', username: 'Adult' },
      ],
    );

    expect(mentions).toEqual([
      { userId: 'adult-guest', username: 'Adult Guest' },
    ]);
  });
});
