import { createServer } from 'node:http';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import { createApp, isAllowedOrigin } from './app.js';
import { finalizeUserAccountDeletion } from './accountDeletion.js';
import { config } from './config.js';
import {
  getMillisecondsUntilPublicLoungeMidnight,
  getPublicLoungeDateKey,
  PUBLIC_LOUNGE_TIME_ZONE,
} from './realtime/loungeDay.js';
import { publicRoom } from './realtime/publicRoom.js';
import { attachSocketGateway } from './realtime/socketGateway.js';
import { dataStore } from './store/dataStore.js';
import { createSeedPublicMessages } from './store/seedData.js';

const httpServer = createServer();
const SOCKET_IO_PATH = '/socket.io/';
const io = new Server(httpServer, {
  path: SOCKET_IO_PATH,
  cors: {
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    credentials: true,
  },
  maxHttpBufferSize: 1_000_000,
  perMessageDeflate: {
    threshold: 1024,
  },
});

const app = createApp(io);
let deletionWorker: NodeJS.Timeout | undefined;
let conversationCleanupWorker: NodeJS.Timeout | undefined;
let conversationCleanupRunning = false;
let loungeResetWorker: NodeJS.Timeout | undefined;
let deletionSweepRunning = false;
httpServer.on('request', (request, response) => {
  const requestPath = request.url?.split('?', 1)[0];
  if (
    requestPath === SOCKET_IO_PATH ||
    requestPath === SOCKET_IO_PATH.slice(0, -1)
  ) {
    return;
  }
  app(request, response);
});

async function start(): Promise<void> {
  let mongoConnected = false;

  if (config.STORAGE_MODE !== 'memory') {
    try {
      await mongoose.connect(config.MONGODB_URI, {
        serverSelectionTimeoutMS: 5_000,
        maxPoolSize: 15,
        minPoolSize: 2,
        maxIdleTimeMS: 60_000,
        compressors: ['zlib'],
      });
      mongoConnected = true;
      console.info('Connected to MongoDB');
    } catch (error) {
      if (config.STORAGE_MODE === 'mongodb') {
        throw error;
      }
      console.warn(
        'MongoDB unavailable in auto mode; booting with in-memory store fallback:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (config.PRODUCTION_DATA_RESET_CONFIRMATION) {
    const applied = await dataStore.resetProductionDataOnce();
    console.info(
      applied
        ? 'One-time production data reset completed'
        : 'One-time production data reset was already completed',
    );
  }

  await dataStore.init(mongoConnected);
  if (
    dataStore.getStorageMode() === 'mongodb' &&
    config.NODE_ENV !== 'production'
  ) {
    const seedLoungeDate = getPublicLoungeDateKey();
    await dataStore.ensurePublicMessageSeeds(
      createSeedPublicMessages(dataStore.listUsers()).map((message) => ({
        ...message,
        id: `${message.id}_${seedLoungeDate}`,
      })),
    );
  }
  const initialLoungeDate = getPublicLoungeDateKey();
  let currentLoungeMessages =
    await dataStore.listPublicMessagesForLoungeDate(initialLoungeDate);
  let activeLoungeDate = getPublicLoungeDateKey();
  if (activeLoungeDate !== initialLoungeDate) {
    currentLoungeMessages =
      await dataStore.listPublicMessagesForLoungeDate(activeLoungeDate);
  }
  publicRoom.replaceMessages(currentLoungeMessages);
  if (currentLoungeMessages.length === 0 && config.NODE_ENV !== 'production') {
    publicRoom.seed(dataStore.listUsers());
  }
  if (dataStore.getStorageMode() !== 'mongodb') {
    console.warn(
      'Public lounge database archive is unavailable in memory storage mode',
    );
  }
  attachSocketGateway(io);
  const scheduleLoungeReset = () => {
    loungeResetWorker = setTimeout(() => {
      const currentDate = getPublicLoungeDateKey();
      if (currentDate !== activeLoungeDate) {
        activeLoungeDate = currentDate;
        publicRoom.resetMessages();
        io.to('public').emit('public:history', []);
        console.info(
          `Public lounge reset for ${currentDate} (${PUBLIC_LOUNGE_TIME_ZONE})`,
        );
      }
      scheduleLoungeReset();
    }, getMillisecondsUntilPublicLoungeMidnight());
  };
  scheduleLoungeReset();
  const sweepScheduledDeletions = async () => {
    if (deletionSweepRunning) return;
    deletionSweepRunning = true;
    try {
      for (const user of dataStore.listUsers()) {
        if (
          user.deletionScheduledAt &&
          Date.parse(user.deletionScheduledAt) <= Date.now()
        ) {
          try {
            await finalizeUserAccountDeletion(user.id, io);
          } catch (error) {
            console.error(
              `Failed to finalize account deletion for ${user.id}:`,
              error,
            );
          }
        }
      }
    } finally {
      deletionSweepRunning = false;
    }
  };
  await sweepScheduledDeletions();
  deletionWorker = setInterval(() => {
    void sweepScheduledDeletions();
  }, 60_000);
  const cleanupConversationHistory = async () => {
    if (conversationCleanupRunning) return;
    conversationCleanupRunning = true;
    try {
      const result = await dataStore.cleanupExpiredConversationMessages();
      if (result.privateDeleted || result.publicDeleted) console.info('Expired conversation history cleaned up', result);
    } catch (error) {
      console.error('Conversation history cleanup failed:', error);
    } finally {
      conversationCleanupRunning = false;
    }
  };
  await cleanupConversationHistory();
  conversationCleanupWorker = setInterval(() => void cleanupConversationHistory(), 60 * 60 * 1000);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(config.PORT, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  console.info(
    `YazhiChat API listening on port ${config.PORT} (storage: ${dataStore.getStorageMode()})`,
  );
}

async function shutdown(signal: string): Promise<void> {
  console.info(`Received ${signal}; shutting down`);
  if (deletionWorker) clearInterval(deletionWorker);
  if (conversationCleanupWorker) clearInterval(conversationCleanupWorker);
  if (loungeResetWorker) clearTimeout(loungeResetWorker);
  io.close();
  await dataStore.flushPendingWrites();
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.exitCode = 0;
}

process.once('SIGINT', () => {
  void shutdown('SIGINT').catch((error: unknown) => {
    console.error('Shutdown failed:', error);
    process.exitCode = 1;
  });
});
process.once('SIGTERM', () => {
  void shutdown('SIGTERM').catch((error: unknown) => {
    console.error('Shutdown failed:', error);
    process.exitCode = 1;
  });
});

void start().catch((error: unknown) => {
  console.error('API startup failed:', error);
  process.exitCode = 1;
});
