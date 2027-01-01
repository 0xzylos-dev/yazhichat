import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { Server } from 'socket.io';
import { isUserRestricted } from '../domain/permissions.js';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { config, isR2Configured } from '../config.js';
import {
  createPresignedR2Upload,
  deleteStoredPublicChatMedia,
  detectPublicChatMediaMimeType,
  getChatAudioDuration,
  isPublicChatMediaMimeType,
  MAX_PUBLIC_AUDIO_BYTES,
  MAX_CHAT_AUDIO_SECONDS,
  MAX_PUBLIC_CHAT_MEDIA_BYTES,
  MAX_PUBLIC_IMAGE_BYTES,
  MAX_COMMUNITY_FEED_IMAGE_BYTES,
  MAX_PUBLIC_VIDEO_BYTES,
  normalizePublicChatMediaMimeType,
  readLocalPublicChatMedia,
  storePublicChatMedia,
  verifyUploadCommitToken,
} from '../storage/mediaStorage.js';
import { publicRoom } from '../realtime/publicRoom.js';
import { processPublicMessageSend } from '../realtime/publicSend.js';
import { dataStore } from '../store/dataStore.js';
import { GIF_CATALOG, STICKER_CATALOG } from '../store/seedData.js';
import { extractYouTubeId, SlidingWindowLimiter } from '../domain/security.js';
import { canAccessStaffRoom } from '../domain/staffRoomAccess.js';
import type {
  MediaMetadataItem,
  YouTubePlaylistEntry,
  YouTubeSearchResult,
  YouTubeVideoRecord,
} from '../domain/types.js';
import { staffRoom } from '../realtime/staffRoom.js';

const mediaUploadLimiter = new SlidingWindowLimiter();

export function resetMediaUploadLimiterForTests(): void {
  if (config.NODE_ENV !== 'test') throw new Error('Test environment required');
  mediaUploadLimiter.clear();
}
const youtubeSearchLimiter = new SlidingWindowLimiter();
const staffRoomMessageLimiter = new SlidingWindowLimiter();
const staffRoomMessageSchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

function requireStaffRoomAccess(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!canAccessStaffRoom(req.auth)) {
    res.status(403).json({ error: 'Staff-room access is not available' });
    return;
  }
  next();
}

function rejectPublicLoungeDuringMaintenance(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (dataStore.getSiteSettings().maintenanceMode) {
    res.status(503).json({ error: 'The public lounge is under maintenance' });
    return;
  }
  next();
}

const youtubeSearchResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/) }),
      snippet: z.object({
        title: z.string(),
        channelTitle: z.string(),
        thumbnails: z
          .object({
            default: z.object({ url: z.url() }).optional(),
            medium: z.object({ url: z.url() }).optional(),
            high: z.object({ url: z.url() }).optional(),
          })
          .optional(),
      }),
    }),
  ),
});
const youtubeOembedResponseSchema = z.object({
  title: z.string().trim().min(1).max(500),
  author_name: z.string().trim().min(1).max(200),
  thumbnail_url: z.url(),
});

type YouTubePlaylistScope = 'main-lounge' | 'personal-favorites';

function getYouTubePlaylistScope(value: unknown): YouTubePlaylistScope | null {
  if (value === undefined || value === 'personal-favorites') {
    return 'personal-favorites';
  }
  return value === 'main-lounge' ? 'main-lounge' : null;
}

type YouTubeVideoLookup =
  | { ok: true; video: YouTubeVideoRecord }
  | { ok: false; status: number; error: string };

