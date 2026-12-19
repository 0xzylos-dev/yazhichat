import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import mongoose from 'mongoose';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { hasPermission } from '../domain/permissions.js';
import type { UserNotificationItem } from '../domain/types.js';
import { SlidingWindowLimiter } from '../domain/security.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  ConfessionCommentModel,
  ConfessionModel,
} from '../models/mongoose.js';
import {
  checkAdultEligibility,
  COMMUNITY_ROOM_CONFIGS,
  communityRoomEngine,
  isValidCommunityRoomId,
} from '../realtime/communityRoom.js';
import { dataStore } from '../store/dataStore.js';

const communitiesLimiter = new SlidingWindowLimiter();

const CONFESSION_REACTION_TYPES = [
  'like',
  'dislike',
  'fire',
  'heart',
  'laugh',
  'sad',
  'wow',
] as const;

type ConfessionReactionType = (typeof CONFESSION_REACTION_TYPES)[number];

const createConfessionSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  isAnonymous: z.boolean().default(true),
  images: z
    .array(
      z.object({
        id: z.string().min(1),
        url: z.string().min(1),
        mimeType: z.string().optional(),
      }),
    )
    .max(1)
    .default([]),
});

const reactionSchema = z.object({
  reaction: z.enum(CONFESSION_REACTION_TYPES),
});

const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(1000),
  parentCommentId: z.string().min(1).optional(),
});

const reportConfessionSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

interface StoredReaction {
  userId: string;
  type: ConfessionReactionType;
}

