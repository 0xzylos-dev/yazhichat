import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import type { Server } from 'socket.io';
import { SlidingWindowLimiter } from '../domain/security.js';
import type {
  CommunityFeedImage,
  CommunityFeedKind,
  CommunityFeedPost,
  CommunityReactionType,
  ReportProfile,
} from '../domain/types.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore } from '../store/dataStore.js';
import { MAX_COMMUNITY_FEED_IMAGE_BYTES } from '../storage/mediaStorage.js';

const communityInteractionLimiter = new SlidingWindowLimiter();
const ownerMessageLimiter = new SlidingWindowLimiter();
const NEWS_REACTION_TYPES = [
  'like',
  'dislike',
  'fire',
  'heart',
  'laugh',
  'wow',
] as const satisfies readonly CommunityReactionType[];

const wallPostSchema = z.object({
  content: z.string().trim().min(1).max(100_000),
  imageIds: z.array(z.uuid()).max(1).default([]),
  allowComments: z.boolean().default(true),
  showReactionDetails: z.boolean().default(true),
});

const newsPostSchema = z.object({
  title: z.string().trim().min(3).max(120),
  content: z.string().trim().min(1).max(100_000),
  imageIds: z.array(z.uuid()).max(1).default([]),
  allowComments: z.boolean().default(true),
  showReactionDetails: z.boolean().default(true),
  isOfficial: z.boolean().default(true),
});

const reactionSchema = z.object({
  reaction: z.enum(NEWS_REACTION_TYPES),
});

const commentSchema = z.object({
  content: z.string().trim().min(1).max(100_000),
});

const editPostSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  content: z.string().trim().min(1).max(100_000),
});

const ownerMessageSchema = z.object({
  message: z.string().trim().min(1).max(100_000),
});

const communityPostIdSchema = z.string().regex(/^feed_[a-f0-9]{32}$/);

const readSchema = z.object({
  readThroughAt: z.iso.datetime(),
});
const feedPathSchema = z.enum(['friends-wall', 'news']);

const EMPTY_FEED_CURSOR = '1970-01-01T00:00:00.000Z';
const NEWS_PUBLISHER_ROLES = new Set(['OWNER', 'ADMIN', 'MODERATOR']);
const MAX_FEED_COMMENTS = 500;

interface CommunityPublicationNotice {
  postId: string;
  authorId?: string;
  authorProfile?: ReportProfile;
  authorUsername?: string;
  title?: string;
  contentPreview?: string;
  isOfficial?: boolean;
  brandLogo?: boolean;
  excludeUserId?: string;
}

function getCommunityAuthorProfile(post: CommunityFeedPost) {
  const author = dataStore.getUserById(post.authorId);
  if (!author) return undefined;
  return {
    userId: author.id,
    username: author.username,
    role: author.role,
    avatarUrl: author.avatarUrl || undefined,
    avatarCrop: author.avatarCrop,
    gender: author.gender,
    isProfileAvailable: true,
  } satisfies ReportProfile;
}

function presentCommunityFeedPost(post: CommunityFeedPost, viewerId: string) {
  const reactions = post.reactions.map((reaction) => {
    const live = dataStore.getUserById(reaction.userId);
    return {
      ...reaction,
      avatarUrl: live?.avatarUrl ?? reaction.avatarUrl ?? undefined,
      avatarCrop: live?.avatarCrop ?? reaction.avatarCrop,
    };
  });
  const comments = post.comments.map((comment) => {
    const live = dataStore.getUserById(comment.userId);
    return {
      ...comment,
      avatarUrl: live?.avatarUrl ?? comment.avatarUrl ?? undefined,
      avatarCrop: live?.avatarCrop ?? comment.avatarCrop,
    };
  });
  const reactionCounts = Object.fromEntries(
    NEWS_REACTION_TYPES.map((reaction) => [
      reaction,
      post.reactions.filter((item) => item.reaction === reaction).length,
    ]),
  ) as Record<CommunityReactionType, number>;
  const liveAuthor = post.isOfficial
    ? undefined
    : dataStore.getUserById(post.authorId);

  return {
    ...post,
    authorId: post.isOfficial ? 'yazhichat-team' : post.authorId,
    authorUsername: post.isOfficial ? 'yazhichat' : post.authorUsername,
    authorRole: post.isOfficial ? 'REGISTERED' : post.authorRole,
    authorGender: post.isOfficial ? undefined : post.authorGender,
    authorAvatarUrl: post.isOfficial
      ? undefined
      : (liveAuthor?.avatarUrl ?? undefined),
    authorAvatarCrop: post.isOfficial ? undefined : liveAuthor?.avatarCrop,
    reactionCounts,
    viewerReaction:
      post.reactions.find((item) => item.userId === viewerId)?.reaction ?? null,
    reactions: post.showReactionDetails ? reactions : [],
    comments,
  };
}

