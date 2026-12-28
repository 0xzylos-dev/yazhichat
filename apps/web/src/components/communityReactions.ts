import type { CommunityReactionType } from '../types';

export interface CommunityReactionOption<T extends string> {
  type: T;
  emoji: string;
  label: string;
}

export const COMMUNITY_FEED_REACTIONS: readonly CommunityReactionOption<CommunityReactionType>[] =
  [
    { type: 'like', emoji: '👍', label: 'Likes' },
    { type: 'dislike', emoji: '👎', label: 'Dislikes' },
    { type: 'fire', emoji: '🔥', label: 'Fire' },
    { type: 'heart', emoji: '❤️', label: 'Hearts' },
    { type: 'laugh', emoji: '😂', label: 'Laughs' },
    { type: 'wow', emoji: '😮', label: 'Wows' },
  ];
