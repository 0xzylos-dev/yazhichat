import { randomInt, randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Server } from 'socket.io';
import { z } from 'zod';
import type { FemaleVerificationStatus } from '../domain/types.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { dataStore, toPublicUser } from '../store/dataStore.js';

const voiceSubmissionSchema = z.object({
  challengeId: z.uuid(),
  audioBase64: z
    .string()
    .min(1_000)
    .max(350_000)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  mimeType: z.enum(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/wav']),
});

const reviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500).default(''),
});

const challengeRequestSchema = z.object({
  language: z.enum(['en', 'ta']).default('en'),
});

const challengePhrases = {
  en: [
    'A quiet river turns beneath the morning bridge',
    'Seven blue lanterns glow beside the garden gate',
    'Warm sunlight rests on the old wooden table',
    'A small silver kite moves across the open sky',
    'Fresh orange leaves cover the path after rain',
    'Kind words make a busy afternoon feel lighter',
    'The green train passes the station before noon',
    'Three bright stars appear above the distant hill',
    'A paper boat floats gently along the stream',
    'The red umbrella waits beside the front doorway',
  ],
  ta: [
    'காலைச் சூரியன் தோட்டத்தை அழகாக ஒளிரச் செய்கிறது',
    'மழைக்குப் பிறகு வானவில் வானில் தெரிகிறது',
    'என் நண்பர் இன்று ஒரு நல்ல கதையைச் சொன்னார்',
    'கடற்கரையில் அலைகள் மெதுவாக வந்து செல்கின்றன',
    'பச்சை மரத்தின் கீழ் சிறிய பறவை அமர்ந்திருக்கிறது',
    'நிலவொளி அமைதியான இரவை அழகாக்குகிறது',
    'புதிய நாளை மகிழ்ச்சியுடன் தொடங்குகிறேன்',
    'வீட்டின் முன் மல்லிகைப் பூக்கள் மணம் வீசுகின்றன',
    'நீல வானில் மேகங்கள் மெதுவாக நகர்கின்றன',
    'புத்தகத்தில் ஒரு சுவாரசியமான கதையைப் படித்தேன்',
  ],
};

function getChallengeText(language: 'en' | 'ta', code: number): string {
  const phrase =
    challengePhrases[language][randomInt(challengePhrases[language].length)];
  return language === 'ta'
    ? `${phrase}. என் குறியீடு ${code}.`
    : `${phrase}. My code is ${code}.`;
}

function isFemaleAccount(req: AuthenticatedRequest): boolean {
  if (!req.auth || req.auth.isGuest) return false;
  return dataStore.getUserById(req.auth.sub)?.gender === 'WOMAN';
}

function isVerificationReviewer(req: AuthenticatedRequest): boolean {
  return req.auth?.role === 'OWNER' || req.auth?.role === 'ADMIN';
}

function matchesAudioContainer(mimeType: string, audio: Buffer): boolean {
  switch (mimeType) {
    case 'audio/webm':
      return audio.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    case 'audio/ogg':
      return audio.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/mp4':
      return audio.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'audio/aac':
      return (
        audio[0] === 0xff &&
        audio[1] !== undefined &&
        (audio[1] & 0xf6) === 0xf0
      );
    case 'audio/wav':
      return (
        audio.subarray(0, 4).toString('ascii') === 'RIFF' &&
        audio.subarray(8, 12).toString('ascii') === 'WAVE'
      );
  }
  return false;
}

function emitVerificationStatus(
  io: Server,
  userId: string,
  status: FemaleVerificationStatus,
  activity?: { submittedAt?: string; reviewedAt?: string },
): void {
  const user = dataStore.getUserById(userId);
  const update = { userId, status };
  io.to(`user:${userId}`).emit('female-verification:status-changed', update);
  if (activity?.reviewedAt) {
    io.to(`user:${userId}`).emit('female-verification:reviewed', {
      status,
      reviewedAt: activity.reviewedAt,
    });
  }
  if (activity?.submittedAt) {
    for (const reviewer of dataStore.listUsers()) {
      if (reviewer.role === 'OWNER' || reviewer.role === 'ADMIN') {
        io.to(`user:${reviewer.id}`).emit(
          'female-verification:submission-received',
          { submittedAt: activity.submittedAt },
        );
      }
    }
  }
  if (user?.gender === 'WOMAN' && user.profilePrivacy?.showGender !== false) {
    io.emit('female-verification:status-changed', update);
  }
}

