import { useEffect, useRef, useState } from 'react';
import { BriefcaseBusiness, Mic, Square, Upload } from 'lucide-react';
import { apiRequest, apiUpload } from '../lib/api';
import type { SessionState, StaffApplicationRole } from '../types';

const MAX_RECORDING_BYTES = 10 * 1024 * 1024;
const MAX_RECORDING_SECONDS = 120;
const ROLE_LABELS: Record<StaffApplicationRole, string> = {
  ADMIN: 'Admin',
  MODERATOR: 'Moderator',
  PATROL: 'Patrol',
  RJ: 'Radio Jockey',
  DJ: 'DJ',
};
const ROLE_ORDER: StaffApplicationRole[] = [
  'ADMIN',
  'MODERATOR',
  'PATROL',
  'RJ',
  'DJ',
];

interface MyApplication {
  role: StaffApplicationRole;
  status: 'pending' | 'green_zone' | 'waiting_list' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export function StaffApplicationView({
  session,
  vacancies,
  onNotify,
}: {
  session: SessionState;
  vacancies: Record<StaffApplicationRole, number>;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
}) {
  const [selectedRole, setSelectedRole] = useState<StaffApplicationRole | ''>(
    '',
  );
  const [recordingBlob, setRecordingBlob] = useState<Blob | null>(null);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [existingApplication, setExistingApplication] =
    useState<MyApplication | null>(null);
  const [loadingApplication, setLoadingApplication] = useState(true);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingStartedAtRef = useRef(0);
  const recordingBytesRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ application: MyApplication | null }>(
      '/api/staff-applications/mine',
      { token: session.token },
    )
      .then(({ application }) => {
        if (active) setExistingApplication(application);
      })
      .catch((loadError: unknown) => {
        const message =
          loadError instanceof Error
            ? loadError.message
            : 'Unable to load your application status.';
        if (active) setError(message);
      })
      .finally(() => {
        if (active) setLoadingApplication(false);
      });
    return () => {
      active = false;
    };
  }, [session.token]);

  useEffect(() => {
    if (!recordingBlob) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(recordingBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recordingBlob]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (stopTimerRef.current !== null)
        window.clearTimeout(stopTimerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  function stopRecording() {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  }

  async function startRecording() {
    setError('');
    setRecordingBlob(null);
    setRecordingDuration(0);
    setSecondsElapsed(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const supportedTypes = [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const mimeType = supportedTypes.find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorderRef.current = recorder;
      chunksRef.current = [];
      recordingBytesRef.current = 0;
      recordingStartedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size === 0) return;
        recordingBytesRef.current += event.data.size;
        if (recordingBytesRef.current > MAX_RECORDING_BYTES) {
          setError(
            'Recording reached the 10 MB limit. Please record a shorter message.',
          );
          stopRecording();
          return;
        }
        chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const duration = Math.min(
          MAX_RECORDING_SECONDS,
          (Date.now() - recordingStartedAtRef.current) / 1000,
        );
        setRecordingDuration(duration);
        setSecondsElapsed(Math.ceil(duration));
        setIsRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (recordingBytesRef.current <= MAX_RECORDING_BYTES) {
          setRecordingBlob(
            new Blob(chunksRef.current, {
              type: recorder.mimeType || 'audio/webm',
            }),
          );
        }
      };
      recorder.onerror = () => {
        setError('The recording could not be completed. Please try again.');
        stopRecording();
      };
      recorder.start(1000);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setSecondsElapsed(
          Math.min(
            MAX_RECORDING_SECONDS,
            Math.floor((Date.now() - recordingStartedAtRef.current) / 1000),
          ),
        );
      }, 250);
      stopTimerRef.current = window.setTimeout(
        stopRecording,
        MAX_RECORDING_SECONDS * 1000,
      );
    } catch (recordingError) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError(
        recordingError instanceof Error
          ? recordingError.message
          : 'Microphone access is unavailable. Check your browser permissions.',
      );
      onNotify(
        'Microphone access is required to record an application.',
        'error',
      );
    }
  }

  async function submitApplication() {
    if (!selectedRole || !recordingBlob || isSubmitting) return;
    if (recordingBlob.size > MAX_RECORDING_BYTES) {
      setError('Recording must be 10 MB or smaller.');
      return;
    }
    const mimeType = recordingBlob.type.split(';', 1)[0] || 'audio/webm';
    const extension =
      mimeType === 'audio/ogg'
        ? 'ogg'
        : mimeType === 'audio/mp4'
          ? 'm4a'
          : mimeType === 'audio/wav'
            ? 'wav'
            : mimeType === 'audio/mpeg'
              ? 'mp3'
              : 'webm';
    const file = new File([recordingBlob], `staff-application.${extension}`, {
      type: recordingBlob.type || mimeType,
    });
    setIsSubmitting(true);
    setError('');
    try {
      await apiUpload('/api/staff-applications', file, session.token, {
        'X-Staff-Role': selectedRole,
        'X-Recording-Duration': String(recordingDuration),
      });
      setSubmitted(true);
      onNotify('Your staff application has been sent to the owner.');
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : 'Unable to send your application.';
      setError(message);
      onNotify(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }

  const openRoles = ROLE_ORDER.filter((role) => vacancies[role] > 0);

  return (
    <section className="page-scroll">
      <div className="page-container">
        <div className="card-elevated" style={{ display: 'grid', gap: 16 }}>
          <div className="card-heading">
            <BriefcaseBusiness size={22} />
            <div>
              <h2>Staff Application</h2>
              <p>
                Apply for an open role by sending the owner a short voice
                introduction.
              </p>
            </div>
          </div>
          {loadingApplication ? (
            <p className="muted-text">Checking your application status…</p>
          ) : existingApplication ? (
            <div className="staff-application-status" role="status">
              <strong>
                {existingApplication.status === 'pending'
                  ? 'Your application is awaiting owner review.'
                  : existingApplication.status === 'green_zone'
                    ? 'Your application is in the Green Zone.'
                    : existingApplication.status === 'waiting_list'
                      ? 'Your application is on the waiting list.'
                      : existingApplication.status === 'approved'
                        ? 'Your application was approved.'
                        : 'Your application was not approved.'}
              </strong>
              <span>
                Role applied for: {ROLE_LABELS[existingApplication.role]}. An
                application decision does not automatically change your account
                role.
              </span>
              {existingApplication.reviewNote && (
                <span>Owner note: {existingApplication.reviewNote}</span>
              )}
            </div>
          ) : submitted ? (
            <div className="success-message" role="status">
              Your application was received. The owner will review it and decide
              manually. Sending an application does not change your account
              role.
            </div>
          ) : openRoles.length === 0 ? (
            <p className="muted-text">
              There are no open staff roles right now.
            </p>
          ) : (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="staff-application-role">
                  Choose an open role
                </label>
                <select
                  id="staff-application-role"
                  className="input"
                  value={selectedRole}
                  disabled={isRecording || isSubmitting}
                  onChange={(event) =>
                    setSelectedRole(
                      event.target.value as StaffApplicationRole | '',
                    )
                  }
                >
                  <option value="">Select a role</option>
                  {openRoles.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]} — {vacancies[role]} open
                    </option>
                  ))}
                </select>
              </div>
              <div className="staff-application-instructions">
                <p>
                  Record why you are a good fit for the selected role. The voice
                  recording can be up to 2 minutes and must be 10 MB or smaller.
                </p>
                <p>
                  Misusing a staff role for any reason, including personal
                  matters, can result in immediate termination without prior
                  notice or warning.
                </p>
              </div>
              <div className="staff-application-recording">
                {isRecording ? (
                  <button
                    className="btn-secondary"
                    type="button"
                    onClick={stopRecording}
                  >
                    <Square size={16} />
                    Stop recording · {Math.floor(secondsElapsed / 60)}:
                    {String(secondsElapsed % 60).padStart(2, '0')} / 2:00
                  </button>
                ) : (
                  <button
                    className="btn-secondary"
                    type="button"
                    disabled={!selectedRole || isSubmitting}
                    onClick={() => void startRecording()}
                  >
                    <Mic size={16} />
                    {recordingBlob ? 'Record again' : 'Start voice recording'}
                  </button>
                )}
                {recordingBlob && previewUrl && (
                  <audio
                    controls
                    src={previewUrl}
                    aria-label="Recording preview"
                  />
                )}
              </div>
              {recordingBlob && (
                <p className="muted-text">
                  Recording ready · {recordingDuration.toFixed(1)} seconds ·{' '}
                  {(recordingBlob.size / (1024 * 1024)).toFixed(2)} MB
                </p>
              )}
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="btn-primary"
                type="button"
                disabled={!selectedRole || !recordingBlob || isSubmitting}
                onClick={() => void submitApplication()}
              >
                <Upload size={16} />
                {isSubmitting ? 'Sending…' : 'Send application'}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