async function resolveYouTubeVideo(
  videoId: string,
): Promise<YouTubeVideoLookup> {
  const cachedVideo = await dataStore.getYouTubeVideo(videoId);
  if (cachedVideo) return { ok: true, video: cachedVideo };

  const oembedUrl = new URL('https://www.youtube.com/oembed');
  oembedUrl.searchParams.set(
    'url',
    `https://www.youtube.com/watch?v=${videoId}`,
  );
  oembedUrl.searchParams.set('format', 'json');
  try {
    const response = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: 422,
        error: 'This YouTube video is unavailable or cannot be added.',
      };
    }
    const payload: unknown = await response.json().catch(() => undefined);
    const metadata = youtubeOembedResponseSchema.safeParse(payload);
    if (!metadata.success) {
      return {
        ok: false,
        status: 502,
        error: 'YouTube returned unexpected video details.',
      };
    }
    const video = await dataStore.saveYouTubeVideo({
      videoId,
      title: metadata.data.title.slice(0, 200),
      channelTitle: metadata.data.author_name.slice(0, 100),
      thumbnailUrl: metadata.data.thumbnail_url,
    });
    return { ok: true, video };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return {
        ok: false,
        status: 504,
        error: 'YouTube details request timed out.',
      };
    }
    if (error instanceof TypeError) {
      return {
        ok: false,
        status: 502,
        error: 'Could not reach YouTube right now.',
      };
    }
    throw error;
  }
}

function parseChatMediaBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  express.raw({
    type: 'application/octet-stream',
    limit: MAX_PUBLIC_CHAT_MEDIA_BYTES,
  })(req, res, (error: unknown) => {
    if (
      error &&
      typeof error === 'object' &&
      'type' in error &&
      error.type === 'entity.too.large'
    ) {
      res.status(413).json({
        error: 'Media exceeds the upload transport limit',
      });
      return;
    }
    if (error) {
      next(error);
      return;
    }
    next();
  });
}

function mediaTitleFromRequest(req: Request): string {
  let title = req.get('x-file-name') ?? '';
  try {
    title = decodeURIComponent(title);
  } catch {
    title = '';
  }
  const fileName = title.split(/[\\/]/).pop();
  const safeFileName = Array.from(fileName ?? '')
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint >= 32 && codePoint !== 127;
    })
    .join('')
    .trim();
  return safeFileName.slice(0, 120) || 'Shared media';
}

