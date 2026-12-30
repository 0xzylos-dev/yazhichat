import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CameraOff,
  FolderOpen,
  Image as ImageIcon,
  Music,
  Plus,
  RefreshCw,
  Video as VideoIcon,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import './WhatsAppMediaPicker.css';

interface RecentMediaEntry {
  id: string;
  file: File;
  previewUrl: string;
  kind: 'image' | 'video' | 'audio';
}

interface WhatsAppMediaPickerProps {
  open: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => void;
  onOpenGallery: () => void;
}

const LONG_PRESS_MS = 320;
const MAX_RECENT_MEDIA = 24;

// Shared in-memory recent media list across picker openings in the current session
const recentMediaCache: RecentMediaEntry[] = [];

function recordRecentMedia(file: File): RecentMediaEntry {
  const kind: RecentMediaEntry['kind'] = file.type.startsWith('video/')
    ? 'video'
    : file.type.startsWith('audio/')
      ? 'audio'
      : 'image';
  const entry: RecentMediaEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    file,
    previewUrl: URL.createObjectURL(file),
    kind,
  };
  recentMediaCache.unshift(entry);
  if (recentMediaCache.length > MAX_RECENT_MEDIA) {
    const removed = recentMediaCache.pop();
    if (removed) URL.revokeObjectURL(removed.previewUrl);
  }
  return entry;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function WhatsAppMediaPicker({
  open,
  onClose,
  onCaptureFile,
  onOpenGallery,
}: WhatsAppMediaPickerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const didLongPressRef = useRef(false);
  const dragStartYRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment',
  );
  const [flashOn, setFlashOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [galleryExpanded, setGalleryExpanded] = useState(false);
  const [recents, setRecents] = useState<RecentMediaEntry[]>(() => [
    ...recentMediaCache,
  ]);

  const stopHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    stopHoldTimer();
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraReady(false);
    setRecording(false);
    setRecordSeconds(0);
    setFlashOn(false);
  }, [stopHoldTimer]);

  useEffect(() => {
    if (!open) {
      stopStream();
      setCameraError('');
      setGalleryExpanded(false);
      return;
    }

    setRecents([...recentMediaCache]);
    let cancelled = false;
    setCameraError('');
    setCameraReady(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera preview is not supported in this browser. Use the gallery button or slider to pick any media file.',
      );
      return;
    }

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraReady(true);
      } catch {
        // Retry video-only if microphone permission was denied
        try {
          const videoOnly = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false,
          });
          if (cancelled) {
            videoOnly.getTracks().forEach((track) => track.stop());
            return;
          }
          streamRef.current = videoOnly;
          if (videoRef.current) {
            videoRef.current.srcObject = videoOnly;
            await videoRef.current.play().catch(() => undefined);
          }
          setCameraReady(true);
        } catch {
          if (!cancelled) {
            setCameraError(
              'Camera access is unavailable. You can still pick a photo, video, or audio file from your gallery.',
            );
          }
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, stopStream]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (galleryExpanded) {
          setGalleryExpanded(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, galleryExpanded, onClose]);

  async function toggleFlash() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const nextFlash = !flashOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextFlash } as MediaTrackConstraintSet],
      });
      setFlashOn(nextFlash);
    } catch {
      // Torch constraint unsupported on this device
    }
  }

  function deliverFile(file: File) {
    recordRecentMedia(file);
    setRecents([...recentMediaCache]);
    stopStream();
    onCaptureFile(file);
    onClose();
  }

  function handleCapturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        deliverFile(file);
      },
      'image/jpeg',
      0.92,
    );
  }

  function startVideoRecording() {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') return;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') return;

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : '';

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };
    recorder.onstop = () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const actualMime = recorder.mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: actualMime });
      chunksRef.current = [];
      setRecording(false);
      setRecordSeconds(0);
      if (blob.size > 0) {
        const file = new File([blob], `video-${Date.now()}.${ext}`, {
          type: actualMime.split(';')[0] || `video/${ext}`,
        });
        deliverFile(file);
      }
    };

    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
    setRecordSeconds(0);
    timerRef.current = window.setInterval(() => {
      setRecordSeconds((prev) => prev + 1);
    }, 1000);
  }

  function stopVideoRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  function handleShutterPointerDown() {
    if (!cameraReady) return;
    didLongPressRef.current = false;
    stopHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      didLongPressRef.current = true;
      startVideoRecording();
    }, LONG_PRESS_MS);
  }

  function handleShutterPointerUp() {
    stopHoldTimer();
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      stopVideoRecording();
    } else if (cameraReady && !recording) {
      handleCapturePhoto();
    }
  }

  function handleShutterPointerCancel() {
    stopHoldTimer();
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      stopVideoRecording();
    }
  }

  function handleGalleryClick() {
    stopStream();
    onClose();
    onOpenGallery();
  }

  function handleHandlePointerDown(event: React.PointerEvent) {
    dragStartYRef.current = event.clientY;
  }

  function handleHandlePointerUp(event: React.PointerEvent) {
    if (dragStartYRef.current === null) return;
    const deltaY = event.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (deltaY < -30) {
      setGalleryExpanded(true);
    }
  }

  if (!open) return null;

  return createPortal(
    <div
      className="wa-media-picker"
      role="dialog"
      aria-modal="true"
      aria-label="Camera and media picker"
    >
      <div className="wa-media-picker-stage">
        <div className="wa-media-picker-topbar">
          <button
            type="button"
            className="wa-media-picker-circle-btn"
            onClick={onClose}
            aria-label="Close camera"
          >
            <X size={20} aria-hidden="true" />
          </button>

          {recording && (
            <div className="wa-media-picker-rec-badge" role="status">
              <span className="wa-media-picker-rec-dot" aria-hidden="true" />
              <span>{formatDuration(recordSeconds)}</span>
            </div>
          )}

          <button
            type="button"
            className="wa-media-picker-circle-btn"
            onClick={() => void toggleFlash()}
            disabled={!cameraReady || facingMode === 'user'}
            aria-label={flashOn ? 'Turn off flash' : 'Turn on flash'}
          >
            {flashOn ? (
              <Zap size={19} aria-hidden="true" />
            ) : (
              <ZapOff size={19} aria-hidden="true" />
            )}
          </button>
        </div>

        {cameraError ? (
          <div className="wa-media-picker-fallback">
            <CameraOff size={36} aria-hidden="true" />
            <p>{cameraError}</p>
            <button
              type="button"
              className="wa-media-picker-fallback-btn"
              onClick={handleGalleryClick}
            >
              Open Gallery / Files
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            className={`wa-media-picker-video${facingMode === 'user' ? ' is-mirrored' : ''}`}
            playsInline
            muted
            autoPlay
          />
        )}

        {/* Quick-pick horizontal media slider */}
        {!recording && (
          <div className="wa-media-strip-wrap">
            <button
              type="button"
              className="wa-media-strip-handle-btn"
              onClick={() => setGalleryExpanded(true)}
              onPointerDown={handleHandlePointerDown}
              onPointerUp={handleHandlePointerUp}
              aria-label="Drag up to expand recent media"
              title="Tap or swipe up for Recents"
            >
              <span className="wa-media-strip-handle" />
            </button>
            <div className="wa-media-strip" role="list" aria-label="Quick pick media">
              <button
                type="button"
                className="wa-media-thumb-btn wa-media-thumb-add"
                onClick={handleGalleryClick}
                aria-label="Browse all media"
              >
                <Plus size={20} aria-hidden="true" />
                <span>Browse</span>
              </button>
              {recents.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className="wa-media-thumb-btn"
                  onClick={() => deliverFile(item.file)}
                  aria-label={`Select ${item.file.name}`}
                >
                  {item.kind === 'image' ? (
                    <img src={item.previewUrl} alt={item.file.name} />
                  ) : item.kind === 'video' ? (
                    <>
                      <video src={item.previewUrl} muted playsInline />
                      <span className="wa-media-thumb-badge">
                        <VideoIcon size={11} aria-hidden="true" />
                      </span>
                    </>
                  ) : (
                    <Music size={22} aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="wa-media-picker-bottom">
        <div className="wa-media-picker-controls">
          <div className="wa-media-picker-side-actions">
            <button
              type="button"
              className="wa-media-picker-circle-btn"
              onClick={() => setGalleryExpanded(true)}
              aria-label="Open recent media grid"
              title="Recent media"
            >
              <ImageIcon size={20} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            className={`wa-media-picker-shutter${recording ? ' is-recording' : ''}`}
            disabled={!cameraReady}
            onPointerDown={handleShutterPointerDown}
            onPointerUp={handleShutterPointerUp}
            onPointerCancel={handleShutterPointerCancel}
            onPointerLeave={handleShutterPointerCancel}
            aria-label={
              recording
                ? 'Release to stop recording video'
                : 'Tap to capture photo, hold to record video'
            }
          >
            <span className="wa-media-picker-shutter-core" />
          </button>

          <div className="wa-media-picker-side-actions is-right">
            <button
              type="button"
              className="wa-media-picker-circle-btn"
              onClick={() =>
                setFacingMode((current) =>
                  current === 'environment' ? 'user' : 'environment',
                )
              }
              disabled={!cameraReady || recording}
              aria-label="Switch camera"
              title="Switch camera"
            >
              <RefreshCw size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="wa-media-picker-hint">
          {recording
            ? 'Release to finish recording video'
            : 'Tap for photo · Hold for video'}
        </p>
      </div>

      {/* Expandable Recents Gallery Sheet */}
      {galleryExpanded && (
        <div
          className="wa-media-gallery-sheet"
          role="dialog"
          aria-label="Recent media"
        >
          <div className="wa-media-gallery-header">
            <button
              type="button"
              className="wa-media-picker-circle-btn"
              onClick={() => setGalleryExpanded(false)}
              aria-label="Close recent media"
            >
              <X size={20} aria-hidden="true" />
            </button>
            <span className="wa-media-gallery-title">Recents</span>
            <button
              type="button"
              className="wa-media-picker-circle-btn"
              onClick={handleGalleryClick}
              aria-label="Browse device files"
              title="Browse device files"
            >
              <FolderOpen size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="wa-media-gallery-body">
            {recents.length === 0 ? (
              <div className="wa-media-gallery-empty">
                <ImageIcon size={36} aria-hidden="true" />
                <p>
                  No recent media in this session yet. Tap the folder button to
                  pick any photo, video, or audio file from your device.
                </p>
              </div>
            ) : (
              <div className="wa-media-gallery-grid">
                {recents.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className="wa-media-gallery-tile"
                    onClick={() => deliverFile(item.file)}
                    aria-label={`Select ${item.file.name}`}
                  >
                    {item.kind === 'image' ? (
                      <img src={item.previewUrl} alt={item.file.name} />
                    ) : item.kind === 'video' ? (
                      <>
                        <video src={item.previewUrl} muted playsInline />
                        <span className="wa-media-thumb-badge">
                          <VideoIcon size={11} aria-hidden="true" />
                        </span>
                      </>
                    ) : (
                      <Music size={28} aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              className="wa-media-gallery-fab"
              onClick={handleGalleryClick}
              aria-label="Browse all device files"
              title="Browse all files"
            >
              <FolderOpen size={22} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
