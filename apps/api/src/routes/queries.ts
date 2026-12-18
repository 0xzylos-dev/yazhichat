import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore } from '../store/dataStore.js';

const querySchema = z.object({
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(5).max(2000),
});

const replySchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

const queryIdSchema = z.string().regex(/^query_[a-f0-9]{32}$/);

function isQueryStaff(role: string): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

function requireRegisteredAccount(
  req: AuthenticatedRequest,
  res: import('express').Response,
) {
  if (req.auth!.isGuest || !dataStore.getUserById(req.auth!.sub)) {
    res.status(403).json({
      error: 'Support queries require a registered account',
    });
    return false;
  }
  return true;
}

function notifyQueryStaff(io: Server) {
  for (const user of dataStore.listUsers()) {
    if (isQueryStaff(user.role)) {
      io.to(`user:${user.id}`).emit('support-query:inbox_updated');
    }
  }
}

export function createQueriesRouter(io: Server) {
  const router = Router();

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!requireRegisteredAccount(req, res)) return;
    const parsed = querySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid query',
      });
      return;
    }

    const sender = dataStore.getUserById(req.auth!.sub);
    if (!sender) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    const query = await dataStore.createSupportQuery(
      sender,
      parsed.data.subject,
      parsed.data.message,
    );
    notifyQueryStaff(io);
    res.status(201).json({ query });
  });

  router.get('/mine', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!requireRegisteredAccount(req, res)) return;
    const page = await dataStore.listSupportQueriesPage({
      senderId: req.auth!.sub,
      cursor:
        typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
    });
    res.json(page);
  });

  router.get('/inbox', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!isQueryStaff(req.auth!.role)) {
      res.status(403).json({
        error: 'Only the owner and admins can view support queries',
      });
      return;
    }
    res.json(
      await dataStore.listSupportQueriesPage({
        cursor:
          typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
      }),
    );
  });

  router.get(
    '/unread-count',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (isQueryStaff(req.auth!.role)) {
        res.json({ count: await dataStore.getOpenSupportQueryCount() });
        return;
      }
      if (!requireRegisteredAccount(req, res)) return;
      res.json({
        count: await dataStore.getUnreadSupportQueryCount(req.auth!.sub),
      });
    },
  );

  router.post(
    '/read-replies',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (!requireRegisteredAccount(req, res)) return;
      await dataStore.markSupportQueriesRead(req.auth!.sub);
      res.json({ status: 'read' });
    },
  );

  router.post(
    '/:id/replies',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (!isQueryStaff(req.auth!.role)) {
        res.status(403).json({
          error: 'Only the owner and admins can reply to support queries',
        });
        return;
      }
      const queryId = String(req.params.id);
      if (!queryIdSchema.safeParse(queryId).success) {
        res.status(400).json({ error: 'Invalid query ID' });
        return;
      }
      const parsed = replySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid reply',
        });
        return;
      }
      const author = dataStore.getUserById(req.auth!.sub);
      if (!author) {
        res.status(404).json({ error: 'Staff account not found' });
        return;
      }
      const query = await dataStore.replyToSupportQuery(
        queryId,
        author,
        parsed.data.content,
      );
      if (!query) {
        res.status(404).json({ error: 'Support query not found' });
        return;
      }
      notifyQueryStaff(io);
      io.to(`user:${query.senderId}`).emit('support-query:reply_received');
      res.json({ query });
    },
  );

  return router;
}