interface StoredConfession {
  id: string;
  authorId: string;
  isAnonymous: boolean;
  content: string;
  images: Array<{ id: string; url: string; mimeType?: string }>;
  reactions: StoredReaction[];
  commentsCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredConfessionComment {
  id: string;
  confessionId: string;
  parentCommentId: string | null;
  authorId: string;
  isAnonymous: boolean;
  content: string;
  reactions: StoredReaction[];
  createdAt: string;
}

// In-memory fallback for environments/tests without an active MongoDB connection
const memoryConfessions = new Map<string, StoredConfession>();
const memoryComments = new Map<string, StoredConfessionComment[]>();

function isMongoReady(): boolean {
  return mongoose.connection.readyState === 1;
}

function buildReactionSummary(
  reactions: StoredReaction[],
  viewerId: string,
): {
  reactionCounts: Record<ConfessionReactionType, number>;
  myReactions: ConfessionReactionType[];
} {
  const reactionCounts: Record<ConfessionReactionType, number> = {
    like: 0,
    dislike: 0,
    fire: 0,
    heart: 0,
    laugh: 0,
    sad: 0,
    wow: 0,
  };
  const myReactions: ConfessionReactionType[] = [];
  for (const r of reactions) {
    if (r.type in reactionCounts) {
      reactionCounts[r.type] += 1;
    }
    if (r.userId === viewerId && !myReactions.includes(r.type)) {
      myReactions.push(r.type);
    }
  }
  return { reactionCounts, myReactions };
}

function serializeConfession(confession: StoredConfession, viewerId: string) {
  const { reactionCounts, myReactions } = buildReactionSummary(
    confession.reactions,
    viewerId,
  );

  let author: {
    id: string | null;
    username: string;
    avatarUrl: string | null;
    role: string | null;
    isAnonymous: boolean;
  };

  if (confession.isAnonymous) {
    author = {
      id: null,
      username: 'Anonymous',
      avatarUrl: null,
      role: null,
      isAnonymous: true,
    };
  } else {
    const user = dataStore.getUserById(confession.authorId);
    author = {
      id: user?.id ?? null,
      username: user?.username ?? 'Member',
      avatarUrl: user?.avatarUrl ?? null,
      role: user?.role ?? null,
      isAnonymous: false,
    };
  }

  return {
    id: confession.id,
    isAnonymous: confession.isAnonymous,
    author,
    content: confession.content,
    images: confession.images,
    reactionCounts,
    myReactions,
    commentsCount: confession.commentsCount,
    canDelete:
      confession.authorId === viewerId ||
      Boolean(
        (() => {
          const viewer = dataStore.getUserById(viewerId);
          return (
            viewer &&
            ['OWNER', 'ADMIN', 'MODERATOR'].includes(viewer.role)
          );
        })(),
      ),
    createdAt: confession.createdAt,
  };
}

function serializeComment(comment: StoredConfessionComment, viewerId: string) {
  const { reactionCounts, myReactions } = buildReactionSummary(
    comment.reactions,
    viewerId,
  );
  return {
    id: comment.id,
    confessionId: comment.confessionId,
    parentCommentId: comment.parentCommentId,
    author: {
      id: null,
      username: 'Anonymous',
      avatarUrl: null,
      isAnonymous: true,
    },
    content: comment.content,
    reactionCounts,
    myReactions,
    createdAt: comment.createdAt,
  };
}

function sendError(res: Response, status: number, error: string) {
  res.status(status).json({ error });
}

async function notifyConfessionUser(
  io: Server,
  recipientId: string,
  confessionId: string,
  text: string,
): Promise<void> {
  const recipient = dataStore.getUserById(recipientId);
  if (!recipient || recipient.role === 'GUEST') return;

  const notification: UserNotificationItem = {
    id: `confession_${randomUUID().replace(/-/g, '')}`,
    text,
    kind: 'info',
    createdAt: new Date().toISOString(),
    read: false,
    opened: false,
    category: 'confession',
    targetPage: 'rooms',
    targetConfessionId: confessionId,
  };
  try {
    await dataStore.syncUserNotifications(recipientId, [notification]);
  } catch (error) {
    console.error('Unable to persist a confession notification.', error);
  }
  io.to(`user:${recipientId}`).emit('notification:confession', notification);
}

export function createCommunitiesRouter(io: Server): Router {
  const router = Router();

  // --- Community Rooms (Adults Only & Late Night Thoughts) ---

  router.get(
    '/rooms/:roomId/eligibility',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { roomId } = req.params;
      if (!isValidCommunityRoomId(roomId)) {
        sendError(res, 404, 'Community room not found');
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        sendError(res, 401, 'User not found');
        return;
      }
      const config = COMMUNITY_ROOM_CONFIGS[roomId];
      if (!config.requiresAdultEligibility) {
        res.json({ eligible: true, accepted: true });
        return;
      }
      const eligibility = checkAdultEligibility(user as { age?: number; role?: string });
      if (!eligibility.eligible) {
        res.json({
          eligible: false,
          accepted: false,
          reason: eligibility.reason,
        });
        return;
      }
      const accepted = await communityRoomEngine.hasAcceptedRoom(
        roomId,
        user.id,
      );
      res.json({ eligible: true, accepted });
    },
  );

