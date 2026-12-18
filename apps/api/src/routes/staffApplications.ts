import express, { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import {
  deletePrivateStaffApplicationAudio,
  getChatAudioDuration,
  detectProfileBgmMimeType,
  isProfileBgmMimeType,
  normalizeProfileBgmMimeType,
  readPrivateStaffApplicationAudio,
  storePrivateStaffApplicationAudio,
} from '../storage/mediaStorage.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';
import { STAFF_APPLICATION_ROLES } from '../domain/types.js';
import { isStaffApplicationWithinRetention } from '../domain/staffApplicationRetention.js';

const MAX_APPLICATION_AUDIO_BYTES = 5 * 1024 * 1024 - 1;
const MAX_APPLICATION_DURATION_SECONDS = 120;
const roleSchema = z.enum(STAFF_APPLICATION_ROLES);
const reviewSchema = z.object({
  decision: z.enum(['green_zone', 'waiting_list', 'rejected']),
  note: z.string().trim().max(500).default(''),
});
const audioParser = express.raw({
  type: 'application/octet-stream',
  limit: MAX_APPLICATION_AUDIO_BYTES,
});

function isOwner(req: AuthenticatedRequest): boolean {
  return req.auth?.role === 'OWNER';
}

export function createStaffApplicationsRouter(io: Server): Router {
  const router = Router();

  router.get('/mine', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!req.auth || req.auth.isGuest) {
      res.status(403).json({ error: 'A registered account is required' });
      return;
    }
    const application = dataStore
      .listStaffApplicationSubmissions()
      .find((item) => item.userId === req.auth?.sub);
    res.json({
      application: application
        ? {
            id: application.id,
            role: application.role,
            status: application.status,
            submittedAt: application.submittedAt,
            reviewedAt: application.reviewedAt,
            reviewNote: application.reviewNote,
          }
        : null,
    });
  });

  router.post(
    '/',
    requireAuth,
    (req: AuthenticatedRequest, res, next) => {
      if (!req.auth || req.auth.isGuest) {
        res.status(403).json({ error: 'A registered account is required' });
        return;
      }
      if (req.auth.role === 'OWNER') {
        res.status(403).json({
          error: 'Owners review applications in the receiving center',
        });
        return;
      }
      next();
    },
    audioParser,
    async (req: AuthenticatedRequest, res) => {
      if (!req.auth || req.auth.isGuest) {
        res.status(403).json({ error: 'A registered account is required' });
        return;
      }
      const settings = dataStore.getSiteSettings();
      if (!settings.staffApplicationsEnabled) {
        res
          .status(403)
          .json({ error: 'Staff applications are currently closed' });
        return;
      }

      const role = roleSchema.safeParse(req.get('x-staff-role'));
      if (!role.success) {
        res.status(400).json({ error: 'Choose a valid staff role' });
        return;
      }
      const durationSeconds = Number(req.get('x-recording-duration'));
      if (
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0 ||
        durationSeconds > MAX_APPLICATION_DURATION_SECONDS
      ) {
        res
          .status(400)
          .json({ error: 'Recording must be no longer than 2 minutes' });
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'A voice recording is required' });
        return;
      }
      if (req.body.length > MAX_APPLICATION_AUDIO_BYTES) {
        res.status(413).json({ error: 'Recording must be below 5 MB' });
        return;
      }
      const requestedMimeType = normalizeProfileBgmMimeType(
        req.get('x-file-type') ?? '',
      );
      const detectedMimeType = detectProfileBgmMimeType(req.body);
      if (!detectedMimeType || requestedMimeType !== detectedMimeType) {
        res
          .status(400)
          .json({ error: 'Unsupported or invalid audio recording' });
        return;
      }
      const actualDuration = await getChatAudioDuration(
        req.body,
        detectedMimeType,
      );
      if (
        actualDuration === null ||
        actualDuration > MAX_APPLICATION_DURATION_SECONDS
      ) {
        res
          .status(400)
          .json({
            error: 'Recording must have a valid duration of 2 minutes or less',
          });
        return;
      }

      let storedAudio: { id: string; objectKey: string } | undefined;
      try {
        storedAudio = await storePrivateStaffApplicationAudio(
          req.body,
          detectedMimeType,
        );
        const submission = await dataStore.createStaffApplicationSubmission({
          userId: req.auth.sub,
          role: role.data,
          audioId: storedAudio.id,
          audioKey: storedAudio.objectKey,
          mimeType: detectedMimeType,
          sizeBytes: req.body.length,
          durationSeconds: actualDuration,
        });
        for (const owner of dataStore.listUsers()) {
          if (owner.role === 'OWNER') {
            io.to(`user:${owner.id}`).emit('staff-application:received', {
              submittedAt: submission.submittedAt,
            });
          }
        }
        res.status(201).json({
          application: {
            id: submission.id,
            role: submission.role,
            submittedAt: submission.submittedAt,
          },
        });
      } catch (error) {
        if (storedAudio) {
          await deletePrivateStaffApplicationAudio(
            storedAudio.id,
            storedAudio.objectKey,
            detectedMimeType,
          );
        }
        if (
          error instanceof Error &&
          (error.message.includes('already have an application') ||
            error.message.includes('no vacancies') ||
            error.message.includes('applications are currently closed'))
        ) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 11000
        ) {
          res.status(409).json({
            error: 'You already have an application awaiting review',
          });
          return;
        }
        throw error;
      }
    },
  );

  router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!isOwner(req)) {
      res.status(403).json({ error: 'Only the owner can review applications' });
      return;
    }
    const applications = dataStore
      .listStaffApplicationSubmissions()
      .map((application) => {
        const user = dataStore.getUserById(application.userId);
        return {
          id: application.id,
          userId: application.userId,
          username: application.username,
          role: application.role,
          mimeType: application.mimeType,
          sizeBytes: application.sizeBytes,
          durationSeconds: application.durationSeconds,
          status: application.status,
          submittedAt: application.submittedAt,
          reviewedAt: application.reviewedAt,
          reviewerUsername: application.reviewerUsername,
          reviewNote: application.reviewNote,
          applicant: user
            ? toPublicUser(user, req.auth?.sub, req.auth?.role)
            : null,
        };
      });
    res.json({ applications });
  });

  router.post(
    '/:applicationId/review',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (!isOwner(req) || !req.auth) {
        res
          .status(403)
          .json({ error: 'Only the owner can review applications' });
        return;
      }
      const applicationId = req.params.applicationId;
      if (typeof applicationId !== 'string') {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
      const parsed = reviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid review decision',
        });
        return;
      }
      const application = await dataStore.reviewStaffApplicationSubmission(
        applicationId,
        parsed.data.decision,
        req.auth.sub,
        req.auth.username,
        parsed.data.note,
      );
      if (!application) {
        res.status(404).json({
          error: 'Application not found or it is no longer reviewable',
        });
        return;
      }
      res.json({
        application: {
          id: application.id,
          status: application.status,
          reviewedAt: application.reviewedAt,
          reviewNote: application.reviewNote,
        },
      });
    },
  );

  router.get(
    '/:applicationId/audio',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (!isOwner(req)) {
        res
          .status(403)
          .json({ error: 'Only the owner can listen to applications' });
        return;
      }
      const applicationId = req.params.applicationId;
      if (typeof applicationId !== 'string') {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
      const application =
        dataStore.getStaffApplicationSubmission(applicationId);
      if (!application) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
      if (!isProfileBgmMimeType(application.mimeType)) {
        res
          .status(500)
          .json({ error: 'Stored application audio has an invalid format' });
        return;
      }
      const audio = await readPrivateStaffApplicationAudio(
        application.audioId,
        application.audioKey,
        application.mimeType,
      );
      res.setHeader('Cache-Control', 'private, no-store');
      res.type(application.mimeType);
      res.send(audio);
    },
  );

  router.delete(
    '/:applicationId',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      if (!isOwner(req)) {
        res
          .status(403)
          .json({ error: 'Only the owner can remove applications' });
        return;
      }
      const applicationId = req.params.applicationId;
      if (typeof applicationId !== 'string') {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
      const application =
        dataStore.getStaffApplicationSubmission(applicationId);
      if (!application) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
      if (isStaffApplicationWithinRetention(application.submittedAt)) {
        res
          .status(409)
          .json({ error: 'Recordings must be retained for at least 30 days' });
        return;
      }
      if (!isProfileBgmMimeType(application.mimeType)) {
        res
          .status(500)
          .json({ error: 'Stored application audio has an invalid format' });
        return;
      }
      await deletePrivateStaffApplicationAudio(
        application.audioId,
        application.audioKey,
        application.mimeType,
      );
      const deleted = await dataStore.deleteStaffApplicationSubmission(
        application.id,
      );
      if (!deleted) {
        res
          .status(409)
          .json({ error: 'Application changed before it could be removed' });
        return;
      }
      res.json({ ok: true });
    },
  );

  return router;
}