function parseMediaId(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') return null;
  const parsed = z.uuid().safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function getYouTubePlaylistItems(
  userId: string,
  scope: YouTubePlaylistScope = 'personal-favorites',
) {
  const user = dataStore.getUserById(userId);
  if (!user) return [];
  const entries =
    scope === 'main-lounge'
      ? await dataStore.getMainLoungeYouTubePlaylist()
      : (user.youtubePlaylist ?? []);
  return Promise.all(
    entries.map(async (entry) => {
      const video = await dataStore.getYouTubeVideo(entry.videoId);
      return {
        videoId: entry.videoId,
        title: video?.title ?? entry.displayName,
        displayName: entry.displayName,
        channelTitle: video?.channelTitle ?? 'YouTube',
        thumbnailUrl:
          video?.thumbnailUrl ??
          `https://i.ytimg.com/vi/${entry.videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${entry.videoId}`,
        addedAt: entry.addedAt,
      };
    }),
  );
}

export function createChatRouter(io: Server): Router {
  const router = Router();

  router.get('/site-status', (_req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .json({ siteSettings: dataStore.getSiteSettings() });
  });

  router.get('/bootstrap', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const maintenanceMode = dataStore.getSiteSettings().maintenanceMode;
    const includeMessages = req.query.includeMessages !== '0';
    const includePresence = req.query.includePresence !== '0';
    res.json({
      messages:
        maintenanceMode || !includeMessages
          ? []
          : publicRoom.getMessages().map((msg) => {
              const live = dataStore.getUserById(msg.senderId);
              if (!live) return msg;
              return {
                ...msg,
                senderUsername: live.username,
                senderRole: live.role,
                senderAvatarUrl: live.avatarUrl || undefined,
                senderAvatarCrop: live.avatarCrop ?? msg.senderAvatarCrop,
                senderGender: live.gender ?? msg.senderGender,
              };
            }),
      onlineUsers:
        maintenanceMode || !includePresence ? [] : publicRoom.listOnlineUsers(),
      typingUsers:
        maintenanceMode || !includePresence ? [] : publicRoom.listTypingUsers(),
      siteSettings: dataStore.getSiteSettings(),
      stickers: STICKER_CATALOG,
      gifs: GIF_CATALOG,
      bufferCapacity: 500,
    });
  });

  router.get(
    '/staff-room',
    requireAuth,
    requireStaffRoomAccess,
    (_req, res) => {
      res.json({ messages: staffRoom.getMessages() });
    },
  );

  router.post(
    '/staff-room/messages',
    requireAuth,
    requireStaffRoomAccess,
    (req: AuthenticatedRequest, res) => {
      const parsed = staffRoomMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: 'Enter a message up to 1000 characters' });
        return;
      }
      const auth = req.auth!;
      if (!staffRoomMessageLimiter.consume(auth.sub, 20, 60_000)) {
        res.status(429).json({
          error: 'Staff-room message limit reached. Try again shortly.',
        });
        return;
      }
      const user = dataStore.getUserById(auth.sub);
      if (!user) {
        res.status(401).json({ error: 'Account no longer exists' });
        return;
      }
      const message = staffRoom.appendMessage({
        senderId: user.id,
        senderUsername: user.username,
        senderRole: user.role,
        text: parsed.data.text,
      });
      io.to('staffs').emit('staff-room:message', message);
      res.status(201).json({ message });
    },
  );

  router.post(
    '/public-messages',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const result = await processPublicMessageSend(
        io,
        {
          userId: auth.sub,
          username: auth.username,
          role: auth.role,
          isGuest: auth.isGuest,
        },
        req.body,
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json({ message: result.message });
    },
  );

  router.post(
    '/media',
    requireAuth,
    requirePermission('public_chat:send'),
    rejectPublicLoungeDuringMaintenance,
    parseChatMediaBody,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const isCommunityFeedUpload = req.query.purpose === 'community-feed';
      const user = auth.isGuest ? undefined : dataStore.getUserById(auth.sub);
      const guest = auth.isGuest
        ? dataStore.getGuestSummaryById(auth.sub)
        : undefined;
      if (
        (isCommunityFeedUpload && !user) ||
        (!user && !guest) ||
        (user && isUserRestricted(user))
      ) {
        res
          .status(403)
          .json({ error: 'Media sharing is unavailable for this account' });
        return;
      }
      if (!mediaUploadLimiter.consume(auth.sub, 10, 60_000)) {
        res
          .status(429)
          .json({ error: 'Upload limit reached — try again in a minute' });
        return;
      }
      if (config.NODE_ENV === 'production' && !isR2Configured) {
        res
          .status(503)
          .json({ error: 'Public media storage is not configured' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Choose a photo, audio, or video file' });
        return;
      }

      const declaredType = normalizePublicChatMediaMimeType(
        req.get('x-file-type') ?? '',
      );
      const mimeType = detectPublicChatMediaMimeType(req.body, declaredType);
      if (!mimeType) {
        res.status(415).json({
          error:
            'Choose a supported JPEG, PNG, GIF, WebP, or AVIF photo; MP3, M4A, OGG, WAV, FLAC, AAC, or WebM audio; or MP4, MOV, or WebM video',
        });
        return;
      }
      if (isCommunityFeedUpload && !mimeType.startsWith('image/')) {
        res.status(415).json({ error: 'Choose a supported image file' });
        return;
      }

      const maxImageBytes = isCommunityFeedUpload
        ? MAX_COMMUNITY_FEED_IMAGE_BYTES
        : MAX_PUBLIC_IMAGE_BYTES;
      const maxBytes = mimeType.startsWith('image/')
        ? maxImageBytes
        : mimeType.startsWith('audio/')
          ? MAX_PUBLIC_AUDIO_BYTES
          : MAX_PUBLIC_VIDEO_BYTES;
      if (req.body.length > maxBytes) {
        const maxMegabytes = maxBytes / 1024 / 1024;
        res.status(413).json({
          error: `${mimeType.startsWith('image/') ? 'Photos' : mimeType.startsWith('audio/') ? 'Audio' : 'Video'} must be ${maxMegabytes} MB or smaller`,
        });
        return;
      }
      if (mimeType.startsWith('audio/')) {
        const duration = await getChatAudioDuration(req.body, mimeType);
        if (duration === null || duration > MAX_CHAT_AUDIO_SECONDS) {
          res
            .status(400)
            .json({
              error: 'Audio must have a valid duration of 2 minutes or less',
            });
          return;
        }
      }

      const title = mediaTitleFromRequest(req);
      const stored = await storePublicChatMedia(req.body, mimeType);
      const item: MediaMetadataItem = {
        id: stored.id,
        ownerId: auth.sub,
        ownerUsername: user?.username ?? guest?.username ?? auth.username,
        objectKey: stored.objectKey,
        url: stored.url,
        mediaType: isCommunityFeedUpload ? 'community_feed' : 'public_chat',
        sizeBytes: req.body.length,
        mimeType,
        title,
        status: 'active',
        createdAt: new Date().toISOString(),
      };

      try {
        await dataStore.registerMediaMetadata(item);
      } catch (error) {
        await deleteStoredPublicChatMedia(
          stored.id,
          stored.objectKey,
          mimeType,
        );
        throw error;
      }

      res.status(201).json({
        attachment: {
          id: item.id,
          url: item.url,
          title: item.title,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
        },
      });
    },
  );

  router.post(
    '/media/presign',
    requireAuth,
    requirePermission('public_chat:send'),
    rejectPublicLoungeDuringMaintenance,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = z
        .object({
          mimeType: z.string().trim().min(1).max(120),
          sizeBytes: z.number().int().positive(),
          purpose: z.enum(['public-chat', 'community-feed']).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid media upload request' });
        return;
      }

      const isCommunityFeedUpload = parsed.data.purpose === 'community-feed';
      const user = auth.isGuest ? undefined : dataStore.getUserById(auth.sub);
      const guest = auth.isGuest
        ? dataStore.getGuestSummaryById(auth.sub)
        : undefined;
      if (
        (isCommunityFeedUpload && !user) ||
        (!user && !guest) ||
        (user && isUserRestricted(user))
      ) {
        res
          .status(403)
          .json({ error: 'Media sharing is unavailable for this account' });
        return;
      }

      const mimeType = normalizePublicChatMediaMimeType(parsed.data.mimeType);
      if (!isPublicChatMediaMimeType(mimeType)) {
        res.status(415).json({
          error:
            'Choose a supported JPEG, PNG, GIF, WebP, or AVIF photo; MP3, M4A, OGG, WAV, FLAC, AAC, or WebM audio; or MP4, MOV, or WebM video',
        });
        return;
      }

      if (isCommunityFeedUpload && !mimeType.startsWith('image/')) {
        res.status(415).json({ error: 'Choose a supported image file' });
        return;
      }

      const maxImageBytes = isCommunityFeedUpload
        ? MAX_COMMUNITY_FEED_IMAGE_BYTES
        : MAX_PUBLIC_IMAGE_BYTES;
      const maxBytes = mimeType.startsWith('image/')
        ? maxImageBytes
        : mimeType.startsWith('audio/')
          ? MAX_PUBLIC_AUDIO_BYTES
          : MAX_PUBLIC_VIDEO_BYTES;
      if (parsed.data.sizeBytes > maxBytes) {
        const maxMegabytes = maxBytes / 1024 / 1024;
        res.status(413).json({
          error: `${mimeType.startsWith('image/') ? 'Photos' : mimeType.startsWith('audio/') ? 'Audio' : 'Video'} must be ${maxMegabytes} MB or smaller`,
        });
        return;
      }

      // Audio must be inspected by the API before it can be committed.
      if (mimeType.startsWith('audio/')) {
        res.json({ mode: 'proxy' as const });
        return;
      }

      if (!isR2Configured) {
        if (config.NODE_ENV === 'production') {
          res
            .status(503)
            .json({ error: 'Public media storage is not configured' });
          return;
        }
        res.json({ mode: 'proxy' as const });
        return;
      }

      if (!mediaUploadLimiter.consume(auth.sub, 10, 60_000)) {
        res
          .status(429)
          .json({ error: 'Upload limit reached — try again in a minute' });
        return;
      }

      const presigned = await createPresignedR2Upload({
        ownerId: auth.sub,
        scope: isCommunityFeedUpload ? 'community_feed' : 'public_chat',
        mimeType,
        sizeBytes: parsed.data.sizeBytes,
      });
      if (!presigned) {
        res.json({ mode: 'proxy' as const });
        return;
      }

      res.json({
        mode: 'r2' as const,
        ...presigned,
      });
    },
  );

  router.post(
    '/media/commit',
    requireAuth,
    requirePermission('public_chat:send'),
    rejectPublicLoungeDuringMaintenance,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const user = auth.isGuest ? undefined : dataStore.getUserById(auth.sub);
      const guest = auth.isGuest
        ? dataStore.getGuestSummaryById(auth.sub)
        : undefined;
      if ((!user && !guest) || (user && isUserRestricted(user))) {
        res
          .status(403)
          .json({ error: 'Media sharing is unavailable for this account' });
        return;
      }
      const parsed = z
        .object({
          commitToken: z.string().min(10),
          title: z.string().trim().max(120).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid media commit payload' });
        return;
      }

      const payload = verifyUploadCommitToken(parsed.data.commitToken);
      if (
        !payload ||
        payload.ownerId !== auth.sub ||
        (payload.scope !== 'public_chat' && payload.scope !== 'community_feed')
      ) {
        res
          .status(400)
          .json({ error: 'Upload authorization expired or is invalid' });
        return;
      }
      if (payload.scope === 'community_feed' && !user) {
        res
          .status(403)
          .json({ error: 'Media sharing is unavailable for this account' });
        return;
      }

      const title = parsed.data.title?.trim() || undefined;
      const item: MediaMetadataItem = {
        id: payload.id,
        ownerId: auth.sub,
        ownerUsername: user?.username ?? guest?.username ?? auth.username,
        objectKey: payload.objectKey,
        url: payload.publicUrl,
        mediaType: payload.scope,
        sizeBytes: payload.sizeBytes,
        mimeType: payload.mimeType,
        title,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      await dataStore.registerMediaMetadata(item);

      res.status(201).json({
        attachment: {
          id: item.id,
          url: item.url,
          title: item.title,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
        },
      });
    },
  );

  router.get(
    '/youtube-playlist',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const scope = getYouTubePlaylistScope(req.query.scope);
      if (!scope) {
        res.status(400).json({ error: 'Invalid playlist scope' });
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const items = await getYouTubePlaylistItems(req.auth!.sub, scope);
      res.json({ items, limit: null, scope });
    },
  );

  router.post(
    '/youtube-playlist',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const scope = getYouTubePlaylistScope(req.query.scope);
      if (!scope) {
        res.status(400).json({ error: 'Invalid playlist scope' });
        return;
      }
      const parsed = z
        .object({
          url: z.string().trim().min(1).max(2048),
          displayName: z.string().trim().max(200).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a valid YouTube video URL' });
        return;
      }

      const videoId = extractYouTubeId(parsed.data.url);
      if (!videoId) {
        res.status(400).json({ error: 'Enter a valid YouTube video URL' });
        return;
      }

      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const currentItems =
        scope === 'main-lounge'
          ? await dataStore.getMainLoungeYouTubePlaylist()
          : (user.youtubePlaylist ?? []);
      if (currentItems.some((entry) => entry.videoId === videoId)) {
        res.json({
          items: await getYouTubePlaylistItems(req.auth!.sub, scope),
          added: false,
        });
        return;
      }

      const lookup = await resolveYouTubeVideo(videoId);
      if (!lookup.ok) {
        res.status(lookup.status).json({ error: lookup.error });
        return;
      }

      const entry: YouTubePlaylistEntry = {
        videoId,
        displayName: parsed.data.displayName || lookup.video.title,
        addedAt: new Date().toISOString(),
      };
      const result =
        scope === 'main-lounge'
          ? await dataStore.addMainLoungeYouTubePlaylistEntry(entry)
          : await dataStore.addYouTubePlaylistEntry(req.auth!.sub, entry);
      if (result === 'missing-user') {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      res.json({
        items: await getYouTubePlaylistItems(req.auth!.sub, scope),
        added: result === 'added',
      });
    },
  );

  router.patch(
    '/youtube-playlist/order',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const scope = getYouTubePlaylistScope(req.query.scope);
      if (!scope) {
        res.status(400).json({ error: 'Invalid playlist scope' });
        return;
      }
      if (
        scope === 'main-lounge' &&
        !['OWNER', 'ADMIN'].includes(req.auth!.role)
      ) {
        res.status(403).json({
          error: 'Only owners and admins can manage the Main Lounge playlist',
        });
        return;
      }
      const parsed = z
        .object({
          videoIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{11}$/)),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid playlist order' });
        return;
      }
      const updated =
        scope === 'main-lounge'
          ? await dataStore.reorderMainLoungeYouTubePlaylist(
              parsed.data.videoIds,
            )
          : await dataStore.reorderYouTubePlaylist(
              req.auth!.sub,
              parsed.data.videoIds,
            );
      if (!updated) {
        res
          .status(400)
          .json({ error: 'Playlist order does not match your list' });
        return;
      }
      res.json({ items: await getYouTubePlaylistItems(req.auth!.sub, scope) });
    },
  );

  router.patch(
    '/youtube-playlist/:videoId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const scope = getYouTubePlaylistScope(req.query.scope);
      if (!scope) {
        res.status(400).json({ error: 'Invalid playlist scope' });
        return;
      }
      if (
        scope === 'main-lounge' &&
        !['OWNER', 'ADMIN'].includes(req.auth!.role)
      ) {
        res.status(403).json({
          error: 'Only owners and admins can manage the Main Lounge playlist',
        });
        return;
      }
      const videoId = z
        .string()
        .regex(/^[A-Za-z0-9_-]{11}$/)
        .safeParse(req.params.videoId);
      if (!videoId.success) {
        res.status(400).json({ error: 'Invalid YouTube video ID' });
        return;
      }
      const parsed = z
        .object({
          url: z.string().trim().min(1).max(2048).optional(),
          displayName: z.string().trim().max(200).optional(),
        })
        .refine(
          (value) => value.url !== undefined || value.displayName !== undefined,
        )
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a YouTube URL or video name' });
        return;
      }
      const user = dataStore.getUserById(req.auth!.sub);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const entries =
        scope === 'main-lounge'
          ? await dataStore.getMainLoungeYouTubePlaylist()
          : (user.youtubePlaylist ?? []);
      const existing = entries.find((entry) => entry.videoId === videoId.data);
      if (!existing) {
        res.status(404).json({ error: 'Video not found in this playlist' });
        return;
      }
      const nextVideoId = parsed.data.url
        ? extractYouTubeId(parsed.data.url)
        : existing.videoId;
      if (!nextVideoId) {
        res.status(400).json({ error: 'Enter a valid YouTube video URL' });
        return;
      }
      const lookup =
        nextVideoId === existing.videoId
          ? null
          : await resolveYouTubeVideo(nextVideoId);
      if (lookup && !lookup.ok) {
        res.status(lookup.status).json({ error: lookup.error });
        return;
      }
      const updatedEntry: YouTubePlaylistEntry = {
        ...existing,
        videoId: nextVideoId,
        displayName:
          parsed.data.displayName?.trim() ||
          (lookup?.ok ? lookup.video.title : existing.displayName),
      };
      const result =
        scope === 'main-lounge'
          ? await dataStore.updateMainLoungeYouTubePlaylistEntry(
              videoId.data,
              updatedEntry,
            )
          : await dataStore.updateYouTubePlaylistEntry(
              req.auth!.sub,
              videoId.data,
              updatedEntry,
            );
      if (result === 'exists') {
        res
          .status(409)
          .json({ error: 'That video is already in this playlist' });
        return;
      }
      if (result === 'missing') {
        res.status(404).json({ error: 'Video not found in this playlist' });
        return;
      }
      res.json({ items: await getYouTubePlaylistItems(req.auth!.sub, scope) });
    },
  );

  router.delete(
    '/youtube-playlist/:videoId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const scope = getYouTubePlaylistScope(req.query.scope);
      if (!scope) {
        res.status(400).json({ error: 'Invalid playlist scope' });
        return;
      }
      if (
        scope === 'main-lounge' &&
        !['OWNER', 'ADMIN'].includes(req.auth!.role)
      ) {
        res.status(403).json({
          error: 'Only owners and admins can manage the Main Lounge playlist',
        });
        return;
      }
      const videoId = z
        .string()
        .regex(/^[A-Za-z0-9_-]{11}$/)
        .safeParse(req.params.videoId);
      if (!videoId.success) {
        res.status(400).json({ error: 'Invalid YouTube video ID' });
        return;
      }
      const removed =
        scope === 'main-lounge'
          ? await dataStore.removeMainLoungeYouTubePlaylistEntry(videoId.data)
          : await dataStore.removeYouTubePlaylistEntry(
              req.auth!.sub,
              videoId.data,
            );
      if (!removed) {
        res.status(404).json({ error: 'Video not found in this playlist' });
        return;
      }
      res.json({ items: await getYouTubePlaylistItems(req.auth!.sub, scope) });
    },
  );

  router.get(
    '/youtube-search',
    requireAuth,
    requirePermission('public_chat:send'),
    rejectPublicLoungeDuringMaintenance,
    async (req: AuthenticatedRequest, res) => {
      const parsedQuery = z
        .string()
        .trim()
        .min(2)
        .max(100)
        .safeParse(req.query.q);
      if (!parsedQuery.success) {
        res.status(400).json({ error: 'Search needs 2–100 characters' });
        return;
      }
      const cachedItems = await dataStore.getYouTubeSearchCache(
        parsedQuery.data,
      );
      if (cachedItems) {
        res.json({ items: cachedItems });
        return;
      }
      if (!config.YOUTUBE_KEY) {
        res.status(503).json({
          error:
            'YouTube search is not configured. Add YOUTUBE_KEY to the API environment.',
        });
        return;
      }
      if (!youtubeSearchLimiter.consume(req.auth!.sub, 10, 60_000)) {
        res.status(429).json({
          error: 'YouTube search limit reached — try again in a minute',
        });
        return;
      }
      if (!youtubeSearchLimiter.consume('global', 80, 24 * 60 * 60 * 1000)) {
        res
          .status(429)
          .json({ error: 'YouTube search is temporarily out of daily quota' });
        return;
      }

      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('maxResults', '8');
      searchUrl.searchParams.set('q', parsedQuery.data);
      searchUrl.searchParams.set('key', config.YOUTUBE_KEY);

      try {
        const response = await fetch(searchUrl, {
          signal: AbortSignal.timeout(6_000),
        });
        if (!response.ok) {
          res.status(response.status === 403 ? 503 : 502).json({
            error:
              response.status === 403
                ? 'YouTube search is unavailable. Check the API key and quota.'
                : 'YouTube search could not be completed.',
          });
          return;
        }

        const payload: unknown = await response.json().catch(() => undefined);
        const parsedResponse = youtubeSearchResponseSchema.safeParse(payload);
        if (!parsedResponse.success) {
          res
            .status(502)
            .json({ error: 'YouTube returned an unexpected search response.' });
          return;
        }

        const items: YouTubeSearchResult[] = parsedResponse.data.items.map(
          (item) => {
            const thumbnail =
              item.snippet.thumbnails?.medium ??
              item.snippet.thumbnails?.high ??
              item.snippet.thumbnails?.default;
            return {
              videoId: item.id.videoId,
              title: item.snippet.title.slice(0, 200),
              channelTitle: item.snippet.channelTitle.slice(0, 100),
              thumbnailUrl: thumbnail?.url.startsWith('https://')
                ? thumbnail.url
                : `https://i.ytimg.com/vi/${item.id.videoId}/hqdefault.jpg`,
            };
          },
        );
        await Promise.all(
          items.map((item) =>
            dataStore.saveYouTubeVideo({
              videoId: item.videoId,
              title: item.title,
              channelTitle: item.channelTitle,
              thumbnailUrl:
                item.thumbnailUrl ??
                `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
            }),
          ),
        );
        await dataStore.saveYouTubeSearchCache(parsedQuery.data, items);
        res.json({ items });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          res
            .status(504)
            .json({ error: 'YouTube search timed out. Please try again.' });
          return;
        }
        if (error instanceof TypeError) {
          res
            .status(502)
            .json({ error: 'Could not reach YouTube search right now.' });
          return;
        }
        throw error;
      }
    },
  );

  router.get('/media/:mediaId', async (req, res, next) => {
    const mediaId = parseMediaId(req.params.mediaId);
    if (!mediaId) {
      res.status(404).json({ error: 'Media not found' });
      return;
    }

    const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId);
    if (
      !media ||
      !['public_chat', 'community_feed'].includes(media.mediaType) ||
      !media.mimeType ||
      !isPublicChatMediaMimeType(media.mimeType)
    ) {
      res.status(404).json({ error: 'Media not found' });
      return;
    }

    if (isR2Configured) {
      res.redirect(302, media.url);
      return;
    }

    try {
      const mediaFile = await readLocalPublicChatMedia(mediaId, media.mimeType);
      res
        .set('Cache-Control', 'public, max-age=31536000, immutable')
        .set('Accept-Ranges', 'bytes')
        .set('X-Content-Type-Options', 'nosniff')
        .type(media.mimeType);

      const ranges = req.range(mediaFile.length);
      if (ranges === -1) {
        res
          .status(416)
          .set('Content-Range', `bytes */${mediaFile.length}`)
          .end();
        return;
      }

      if (Array.isArray(ranges) && ranges.length === 1) {
        const range = ranges[0]!;
        const partialFile = mediaFile.subarray(range.start, range.end + 1);
        res
          .status(206)
          .set(
            'Content-Range',
            `bytes ${range.start}-${range.end}/${mediaFile.length}`,
          )
          .set('Content-Length', String(partialFile.length))
          .send(partialFile);
        return;
      }

      res.set('Content-Length', String(mediaFile.length)).send(mediaFile);
    } catch (error) {
      next(error);
    }
  });

  router.delete(
    '/media/:mediaId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const mediaId = parseMediaId(req.params.mediaId);
      if (!mediaId) {
        res.status(404).json({ error: 'Media not found' });
        return;
      }

      const media = await dataStore.getMediaMetadataByIdOnDemand(mediaId);
      if (
        !media ||
        media.ownerId !== req.auth!.sub ||
        !['public_chat', 'community_feed'].includes(media.mediaType)
      ) {
        res.status(404).json({ error: 'Media not found' });
        return;
      }
      if (
        publicRoom
          .getMessages()
          .some((message) =>
            message.attachments.some(
              (attachment) => attachment.url === media.url,
            ),
          )
      ) {
        res.status(409).json({
          error: 'Media cannot be removed after it has been shared',
        });
        return;
      }
      if (!media.mimeType || !isPublicChatMediaMimeType(media.mimeType)) {
        res.status(409).json({ error: 'Media metadata is invalid' });
        return;
      }

      await deleteStoredPublicChatMedia(
        media.id,
        media.objectKey,
        media.mimeType,
      );
      const removed = await dataStore.removeMediaMetadata(
        media.id,
        req.auth!.sub,
      );
      if (!removed) {
        res.status(404).json({ error: 'Media not found' });
        return;
      }
      res.json({ status: 'removed' });
    },
  );

  router.get('/stickers', (_req, res) => {
    res.json({ stickers: STICKER_CATALOG });
  });

  router.get('/gifs', (_req, res) => {
    res.json({ gifs: GIF_CATALOG });
  });

  return router;
}
