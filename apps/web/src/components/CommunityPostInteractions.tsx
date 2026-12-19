import type { ReactNode } from 'react';
import { MessageCircle } from 'lucide-react';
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

interface CommunityPostInteractionsProps<T extends string> {
  reactionOptions: readonly CommunityReactionOption<T>[];
  reactionCounts: Record<string, number>;
  selectedReaction?: T | null;
  activeReactions?: readonly T[];
  onReact: (reaction: T) => void;
  showComments?: boolean;
  commentsCount?: number;
  commentsOpen?: boolean;
  commentsDialog?: boolean;
  onToggleComments?: () => void;
  children?: ReactNode;
}

export function CommunityPostInteractions<T extends string>({
  reactionOptions,
  reactionCounts,
  selectedReaction,
  activeReactions,
  onReact,
  showComments = false,
  commentsCount = 0,
  commentsOpen = false,
  commentsDialog = false,
  onToggleComments,
  children,
}: CommunityPostInteractionsProps<T>) {
  return (
    <div className="community-feed-interactions">
      <div className="community-feed-reaction-buttons">
        {reactionOptions.map(({ type, emoji, label }) => {
          const active =
            activeReactions !== undefined
              ? activeReactions.includes(type)
              : selectedReaction === type;
          const count = reactionCounts[type] ?? 0;
          return (
            <button
              key={type}
              type="button"
              className={`community-feed-reaction${active ? ' active' : ''}`}
              onClick={() => onReact(type)}
              aria-label={`${label} reaction, ${count}`}
              aria-pressed={active}
              title={`${label} · ${count}`}
            >
              <span aria-hidden="true">{emoji}</span>
              {count > 0 && <span>{count}</span>}
            </button>
          );
        })}
        {showComments && onToggleComments && (
          <button
            type="button"
            className={`community-feed-comment-toggle${commentsOpen ? ' active' : ''}`}
            onClick={onToggleComments}
            aria-label={`${commentsOpen ? 'Hide' : 'Show'} ${commentsCount} comments`}
            aria-expanded={commentsOpen}
            aria-haspopup={commentsDialog ? 'dialog' : undefined}
          >
            <MessageCircle size={16} aria-hidden="true" />
            {commentsCount > 0 && <span>{commentsCount}</span>}
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
