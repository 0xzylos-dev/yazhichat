import { Router } from 'express';
import { z } from 'zod';
import { hasPermission } from '../domain/permissions.js';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { dataStore } from '../store/dataStore.js';

const stationSchema = z
  .object({
    streamUrl: z.string().trim().max(2048),
    title: z.string().trim().max(100),
    artist: z.string().trim().max(100),
  })
  .strict()
  .refine(
    ({ streamUrl }) => {
      if (!streamUrl) return true;
      try {
        const url = new URL(streamUrl);
        return (
          url.protocol === 'https:' &&
          url.hostname.length > 0 &&
          !url.username &&
          !url.password
        );
      } catch {
        return false;
      }
    },
    { message: 'Use a direct HTTPS audio stream URL.' },
  );

export function createFmRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    res.json({
      station: dataStore.getFmRadioStation(),
      canControl: hasPermission(
        auth.role,
        'fm:control',
        dataStore.getPermissionMatrix(),
      ),
    });
  });

  router.put(
    '/',
    requireAuth,
    requirePermission('fm:control'),
    async (req: AuthenticatedRequest, res) => {
      const parsed = stationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Enter a valid HTTPS audio stream URL and station details.',
        });
        return;
      }

      const station = await dataStore.setFmRadioStation(parsed.data);
      res.json({ station, canControl: true });
    },
  );

  return router;
}