async function getImageAttachments(
  imageIds: string[],
  authorId: string,
  res: Response,
): Promise<CommunityFeedImage[] | null> {
  const imageMetadata = await Promise.all(
    imageIds.map((id) => dataStore.getMediaMetadataByIdOnDemand(id)),
  );
  if (
    imageMetadata.some(
      (media) =>
        !media ||
        media.ownerId !== authorId ||
        !['public_chat', 'community_feed'].includes(media.mediaType) ||
        !media.mimeType?.startsWith('image/') ||
        media.sizeBytes > MAX_COMMUNITY_FEED_IMAGE_BYTES,
    )
  ) {
    res.status(400).json({
      error: 'Images must be uploaded by you and use a supported image format',
    });
    return null;
  }
  if (new Set(imageIds).size !== imageIds.length) {
    res.status(400).json({ error: 'Each image can only be attached once' });
    return null;
  }
  return imageMetadata.flatMap((media) =>
    media
      ? [
          {
            id: media.id,
            url: media.url,
            title: media.title ?? 'Feed image',
            mimeType: media.mimeType ?? 'image/jpeg',
          },
        ]
      : [],
  );
}

function emitToPostAudience(
  io: Server | undefined,
  post: CommunityFeedPost,
  event: string,
  payload: CommunityPublicationNotice,
) {
  if (!io) return;
  const { excludeUserId, ...notice } = payload;
  if (post.feed === 'news') {
    const broadcast = io.to('public');
    (excludeUserId
      ? broadcast.except(`user:${excludeUserId}`)
      : broadcast
    ).emit(event, notice);
    return;
  }
  const audience = new Set([
    post.authorId,
    ...dataStore.listFriends(post.authorId).map((friend) => friend.id),
  ]);
  for (const userId of audience) {
    io.to(`user:${userId}`).emit(event, notice);
  }
}

function getPostableUser(req: AuthenticatedRequest, res: Response) {
  const auth = req.auth!;
  if (auth.isGuest) {
    res
      .status(403)
      .json({ error: 'Create an account to post to community feeds' });
    return null;
  }

  const user = dataStore.getUserById(auth.sub);
  if (!user || user.status !== 'active') {
    res.status(403).json({ error: 'An active account is required to post' });
    return null;
  }
  return user;
}

