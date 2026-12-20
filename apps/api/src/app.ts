import compression from 'compression';
import cors from 'cors';
import express from 'express';
import type { Application } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import type { Server } from 'socket.io';
import { config } from './config.js';
import { verifySessionToken } from './domain/security.js';
import {
  createSignedDeviceCookie,
  hashDeviceIdentifier,
  resolveDeviceHash,
  UNDERAGE_BLOCK_REASON,
} from './domain/underage.js';
import { publicRoom } from './realtime/publicRoom.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createCommunityRouter } from './routes/community.js';
import { createCommunitiesRouter } from './routes/communities.js';
import { createLeaderboardsRouter } from './routes/leaderboards.js';
import { createGiftsRouter } from './routes/gifts.js';
import { createGamesRouter } from './routes/games.js';
import { createFmRouter } from './routes/fm.js';
import { createFemaleVerificationRouter } from './routes/femaleVerification.js';
import { createStaffApplicationsRouter } from './routes/staffApplications.js';
import { createModerationRouter } from './routes/moderation.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createPmRouter } from './routes/pm.js';
import { createQueriesRouter } from './routes/queries.js';
import { createUsersRouter } from './routes/users.js';
import { dataStore } from './store/dataStore.js';

function createNoopIo(): Server {
  const noopBroadcast: {
    emit: () => boolean;
    except: () => typeof noopBroadcast;
    socketsLeave: () => void;
    disconnectSockets: () => boolean;
  } = {
    emit: () => true,
    except: () => noopBroadcast,
    socketsLeave: () => undefined,
    disconnectSockets: () => true,
  };
  return {
    to: () => noopBroadcast,
    in: () => noopBroadcast,
    emit: () => true,
  } as unknown as Server;
}

const configuredClientOrigins = new Set([
  config.CLIENT_ORIGIN,
  ...config.ADDITIONAL_CLIENT_ORIGINS,
]);

export function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: ReadonlySet<string> = configuredClientOrigins,
): boolean {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (config.NODE_ENV === 'development') {
    try {
      const parsed = new URL(origin);
      if (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.startsWith('192.168.') ||
        parsed.hostname.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(parsed.hostname)
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function createApp(io?: Server): Application {
  const app = express();
  const socketIo = io ?? createNoopIo();

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      credentials: true,
      exposedHeaders: ['Server-Timing'],
      maxAge: 600,
    }),
  );
  app.use('/api', (_req, res, next) => {
    res.setHeader('Timing-Allow-Origin', config.CLIENT_ORIGIN);
    next();
  });
  app.use(
    compression({
      threshold: 1024,
    }),
  );
  app.use(express.json({ limit: '512kb' }));
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: 240,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip: () => config.NODE_ENV === 'test',
    }),
  );
  app.use('/api', (req, res, next) => {
    const bearerToken = req
      .get('authorization')
      ?.match(/^Bearer\s+(.+)$/i)?.[1]
      ?.trim();
    const verifiedTokenPayload = bearerToken
      ? verifySessionToken(bearerToken)
      : null;
    if (bearerToken) {
      res.locals.verifiedBearerToken = bearerToken;
      res.locals.verifiedTokenPayload = verifiedTokenPayload;
    }
    const sessionDeviceHash = verifiedTokenPayload?.deviceHash;
    let deviceHash = resolveDeviceHash(
      req.get('cookie'),
      config.SESSION_SECRET,
      sessionDeviceHash,
    );
    if (!deviceHash) {
      const issued = createSignedDeviceCookie(config.SESSION_SECRET);
      deviceHash = hashDeviceIdentifier(issued.deviceId);
      if (!deviceHash) {
        throw new Error('Could not establish a valid underage-device identity');
      }
      const sameSite = config.NODE_ENV === 'production' ? 'None' : 'Lax';
      const secure = config.NODE_ENV === 'production' ? '; Secure' : '';
      res.append(
        'Set-Cookie',
        `yazhichat_device=${issued.cookieValue}; Path=/; Max-Age=315360000; HttpOnly; SameSite=${sameSite}${secure}`,
      );
    }

    res.locals.underageDeviceHash = deviceHash;
    if (dataStore.getActiveUnderageDeviceBlock(deviceHash)) {
      res.status(403).json({
        error: UNDERAGE_BLOCK_REASON,
        status: 'underage_banned',
        permanent: true,
        reason: UNDERAGE_BLOCK_REASON,
      });
      return;
    }
    next();
  });

  app.get('/api/health/live', (_request, response) => {
    response.json({ status: 'ok' });
  });

  app.get('/api/health/ready', (_request, response) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    response.status(databaseConnected ? 200 : 503).json({
      status: databaseConnected ? 'ok' : 'not_ready',
      checks: { database: databaseConnected ? 'connected' : 'disconnected' },
    });
  });

  app.get('/api/health/status', (_request, response) => {
    const databaseConnected = mongoose.connection.readyState === 1;
    response.json({
      status: 'ok',
      database: databaseConnected ? 'connected' : 'disconnected',
      storageMode: dataStore.getStorageMode(),
      publicBufferCount: publicRoom.getMessages().length,
    });
  });

  app.use('/api/auth', createAuthRouter(socketIo));
  app.use('/api/chat', createChatRouter(socketIo));
  app.use('/api/community', createCommunityRouter(socketIo));
  app.use('/api/communities', createCommunitiesRouter(socketIo));
  app.use('/api/pm', createPmRouter(socketIo));
  app.use('/api/queries', createQueriesRouter(socketIo));
  app.use('/api/users', createUsersRouter(socketIo));
  app.use('/api/notifications', createNotificationsRouter());
  app.use('/api/gifts', createGiftsRouter(socketIo));
  app.use('/api/games', createGamesRouter(socketIo));
  app.use('/api/fm', createFmRouter());
  app.use('/api/verification', createFemaleVerificationRouter(socketIo));
  app.use('/api/staff-applications', createStaffApplicationsRouter(socketIo));
  app.use('/api', createLeaderboardsRouter());
  app.use('/api/moderation', createModerationRouter(socketIo));

  return app;
}