export function createFemaleVerificationRouter(io: Server): Router {
  const router = Router();

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!req.auth || req.auth.isGuest) {
      res.status(403).json({ error: 'A registered account is required' });
      return;
    }
    const user = dataStore.getUserById(req.auth.sub);
    if (!user || user.gender !== 'WOMAN') {
      res.status(403).json({ error: 'This verification is not available for this account' });
      return;
    }
    res.json({
      status: user.femaleVerificationStatus ?? 'unverified',
      submittedAt: user.femaleVerificationSubmittedAt,
      reviewedAt: user.femaleVerificationReviewedAt,
      reviewNote: user.femaleVerificationReviewNote,
    });
  });

  router.post('/challenge', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!req.auth || !isFemaleAccount(req)) {
      res.status(403).json({ error: 'Female account verification is not available for this account' });
      return;
    }
    const parsedRequest = challengeRequestSchema.safeParse(req.body ?? {});
    if (!parsedRequest.success) {
      res.status(400).json({ error: 'Language must be en or ta' });
      return;
    }
    const language = parsedRequest.data.language;
    const user = dataStore.getUserById(req.auth.sub);
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    if (user.femaleVerificationStatus === 'verified') {
      res.status(409).json({ error: 'This account is already verified' });
      return;
    }
    if (user.femaleVerificationStatus === 'pending') {
      res.status(409).json({ error: 'Your voice check is waiting for review' });
      return;
    }

    const now = Date.now();
    const activeChallenge = user.femaleVerificationChallenge;
    if (activeChallenge && Date.parse(activeChallenge.expiresAt) > now) {
      let challenge = activeChallenge;
      if ((activeChallenge.language ?? 'en') !== language) {
        const code = Number(
          activeChallenge.text.match(/\d{3}(?!.*\d)/)?.[0] ??
            randomInt(100, 1_000),
        );
        challenge = {
          ...activeChallenge,
          text: getChallengeText(language, code),
          language,
        };
        const updated = await dataStore.updateUser(user.id, (current) => {
          current.femaleVerificationChallenge = challenge;
        });
        if (!updated) {
          res.status(404).json({ error: 'Account not found' });
          return;
        }
      }
      res.json({
        challengeId: challenge.id,
        phrase: challenge.text,
        expiresAt: challenge.expiresAt,
        language: challenge.language ?? 'en',
      });
      return;
    }
    if (
      user.femaleVerificationLastChallengeAt &&
      now - Date.parse(user.femaleVerificationLastChallengeAt) < 20_000
    ) {
      res.status(429).json({ error: 'Please wait a moment before requesting another phrase' });
      return;
    }

    const code = randomInt(100, 1_000);
    const challenge = {
      id: randomUUID(),
      text: getChallengeText(language, code),
      expiresAt: new Date(now + 5 * 60_000).toISOString(),
      language,
    };
    const updated = await dataStore.updateUser(user.id, (current) => {
      current.femaleVerificationChallenge = challenge;
      current.femaleVerificationLastChallengeAt = new Date(now).toISOString();
    });
    if (!updated) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json({
      challengeId: challenge.id,
      phrase: challenge.text,
      expiresAt: challenge.expiresAt,
      language,
    });
  });

  router.post('/submission', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!req.auth || !isFemaleAccount(req)) {
      res.status(403).json({ error: 'Female account verification is not available for this account' });
      return;
    }
    const parsed = voiceSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid voice recording',
      });
      return;
    }
    const user = dataStore.getUserById(req.auth.sub);
    const challenge = user?.femaleVerificationChallenge;
    if (!user || !challenge) {
      res.status(409).json({ error: 'Request a fresh voice phrase before submitting' });
      return;
    }
    if (
      challenge.id !== parsed.data.challengeId ||
      Date.parse(challenge.expiresAt) <= Date.now()
    ) {
      res.status(400).json({ error: 'That voice phrase has expired; request a new one' });
      return;
    }
    const audio = Buffer.from(parsed.data.audioBase64, 'base64');
    if (
      audio.length < 2_000 ||
      audio.length > 256_000 ||
      audio.toString('base64').replace(/=+$/, '') !==
        parsed.data.audioBase64.replace(/=+$/, '')
    ) {
      res.status(400).json({ error: 'Recording must be between 2 KB and 256 KB' });
      return;
    }
    if (!matchesAudioContainer(parsed.data.mimeType, audio)) {
      res.status(400).json({ error: 'Please submit a valid browser audio recording' });
      return;
    }

    let submission;
    try {
      submission = await dataStore.createFemaleVoiceVerificationSubmission({
        userId: user.id,
        username: user.username,
        challengeId: challenge.id,
        challengeText: challenge.text,
        audioBase64: parsed.data.audioBase64,
        mimeType: parsed.data.mimeType,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('already pending')
      ) {
        res.status(409).json({ error: 'A voice check is already waiting for review' });
        return;
      }
      throw error;
    }

    emitVerificationStatus(io, user.id, 'pending', {
      submittedAt: submission.submittedAt,
    });
    res.status(201).json({
      status: 'pending',
      submittedAt: submission.submittedAt,
    });
  });

  router.get('/pending', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!isVerificationReviewer(req)) {
      res.status(403).json({ error: 'Owner or admin access is required' });
      return;
    }
    res.json({
      submissions: dataStore.listPendingFemaleVoiceVerificationSubmissions(),
    });
  });

  router.post('/:submissionId/review', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!isVerificationReviewer(req)) {
      res.status(403).json({ error: 'Owner or admin access is required' });
      return;
    }
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Invalid review decision',
      });
      return;
    }
    const submission = dataStore
      .listPendingFemaleVoiceVerificationSubmissions()
      .find((item) => item.id === req.params.submissionId);
    if (!submission) {
      res.status(404).json({ error: 'Pending voice check not found' });
      return;
    }
    if (submission.userId === req.auth!.sub) {
      res.status(403).json({ error: 'You cannot review your own verification' });
      return;
    }

    const reviewed = await dataStore.reviewFemaleVoiceVerificationSubmission(
      submission.id,
      req.auth!.sub,
      req.auth!.username,
      parsed.data.decision === 'approve',
      parsed.data.note,
    );
    if (!reviewed) {
      res.status(409).json({ error: 'This voice check has already been reviewed' });
      return;
    }
    const status: FemaleVerificationStatus =
      parsed.data.decision === 'approve' ? 'verified' : 'unverified';
    emitVerificationStatus(io, submission.userId, status, {
      reviewedAt: reviewed.reviewedAt,
    });
    res.json({
      submission: reviewed,
      status,
      user: dataStore.getPublicUserSummaryById(submission.userId),
    });
  });

  return router;
}
