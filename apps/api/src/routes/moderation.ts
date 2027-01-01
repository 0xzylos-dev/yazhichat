import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import { S3ServiceException } from '@aws-sdk/client-s3';
import {
  canActOnTarget,
  hasPermission,
  isUserKicked,
  isUserMuted,
  isUserRestricted,
} from '../domain/permissions.js';
import {
  CHAT_DISPLAY_COLOR_SCHEMA,
  CHAT_TEXT_APPEARANCE_SCHEMA,
  CHAT_TEXT_FONT_SCHEMA,
} from '../domain/chatDisplay.js';
import {
  AUTHORITY_LEVEL,
  MODERATION_WARNING_CATEGORIES,
  getPublicChatDisplayPreferences,
} from '../domain/types.js';
import { buildMediaPoolBreakdown } from '../domain/mediaPoolBreakdown.js';
import {
  isManagedStaffRole,
  isRoleEligibleForGender,
} from '../domain/roleEligibility.js';
import { hashPasswordAsync } from '../domain/security.js';
import type {
  ModerationWarningCategory,
  ReportActionItem,
  ReportItem,
  ReportProfile,
  PermissionKey,
  Role,
} from '../domain/types.js';
import {
  requireAuth,
  requirePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { broadcastPresenceChange, publicRoom } from '../realtime/publicRoom.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';
import { isR2Configured } from '../config.js';
import {
  listR2BucketObjects,
  type R2StoredObject,
} from '../storage/mediaStorage.js';

const createReportSchema = z.object({
  targetUserId: z.string().min(1),
  messageId: z.string().optional(),
  category: z.enum([
    'spam',
    'harassment',
    'unsafe_link',
    'impersonation',
    'other',
  ]),
  reason: z.string().trim().max(400).optional(),
});

const dismissReasonSchema = z.enum([
  'duplicate',
  'no_violation',
  'insufficient_context',
  'already_addressed',
  'other',
]);

const dismissReasonLabels: Record<
  z.infer<typeof dismissReasonSchema>,
  string
> = {
  duplicate: 'Duplicate report',
  no_violation: 'No policy violation found',
  insufficient_context: 'Not enough information to verify',
  already_addressed: 'Issue already addressed',
  other: 'Other',
};

const identityUpdateSchema = z
  .object({
    username: z
      .string()
      .min(3)
      .max(20)
      .regex(
        /^[a-zA-Z0-9_](?:[a-zA-Z0-9_ ]*[a-zA-Z0-9_])?$/,
        'Username may contain letters, numbers, underscores, and spaces, but cannot start or end with a space',
      ),
    chatDisplay: z
      .object({
        usernameColor: CHAT_DISPLAY_COLOR_SCHEMA.optional(),
        usernameFont: CHAT_TEXT_FONT_SCHEMA.optional(),
        usernameAppearance: CHAT_TEXT_APPEARANCE_SCHEMA.optional(),
        usernameGradientScale: z.number().int().min(50).max(150).optional(),
        usernameGradientColorSpacing: z
          .number()
          .int()
          .min(100)
          .max(250)
          .optional(),
        messageColor: CHAT_DISPLAY_COLOR_SCHEMA.optional(),
        messageFont: CHAT_TEXT_FONT_SCHEMA.optional(),
        messageAppearance: CHAT_TEXT_APPEARANCE_SCHEMA.optional(),
        messageGradientScale: z.number().int().min(50).max(150).optional(),
        messageGradientColorSpacing: z
          .number()
          .int()
          .min(100)
          .max(250)
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const resolveReportSchema = z
  .object({
    status: z.enum(['resolved', 'dismissed']),
    resolutionNote: z.string().trim().max(300).optional(),
    dismissReason: dismissReasonSchema.optional(),
    customNote: z.string().trim().max(300).optional(),
  })
  .superRefine((value, context) => {
    if (value.status === 'dismissed' && !value.dismissReason) {
      context.addIssue({
        code: 'custom',
        path: ['dismissReason'],
        message: 'A dismissal reason is required',
      });
    }
  });

const reportActionOptions = {
  reportId: z.string().optional(),
  resolveReport: z.boolean().default(false),
};

const muteSchema = z.object({
  minutes: z.number().int().min(1).max(10_080).default(30),
  reason: z.string().trim().min(3).max(200),
  ...reportActionOptions,
});

const restrictSchema = z.object({
  hours: z.number().int().min(1).max(720).default(24),
  reason: z.string().trim().min(3).max(200),
  ...reportActionOptions,
});

const banSchema = z.object({
  reason: z.string().trim().min(3).max(240),
  ...reportActionOptions,
});

const kickSchema = z.object({
  reason: z.string().trim().min(3).max(200),
  durationMinutes: z.number().int().min(1).max(525_600).default(2),
  ...reportActionOptions,
});

const userWarningSchema = z.object({
  category: z.enum(MODERATION_WARNING_CATEGORIES),
  note: z.string().trim().max(150).optional().default(''),
});

const warningCategoryLabels: Record<ModerationWarningCategory, string> = {
  inappropriate_username: 'Inappropriate username',
  inappropriate_avatar: 'Inappropriate avatar or profile image',
  inappropriate_profile_content: 'Inappropriate bio or tagline',
  harassment_bullying: 'Harassment or bullying',
  hateful_discriminatory_content: 'Hateful or discriminatory content',
  sexual_explicit_content: 'Sexual or explicit content',
  threatening_violent_content: 'Threatening or violent content',
  spam_flooding: 'Spam or message flooding',
  scam_phishing_unsafe_links: 'Scam, phishing, or unsafe links',
  impersonation_deceptive_identity: 'Impersonation or deceptive identity',
  personal_information_exposure: 'Sharing private or personal information',
  ban_evasion: 'Evading a moderation action',
  inappropriate_lounge_media: 'Inappropriate lounge text or media',
  disruptive_behavior: 'Disruptive or abusive behavior',
  other: 'Other community guideline violation',
};

const roleSchema = z.object({
  role: z
    .enum([
      'ADMIN',
      'MODERATOR',
      'PATROL',
      'RJ',
      'DJ',
      'PREMIUM',
      'YAZHI_SHARKS',
      'YAZHI_QUEENS',
      'VIP',
      'RANKED',
      'REGISTERED',
    ])
    .or(z.literal('REVERT')),
  reason: z.string().trim().min(3).max(200).default('Staff authority update'),
});

const rewardConfigSchema = z.object({
  tiers: z
    .array(
      z.object({
        tier: z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND']),
        minPoints: z.number().int().min(0).max(1_000_000),
        gifsPerDay: z.number().int().min(1).max(200), // Bounded: never unlimited
        stickerSlots: z.number().int().min(1).max(200),
        dailyGoldCap: z.number().int().min(10).max(1000),
        cosmeticPerks: z.array(z.string().max(120)).max(6),
      }),
    )
    .length(5),
  goldPerCheckin: z.number().int().min(1).max(100),
  goldPerLikeReceived: z.number().int().min(1).max(20),
  goldPerValidMessage: z.number().int().min(0).max(10),
  dailyMessageGoldCap: z.number().int().min(5).max(200),
  maxBgmBytes: z
    .number()
    .int()
    .min(512_000)
    .max(5 * 1024 * 1024),
  maxAvatarBytes: z
    .number()
    .int()
    .min(64_000)
    .max(2 * 1024 * 1024),
  bgmPoolLimitBytes: z
    .number()
    .int()
    .min(100 * 1024 * 1024)
    .max(20 * 1024 * 1024 * 1024),
});

const siteSettingsSchema = z.object({
  roomName: z.string().trim().min(2).max(60),
  roomTopic: z.string().trim().min(2).max(200),
  guestChatEnabled: z.boolean(),
  slowModeSeconds: z.number().int().min(0).max(120),
  maxMessageLength: z.number().int().min(100).max(2000),
  allowExternalMediaUrls: z.boolean(),
  allowYouTubeEmbeds: z.boolean(),
  maintenanceMode: z.boolean(),
  staffApplicationsEnabled: z.boolean().optional(),
  staffApplicationVacancies: z
    .object({
      ADMIN: z.number().int().min(0).max(100),
      MODERATOR: z.number().int().min(0).max(100),
      PATROL: z.number().int().min(0).max(100),
      RJ: z.number().int().min(0).max(100),
      DJ: z.number().int().min(0).max(100),
    })
    .optional(),
});

const staffRoomSecretSchema = z.object({
  secretPassword: z.string().min(8).max(128),
});

const permissionMatrixUpdateSchema = z.object({
  entries: z.array(
    z.object({
      key: z.string(),
      allowedRoles: z.array(
        z.enum([
          'OWNER',
          'ADMIN',
          'MODERATOR',
          'PATROL',
          'RJ',
          'DJ',
          'PREMIUM',
          'YAZHI_SHARKS',
          'YAZHI_QUEENS',
          'VIP',
          'RANKED',
          'REGISTERED',
          'GUEST',
        ]),
      ),
    }),
  ),
});

function canReviewReport(actorRole: Role, report: ReportItem): boolean {
  const targetRole =
    dataStore.getUserById(report.targetUserId)?.role ?? report.targetRole;
  return targetRole !== 'OWNER' && canActOnTarget(actorRole, targetRole);
}

function getReportProfile(
  userId: string,
  username: string,
  fallbackRole: Role,
  fallback?: ReportProfile,
): ReportProfile {
  const user = dataStore.getUserById(userId);
  if (user) {
    const publicUser = toPublicUser(user);
    return {
      userId: user.id,
      username: user.username,
      role: user.role,
      avatarUrl: user.avatarUrl,
      avatarCrop: publicUser.avatarCrop,
      gender: publicUser.gender,
      isProfileAvailable: true,
    };
  }
  const onlineUser = publicRoom
    .listOnlineUsers()
    .find((presence) => presence.userId === userId);
  return {
    userId,
    username: onlineUser?.username ?? username,
    role: onlineUser?.role ?? fallback?.role ?? fallbackRole,
    ...((onlineUser?.avatarUrl ?? fallback?.avatarUrl)
      ? { avatarUrl: onlineUser?.avatarUrl ?? fallback?.avatarUrl }
      : {}),
    ...((onlineUser?.avatarCrop ?? fallback?.avatarCrop)
      ? { avatarCrop: onlineUser?.avatarCrop ?? fallback?.avatarCrop }
      : {}),
    ...((onlineUser?.gender ?? fallback?.gender)
      ? { gender: onlineUser?.gender ?? fallback?.gender }
      : {}),
    isProfileAvailable: false,
  };
}

function enrichReportProfiles(report: ReportItem): ReportItem {
  const targetRole =
    dataStore.getUserById(report.targetUserId)?.role ?? report.targetRole;
  const reportedMessage = report.messageId
    ? publicRoom.getMessageById(report.messageId)
    : undefined;
  const storedExcerpt = report.messageExcerpt
    ?.replace(/\s*\[(?:sticker|gif|image|audio|video|youtube|link)\]/gi, '')
    .trim();
  const messageExcerpt = reportedMessage
    ? reportedMessage.text.slice(0, 240) || undefined
    : storedExcerpt || undefined;
  const attachments = report.attachments?.length
    ? report.attachments
    : (reportedMessage?.attachments ?? []);
  const reporterProfile = getReportProfile(
    report.reporterId,
    report.reporterUsername,
    report.reporterProfile?.role ?? 'GUEST',
    report.reporterProfile,
  );
  const targetProfile = getReportProfile(
    report.targetUserId,
    report.targetUsername,
    targetRole,
    report.targetProfile,
  );
  return {
    ...report,
    targetRole: targetProfile.role,
    messageExcerpt,
    attachments,
    reporterProfile,
    targetProfile,
    actionHistory: report.actionHistory?.map((action) => ({
      ...action,
      actorProfile: getReportProfile(
        action.actorId,
        action.actorUsername,
        action.actorRole,
        action.actorProfile,
      ),
      targetProfile,
    })),
  };
}

async function getReviewableReports(
  actorRole: Role,
  cursor?: string,
  allStatuses = false,
): Promise<{ reports: ReportItem[]; nextCursor?: string }> {
  const page = await dataStore.listReportsPage({
    status: allStatuses ? undefined : 'open',
    cursor,
    limit: 50,
  });
  return {
    reports: page.reports
      .filter((report) => canReviewReport(actorRole, report))
      .map(enrichReportProfiles),
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
  };
}

function canPerformModerationAction(
  role: Role,
  action: 'warn' | 'mute' | 'restrict' | 'kick' | 'ban',
): boolean {
  const allowedRoles: Record<typeof action, ReadonlySet<Role>> = {
    warn: new Set(['OWNER', 'ADMIN', 'MODERATOR']),
    mute: new Set(['OWNER', 'ADMIN', 'MODERATOR', 'PATROL']),
    restrict: new Set(['OWNER', 'ADMIN', 'MODERATOR']),
    kick: new Set(['OWNER', 'ADMIN', 'MODERATOR']),
    ban: new Set(['OWNER', 'ADMIN']),
  };
  return allowedRoles[action].has(role);
}

function hasHigherStaffOnline(): boolean {
  return publicRoom
    .listOnlineUsers()
    .some(
      (user) =>
        !user.isGuest &&
        user.status !== 'banned' &&
        ['OWNER', 'ADMIN', 'MODERATOR'].includes(user.role),
    );
}

function emitReportsUpdated(io: Server): void {
  const matrix = dataStore.getPermissionMatrix();
  for (const user of dataStore.listUsers()) {
    if (hasPermission(user.role, 'moderation:reports', matrix)) {
      io.to(`user:${user.id}`).emit('moderation:reports_updated');
    }
  }
}

function emitHigherStaffAction(
  io: Server,
  action: {
    actorId: string;
    actorUsername: string;
    actorRole: Role;
    targetUserId: string;
    targetUsername: string;
    action:
      | ReportActionItem['action']
      | 'warned'
      | 'unmuted'
      | 'unrestricted'
      | 'unkicked'
      | 'unbanned';
    details: string;
    reason?: string;
    reportId?: string;
    createdAt: string;
  },
): void {
  const actorProfile = getReportProfile(
    action.actorId,
    action.actorUsername,
    action.actorRole,
  );
  const targetUser = dataStore.getUserById(action.targetUserId);
  const targetProfile = getReportProfile(
    action.targetUserId,
    action.targetUsername,
    targetUser?.role ?? 'GUEST',
  );
  const actionWithProfiles = { ...action, actorProfile, targetProfile };
  for (const user of dataStore.listUsers()) {
    if (AUTHORITY_LEVEL[user.role] > AUTHORITY_LEVEL[action.actorRole]) {
      io.to(`user:${user.id}`).emit(
        'moderation:higher_staff_action',
        actionWithProfiles,
      );
    }
  }
}

async function findLinkedReport(
  reportId: string | undefined,
  targetUserId: string,
  actorRole: Role,
): Promise<
  | { ok: true; report?: ReportItem }
  | { ok: false; status: number; error: string }
> {
  if (!reportId) return { ok: true };
  const report = await dataStore.getReportById(reportId);
  if (!report) return { ok: false, status: 404, error: 'Report not found' };
  if (report.targetUserId !== targetUserId) {
    return {
      ok: false,
      status: 400,
      error: 'Report does not belong to this target user',
    };
  }
  if (report.status !== 'open') {
    return { ok: false, status: 409, error: 'Report is already closed' };
  }
  if (!canReviewReport(actorRole, report)) {
    return {
      ok: false,
      status: 403,
      error: 'You do not have authority to review this report',
    };
  }
  return { ok: true, report };
}

async function resolveLinkedReportAfterAction(
  report: ReportItem | undefined,
  actor: { sub: string; username: string; role: Role },
  details: string,
): Promise<void> {
  if (!report) {
    throw new Error('A report is required to resolve a moderation action');
  }
  const resolutionNote = `Resolved after moderation action: ${details}`;
  const updated = await dataStore.resolveReport(
    report.id,
    'resolved',
    actor.username,
    resolutionNote,
  );
  if (!updated) throw new Error(`Could not resolve report ${report.id}`);
  await dataStore.recordAudit({
    actorId: actor.sub,
    actorUsername: actor.username,
    actorRole: actor.role,
    targetId: report.targetUserId,
    targetUsername: report.targetUsername,
    action: 'REPORT_RESOLVED',
    details: `Resolved report ${report.id} after moderation action`,
    reason: resolutionNote,
  });
}

function formatKickDuration(minutes: number): string {
  if (minutes % 1_440 === 0) {
    const days = minutes / 1_440;
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

function includeReportResolution(details: string, resolveReport: boolean) {
  return resolveReport ? `${details}; report resolved` : details;
}

async function addReportActionAndNotifyReporter(
  io: Server,
  report: ReportItem | undefined,
  actor: { sub: string; username: string; role: Role },
  action: ReportActionItem['action'],
  details: string,
  reason?: string,
): Promise<void> {
  if (!report) return;
  const updated = await dataStore.addReportAction(report.id, {
    action,
    actorId: actor.sub,
    actorUsername: actor.username,
    actorRole: actor.role,
    actorProfile: getReportProfile(actor.sub, actor.username, actor.role),
    targetProfile: getReportProfile(
      report.targetUserId,
      report.targetUsername,
      report.targetRole,
      report.targetProfile,
    ),
    details,
    reason,
  });
  if (!updated) return;
  const enrichedReport = enrichReportProfiles(updated);
  const actionRecord = enrichedReport.actionHistory?.at(-1);
  if (!actionRecord) return;
  io.to(`user:${updated.reporterId}`).emit('moderation:report_outcome', {
    reportId: updated.id,
    targetUserId: updated.targetUserId,
    targetUsername: updated.targetUsername,
    targetProfile: enrichedReport.targetProfile,
    ...actionRecord,
  });
}

export function createModerationRouter(io: Server): Router {
  const router = Router();

  router.get(
    '/config/staff-room-secret',
    requireAuth,
    requirePermission('site:settings'),
    (req: AuthenticatedRequest, res) => {
      if (req.auth!.role !== 'OWNER') {
        res
          .status(403)
          .json({ error: 'Only the owner can manage this secret' });
        return;
      }
      res.json({
        configured: Boolean(dataStore.getStaffRoomSecretConfig()),
      });
    },
  );

  router.put(
    '/config/staff-room-secret',
    requireAuth,
    requirePermission('site:settings'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.role !== 'OWNER') {
        res
          .status(403)
          .json({ error: 'Only the owner can manage this secret' });
        return;
      }
      const parsed = staffRoomSecretSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Staff-room secret must be between 8 and 128 characters',
        });
        return;
      }

      await dataStore.setStaffRoomSecretHash(
        await hashPasswordAsync(parsed.data.secretPassword),
      );
      if (dataStore.getSiteSettings().maintenanceMode) {
        io.to('staffs').emit('staff-room:access-revoked');
        io.in('staffs').socketsLeave('staffs');
      }
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        action: 'STAFF_ROOM_SECRET_UPDATED',
        details: 'Updated the staff-room access secret',
      });
      res.json({ configured: true });
    },
  );

  router.get(
    '/underage-blocks',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      if (req.auth!.role !== 'OWNER') {
        res
          .status(403)
          .json({ error: 'Only the owner can view underage blocks' });
        return;
      }
      res.json({
        blocks: dataStore.listActiveUnderageDeviceBlocks().map((block) => ({
          id: block.id,
          source: block.source,
          createdAt: block.createdAt,
        })),
      });
    },
  );

  router.post(
    '/underage-blocks/:id/restore',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.role !== 'OWNER') {
        res
          .status(403)
          .json({ error: 'Only the owner can restore an underage block' });
        return;
      }

      const restored = await dataStore.restoreUnderageDeviceBlock(
        String(req.params.id),
        auth.sub,
      );
      if (!restored) {
        res.status(404).json({ error: 'Active underage block not found' });
        return;
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: restored.id,
        targetUsername: 'underage-device',
        action: 'UNDERAGE_DEVICE_BLOCK_RESTORED',
        details: `Restored ${restored.source} underage device block`,
      });
      res.json({ status: 'restored' });
    },
  );

  const restoreAction = async (
    req: AuthenticatedRequest,
    res: import('express').Response,
    action: 'mute' | 'restrict' | 'kick' | 'ban',
  ) => {
    const auth = req.auth!;
    if (!canPerformModerationAction(auth.role, action)) {
      res
        .status(403)
        .json({ error: `Your staff role cannot restore ${action}` });
      return;
    }
    if (auth.role === 'PATROL') {
      res.status(403).json({ error: 'Patrol staff cannot restore actions' });
      return;
    }
    const target = dataStore.getUserById(String(req.params.id));
    if (!target) {
      res.status(404).json({ error: 'Target user not found' });
      return;
    }
    if (!canActOnTarget(auth.role, target.role)) {
      res.status(403).json({
        error:
          'Authority violation: cannot modify an equal or higher-authority account',
      });
      return;
    }
    if (target.status === 'banned' && action !== 'ban') {
      res
        .status(409)
        .json({ error: 'Unban this account before restoring other actions' });
      return;
    }
    const actionIsActive =
      action === 'mute'
        ? isUserMuted(target)
        : action === 'restrict'
          ? isUserRestricted(target)
          : action === 'kick'
            ? isUserKicked(target)
            : target.status === 'banned';
    if (!actionIsActive) {
      res.status(409).json({ error: `No active ${action} action to restore` });
      return;
    }

    const updated = await dataStore.updateUser(target.id, (user) => {
      if (action === 'mute') delete user.mutedUntil;
      if (action === 'restrict') delete user.restrictedUntil;
      if (action === 'kick') delete user.kickedUntil;
      if (action === 'ban') {
        user.status = isUserRestricted(user)
          ? 'restricted'
          : isUserMuted(user)
            ? 'muted'
            : 'active';
      } else if (action === 'mute' && user.status === 'muted') {
        user.status = isUserRestricted(user) ? 'restricted' : 'active';
      } else if (action === 'restrict' && user.status === 'restricted') {
        user.status = isUserMuted(user) ? 'muted' : 'active';
      }
      if (!user.mutedUntil && !user.restrictedUntil && !user.kickedUntil) {
        delete user.restrictionReason;
      }
    });

    if (updated) {
      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);
      io.to(`user:${updated.id}`).emit('account:status', {
        status: updated.status,
        mutedUntil: updated.mutedUntil,
        restrictedUntil: updated.restrictedUntil,
        kickedUntil: updated.kickedUntil,
        reason: updated.restrictionReason,
      });
    }
    const actionLabel = {
      mute: 'UNMUTED',
      restrict: 'UNRESTRICTED',
      kick: 'KICK_RESTORED',
      ban: 'UNBANNED',
    }[action];
    await dataStore.recordAudit({
      actorId: auth.sub,
      actorUsername: auth.username,
      actorRole: auth.role,
      targetId: target.id,
      targetUsername: target.username,
      action: `USER_${actionLabel}`,
      details: `Restored ${action} access for ${target.username}`,
    });
    const higherStaffActionByType: Record<
      'mute' | 'restrict' | 'kick' | 'ban',
      'unmuted' | 'unrestricted' | 'unkicked' | 'unbanned'
    > = {
      mute: 'unmuted',
      restrict: 'unrestricted',
      kick: 'unkicked',
      ban: 'unbanned',
    };
    emitHigherStaffAction(io, {
      actorId: auth.sub,
      actorUsername: auth.username,
      actorRole: auth.role,
      targetUserId: target.id,
      targetUsername: target.username,
      action: higherStaffActionByType[action],
      details: `Restored ${action} access for ${target.username}`,
      createdAt: new Date().toISOString(),
    });
    res.json({ user: updated ? toPublicUser(updated) : null });
  };

  // Any authenticated user can submit a safety report
  router.post(
    '/reports',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = createReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res
          .status(400)
          .json({ error: parsed.error.issues[0]?.message ?? 'Invalid report' });
        return;
      }

      const target = dataStore.getUserById(parsed.data.targetUserId);
      const targetUsername = target
        ? target.username
        : parsed.data.targetUserId;
      const targetRole: Role = target ? target.role : 'GUEST';
      if (targetRole === 'OWNER') {
        res.status(403).json({ error: 'Owner accounts cannot be reported' });
        return;
      }

      const reportedMessage = parsed.data.messageId
        ? publicRoom.getMessageById(parsed.data.messageId)
        : undefined;
      if (parsed.data.messageId && !reportedMessage) {
        res
          .status(404)
          .json({ error: 'Reported message is no longer available' });
        return;
      }
      if (
        reportedMessage &&
        reportedMessage.senderId !== parsed.data.targetUserId
      ) {
        res.status(400).json({
          error: 'Reported message does not belong to the selected user',
        });
        return;
      }
      const messageExcerpt = reportedMessage
        ? reportedMessage.text.slice(0, 240) || undefined
        : undefined;
      const reporterProfile = getReportProfile(
        auth.sub,
        auth.username,
        auth.role,
        {
          userId: auth.sub,
          username: auth.username,
          role: auth.role,
          isProfileAvailable: false,
        },
      );
      const targetProfile = getReportProfile(
        parsed.data.targetUserId,
        targetUsername,
        targetRole,
        {
          userId: parsed.data.targetUserId,
          username: targetUsername,
          role: targetRole,
          avatarUrl: reportedMessage?.senderAvatarUrl,
          gender: reportedMessage?.senderGender,
          isProfileAvailable: false,
        },
      );

      const created = await dataStore.createReport({
        reporterId: auth.sub,
        reporterUsername: auth.username,
        reporterProfile,
        targetUserId: parsed.data.targetUserId,
        targetUsername,
        targetRole,
        targetProfile,
        messageId: parsed.data.messageId,
        messageExcerpt,
        attachments: reportedMessage?.attachments ?? [],
        category: parsed.data.category,
        reason: parsed.data.reason || 'No additional details provided',
      });

      const matrix = dataStore.getPermissionMatrix();
      for (const user of dataStore.listUsers()) {
        if (hasPermission(user.role, 'moderation:reports', matrix)) {
          io.to(`user:${user.id}`).emit('moderation:report_received', {
            report: enrichReportProfiles(created),
          });
        }
      }
      emitReportsUpdated(io);
      res.status(201).json({ report: enrichReportProfiles(created) });
    },
  );

  router.get(
    '/my-reports',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const page = await dataStore.listReportsPage({
        reporterId: req.auth!.sub,
        hasActions: req.query.outcomesOnly === 'true',
        cursor:
          typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        limit: 50,
      });
      res.json({
        ...page,
        reports: page.reports.map(enrichReportProfiles),
      });
    },
  );

  router.get(
    '/reports',
    requireAuth,
    requirePermission('moderation:reports'),
    async (req: AuthenticatedRequest, res) => {
      const page = await getReviewableReports(
        req.auth!.role,
        typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        req.query.includeResolved === 'true',
      );
      res.json({
        ...page,
        higherStaffOnline:
          req.auth!.role === 'PATROL' && hasHigherStaffOnline(),
      });
    },
  );

  // Moderator+ overview bundle
  router.get(
    '/overview',
    requireAuth,
    requirePermission('moderation:reports'),
    async (req: AuthenticatedRequest, res) => {
      res.set('Cache-Control', 'no-store');
      const auth = req.auth!;
      const matrix = dataStore.getPermissionMatrix();
      const users = dataStore.listUsers().map((user) => {
        const summary = toPublicUser(user);
        return auth.role === 'OWNER'
          ? {
              ...summary,
              gender: user.gender,
              previousNonStaffRole: user.previousNonStaffRole,
            }
          : summary;
      });

      res.json({
        ...(await getReviewableReports(auth.role, undefined, true)),
        openReportsCount: await dataStore.countOpenReports(),
        auditEvents: dataStore.listAuditEvents(100),
        users,
        onlineUsers: publicRoom.listOnlineUsers(),
        recentPublicMessages: publicRoom.getMessages().slice(-50).reverse(),
        siteSettings: dataStore.getSiteSettings(),
        rewardConfig: hasPermission(auth.role, 'rewards:configure', matrix)
          ? dataStore.getRewardConfig()
          : null,
        permissionMatrix: hasPermission(auth.role, 'site:security', matrix)
          ? matrix
          : null,
        mediaPool: hasPermission(auth.role, 'media:manage_pool', matrix)
          ? {
              ...(await dataStore.listMediaMetadataPage()),
              bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
              bgmPoolLimitBytes: dataStore.getRewardConfig().bgmPoolLimitBytes,
            }
          : null,
      });
    },
  );

  router.get(
    '/owner/media-pool',
    requireAuth,
    requirePermission('media:manage_pool'),
    async (req: AuthenticatedRequest, res) => {
      const page = await dataStore.listMediaMetadataPage(
        typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
      );
      res.set('Cache-Control', 'no-store').json({
        ...page,
        bgmPoolUsedBytes: await dataStore.getBgmPoolUsageBytesOnDemand(),
        bgmPoolLimitBytes: dataStore.getRewardConfig().bgmPoolLimitBytes,
      });
    },
  );

  router.get(
    '/owner/media-pool/breakdown',
    requireAuth,
    requirePermission('media:manage_pool'),
    async (_req: AuthenticatedRequest, res) => {
      if (!isR2Configured) {
        res.status(503).json({
          error: 'Cloudflare R2 storage is not configured.',
        });
        return;
      }

      let objects: R2StoredObject[];
      try {
        objects = await listR2BucketObjects();
      } catch (error) {
        console.error('Cloudflare R2 bucket listing failed:', error);
        const statusCode =
          error instanceof S3ServiceException
            ? error.$metadata.httpStatusCode
            : undefined;
        const message =
          statusCode === 404 ||
          (error instanceof Error && error.name === 'NoSuchBucket')
            ? "Cloudflare R2 could not find or list the configured bucket. Verify R2_BUCKET_NAME, R2_ACCOUNT_ID, and the API token's Object Read permission."
            : statusCode === 403
              ? 'Cloudflare R2 denied bucket listing. Check that the API token has Object Read access to this bucket.'
              : 'Could not list objects from Cloudflare R2. Check the API R2 settings and bucket-list permissions.';
        res.status(502).json({ error: message });
        return;
      }

      try {
        const mediaItems = await dataStore.listMediaMetadataOnDemand();
        const breakdown = buildMediaPoolBreakdown(
          objects,
          mediaItems,
          dataStore.listStaffApplicationSubmissions(),
          new Date().toISOString(),
        );
        res.set('Cache-Control', 'no-store').json(breakdown);
      } catch (error) {
        console.error('Could not build the R2 storage breakdown:', error);
        res.status(500).json({
          error:
            'Could not load media ownership metadata for the R2 breakdown.',
        });
      }
    },
  );

  router.get(
    '/owner/account-insights',
    requireAuth,
    requirePermission('site:security'),
    (req: AuthenticatedRequest, res) => {
      if (req.auth!.role !== 'OWNER') {
        res
          .status(403)
          .json({ error: 'Only the owner can view account IP data' });
        return;
      }

      try {
        const users = dataStore
          .listUsers()
          .filter((user) => user.role !== 'GUEST');
        const registrationIpCounts = new Map<string, number>();
        for (const user of users) {
          if (user.registrationIp) {
            registrationIpCounts.set(
              user.registrationIp,
              (registrationIpCounts.get(user.registrationIp) ?? 0) + 1,
            );
          }
        }

        const onlineUsersByIp = new Map<string, Set<string>>();
        const ipGroupsByIp = new Map<
          string,
          {
            registered: Set<string>;
            accessed: Set<string>;
            online: Set<string>;
            accounts: Map<
              string,
              {
                id: string;
                username: string;
                role: string;
                registered: boolean;
                online: boolean;
                firstSeenAt?: string;
                lastSeenAt?: string;
                accessCount: number;
              }
            >;
          }
        >();
        const currentAccessByUser = new Map<
          string,
          { ip: string; location?: string; connectedAt: string }
        >();
        const sockets =
          typeof io.of === 'function' ? io.of('/').sockets.values() : [];
        for (const socket of sockets) {
          const socketData = socket.data as {
            session?: { sub: string; isGuest: boolean };
            clientIp?: string;
            clientLocation?: string;
          };
          const session = socketData.session;
          const ip = socketData.clientIp;
          if (!session || session.isGuest || !ip) continue;
          const user = dataStore.getUserById(session.sub);
          if (!user || user.role === 'GUEST' || user.status === 'banned')
            continue;

          const accounts = onlineUsersByIp.get(ip) ?? new Set<string>();
          accounts.add(user.id);
          onlineUsersByIp.set(ip, accounts);

          const current = currentAccessByUser.get(user.id);
          const issuedAt = socket.handshake.issued;
          const connectedAt =
            typeof issuedAt === 'number' && Number.isFinite(issuedAt)
              ? new Date(issuedAt).toISOString()
              : new Date().toISOString();
          if (
            !current ||
            Date.parse(connectedAt) > Date.parse(current.connectedAt)
          ) {
            currentAccessByUser.set(user.id, {
              ip,
              location: socketData.clientLocation,
              connectedAt,
            });
          }
        }

        const accounts = users.map((user) => {
          const current = currentAccessByUser.get(user.id);
          const currentIp = current?.ip ?? user.lastAccessIp;
          const accessHistory = [...(user.accessIpHistory ?? [])];
          if (
            user.registrationIp &&
            !accessHistory.some((entry) => entry.ip === user.registrationIp)
          ) {
            accessHistory.push({
              ip: user.registrationIp,
              firstSeenAt: user.createdAt,
              lastSeenAt: user.createdAt,
              accessCount: 1,
              ...(user.registrationLocation
                ? { location: user.registrationLocation }
                : {}),
            });
          }
          if (
            currentIp &&
            !accessHistory.some((entry) => entry.ip === currentIp)
          ) {
            accessHistory.push({
              ip: currentIp,
              firstSeenAt: user.lastAccessAt ?? user.createdAt,
              lastSeenAt: user.lastAccessAt ?? user.createdAt,
              accessCount: 1,
              ...(user.lastAccessLocation
                ? { location: user.lastAccessLocation }
                : {}),
            });
          }
          for (const entry of accessHistory) {
            const group = ipGroupsByIp.get(entry.ip) ?? {
              registered: new Set<string>(),
              accessed: new Set<string>(),
              online: new Set<string>(),
              accounts: new Map(),
            };
            group.accessed.add(user.id);
            if (onlineUsersByIp.get(entry.ip)?.has(user.id)) {
              group.online.add(user.id);
            }
            group.accounts.set(user.id, {
              id: user.id,
              username: user.username,
              role: user.role,
              registered: user.registrationIp === entry.ip,
              online: onlineUsersByIp.get(entry.ip)?.has(user.id) ?? false,
              firstSeenAt: entry.firstSeenAt,
              lastSeenAt: entry.lastSeenAt,
              accessCount: entry.accessCount,
            });
            ipGroupsByIp.set(entry.ip, group);
          }
          if (user.registrationIp) {
            const group = ipGroupsByIp.get(user.registrationIp) ?? {
              registered: new Set<string>(),
              accessed: new Set<string>(),
              online: new Set<string>(),
              accounts: new Map(),
            };
            group.registered.add(user.id);
            const existing = group.accounts.get(user.id);
            group.accounts.set(user.id, {
              id: user.id,
              username: user.username,
              role: user.role,
              registered: true,
              online: existing?.online ?? false,
              firstSeenAt: existing?.firstSeenAt,
              lastSeenAt: existing?.lastSeenAt,
              accessCount: existing?.accessCount ?? 0,
            });
            ipGroupsByIp.set(user.registrationIp, group);
          }
          return {
            id: user.id,
            username: user.username,
            role: user.role,
            createdAt: user.createdAt,
            registrationIp: user.registrationIp,
            registrationLocation: user.registrationLocation,
            accountsCreatedFromRegistrationIp: user.registrationIp
              ? (registrationIpCounts.get(user.registrationIp) ?? 0)
              : 0,
            currentAccessIp: currentIp,
            currentAccessLocation: current?.location ?? user.lastAccessLocation,
            lastAccessAt: current?.connectedAt ?? user.lastAccessAt,
            online: Boolean(current),
            accountsOnlineOnCurrentIp: currentIp
              ? (onlineUsersByIp.get(currentIp)?.size ?? 0)
              : 0,
            accessedIps: accessHistory.sort(
              (left, right) =>
                Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt),
            ),
          };
        });
        const ipGroups = [...ipGroupsByIp.entries()]
          .map(([ip, group]) => ({
            ip,
            registeredAccountCount: group.registered.size,
            accessedAccountCount: group.accessed.size,
            onlineAccountCount: group.online.size,
            accountCount: new Set([...group.registered, ...group.accessed])
              .size,
            accounts: [...group.accounts.values()].sort((left, right) =>
              left.username.localeCompare(right.username),
            ),
          }))
          .sort(
            (left, right) =>
              right.accountCount - left.accountCount ||
              left.ip.localeCompare(right.ip),
          );
        const deletionRequests = users
          .filter(
            (user) =>
              user.deletionRequestedAt !== undefined &&
              user.deletionScheduledAt !== undefined,
          )
          .map((user) => ({
            id: user.id,
            username: user.username,
            role: user.role,
            requestedAt: user.deletionRequestedAt!,
            scheduledAt: user.deletionScheduledAt!,
          }))
          .sort(
            (left, right) =>
              Date.parse(left.requestedAt) - Date.parse(right.requestedAt),
          );

        res.set('Cache-Control', 'no-store').json({
          deletionRequests,
          accounts,
          ipGroups,
        });
      } catch (error) {
        console.error(
          'Could not build the owner account IP activity report.',
          error,
        );
        res.status(500).json({
          error: `Could not build the account IP activity report: ${error instanceof Error ? error.message : 'Unknown error'}`,
        });
      }
    },
  );

  router.patch(
    '/reports/:id',
    requireAuth,
    requirePermission('moderation:reports'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.role === 'PATROL') {
        res.status(403).json({
          error:
            'Patrol staff can only mute users when higher staff are offline',
        });
        return;
      }
      const parsed = resolveReportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid resolution payload' });
        return;
      }

      const report = await dataStore.getReportById(String(req.params.id));
      if (!report) {
        res.status(404).json({ error: 'Report not found' });
        return;
      }
      if (!canReviewReport(auth.role, report)) {
        res.status(403).json({
          error: 'You do not have authority to review this report',
        });
        return;
      }
      if (report.status !== 'open') {
        res.status(409).json({ error: 'Report is already closed' });
        return;
      }

      const resolutionNote =
        parsed.data.status === 'dismissed'
          ? `${dismissReasonLabels[parsed.data.dismissReason!]}${
              parsed.data.customNote ? ` — ${parsed.data.customNote}` : ''
            }`
          : parsed.data.resolutionNote;
      const updated = await dataStore.resolveReport(
        report.id,
        parsed.data.status,
        auth.username,
        resolutionNote,
      );
      if (!updated) {
        res.status(404).json({ error: 'Report not found' });
        return;
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: updated.targetUserId,
        targetUsername: updated.targetUsername,
        action: `REPORT_${parsed.data.status.toUpperCase()}`,
        details: `Marked report ${updated.id} as ${parsed.data.status}`,
        reason: resolutionNote,
      });

      const details = resolutionNote
        ? `Report ${updated.id} was ${parsed.data.status}: ${resolutionNote}`
        : `Report ${updated.id} was ${parsed.data.status}`;
      await addReportActionAndNotifyReporter(
        io,
        updated,
        auth,
        parsed.data.status,
        details,
        resolutionNote,
      );
      const actionRecord = updated.actionHistory?.at(-1);
      if (actionRecord) {
        emitHigherStaffAction(io, {
          actorId: auth.sub,
          actorUsername: auth.username,
          actorRole: auth.role,
          targetUserId: updated.targetUserId,
          targetUsername: updated.targetUsername,
          action: parsed.data.status,
          details,
          reason: resolutionNote,
          reportId: updated.id,
          createdAt: actionRecord.createdAt,
        });
      }
      emitReportsUpdated(io);
      res.json({ report: enrichReportProfiles(updated) });
    },
  );

  router.post(
    '/guests/:id/:action',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const action = String(req.params.action);
      if (!['warn', 'mute', 'restrict', 'kick', 'ban'].includes(action)) {
        res.status(404).json({ error: 'Guest moderation action not found' });
        return;
      }
      const moderationAction = action as
        'warn' | 'mute' | 'restrict' | 'kick' | 'ban';
      const permission = (
        {
          warn: 'moderation:warn',
          mute: 'moderation:mute',
          restrict: 'moderation:restrict',
          kick: 'moderation:kick',
          ban: 'moderation:ban',
        } as const
      )[moderationAction] satisfies PermissionKey;
      if (
        !hasPermission(auth.role, permission, dataStore.getPermissionMatrix())
      ) {
        res.status(403).json({
          error: `Forbidden: missing permission "${permission}"`,
        });
        return;
      }
      if (!canPerformModerationAction(auth.role, moderationAction)) {
        res.status(403).json({
          error: `Your staff role cannot ${moderationAction} users`,
        });
        return;
      }
      if (
        moderationAction === 'mute' &&
        auth.role === 'PATROL' &&
        hasHigherStaffOnline()
      ) {
        res.status(403).json({
          error:
            'Patrol staff can only mute users when higher staff are offline',
        });
        return;
      }

      const target = dataStore.getGuestSummaryById(String(req.params.id));
      if (!target || target.role !== 'GUEST') {
        res.status(404).json({ error: 'Active guest session not found' });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot modify an equal or higher-authority account',
        });
        return;
      }

      let reason = '';
      let reportId: string | undefined;
      let resolveReport = false;
      let durationMinutes = 0;
      let warningCategory: ModerationWarningCategory | undefined;
      let warningNote = '';
      let validationError: string | undefined;

      if (moderationAction === 'warn') {
        const parsed = userWarningSchema.safeParse(req.body);
        if (!parsed.success) {
          validationError =
            parsed.error.issues[0]?.message ?? 'Invalid warning parameters';
        } else {
          warningCategory = parsed.data.category;
          warningNote = parsed.data.note;
          const label = warningCategoryLabels[warningCategory];
          reason = warningNote ? `${label}: ${warningNote}` : label;
        }
      } else if (moderationAction === 'mute') {
        const parsed = muteSchema.safeParse(req.body);
        if (!parsed.success) {
          validationError =
            parsed.error.issues[0]?.message ?? 'Invalid mute parameters';
        } else {
          reason = parsed.data.reason;
          durationMinutes = parsed.data.minutes;
          reportId = parsed.data.reportId;
          resolveReport = parsed.data.resolveReport;
        }
      } else if (moderationAction === 'restrict') {
        const parsed = restrictSchema.safeParse(req.body);
        if (!parsed.success) {
          validationError =
            parsed.error.issues[0]?.message ?? 'Invalid restriction parameters';
        } else {
          reason = parsed.data.reason;
          durationMinutes = parsed.data.hours * 60;
          reportId = parsed.data.reportId;
          resolveReport = parsed.data.resolveReport;
        }
      } else if (moderationAction === 'kick') {
        const parsed = kickSchema.safeParse(req.body);
        if (!parsed.success) {
          validationError =
            parsed.error.issues[0]?.message ?? 'A kick reason is required';
        } else {
          reason = parsed.data.reason;
          durationMinutes = parsed.data.durationMinutes;
          reportId = parsed.data.reportId;
          resolveReport = parsed.data.resolveReport;
        }
      } else {
        const parsed = banSchema.safeParse(req.body);
        if (!parsed.success) {
          validationError =
            parsed.error.issues[0]?.message ?? 'A ban reason is required';
        } else {
          reason = parsed.data.reason;
          reportId = parsed.data.reportId;
          resolveReport = parsed.data.resolveReport;
        }
      }
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

      const linkedReport = await findLinkedReport(
        reportId,
        target.id,
        auth.role,
      );
      if (!linkedReport.ok) {
        res.status(linkedReport.status).json({ error: linkedReport.error });
        return;
      }
      if (resolveReport && !linkedReport.report) {
        res.status(400).json({ error: 'Resolving requires a linked report' });
        return;
      }
      if (resolveReport && auth.role === 'PATROL') {
        res.status(403).json({ error: 'Patrol staff cannot resolve reports' });
        return;
      }

      const now = new Date();
      const createdAt = now.toISOString();
      const expiresAt = new Date(
        now.getTime() + durationMinutes * 60_000,
      ).toISOString();
      const updated = dataStore.updateGuestSummary(target.id, (guest) => {
        if (moderationAction === 'mute') {
          guest.status = 'muted';
          guest.mutedUntil = expiresAt;
          guest.restrictionReason = reason;
        } else if (moderationAction === 'restrict') {
          guest.status = 'restricted';
          guest.restrictedUntil = expiresAt;
          guest.restrictionReason = reason;
        } else if (moderationAction === 'kick') {
          guest.kickedUntil = expiresAt;
          guest.restrictionReason = reason;
        } else if (moderationAction === 'ban') {
          guest.status = 'banned';
          guest.restrictionReason = reason;
          delete guest.mutedUntil;
          delete guest.restrictedUntil;
          delete guest.kickedUntil;
        }
      });
      if (!updated) {
        res.status(404).json({ error: 'Active guest session not found' });
        return;
      }

      let details: string;
      let reportAction: ReportActionItem['action'] | undefined;
      if (moderationAction === 'warn') {
        const categoryLabel = warningCategoryLabels[warningCategory!];
        details = `Warned ${target.username} for ${categoryLabel}`;
        const warning = {
          targetUserId: target.id,
          targetUsername: target.username,
          category: warningCategory!,
          categoryLabel,
          ...(warningNote ? { note: warningNote } : {}),
          details,
          actorProfile: getReportProfile(auth.sub, auth.username, auth.role),
          targetProfile: getReportProfile(target.id, target.username, 'GUEST'),
          createdAt,
        };
        io.to(`user:${target.id}`).emit('moderation:user_warning', warning);
      } else {
        const actionNames = {
          mute: `Muted ${target.username} for ${durationMinutes} minutes`,
          restrict: `Restricted ${target.username} for ${durationMinutes / 60} hours`,
          kick: `Disconnected ${target.username} and blocked access for ${formatKickDuration(durationMinutes)}`,
          ban: `Banned ${target.username}`,
        };
        details = actionNames[moderationAction];
        reportAction =
          moderationAction === 'mute'
            ? 'muted'
            : moderationAction === 'restrict'
              ? 'restricted'
              : moderationAction === 'kick'
                ? 'kicked'
                : 'banned';

        if (moderationAction === 'kick') {
          io.to(`user:${target.id}`).emit('account:kicked', {
            actorUsername: auth.username,
            actorRole: auth.role,
            reason,
            kickedUntil: updated.kickedUntil,
          });
          io.in(`user:${target.id}`).disconnectSockets(true);
        } else {
          io.to(`user:${target.id}`).emit('account:status', {
            status: updated.status,
            mutedUntil: updated.mutedUntil,
            restrictedUntil: updated.restrictedUntil,
            reason: updated.restrictionReason,
          });
          if (moderationAction === 'ban') {
            io.in(`user:${target.id}`).disconnectSockets(true);
          }
        }
      }

      const auditAction = {
        warn: 'USER_WARNED',
        mute: 'USER_MUTED',
        restrict: 'USER_RESTRICTED',
        kick: 'USER_KICKED',
        ban: 'USER_BANNED',
      }[moderationAction];
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: auditAction,
        details,
        reason,
      });
      details = includeReportResolution(details, resolveReport);
      if (resolveReport) {
        await resolveLinkedReportAfterAction(
          linkedReport.report,
          auth,
          details,
        );
      }
      if (reportAction) {
        await addReportActionAndNotifyReporter(
          io,
          linkedReport.report,
          auth,
          reportAction,
          details,
          reason,
        );
      }
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: moderationAction === 'warn' ? 'warned' : reportAction!,
        details,
        reason,
        reportId,
        createdAt,
      });
      emitReportsUpdated(io);

      res.json({
        ...(moderationAction === 'warn'
          ? { status: 'warned' }
          : { status: updated.status, kickedUntil: updated.kickedUntil }),
      });
    },
  );

  router.post(
    '/users/:id/warn',
    requireAuth,
    requirePermission('moderation:warn'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (!canPerformModerationAction(auth.role, 'warn')) {
        res.status(403).json({ error: 'Your staff role cannot warn users' });
        return;
      }
      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot warn an equal or higher-authority account',
        });
        return;
      }

      const parsed = userWarningSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error:
            parsed.error.issues[0]?.message ?? 'Invalid warning parameters',
        });
        return;
      }

      const categoryLabel = warningCategoryLabels[parsed.data.category];
      const note = parsed.data.note;
      const reason = note ? `${categoryLabel}: ${note}` : categoryLabel;
      const details = `Warned ${target.username} for ${categoryLabel}`;
      const createdAt = new Date().toISOString();
      const actorProfile = getReportProfile(auth.sub, auth.username, auth.role);
      const targetProfile = getReportProfile(
        target.id,
        target.username,
        target.role,
      );
      const warning = {
        targetUserId: target.id,
        targetUsername: target.username,
        category: parsed.data.category,
        categoryLabel,
        ...(note ? { note } : {}),
        details,
        actorProfile,
        targetProfile,
        createdAt,
      };

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'USER_WARNED',
        details,
        reason,
      });

      io.to(`user:${target.id}`).emit('moderation:user_warning', warning);
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: 'warned',
        details,
        reason,
        createdAt,
      });

      res.status(201).json({ warning });
    },
  );

  router.post(
    '/users/:id/mute',
    requireAuth,
    requirePermission('moderation:mute'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (!canPerformModerationAction(auth.role, 'mute')) {
        res.status(403).json({ error: 'Your staff role cannot mute users' });
        return;
      }
      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (target.status === 'banned') {
        res
          .status(409)
          .json({ error: 'Unban this account before other actions' });
        return;
      }
      if (auth.role === 'PATROL' && hasHigherStaffOnline()) {
        res.status(403).json({
          error:
            'Patrol mute authority is inactive while higher staff are online',
        });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot moderate an equal or higher-authority account',
        });
        return;
      }

      const parsed = muteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid mute parameters',
        });
        return;
      }
      const linkedReport = await findLinkedReport(
        parsed.data.reportId,
        target.id,
        auth.role,
      );
      if (!linkedReport.ok) {
        res.status(linkedReport.status).json({ error: linkedReport.error });
        return;
      }
      if (parsed.data.resolveReport && !linkedReport.report) {
        res.status(400).json({ error: 'Resolving requires a linked report' });
        return;
      }
      if (parsed.data.resolveReport && auth.role === 'PATROL') {
        res.status(403).json({ error: 'Patrol staff cannot resolve reports' });
        return;
      }

      const mutedUntil = new Date(
        Date.now() + parsed.data.minutes * 60_000,
      ).toISOString();
      const updated = await dataStore.updateUser(target.id, (u) => {
        u.status = 'muted';
        u.mutedUntil = mutedUntil;
        u.restrictionReason = parsed.data.reason;
      });

      if (updated) {
        publicRoom.updatePresenceUser(updated);
        broadcastPresenceChange(io, updated.id);
        io.to(`user:${updated.id}`).emit('account:status', {
          status: updated.status,
          mutedUntil: updated.mutedUntil,
          reason: updated.restrictionReason,
        });
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'USER_MUTED',
        details: `Muted ${target.username} for ${parsed.data.minutes} minutes`,
        reason: parsed.data.reason,
      });

      const details = includeReportResolution(
        `Muted ${target.username} for ${parsed.data.minutes} minutes`,
        parsed.data.resolveReport,
      );
      if (parsed.data.resolveReport) {
        await resolveLinkedReportAfterAction(
          linkedReport.report,
          auth,
          details,
        );
      }
      await addReportActionAndNotifyReporter(
        io,
        linkedReport.report,
        auth,
        'muted',
        details,
        parsed.data.reason,
      );
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: 'muted',
        details,
        reason: parsed.data.reason,
        reportId: parsed.data.reportId,
        createdAt: new Date().toISOString(),
      });
      emitReportsUpdated(io);

      res.json({ user: updated ? toPublicUser(updated) : null });
    },
  );

  router.post(
    '/users/:id/unmute',
    requireAuth,
    requirePermission('moderation:mute'),
    (req: AuthenticatedRequest, res) => restoreAction(req, res, 'mute'),
  );

  router.post(
    '/users/:id/unrestrict',
    requireAuth,
    requirePermission('moderation:restrict'),
    (req: AuthenticatedRequest, res) => restoreAction(req, res, 'restrict'),
  );

  router.post(
    '/users/:id/unkick',
    requireAuth,
    requirePermission('moderation:kick'),
    (req: AuthenticatedRequest, res) => restoreAction(req, res, 'kick'),
  );

  router.post(
    '/users/:id/unban',
    requireAuth,
    requirePermission('moderation:ban'),
    (req: AuthenticatedRequest, res) => restoreAction(req, res, 'ban'),
  );

  router.post(
    '/users/:id/restrict',
    requireAuth,
    requirePermission('moderation:restrict'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (!canPerformModerationAction(auth.role, 'restrict')) {
        res
          .status(403)
          .json({ error: 'Your staff role cannot restrict accounts' });
        return;
      }
      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (target.status === 'banned') {
        res
          .status(409)
          .json({ error: 'Unban this account before other actions' });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot restrict an equal or higher-authority account',
        });
        return;
      }

      const parsed = restrictSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid restriction parameters' });
        return;
      }
      const linkedReport = await findLinkedReport(
        parsed.data.reportId,
        target.id,
        auth.role,
      );
      if (!linkedReport.ok) {
        res.status(linkedReport.status).json({ error: linkedReport.error });
        return;
      }
      if (parsed.data.resolveReport && !linkedReport.report) {
        res.status(400).json({ error: 'Resolving requires a linked report' });
        return;
      }
      if (parsed.data.resolveReport && auth.role === 'PATROL') {
        res.status(403).json({ error: 'Patrol staff cannot resolve reports' });
        return;
      }

      const restrictedUntil = new Date(
        Date.now() + parsed.data.hours * 3_600_000,
      ).toISOString();
      const updated = await dataStore.updateUser(target.id, (u) => {
        u.status = 'restricted';
        u.restrictedUntil = restrictedUntil;
        u.restrictionReason = parsed.data.reason;
      });

      if (updated) {
        publicRoom.updatePresenceUser(updated);
        broadcastPresenceChange(io, updated.id);
        io.to(`user:${updated.id}`).emit('account:status', {
          status: updated.status,
          restrictedUntil: updated.restrictedUntil,
          reason: updated.restrictionReason,
        });
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'USER_RESTRICTED',
        details: `Restricted ${target.username} for ${parsed.data.hours} hours`,
        reason: parsed.data.reason,
      });

      const details = includeReportResolution(
        `Restricted ${target.username} for ${parsed.data.hours} hours`,
        parsed.data.resolveReport,
      );
      if (parsed.data.resolveReport) {
        await resolveLinkedReportAfterAction(
          linkedReport.report,
          auth,
          details,
        );
      }
      await addReportActionAndNotifyReporter(
        io,
        linkedReport.report,
        auth,
        'restricted',
        details,
        parsed.data.reason,
      );
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: 'restricted',
        details,
        reason: parsed.data.reason,
        reportId: parsed.data.reportId,
        createdAt: new Date().toISOString(),
      });
      emitReportsUpdated(io);

      res.json({ user: updated ? toPublicUser(updated) : null });
    },
  );

  router.post(
    '/users/:id/kick',
    requireAuth,
    requirePermission('moderation:kick'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (!canPerformModerationAction(auth.role, 'kick')) {
        res.status(403).json({ error: 'Your staff role cannot kick users' });
        return;
      }
      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (target.status === 'banned') {
        res
          .status(409)
          .json({ error: 'Unban this account before other actions' });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot kick an equal or higher-authority account',
        });
        return;
      }

      const parsed = kickSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'A kick reason is required' });
        return;
      }
      const linkedReport = await findLinkedReport(
        parsed.data.reportId,
        target.id,
        auth.role,
      );
      if (!linkedReport.ok) {
        res.status(linkedReport.status).json({ error: linkedReport.error });
        return;
      }

      if (parsed.data.resolveReport && !linkedReport.report) {
        res.status(400).json({ error: 'Resolving requires a linked report' });
        return;
      }
      if (parsed.data.resolveReport && auth.role === 'PATROL') {
        res.status(403).json({ error: 'Patrol staff cannot resolve reports' });
        return;
      }

      const kickedUntil = new Date(
        Date.now() + parsed.data.durationMinutes * 60_000,
      ).toISOString();
      await dataStore.updateUser(target.id, (user) => {
        user.kickedUntil = kickedUntil;
        user.restrictionReason = parsed.data.reason;
      });
      const duration = formatKickDuration(parsed.data.durationMinutes);
      const details = includeReportResolution(
        `Disconnected ${target.username} and blocked access for ${duration}`,
        parsed.data.resolveReport,
      );
      if (parsed.data.resolveReport) {
        await resolveLinkedReportAfterAction(
          linkedReport.report,
          auth,
          details,
        );
      }
      io.to(`user:${target.id}`).emit('account:kicked', {
        actorUsername: auth.username,
        actorRole: auth.role,
        reason: parsed.data.reason,
        kickedUntil,
      });
      io.in(`user:${target.id}`).disconnectSockets(true);
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'USER_KICKED',
        details,
        reason: parsed.data.reason,
      });
      await addReportActionAndNotifyReporter(
        io,
        linkedReport.report,
        auth,
        'kicked',
        details,
        parsed.data.reason,
      );
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: 'kicked',
        details,
        reason: parsed.data.reason,
        reportId: parsed.data.reportId,
        createdAt: new Date().toISOString(),
      });
      emitReportsUpdated(io);

      res.json({ status: 'kicked', kickedUntil });
    },
  );

  router.post(
    '/users/:id/ban',
    requireAuth,
    requirePermission('moderation:ban'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (!canPerformModerationAction(auth.role, 'ban')) {
        res.status(403).json({ error: 'Your staff role cannot ban accounts' });
        return;
      }
      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (!canActOnTarget(auth.role, target.role)) {
        res.status(403).json({
          error:
            'Authority violation: cannot ban an equal or higher-authority account',
        });
        return;
      }

      const parsed = banSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Ban reason is required' });
        return;
      }
      const linkedReport = await findLinkedReport(
        parsed.data.reportId,
        target.id,
        auth.role,
      );
      if (!linkedReport.ok) {
        res.status(linkedReport.status).json({ error: linkedReport.error });
        return;
      }
      if (parsed.data.resolveReport && !linkedReport.report) {
        res.status(400).json({ error: 'Resolving requires a linked report' });
        return;
      }

      const updated = await dataStore.updateUser(target.id, (u) => {
        u.status = 'banned';
        u.restrictionReason = parsed.data.reason;
        delete u.mutedUntil;
        delete u.restrictedUntil;
        delete u.kickedUntil;
      });

      io.to(`user:${target.id}`).emit('account:status', {
        status: 'banned',
        reason: parsed.data.reason,
      });

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'USER_BANNED',
        details: `Suspended ${target.username}`,
        reason: parsed.data.reason,
      });

      const details = includeReportResolution(
        `Banned ${target.username}`,
        parsed.data.resolveReport,
      );
      if (parsed.data.resolveReport) {
        await resolveLinkedReportAfterAction(
          linkedReport.report,
          auth,
          details,
        );
      }
      await addReportActionAndNotifyReporter(
        io,
        linkedReport.report,
        auth,
        'banned',
        details,
        parsed.data.reason,
      );
      emitHigherStaffAction(io, {
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetUserId: target.id,
        targetUsername: target.username,
        action: 'banned',
        details,
        reason: parsed.data.reason,
        reportId: parsed.data.reportId,
        createdAt: new Date().toISOString(),
      });
      emitReportsUpdated(io);

      res.json({ user: updated ? toPublicUser(updated) : null });
    },
  );

  router.post(
    '/users/:id/role',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.role !== 'OWNER') {
        res.status(403).json({ error: 'Only the owner can change user roles' });
        return;
      }

      const parsed = roleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid role update',
        });
        return;
      }

      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }

      const reverting = parsed.data.role === 'REVERT';
      if (reverting && !isManagedStaffRole(target.role)) {
        res.status(400).json({ error: 'Only staff roles can be reverted' });
        return;
      }

      const storedRole = target.previousNonStaffRole;
      const nextRole: Role =
        parsed.data.role === 'REVERT'
          ? storedRole &&
            storedRole !== 'OWNER' &&
            !isManagedStaffRole(storedRole) &&
            isRoleEligibleForGender(storedRole, target.gender)
            ? storedRole
            : 'REGISTERED'
          : parsed.data.role;
      if (
        nextRole === 'YAZHI_QUEENS' &&
        !isRoleEligibleForGender(nextRole, target.gender)
      ) {
        res.status(400).json({
          error:
            'Yazhi Queens can only be assigned to users whose gender is Woman',
        });
        return;
      }
      if (
        nextRole === 'YAZHI_SHARKS' &&
        !isRoleEligibleForGender(nextRole, target.gender)
      ) {
        res.status(400).json({
          error:
            'Yazhi Sharks can only be assigned to users whose gender is Man',
        });
        return;
      }

      if (
        !canActOnTarget(auth.role, target.role) ||
        !canActOnTarget(auth.role, nextRole)
      ) {
        res.status(403).json({
          error:
            'Authority violation: cannot modify or assign equal/higher authority roles',
        });
        return;
      }

      const prevRole = target.role;
      const updated = await dataStore.updateUser(target.id, (u) => {
        if (reverting) {
          delete u.previousNonStaffRole;
        } else if (isManagedStaffRole(nextRole)) {
          if (!isManagedStaffRole(u.role)) {
            u.previousNonStaffRole = u.role;
          }
        } else {
          delete u.previousNonStaffRole;
        }
        u.role = nextRole;
      });

      if (updated) {
        publicRoom.updatePresenceUser(updated);
        broadcastPresenceChange(io, updated.id);
        io.to(`user:${updated.id}`).emit('account:role', { role: nextRole });
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: target.username,
        action: 'ROLE_UPDATED',
        details: `Changed ${target.username} from ${prevRole} to ${nextRole}`,
        reason: parsed.data.reason,
      });

      res.json({ user: updated ? toPublicUser(updated) : null });
    },
  );

  router.patch(
    '/users/:id/identity',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      if (auth.role !== 'OWNER' && auth.role !== 'ADMIN') {
        res
          .status(403)
          .json({ error: 'Only owners and admins can edit usernames' });
        return;
      }

      const parsed = identityUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid identity update',
        });
        return;
      }

      const target = dataStore.getUserById(String(req.params.id));
      if (!target) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }
      if (
        auth.role === 'ADMIN' &&
        (target.role === 'OWNER' ||
          (target.role === 'ADMIN' && target.id !== auth.sub))
      ) {
        res
          .status(403)
          .json({ error: 'Admins cannot edit owners or other admins' });
        return;
      }

      const existingUsername = dataStore.getUserByUsername(
        parsed.data.username,
      );
      if (existingUsername && existingUsername.id !== target.id) {
        res.status(409).json({ error: 'That username is already in use' });
        return;
      }

      const updated = await dataStore.updateUser(target.id, (user) => {
        user.username = parsed.data.username;
        if (parsed.data.chatDisplay) {
          user.preferences.loungeUsernameColor =
            parsed.data.chatDisplay.usernameColor ??
            user.preferences.loungeUsernameColor;
          user.preferences.loungeUsernameFont =
            parsed.data.chatDisplay.usernameFont ??
            user.preferences.loungeUsernameFont;
          user.preferences.loungeUsernameAppearance =
            parsed.data.chatDisplay.usernameAppearance ??
            user.preferences.loungeUsernameAppearance;
          user.preferences.loungeUsernameGradientScale =
            parsed.data.chatDisplay.usernameGradientScale ??
            user.preferences.loungeUsernameGradientScale;
          user.preferences.loungeUsernameGradientColorSpacing =
            parsed.data.chatDisplay.usernameGradientColorSpacing ??
            user.preferences.loungeUsernameGradientColorSpacing;
          user.preferences.loungeMessageColor =
            parsed.data.chatDisplay.messageColor ??
            user.preferences.loungeMessageColor;
          user.preferences.loungeMessageFont =
            parsed.data.chatDisplay.messageFont ??
            user.preferences.loungeMessageFont;
          user.preferences.loungeMessageAppearance =
            parsed.data.chatDisplay.messageAppearance ??
            user.preferences.loungeMessageAppearance;
          user.preferences.loungeMessageGradientScale =
            parsed.data.chatDisplay.messageGradientScale ??
            user.preferences.loungeMessageGradientScale;
          user.preferences.loungeMessageGradientColorSpacing =
            parsed.data.chatDisplay.messageGradientColorSpacing ??
            user.preferences.loungeMessageGradientColorSpacing;
        }
      });
      if (!updated) {
        res.status(404).json({ error: 'Target user not found' });
        return;
      }

      publicRoom.updatePresenceUser(updated);
      broadcastPresenceChange(io, updated.id);
      io.emit('user:identity_updated', {
        userId: updated.id,
        username: updated.username,
        tagline: updated.tagline,
        chatDisplay: getPublicChatDisplayPreferences(updated.preferences),
      });
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        targetId: target.id,
        targetUsername: updated.username,
        action: 'USERNAME_UPDATED',
        details: `Updated username and chat display settings for ${updated.username}`,
      });

      res.json({ user: toPublicUser(updated, auth.sub) });
    },
  );

  router.put(
    '/config/rewards',
    requireAuth,
    requirePermission('rewards:configure'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = rewardConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid reward config',
        });
        return;
      }

      const saved = await dataStore.updateRewardConfig(parsed.data);
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        action: 'REWARD_CONFIG_UPDATED',
        details: 'Updated bounded reward tier allowances and Gold daily caps',
      });

      res.json({ rewardConfig: saved });
    },
  );

  router.put(
    '/config/site',
    requireAuth,
    requirePermission('site:settings'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = siteSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid site settings',
        });
        return;
      }

      const currentSettings = dataStore.getSiteSettings();
      const applicationsEnabled =
        parsed.data.staffApplicationsEnabled ??
        currentSettings.staffApplicationsEnabled;
      const applicationVacancies =
        parsed.data.staffApplicationVacancies ??
        currentSettings.staffApplicationVacancies;
      if (
        auth.role !== 'OWNER' &&
        (applicationsEnabled !== currentSettings.staffApplicationsEnabled ||
          Object.keys(applicationVacancies).some(
            (role) =>
              applicationVacancies[
                role as keyof typeof applicationVacancies
              ] !==
              currentSettings.staffApplicationVacancies[
                role as keyof typeof currentSettings.staffApplicationVacancies
              ],
          ))
      ) {
        res.status(403).json({
          error: 'Only the owner can change staff application settings',
        });
        return;
      }

      if (
        parsed.data.maintenanceMode &&
        !dataStore.getStaffRoomSecretConfig()
      ) {
        res.status(400).json({
          error:
            'Configure the staff-room secret before enabling maintenance mode',
        });
        return;
      }

      const saved = await dataStore.updateSiteSettings({
        ...currentSettings,
        ...parsed.data,
        staffApplicationsEnabled: applicationsEnabled,
        staffApplicationVacancies: applicationVacancies,
      });
      io.emit('room:settings', saved);
      if (saved.maintenanceMode) {
        io.in('public').socketsLeave('public');
        io.in('staffs').socketsLeave('staffs');
      }

      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        action: 'SITE_SETTINGS_UPDATED',
        details: `Updated room settings (slowMode=${saved.slowModeSeconds}s, guest=${saved.guestChatEnabled})`,
      });

      res.json({ siteSettings: saved });
    },
  );

  router.put(
    '/config/permissions',
    requireAuth,
    requirePermission('site:security'),
    async (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const parsed = permissionMatrixUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid permission matrix update' });
        return;
      }

      const current = dataStore.getPermissionMatrix();
      const updated = current.map((entry) => {
        if (entry.ownerOnly) return entry;
        const incoming = parsed.data.entries.find((e) => e.key === entry.key);
        if (!incoming) return entry;
        const roles = Array.from(
          new Set<Role>(['OWNER', ...incoming.allowedRoles]),
        );
        return { ...entry, allowedRoles: roles };
      });

      const saved = await dataStore.updatePermissionMatrix(updated);
      io.emit('permissions:updated');
      await dataStore.recordAudit({
        actorId: auth.sub,
        actorUsername: auth.username,
        actorRole: auth.role,
        action: 'PERMISSION_MATRIX_UPDATED',
        details: 'Updated role-to-permission configuration matrix',
      });

      res.json({ permissionMatrix: saved });
    },
  );

  return router;
}
