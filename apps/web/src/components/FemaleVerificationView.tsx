import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Languages,
  Mic,
  RefreshCw,
  ShieldCheck,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  FemaleVerificationLanguage,
  FemaleVerificationStatus,
  SessionState,
} from '../types';
import { apiRequest } from '../lib/api';
import './FemaleVerificationView.css';

interface VoiceChallenge {
  challengeId: string;
  phrase: string;
  expiresAt: string;
  language: FemaleVerificationLanguage;
}

interface VerificationStatusResponse {
  status: FemaleVerificationStatus;
  submittedAt?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

interface ReviewSubmission {
  id: string;
  userId: string;
  username: string;
  challengeText: string;
  audioBase64?: string;
  mimeType: string;
  submittedAt: string;
}

const REVIEWER_ROLES = new Set(['OWNER', 'ADMIN']);

const verificationCopy = {
  en: {
    eyebrow: 'ACCOUNT SAFETY',
    title: 'Female account verification',
    intro:
      "A live voice challenge helps reviewers check that a real person completed the request. Voice alone cannot prove someone's gender.",
    statusVerified: 'Verified',
    statusPending: 'Waiting for review',
    statusUnverified: 'Unverified',
    statusVerifiedDescription: 'Your account verification is complete.',
    statusPendingDescription: 'An owner or admin will review your voice check.',
    statusUnverifiedDescription: 'Complete the voice check to request verification.',
    privacy:
      'Your short recording is visible only to the owner/admin review team and is deleted after a decision. It is not shown on your profile. The voice check does not prove gender.',
    consent:
      'I consent to recording and owner/admin review of my short voice response.',
    reviewNote: 'Review note:',
    getPhrase: 'Get a random phrase',
    loadingPhrase: 'Getting phrase…',
    readPhrase: 'Read this phrase aloud in one recording',
    expires: 'Expires',
    startRecording: 'Start recording',
    stopRecording: 'Stop recording',
    recordAgain: 'Record again',
    submit: 'Submit for review',
    submitting: 'Submitting…',
    warning:
      'Not completing the check keeps your account unverified. Evidence of deliberate impersonation or fraud may lead to account action after review; a failed recording alone does not automatically ban you.',
    notAvailable:
      'This verification page is available only to registered accounts that selected Woman.',
    languageButton: 'தமிழ்',
    languageLabel: 'Read these instructions in Tamil',
    submittedNotice: 'Your voice check is waiting for owner/admin review.',
  },
  ta: {
    eyebrow: 'கணக்கு பாதுகாப்பு',
    title: 'பெண் கணக்கு சரிபார்ப்பு',
    intro:
      'இந்த நேரடி குரல் சவால், கோரிக்கையை உண்மையான நபர் செய்தாரா என்பதை மதிப்பாய்வாளர்கள் சரிபார்க்க உதவும். குரலை மட்டும் வைத்து ஒருவரின் பாலினத்தை உறுதிப்படுத்த முடியாது.',
    statusVerified: 'சரிபார்க்கப்பட்டது',
    statusPending: 'மதிப்பாய்வுக்காக காத்திருக்கிறது',
    statusUnverified: 'சரிபார்க்கப்படவில்லை',
    statusVerifiedDescription: 'உங்கள் கணக்கு சரிபார்ப்பு முடிந்தது.',
    statusPendingDescription:
      'உரிமையாளர் அல்லது நிர்வாகி உங்கள் குரல் பதிவை மதிப்பாய்வு செய்வார்.',
    statusUnverifiedDescription:
      'சரிபார்ப்பைக் கோர குரல் பதிவைச் சமர்ப்பிக்கவும்.',
    privacy:
      'உங்கள் குறுகிய குரல் பதிவு உரிமையாளர்/நிர்வாகி மதிப்பாய்வுக் குழுவுக்கு மட்டுமே தெரியும்; முடிவு எடுத்த பிறகு அது நீக்கப்படும். அது உங்கள் சுயவிவரத்தில் காட்டப்படாது. குரல் சோதனை பாலினத்தை உறுதிப்படுத்தாது.',
    consent:
      'எனது குறுகிய குரல் பதிலைப் பதிவு செய்து, உரிமையாளர்/நிர்வாகி மதிப்பாய்வு செய்வதற்கு நான் ஒப்புக்கொள்கிறேன்.',
    reviewNote: 'மதிப்பாய்வுக் குறிப்பு:',
    getPhrase: 'சீரற்ற வாக்கியத்தைப் பெறுக',
    loadingPhrase: 'வாக்கியத்தைப் பெறுகிறது…',
    readPhrase: 'இந்த வாக்கியத்தை ஒரே பதிவில் சத்தமாக வாசிக்கவும்',
    expires: 'காலாவதியாகும் நேரம்',
    startRecording: 'பதிவைத் தொடங்கவும்',
    stopRecording: 'பதிவை நிறுத்தவும்',
    recordAgain: 'மீண்டும் பதிவு செய்யவும்',
    submit: 'மதிப்பாய்வுக்குச் சமர்ப்பிக்கவும்',
    submitting: 'சமர்ப்பிக்கிறது…',
    warning:
      'சரிபார்ப்பை முடிக்காவிட்டால் உங்கள் கணக்கு சரிபார்க்கப்படாத நிலையிலேயே இருக்கும். தோல்வியடைந்த பதிவு மட்டும் தானாகத் தடை செய்யாது; திட்டமிட்ட போலி அடையாளம் அல்லது மோசடிக்கான ஆதாரம் மதிப்பாய்வுக்குப் பிறகு கணக்கு நடவடிக்கைக்கு வழிவகுக்கலாம்.',
    notAvailable:
      'பெண் எனத் தேர்ந்தெடுத்துப் பதிவு செய்த கணக்குகளுக்கு மட்டுமே இந்தச் சரிபார்ப்புப் பக்கம் கிடைக்கும்.',
    languageButton: 'English',
    languageLabel: 'Read these instructions in English',
    submittedNotice:
      'உங்கள் குரல் பதிவு உரிமையாளர்/நிர்வாகி மதிப்பாய்வுக்காகக் காத்திருக்கிறது.',
  },
} satisfies Record<FemaleVerificationLanguage, Record<string, string>>;

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the voice recording.'));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the voice recording.'));
        return;
      }
      const base64 = reader.result.split(',')[1];
      if (!base64) {
        reject(new Error('Could not encode the voice recording.'));
        return;
      }
      resolve(base64);
    };
    reader.readAsDataURL(blob);
  });
}

