import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

interface VoiceMessageRecorderProps {
  disabled?: boolean;
  className?: string;
  onRecordingComplete: (file: File) => void;
  onRecordingStateChange?: (recording: boolean) => void;
  onError: (message: string) => void;
}

const MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

type LegacyGetUserMedia = (
  constraints: MediaStreamConstraints,
  onSuccess: (stream: MediaStream) => void,
  onError: (error: DOMException) => void,
) => void;

function requestMicrophoneStream() {
  const mediaDevices = navigator.mediaDevices;
  if (mediaDevices?.getUserMedia) {
    return mediaDevices.getUserMedia({ audio: true });
  }

  const legacyNavigator = navigator as Navigator & {
    getUserMedia?: LegacyGetUserMedia;
    webkitGetUserMedia?: LegacyGetUserMedia;
    mozGetUserMedia?: LegacyGetUserMedia;
  };
  const getUserMedia =
    legacyNavigator.getUserMedia ??
    legacyNavigator.webkitGetUserMedia ??
    legacyNavigator.mozGetUserMedia;
  if (!getUserMedia) {
    return Promise.reject(
      new Error(
        'This browser does not expose microphone access. Use a recent Chrome or Edge over HTTPS or localhost.',
      ),
    );
  }

  return new Promise<MediaStream>((resolve, reject) => {
    getUserMedia.call(navigator, { audio: true }, resolve, reject);
  });
}

function getRecordingMimeType() {
  return MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function getRecordingExtension(mimeType: string) {
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4')) return 'm4a';
  return 'webm';
}

function getRecordingError(error: unknown) {
  const name =
    error instanceof DOMException
      ? error.name
      : typeof error === 'object' && error && 'name' in error
        ? String(error.name)
        : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone access was denied. Allow microphone access for this site, then try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found. Connect or enable a microphone, then try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone is unavailable or in use by another app.';
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Could not start voice recording.';
}

export function VoiceMessageRecorder({
  disabled = false,
  className,
  onRecordingComplete,
  onRecordingStateChange,
  onError,
}: VoiceMessageRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const onRecordingCompleteRef = useRef(onRecordingComplete);
  const onRecordingStateChangeRef = useRef(onRecordingStateChange);
  const onErrorRef = useRef(onError);
  onRecordingCompleteRef.current = onRecordingComplete;
  onRecordingStateChangeRef.current = onRecordingStateChange;
  onErrorRef.current = onError;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function releaseStream(stream: MediaStream) {
    stream.getTracks().forEach((track) => track.stop());
    if (streamRef.current === stream) streamRef.current = null;
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === 'recording') recorder.stop();
  }

  async function startRecording() {
    if (!window.isSecureContext) {
      onError(
        'Microphone access requires HTTPS or localhost. Open YazhiChat using a secure address.',
      );
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      onError(
        'This browser cannot record audio. Update Chrome or Edge to a recent version.',
      );
      return;
    }

    setIsStarting(true);
    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    try {
      stream = await requestMicrophoneStream();
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = getRecordingMimeType();
      const recordingStream = stream;
      const activeRecorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorder = activeRecorder;
      const chunks: Blob[] = [];
      let failed = false;
      streamRef.current = recordingStream;
      recorderRef.current = activeRecorder;

      activeRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      activeRecorder.onerror = () => {
        failed = true;
        if (recorderRef.current === activeRecorder) recorderRef.current = null;
        releaseStream(recordingStream);
        if (activeRecorder.state !== 'inactive') activeRecorder.stop();
        if (mountedRef.current) {
          setIsRecording(false);
          onRecordingStateChangeRef.current?.(false);
          onErrorRef.current('Audio recording failed. Please try again.');
        }
      };
      activeRecorder.onstop = () => {
        if (recorderRef.current === activeRecorder) {
          recorderRef.current = null;
        }
        releaseStream(recordingStream);
        if (!mountedRef.current) return;
        setIsRecording(false);
        onRecordingStateChangeRef.current?.(false);

        if (failed) return;

        const recordingType =
          activeRecorder.mimeType ||
          chunks[0]?.type ||
          mimeType ||
          'audio/webm';
        const blob = new Blob(chunks, { type: recordingType });
        if (blob.size === 0) {
          onErrorRef.current('The recording is empty.');
          return;
        }
        onRecordingCompleteRef.current(
          new File(
            [blob],
            `voice-message-${Date.now()}.${getRecordingExtension(recordingType)}`,
            { type: recordingType },
          ),
        );
      };

      activeRecorder.start(1000);
      setIsRecording(true);
      onRecordingStateChangeRef.current?.(true);
    } catch (error) {
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
        if (recorderRef.current === recorder) recorderRef.current = null;
      }
      if (stream) releaseStream(stream);
      if (mountedRef.current) {
        setIsRecording(false);
        onRecordingStateChangeRef.current?.(false);
        onErrorRef.current(getRecordingError(error));
      }
    } finally {
      if (mountedRef.current) setIsStarting(false);
    }
  }

  function toggleRecording() {
    if (isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  }

  return (
    <button
      type="button"
      className={`tool-pill composer-icon-btn composer-mic-btn ${className ?? ''} ${isRecording ? 'active' : ''}`}
      onClick={toggleRecording}
      disabled={(disabled && !isRecording) || isStarting}
      title={
        isStarting
          ? 'Requesting microphone access'
          : isRecording
            ? 'Stop voice message recording'
            : 'Record a voice message'
      }
      aria-label={
        isStarting
          ? 'Requesting microphone access'
          : isRecording
            ? 'Stop voice message recording'
            : 'Record a voice message'
      }
      aria-pressed={isRecording}
    >
      {isRecording ? <Square size={14} /> : <Mic size={16} />}
    </button>
  );
}