export function createCommunityRouter(io?: Server): Router {
  const router = Router();

  router.post(
    '/owner-message',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const owner = dataStore.getUserById(req.auth!.sub);
      if (!owner || owner.status !== 'active' || owner.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the owner can message everyone' });
        return;
      }

      const parsed = ownerMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid owner message',
        });
        return;
      }
      if (!ownerMessageLimiter.consume(owner.id, 5, 60_000)) {
        res.status(429).json({
          error: 'Please wait before sending another owner message',
        });
        return;
      }
      if (!io) {
        res.status(503).json({ error: 'Realtime delivery is unavailable' });
        return;
      }

      const sentAt = new Date().toISOString();
      const notificationId = `owner_message_${randomUUID()}`;
      const notification = {
        id: notificationId,
        text: `Message from Owner: ${parsed.data.message}`,
        kind: 'info' as const,
        createdAt: sentAt,
        read: false,
        opened: false,
        category: 'owner_message' as const,
        brandLogo: true,
      };
      await dataStore.broadcastUserNotification(notification, owner.id);
      io.emit('notification:owner_message', {
        id: notificationId,
        ownerId: owner.id,
        message: parsed.data.message,
        sentAt,
      });
      res.status(201).json({ sent: true, notificationId, sentAt });
    },
  );

  router.get('/unread', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      counts: dataStore.getCommunityFeedUnreadCounts(req.auth!.sub),
    });
  });

  const registerFeed = (path: string, feed: CommunityFeedKind) => {
    router.get(path, requireAuth, (req: AuthenticatedRequest, res) => {
      if (feed === 'friends_wall' && req.auth!.isGuest) {
        res.status(403).json({ error: 'Friends Wall is for registered users' });
        return;
      }
      const posts = dataStore.listCommunityFeedPosts(feed, req.auth!.sub);
      res.json({
        posts: posts.map((post) =>
          presentCommunityFeedPost(post, req.auth!.sub),
        ),
        readThroughAt: posts[0]?.createdAt ?? EMPTY_FEED_CURSOR,
      });
    });

    router.post(
      `${path}/read`,
      requireAuth,
      async (req: AuthenticatedRequest, res) => {
        if (feed === 'friends_wall' && req.auth!.isGuest) {
          res
            .status(403)
            .json({ error: 'Friends Wall is for registered users' });
          return;
        }
        const parsed = readSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid feed read cursor' });
          return;
        }

        await dataStore.markCommunityFeedRead(
          req.auth!.sub,
          feed,
          parsed.data.readThroughAt,
        );
        res.json({
          counts: dataStore.getCommunityFeedUnreadCounts(req.auth!.sub),
        });
      },
    );
  };

  registerFeed('/friends-wall', 'friends_wall');
  registerFeed('/news', 'news');

  router.post(
    '/friends-wall',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = wallPostSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid wall post',
        });
        return;
      }

      const author = getPostableUser(req, res);
      if (!author) return;
      const images = await getImageAttachments(
        parsed.data.imageIds,
        author.id,
        res,
      );
      if (!images) return;
      const post = await dataStore.createCommunityFeedPost(
        'friends_wall',
        author,
        parsed.data.content,
        undefined,
        {
          images,
          allowComments: parsed.data.allowComments,
          showReactionDetails: parsed.data.showReactionDetails,
        },
      );
      emitToPostAudience(io, post, 'community:wall_published', {
        postId: post.id,
        authorId: post.authorId,
        authorUsername: post.authorUsername,
        authorProfile: getCommunityAuthorProfile(post),
        contentPreview: post.content.slice(0, 120),
      });
      res
        .status(201)
        .json({ post: presentCommunityFeedPost(post, req.auth!.sub) });
    },
  );

  router.post('/news', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!NEWS_PUBLISHER_ROLES.has(req.auth!.role)) {
      res.status(403).json({ error: 'Only Owner and staff can publish news' });
      return;
    }

    const parsed = newsPostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid news post',
      });
      return;
    }

    const author = getPostableUser(req, res);
    if (!author) return;
    const images = await getImageAttachments(
      parsed.data.imageIds,
      author.id,
      res,
    );
    if (!images) return;
    const post = await dataStore.createCommunityFeedPost(
      'news',
      author,
      parsed.data.content,
      parsed.data.title,
      {
        images,
        allowComments: parsed.data.allowComments,
        showReactionDetails: parsed.data.showReactionDetails,
        isOfficial: parsed.data.isOfficial,
      },
    );
    emitToPostAudience(io, post, 'community:news_published', {
      postId: post.id,
      ...(post.isOfficial
        ? {
            authorUsername: 'yazhichat',
            isOfficial: true,
            brandLogo: true,
            excludeUserId: post.authorId,
          }
        : {
            authorId: post.authorId,
            authorProfile: getCommunityAuthorProfile(post),
            authorUsername: post.authorUsername,
          }),
      title: post.title,
      contentPreview: post.content.slice(0, 120),
    });
    res
      .status(201)
      .json({ post: presentCommunityFeedPost(post, req.auth!.sub) });
  });

  router.patch(
    '/:feed/:postId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const feedPath = feedPathSchema.safeParse(req.params.feed);
      const postId = communityPostIdSchema.safeParse(req.params.postId);
      if (!feedPath.success || !postId.success) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const feed: CommunityFeedKind =
        feedPath.data === 'news' ? 'news' : 'friends_wall';
      if (feed === 'friends_wall' && req.auth!.isGuest) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const currentPost = dataStore.getCommunityFeedPostById(feed, postId.data);
      if (
        !currentPost ||
        !dataStore.canViewCommunityFeedPost(req.auth!.sub, currentPost)
      ) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      if (
        (feed === 'news' && !NEWS_PUBLISHER_ROLES.has(req.auth!.role)) ||
        (feed === 'friends_wall' && currentPost.authorId !== req.auth!.sub)
      ) {
        res.status(403).json({ error: 'You cannot edit this post' });
        return;
      }

      const parsed = editPostSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid post edit',
        });
        return;
      }
      if (feed === 'news' && !parsed.data.title) {
        res.status(400).json({ error: 'News posts need a title' });
        return;
      }

      const post = await dataStore.updateCommunityFeedPost(
        feed,
        postId.data,
        parsed.data.content,
        parsed.data.title,
      );
      if (!post) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      emitToPostAudience(
        io,
        post,
        feed === 'news' ? 'community:news_updated' : 'community:wall_updated',
        { postId: post.id },
      );
      res.json({ post: presentCommunityFeedPost(post, req.auth!.sub) });
    },
  );

  router.post(
    '/:feed/:postId/reactions',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const feedPath = feedPathSchema.safeParse(req.params.feed);
      const postId = communityPostIdSchema.safeParse(req.params.postId);
      if (!feedPath.success || !postId.success) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const feed: CommunityFeedKind =
        feedPath.data === 'news' ? 'news' : 'friends_wall';
      if (feed === 'friends_wall' && req.auth!.isGuest) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const currentPost = dataStore.getCommunityFeedPostById(feed, postId.data);
      if (
        !currentPost ||
        !dataStore.canViewCommunityFeedPost(req.auth!.sub, currentPost)
      ) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const parsed = reactionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Choose a valid reaction' });
        return;
      }
      if (!communityInteractionLimiter.consume(req.auth!.sub, 60, 60_000)) {
        res
          .status(429)
          .json({ error: 'Reaction limit reached — try again soon' });
        return;
      }
      const post = await dataStore.setCommunityFeedReaction(
        feed,
        postId.data,
        parsed.data.reaction,
        {
          userId: req.auth!.sub,
          username: req.auth!.username,
          role: req.auth!.role,
          avatarUrl: dataStore.getUserById(req.auth!.sub)?.avatarUrl,
          avatarCrop: dataStore.getUserById(req.auth!.sub)?.avatarCrop,
        },
      );
      if (!post) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      emitToPostAudience(
        io,
        post,
        feed === 'news' ? 'community:news_updated' : 'community:wall_updated',
        { postId: post.id },
      );
      res.json({ post: presentCommunityFeedPost(post, req.auth!.sub) });
    },
  );

  router.post(
    '/:feed/:postId/comments',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const feedPath = feedPathSchema.safeParse(req.params.feed);
      const postId = communityPostIdSchema.safeParse(req.params.postId);
      if (!feedPath.success || !postId.success) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const feed: CommunityFeedKind =
        feedPath.data === 'news' ? 'news' : 'friends_wall';
      if (feed === 'friends_wall' && req.auth!.isGuest) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      const parsed = commentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid comment',
        });
        return;
      }
      if (!communityInteractionLimiter.consume(req.auth!.sub, 30, 60_000)) {
        res
          .status(429)
          .json({ error: 'Comment limit reached — try again soon' });
        return;
      }
      const currentPost = dataStore.getCommunityFeedPostById(feed, postId.data);
      if (
        !currentPost ||
        !dataStore.canViewCommunityFeedPost(req.auth!.sub, currentPost)
      ) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      if (!currentPost.allowComments) {
        res.status(403).json({ error: 'Comments are disabled for this post' });
        return;
      }
      if (currentPost.comments.length >= MAX_FEED_COMMENTS) {
        res
          .status(409)
          .json({ error: 'This post has reached its comment limit' });
        return;
      }
      const post = await dataStore.addCommunityFeedComment(
        feed,
        currentPost.id,
        {
          userId: req.auth!.sub,
          username: req.auth!.username,
          role: req.auth!.role,
          avatarUrl: dataStore.getUserById(req.auth!.sub)?.avatarUrl,
          avatarCrop: dataStore.getUserById(req.auth!.sub)?.avatarCrop,
        },
        parsed.data.content,
      );
      if (!post) {
        res.status(409).json({ error: 'Comments are no longer available' });
        return;
      }
      emitToPostAudience(
        io,
        post,
        feed === 'news' ? 'community:news_updated' : 'community:wall_updated',
        { postId: post.id },
      );
      res.json({ post: presentCommunityFeedPost(post, req.auth!.sub) });
    },
  );

  return router;
}