export function FemaleVerificationView({
  session,
  initialLanguage,
  onLanguageChanged,
  onVerificationViewed,
  onStatusChanged,
  onNotify,
}: {
  session: SessionState;
  initialLanguage: FemaleVerificationLanguage;
  onLanguageChanged: (language: FemaleVerificationLanguage) => void;
  onVerificationViewed: (activity: {
    reviewedAt?: string;
    pendingSubmittedAt?: string;
  }) => void;
  onStatusChanged: (
    userId: string,
    status: FemaleVerificationStatus,
  ) => void;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
}) {
  const isReviewer = REVIEWER_ROLES.has(session.user.role);
  const canSubmit = !session.isGuest && session.user.gender === 'WOMAN';
  const [language, setLanguage] =
    useState<FemaleVerificationLanguage>(initialLanguage);
  const copy = verificationCopy[language];
  const [status, setStatus] = useState<FemaleVerificationStatus>(
    session.user.femaleVerificationStatus ?? 'unverified',
  );
  const [statusDetails, setStatusDetails] =
    useState<VerificationStatusResponse | null>(null);
  const [challenge, setChallenge] = useState<VoiceChallenge | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isRequestingChallenge, setIsRequestingChallenge] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pageError, setPageError] = useState('');
  const [reviewSubmissions, setReviewSubmissions] = useState<
    ReviewSubmission[]
  >([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!canSubmit) return;
    let active = true;
    apiRequest<VerificationStatusResponse>('/api/verification/me', {
      token: session.token,
    })
      .then((response) => {
        if (!active) return;
        setStatusDetails(response);
        setStatus(response.status);
        onStatusChanged(session.user.id, response.status);
        onVerificationViewed({ reviewedAt: response.reviewedAt });
      })
      .catch((error: unknown) => {
        if (active) setPageError(getErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [
    canSubmit,
    onStatusChanged,
    onVerificationViewed,
    session.token,
    session.user.id,
  ]);

  useEffect(() => {
    if (!isReviewer) return;
    let active = true;
    apiRequest<{ submissions: ReviewSubmission[] }>(
      '/api/verification/pending',
      { token: session.token },
    )
      .then(({ submissions }) => {
        if (!active) return;
        setReviewSubmissions(submissions);
        onVerificationViewed({
          pendingSubmittedAt: submissions
            .map((submission) => submission.submittedAt)
            .sort()
            .pop(),
        });
      })
      .catch((error: unknown) => {
        if (active) setReviewError(getErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [isReviewer, onVerificationViewed, session.token]);

  useEffect(
    () => () => {
      if (recordingTimerRef.current !== null) {
        window.clearTimeout(recordingTimerRef.current);
      }
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function requestChallenge(
    requestedLanguage: FemaleVerificationLanguage = language,
  ) {
    setIsRequestingChallenge(true);
    setPageError('');
    setRecordedBlob(null);
    try {
      const response = await apiRequest<VoiceChallenge>(
        '/api/verification/challenge',
        {
          method: 'POST',
          token: session.token,
          body: { language: requestedLanguage },
        },
      );
      setChallenge(response);
      setLanguage(response.language);
      onLanguageChanged(response.language);
    } catch (error) {
      setPageError(getErrorMessage(error));
    } finally {
      setIsRequestingChallenge(false);
    }
  }

  function toggleLanguage() {
    const nextLanguage = language === 'en' ? 'ta' : 'en';
    setLanguage(nextLanguage);
    onLanguageChanged(nextLanguage);
    if (challenge) {
      setChallenge(null);
      void requestChallenge(nextLanguage);
    }
  }

  async function startRecording() {
    setPageError('');
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setPageError('This browser does not support microphone recording.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferredMimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
        'audio/aac',
        'audio/wav',
      ].find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
      const recorder = new MediaRecorder(
        stream,
        preferredMimeType
          ? { mimeType: preferredMimeType, audioBitsPerSecond: 24_000 }
          : { audioBitsPerSecond: 24_000 },
      );
      chunksRef.current = [];
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      });
      recorder.addEventListener('stop', () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        setRecordedBlob(blob);
        setIsRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        if (recordingTimerRef.current !== null) {
          window.clearTimeout(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
      });
      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 10_000);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setPageError(
        error instanceof Error && error.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow microphone access to record the phrase.'
          : getErrorMessage(error),
      );
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  }

  async function submitRecording() {
    if (!challenge || !recordedBlob || isSubmitting) return;
    setIsSubmitting(true);
    setPageError('');
    try {
      const audioBase64 = await readBlobAsBase64(recordedBlob);
      const mimeType = recordedBlob.type.split(';')[0];
      const response = await apiRequest<{
        status: 'pending';
        submittedAt: string;
      }>('/api/verification/submission', {
        method: 'POST',
        token: session.token,
        body: {
          challengeId: challenge.challengeId,
          audioBase64,
          mimeType,
        },
      });
      setStatus(response.status);
      setStatusDetails({
        status: response.status,
        submittedAt: response.submittedAt,
      });
      setChallenge(null);
      setRecordedBlob(null);
      onStatusChanged(session.user.id, response.status);
      onNotify(copy.submittedNotice);
    } catch (error) {
      setPageError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function reviewSubmission(
    submission: ReviewSubmission,
    decision: 'approve' | 'reject',
  ) {
    setReviewingId(submission.id);
    setReviewError('');
    try {
      const response = await apiRequest<{
        status: FemaleVerificationStatus;
      }>(`/api/verification/${encodeURIComponent(submission.id)}/review`, {
        method: 'POST',
        token: session.token,
        body: {
          decision,
          note: reviewNotes[submission.id] ?? '',
        },
      });
      setReviewSubmissions((current) =>
        current.filter((item) => item.id !== submission.id),
      );
      onStatusChanged(submission.userId, response.status);
      onNotify(
        `${submission.username}'s voice check was ${decision === 'approve' ? 'approved' : 'rejected'}.`,
      );
    } catch (error) {
      setReviewError(getErrorMessage(error));
    } finally {
      setReviewingId(null);
    }
  }

  return (
    <section
      className="female-verification-view"
      lang={language === 'ta' ? 'ta' : 'en'}
    >
      <header className="female-verification-header">
        <div className="female-verification-header-icon">
          <ShieldCheck size={21} />
        </div>
        <div className="female-verification-header-copy">
          <span className="female-verification-eyebrow">
            {canSubmit ? copy.eyebrow : 'ACCOUNT SAFETY'}
          </span>
          <h2>{canSubmit ? copy.title : 'Female account verification'}</h2>
          <p>
            {canSubmit
              ? copy.intro
              : 'A live voice challenge helps reviewers check that a real person completed the request. Voice alone cannot prove someone’s gender.'}
          </p>
        </div>
        {canSubmit && (
          <button
            type="button"
            className="female-verification-language-toggle"
            onClick={toggleLanguage}
            aria-label={copy.languageLabel}
            title={copy.languageLabel}
          >
            <Languages size={16} />
            {copy.languageButton}
          </button>
        )}
      </header>

      {canSubmit && (
        <section className="female-verification-card">
          <div className={`female-verification-status is-${status}`}>
            {status === 'verified' ? (
              <CheckCircle2 size={19} />
            ) : status === 'pending' ? (
              <Clock3 size={19} />
            ) : (
              <AlertTriangle size={19} />
            )}
            <div>
              <strong>
                {status === 'verified'
                  ? copy.statusVerified
                  : status === 'pending'
                    ? copy.statusPending
                    : copy.statusUnverified}
              </strong>
              <span>
                {status === 'verified'
                  ? copy.statusVerifiedDescription
                  : status === 'pending'
                    ? copy.statusPendingDescription
                    : copy.statusUnverifiedDescription}
              </span>
            </div>
          </div>

          <p className="female-verification-privacy">{copy.privacy}</p>
          {status !== 'verified' && status !== 'pending' && (
            <label className="female-verification-consent">
              <input
                type="checkbox"
                checked={voiceConsent}
                onChange={(event) => setVoiceConsent(event.target.checked)}
              />
              <span>{copy.consent}</span>
            </label>
          )}

          {statusDetails?.reviewNote && status === 'unverified' && (
            <div className="female-verification-review-note">
              {copy.reviewNote} {statusDetails.reviewNote}
            </div>
          )}

          {status !== 'verified' && status !== 'pending' && (
            <>
              {!challenge ? (
                <button
                  type="button"
                  className="female-verification-primary"
                  onClick={() => void requestChallenge()}
                  disabled={!voiceConsent || isRequestingChallenge}
                >
                  <Mic size={16} />
                  {isRequestingChallenge
                    ? copy.loadingPhrase
                    : copy.getPhrase}
                </button>
              ) : (
                <div className="female-verification-challenge">
                  <div className="female-verification-phrase">
                    <span>{copy.readPhrase}</span>
                    <strong>{challenge.phrase}</strong>
                    <small>
                      {copy.expires}{' '}
                      {new Date(challenge.expiresAt).toLocaleTimeString()}
                    </small>
                  </div>
                  <div className="female-verification-actions">
                    {isRecording ? (
                      <button
                        type="button"
                        className="female-verification-primary is-recording"
                        onClick={stopRecording}
                      >
                        <Square size={15} fill="currentColor" />
                        {copy.stopRecording}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="female-verification-primary"
                        onClick={() => void startRecording()}
                        disabled={Boolean(recordedBlob)}
                      >
                        <Mic size={16} />
                        {copy.startRecording}
                      </button>
                    )}
                    {recordedBlob && !isRecording && (
                      <button
                        type="button"
                        className="female-verification-secondary"
                        onClick={() => setRecordedBlob(null)}
                      >
                        <RefreshCw size={15} />
                        {copy.recordAgain}
                      </button>
                    )}
                    {recordedBlob && !isRecording && (
                      <button
                        type="button"
                        className="female-verification-primary"
                        onClick={() => void submitRecording()}
                        disabled={isSubmitting}
                      >
                        <ShieldCheck size={16} />
                        {isSubmitting ? copy.submitting : copy.submit}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <p className="female-verification-warning">{copy.warning}</p>
          {pageError && (
            <p className="female-verification-error" role="alert">
              {pageError}
            </p>
          )}
        </section>
      )}

      {!canSubmit && !isReviewer && (
        <div className="female-verification-card">
          {copy.notAvailable}
        </div>
      )}

      {isReviewer && (
        <section className="female-verification-review-section">
          <div className="female-verification-review-heading">
            <div>
              <span className="female-verification-eyebrow">
                OWNER / ADMIN
              </span>
              <h3>Pending voice checks</h3>
            </div>
            <button
              type="button"
              className="female-verification-refresh"
              onClick={() => {
                setReviewError('');
                void apiRequest<{ submissions: ReviewSubmission[] }>(
                  '/api/verification/pending',
                  { token: session.token },
                )
                  .then((response) =>
                    setReviewSubmissions(response.submissions),
                  )
                  .catch((error: unknown) =>
                    setReviewError(getErrorMessage(error)),
                  );
              }}
              aria-label="Refresh pending voice checks"
              title="Refresh"
            >
              <RefreshCw size={16} />
            </button>
          </div>
          {reviewError && (
            <p className="female-verification-error" role="alert">
              {reviewError}
            </p>
          )}
          {reviewSubmissions.length === 0 ? (
            <div className="female-verification-empty">
              No voice checks are waiting for review.
            </div>
          ) : (
            <div className="female-verification-review-list">
              {reviewSubmissions.map((submission) => (
                <article
                  className="female-verification-review-card"
                  key={submission.id}
                >
                  <div className="female-verification-review-user">
                    <strong>{submission.username}</strong>
                    <time dateTime={submission.submittedAt}>
                      {new Date(submission.submittedAt).toLocaleString()}
                    </time>
                  </div>
                  <div className="female-verification-review-phrase">
                    Challenge: {submission.challengeText}
                  </div>
                  {submission.audioBase64 && (
                    <audio
                      controls
                      preload="none"
                      src={`data:${submission.mimeType};base64,${submission.audioBase64}`}
                    >
                      Audio playback is not supported by this browser.
                    </audio>
                  )}
                  <label className="female-verification-note-label">
                    Optional review note
                    <textarea
                      maxLength={500}
                      value={reviewNotes[submission.id] ?? ''}
                      onChange={(event) =>
                        setReviewNotes((current) => ({
                          ...current,
                          [submission.id]: event.target.value,
                        }))
                      }
                      placeholder="Explain what needs correction if rejecting"
                    />
                  </label>
                  <p className="female-verification-review-guidance">
                    Check that the recording follows the random phrase and
                    appears to be a genuine response. Voice does not establish
                    gender; do not judge approval by pitch or accent.
                  </p>
                  <div className="female-verification-review-actions">
                    <button
                      type="button"
                      className="female-verification-approve"
                      onClick={() =>
                        void reviewSubmission(submission, 'approve')
                      }
                      disabled={reviewingId === submission.id}
                    >
                      <CheckCircle2 size={16} />
                      Approve
                    </button>
                    <button
                      type="button"
                      className="female-verification-reject"
                      onClick={() =>
                        void reviewSubmission(submission, 'reject')
                      }
                      disabled={reviewingId === submission.id}
                    >
                      <XCircle size={16} />
                      Reject
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