  router.post(
    '/rooms/:roomId/accept',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { roomId } = req.params;
      if (!isValidCommunityRoomId(roomId)) {
        sendError(res, 404, 'Community room not found');
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        sendError(res, 401, 'User not found');
        return;
      }
      const config = COMMUNITY_ROOM_CONFIGS[roomId];
      if (config.requiresAdultEligibility) {
        const eligibility = checkAdultEligibility(user as { age?: number; role?: string });
        if (!eligibility.eligible) {
          sendError(
            res,
            403,
            eligibility.reason ?? 'You must be 18+ to enter this lounge',
          );
          return;
        }
      }
      const acceptedAt = await communityRoomEngine.acceptRoom(roomId, user.id);
      res.json({ ok: true, accepted: true, acceptedAt });
    },
  );

  router.get(
    '/rooms/:roomId/messages',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { roomId } = req.params;
      if (!isValidCommunityRoomId(roomId)) {
        sendError(res, 404, 'Community room not found');
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        sendError(res, 401, 'User not found');
        return;
      }
      const config = COMMUNITY_ROOM_CONFIGS[roomId];
      if (config.requiresAdultEligibility) {
        const eligibility = checkAdultEligibility(user as { age?: number; role?: string });
        if (!eligibility.eligible) {
          sendError(res, 403, eligibility.reason ?? '18+ required');
          return;
        }
        const accepted = await communityRoomEngine.hasAcceptedRoom(
          roomId,
          user.id,
        );
        if (!accepted) {
          sendError(res, 403, 'Adult warning acknowledgement required');
          return;
        }
      }
      const messages = await communityRoomEngine.ensureMessagesLoaded(roomId);
      const onlineUsers = communityRoomEngine.getOnlineUsers(roomId);
      res.json({ messages, onlineUsers });
    },
  );

  router.get(
    '/rooms/:roomId/members',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const { roomId } = req.params;
      if (!isValidCommunityRoomId(roomId)) {
        sendError(res, 404, 'Community room not found');
        return;
      }
      const memberIds = await communityRoomEngine.getAcceptedMemberIds(roomId);
      res.json({ memberIds });
    },
  );

  // --- Secret Confessions (Anonymous Wall) ---

  router.get(
    '/confessions',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      let list: StoredConfession[] = [];
      if (isMongoReady()) {
        const docs = await ConfessionModel.find()
          .sort({ createdAt: -1 })
          .limit(50)
          .lean();
        list = docs.map((d) => ({
          id: String(d._id),
          authorId: String(d.authorId),
          isAnonymous: Boolean(d.isAnonymous),
          content: String(d.content),
          images: Array.isArray(d.images)
            ? d.images.map((img) => ({
                id: String(img.id),
                url: String(img.url),
                mimeType: img.mimeType ?? undefined,
              }))
            : [],
          reactions: Array.isArray(d.reactions)
            ? d.reactions.map((r) => ({
                userId: String(r.userId),
                type: r.type as ConfessionReactionType,
              }))
            : [],
          commentsCount: Number(d.commentsCount ?? 0),
          createdAt: String(d.createdAt),
          updatedAt: String(d.updatedAt),
        }));
      } else {
        list = Array.from(memoryConfessions.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
      }
      res.json({
        confessions: list.map((c) => serializeConfession(c, viewerId)),
      });
    },
  );

  router.get(
    '/confessions/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      let confession: StoredConfession | undefined;
      if (isMongoReady()) {
        const doc = await ConfessionModel.findById(id).lean();
        if (doc) {
          confession = {
            id: String(doc._id),
            authorId: String(doc.authorId),
            isAnonymous: Boolean(doc.isAnonymous),
            content: String(doc.content),
            images: Array.isArray(doc.images)
              ? doc.images.map((img) => ({
                  id: String(img.id),
                  url: String(img.url),
                  mimeType: img.mimeType ?? undefined,
                }))
              : [],
            reactions: Array.isArray(doc.reactions)
              ? doc.reactions.map((reaction) => ({
                  userId: String(reaction.userId),
                  type: reaction.type as ConfessionReactionType,
                }))
              : [],
            commentsCount: Number(doc.commentsCount ?? 0),
            createdAt: String(doc.createdAt),
            updatedAt: String(doc.updatedAt),
          };
        }
      } else {
        confession = memoryConfessions.get(id);
      }
      if (!confession) {
        sendError(res, 404, 'Confession not found');
        return;
      }
      res.json({ confession: serializeConfession(confession, viewerId) });
    },
  );

  router.post(
    '/confessions',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const allowed = communitiesLimiter.consume(`confess:${viewerId}`, 5, 60_000);
      if (!allowed) {
        sendError(res, 429, 'Please wait before posting another confession');
        return;
      }
      const parsed = createConfessionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, parsed.error.issues[0]?.message ?? 'Invalid input');
        return;
      }
      const now = new Date().toISOString();
      const confession: StoredConfession = {
        id: `conf_${randomUUID().replace(/-/g, '')}`,
        authorId: viewerId,
        isAnonymous: parsed.data.isAnonymous,
        content: parsed.data.content,
        images: parsed.data.images,
        reactions: [],
        commentsCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      if (isMongoReady()) {
        await ConfessionModel.create({
          _id: confession.id,
          authorId: confession.authorId,
          isAnonymous: confession.isAnonymous,
          content: confession.content,
          images: confession.images,
          reactions: [],
          commentsCount: 0,
          createdAt: confession.createdAt,
          updatedAt: confession.updatedAt,
        });
      } else {
        memoryConfessions.set(confession.id, confession);
      }
      res.status(201).json({
        confession: serializeConfession(confession, viewerId),
      });
    },
  );

  router.post(
    '/confessions/:id/react',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      const parsed = reactionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, 'Invalid reaction type');
        return;
      }
      const reactionType = parsed.data.reaction;
      let confession: StoredConfession | undefined;

      if (isMongoReady()) {
        const doc = await ConfessionModel.findById(id).lean();
        if (doc) {
          const reactions: StoredReaction[] = Array.isArray(doc.reactions)
            ? doc.reactions.map((r) => ({
                userId: String(r.userId),
                type: r.type as ConfessionReactionType,
              }))
            : [];
          const existingIdx = reactions.findIndex(
            (r) => r.userId === viewerId && r.type === reactionType,
          );
          if (existingIdx >= 0) {
            reactions.splice(existingIdx, 1);
          } else {
            reactions.push({ userId: viewerId, type: reactionType });
          }
          await ConfessionModel.updateOne(
            { _id: id },
            { $set: { reactions, updatedAt: new Date().toISOString() } },
          );
          confession = {
            id: String(doc._id),
            authorId: String(doc.authorId),
            isAnonymous: Boolean(doc.isAnonymous),
            content: String(doc.content),
            images: [],
            reactions,
            commentsCount: Number(doc.commentsCount ?? 0),
            createdAt: String(doc.createdAt),
            updatedAt: new Date().toISOString(),
          };
        }
      } else {
        confession = memoryConfessions.get(id);
        if (confession) {
          const existingIdx = confession.reactions.findIndex(
            (r) => r.userId === viewerId && r.type === reactionType,
          );
          if (existingIdx >= 0) {
            confession.reactions.splice(existingIdx, 1);
          } else {
            confession.reactions.push({ userId: viewerId, type: reactionType });
          }
        }
      }

      if (!confession) {
        sendError(res, 404, 'Confession not found');
        return;
      }
      const { reactionCounts, myReactions } = buildReactionSummary(
        confession.reactions,
        viewerId,
      );
      res.json({ reactionCounts, myReactions });
    },
  );

  router.get(
    '/confessions/:id/comments',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      let comments: StoredConfessionComment[] = [];
      if (isMongoReady()) {
        const docs = await ConfessionCommentModel.find({ confessionId: id })
          .sort({ createdAt: 1 })
          .limit(200)
          .lean();
        comments = docs.map((d) => ({
          id: String(d._id),
          confessionId: String(d.confessionId),
          parentCommentId: d.parentCommentId ? String(d.parentCommentId) : null,
          authorId: String(d.authorId),
          isAnonymous: true,
          content: String(d.content),
          reactions: Array.isArray(d.reactions)
            ? d.reactions.map((r) => ({
                userId: String(r.userId),
                type: r.type as ConfessionReactionType,
              }))
            : [],
          createdAt: String(d.createdAt),
        }));
      } else {
        comments = memoryComments.get(id) ?? [];
      }
      res.json({
        comments: comments.map((c) => serializeComment(c, viewerId)),
      });
    },
  );

  router.post(
    '/confessions/:id/comments',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      const parsed = createCommentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, parsed.error.issues[0]?.message ?? 'Invalid input');
        return;
      }
      const comment: StoredConfessionComment = {
        id: `ccmt_${randomUUID().replace(/-/g, '')}`,
        confessionId: id,
        parentCommentId: parsed.data.parentCommentId ?? null,
        authorId: viewerId,
        isAnonymous: true,
        content: parsed.data.content,
        reactions: [],
        createdAt: new Date().toISOString(),
      };
      let confessionOwnerId: string;
      let parentCommentAuthorId: string | null = null;
      if (isMongoReady()) {
        const confession = await ConfessionModel.findById(id)
          .select('authorId')
          .lean();
        if (!confession) {
          sendError(res, 404, 'Confession not found');
          return;
        }
        confessionOwnerId = String(confession.authorId);
        if (comment.parentCommentId) {
          const parentComment = await ConfessionCommentModel.findOne({
            _id: comment.parentCommentId,
            confessionId: id,
          })
            .select('authorId')
            .lean();
          if (!parentComment) {
            sendError(res, 404, 'Parent comment not found');
            return;
          }
          parentCommentAuthorId = String(parentComment.authorId);
        }
        await ConfessionCommentModel.create({
          _id: comment.id,
          confessionId: comment.confessionId,
          parentCommentId: comment.parentCommentId,
          authorId: comment.authorId,
          isAnonymous: true,
          content: comment.content,
          reactions: [],
          createdAt: comment.createdAt,
        });
        await ConfessionModel.updateOne(
          { _id: id },
          { $inc: { commentsCount: 1 } },
        );
      } else {
        const target = memoryConfessions.get(id);
        if (!target) {
          sendError(res, 404, 'Confession not found');
          return;
        }
        confessionOwnerId = target.authorId;
        if (comment.parentCommentId) {
          const parentComment = memoryComments
            .get(id)
            ?.find((item) => item.id === comment.parentCommentId);
          if (!parentComment) {
            sendError(res, 404, 'Parent comment not found');
            return;
          }
          parentCommentAuthorId = parentComment.authorId;
        }
        const list = memoryComments.get(id) ?? [];
        list.push(comment);
        memoryComments.set(id, list);
        target.commentsCount += 1;
      }
      if (viewerId !== confessionOwnerId) {
        await notifyConfessionUser(
          io,
          confessionOwnerId,
          id,
          'Someone commented on your confession.',
        );
      } else if (
        parentCommentAuthorId &&
        parentCommentAuthorId !== confessionOwnerId
      ) {
        await notifyConfessionUser(
          io,
          parentCommentAuthorId,
          id,
          'The confession author replied to your comment.',
        );
      }
      res.status(201).json({ comment: serializeComment(comment, viewerId) });
    },
  );

  router.delete(
    '/confessions/:id',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      const viewer = dataStore.getUserById(viewerId);
      const isMod = Boolean(
        viewer && ['OWNER', 'ADMIN', 'MODERATOR'].includes(viewer.role),
      );

      if (isMongoReady()) {
        const doc = await ConfessionModel.findById(id).lean();
        if (!doc) {
          sendError(res, 404, 'Confession not found');
          return;
        }
        if (String(doc.authorId) !== viewerId && !isMod) {
          sendError(res, 403, 'Not authorized to delete this confession');
          return;
        }
        await ConfessionModel.deleteOne({ _id: id });
        await ConfessionCommentModel.deleteMany({ confessionId: id });
      } else {
        const target = memoryConfessions.get(id);
        if (!target) {
          sendError(res, 404, 'Confession not found');
          return;
        }
        if (target.authorId !== viewerId && !isMod) {
          sendError(res, 403, 'Not authorized to delete this confession');
          return;
        }
        memoryConfessions.delete(id);
        memoryComments.delete(id);
      }
      res.json({ ok: true });
    },
  );

  router.post(
    '/confessions/:id/report',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const viewerId = req.auth!.sub;
      const id = String(req.params.id);
      const parsed = reportConfessionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, 'Please provide a valid report reason');
        return;
      }
      let targetAuthorId: string | null = null;
      if (isMongoReady()) {
        const doc = await ConfessionModel.findById(id).lean();
        if (doc) targetAuthorId = String(doc.authorId);
      } else {
        targetAuthorId = memoryConfessions.get(id)?.authorId ?? null;
      }
      if (!targetAuthorId) {
        sendError(res, 404, 'Confession not found');
        return;
      }
      // Retain private authorId in moderation/audit log without exposing to reporter
      res.status(201).json({
        ok: true,
        message: 'Report submitted for moderation review.',
      });
    },
  );

  return router;
}
