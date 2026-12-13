import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  FastForward,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Rewind,
  Volume2,
  Video,
  X,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import {
  clearChatMedia,
  setChatMediaMinimized,
  stopChatMedia,
  useChatMediaSnapshot,
  type ActiveChatMedia,
  type ChatMediaKind,
} from '../lib/chatMediaPlayback';

interface PlaybackProgress {
  currentTime: number;
  duration: number;
  playing: boolean;
  ended: boolean;
}

interface ControlLayout {
  headerBottom: number;
  composerTop: number;
  viewportWidth: number;
}

interface FloatingPosition {
  x: number;
  y: number;
}

interface ActiveDrag extends FloatingPosition {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
}

interface DocumentPictureInPictureApi {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
}

const EMPTY_PROGRESS: PlaybackProgress = {
  currentTime: 0,
  duration: 0,
  playing: false,
  ended: false,
};
const FLOATING_PILL_WIDTH = 52;

export function ChatMediaPlaybackControls() {
  const activeMedia = useChatMediaSnapshot();
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubeFrameRef = useRef<HTMLIFrameElement>(null);
  const pictureInPictureWindowRef = useRef<Window | null>(null);
  const youtubeReadyRef = useRef(false);
  const pendingYouTubeCommandsRef = useRef<
    Array<{ func: string; args: unknown[] }>
  >([]);
  const dragRef = useRef<ActiveDrag | null>(null);
  const suppressClickRef = useRef(false);
  const [floatingPosition, setFloatingPosition] =
    useState<FloatingPosition | null>(null);
  const [pictureInPictureWindow, setPictureInPictureWindow] =
    useState<Window | null>(null);
  const [pictureInPictureMode, setPictureInPictureMode] = useState<
    'document' | 'popup' | null
  >(null);
  const [pictureInPictureStart, setPictureInPictureStart] = useState<{
    mediaId: string;
    seconds: number;
  } | null>(null);
  const [pictureInPictureError, setPictureInPictureError] = useState('');
  const [layout, setLayout] = useState<ControlLayout>(() => ({
    headerBottom: 0,
    composerTop:
      typeof window === 'undefined' ? 0 : Math.max(0, window.innerHeight - 180),
    viewportWidth: typeof window === 'undefined' ? 0 : window.innerWidth,
  }));
  const [progress, setProgress] = useState<
    Record<ChatMediaKind, PlaybackProgress>
  >({
    audio: EMPTY_PROGRESS,
    video: EMPTY_PROGRESS,
  });
  const progressRef = useRef(progress);

  const audio = activeMedia.audio;
  const video = activeMedia.video;
  progressRef.current = progress;

  useEffect(() => {
    if (video || !pictureInPictureWindowRef.current) return;
    pictureInPictureWindowRef.current.close();
  }, [video]);

  useEffect(() => {
    const main = document.querySelector('.workspace-main');
    let resizeObserver: ResizeObserver | null = null;
    const updateLayout = () => {
      const topbar = document.querySelector<HTMLElement>('.workspace-topbar');
      const composer =
        document.querySelector<HTMLElement>('.composer-box') ??
        document.querySelector<HTMLElement>('.composer-wrap');
      const next = {
        headerBottom: topbar?.getBoundingClientRect().bottom ?? 0,
        composerTop:
          composer?.getBoundingClientRect().top ?? window.innerHeight - 12,
        viewportWidth: window.innerWidth,
      };
      setLayout((current) =>
        Math.abs(current.headerBottom - next.headerBottom) < 1 &&
        Math.abs(current.composerTop - next.composerTop) < 1 &&
        current.viewportWidth === next.viewportWidth
          ? current
          : next,
      );
    };

    updateLayout();
    window.addEventListener('resize', updateLayout);
    resizeObserver = new ResizeObserver(updateLayout);
    if (main) resizeObserver.observe(main);
    const mutationObserver = new MutationObserver(updateLayout);
    if (main)
      mutationObserver.observe(main, {
        attributes: true,
        attributeFilter: ['class', 'style'],
        childList: true,
        subtree: true,
      });

    return () => {
      window.removeEventListener('resize', updateLayout);
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    const element = audioRef.current;
    if (!audio || audio.provider !== 'file' || !element) return;
    const timer = window.setInterval(() => {
      const duration = Number.isFinite(element.duration) ? element.duration : 0;
      setPlaybackState('audio', {
        currentTime: element.currentTime || 0,
        duration,
        playing: !element.paused && !element.ended,
        ended: element.ended,
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [audio]);

  useEffect(() => {
    const element = videoRef.current;
    if (!video || video.provider !== 'file' || !element) return;
    const timer = window.setInterval(() => {
      const duration = Number.isFinite(element.duration) ? element.duration : 0;
      setPlaybackState('video', {
        currentTime: element.currentTime || 0,
        duration,
        playing: !element.paused && !element.ended,
        ended: element.ended,
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [video]);

  useEffect(() => {
    const media = audio;
    const element = audioRef.current;
    setProgress((current) => ({ ...current, audio: EMPTY_PROGRESS }));
    if (!media || media.provider !== 'file' || !element) return;

    let active = true;
    element.currentTime = 0;
    void element.play().then(
      () => {
        if (active) {
          setProgress((current) => ({
            ...current,
            audio: { ...current.audio, playing: true, ended: false },
          }));
        }
      },
      () => {
        if (active) {
          setProgress((current) => ({
            ...current,
            audio: { ...current.audio, playing: false },
          }));
        }
      },
    );
    return () => {
      active = false;
      element.pause();
      element.currentTime = 0;
    };
  }, [audio]);

  useEffect(() => {
    const media = video;
    const element = videoRef.current;
    setProgress((current) => ({ ...current, video: EMPTY_PROGRESS }));
    if (!media || media.provider !== 'file' || !element) return;

    let active = true;
    element.currentTime = 0;
    void element.play().then(
      () => {
        if (active) {
          setProgress((current) => ({
            ...current,
            video: { ...current.video, playing: true, ended: false },
          }));
        }
      },
      () => {
        if (active) {
          setProgress((current) => ({
            ...current,
            video: { ...current.video, playing: false },
          }));
        }
      },
    );
    return () => {
      active = false;
      element.pause();
      element.currentTime = 0;
    };
  }, [video]);

  useEffect(() => {
    if (!video || video.provider !== 'youtube') return;
    youtubeReadyRef.current = false;
    pendingYouTubeCommandsRef.current = [];
    setProgress((current) => ({
      ...current,
      video: { currentTime: 0, duration: 0, playing: false, ended: false },
    }));

    const handleYouTubeMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube-nocookie.com' ||
        event.source !== youtubeFrameRef.current?.contentWindow ||
        typeof event.data !== 'string'
      ) {
        return;
      }

      let payload: unknown;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isRecord(payload)) return;

      if (payload.event === 'onReady') {
        youtubeReadyRef.current = true;
        const frame = youtubeFrameRef.current?.contentWindow;
        frame?.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'addEventListener',
            args: ['onStateChange'],
          }),
          '*',
        );
        for (const command of pendingYouTubeCommandsRef.current.splice(0)) {
          frame?.postMessage(
            JSON.stringify({
              event: 'command',
              func: command.func,
              args: command.args,
            }),
            '*',
          );
        }
        postYouTubeCommand('getCurrentTime');
        postYouTubeCommand('getDuration');
        postYouTubeCommand('getPlayerState');
        return;
      }

      const info = isRecord(payload.info) ? payload.info : null;
      const currentTime =
        typeof info?.currentTime === 'number' ? info.currentTime : undefined;
      const duration =
        typeof info?.duration === 'number' ? info.duration : undefined;
      const playerState =
        typeof payload.info === 'number'
          ? payload.info
          : typeof info?.playerState === 'number'
            ? info.playerState
            : undefined;
      if (
        currentTime === undefined &&
        duration === undefined &&
        playerState === undefined
      ) {
        return;
      }

      setProgress((current) => ({
        ...current,
        video: {
          ...current.video,
          ...(currentTime !== undefined ? { currentTime } : {}),
          ...(duration !== undefined ? { duration } : {}),
          ...(playerState === 1 || playerState === 3
            ? { playing: true, ended: false }
            : playerState === 2
              ? { playing: false, ended: false }
              : playerState === 0
                ? {
                    playing: false,
                    ended: true,
                    ...(duration !== undefined
                      ? { currentTime: duration }
                      : {}),
                  }
                : {}),
        },
      }));
    };

    const playerWindow = pictureInPictureWindow ?? window;
    playerWindow.addEventListener('message', handleYouTubeMessage);
    initializeYouTubePlayer();
    const timer = window.setInterval(() => {
      if (youtubeReadyRef.current) {
        postYouTubeCommand('getCurrentTime');
        postYouTubeCommand('getDuration');
        postYouTubeCommand('getPlayerState');
      }
    }, 1_000);
    return () => {
      playerWindow.removeEventListener('message', handleYouTubeMessage);
      window.clearInterval(timer);
      youtubeReadyRef.current = false;
      pendingYouTubeCommandsRef.current = [];
    };
  }, [pictureInPictureWindow, video]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      videoRef.current?.pause();
      pictureInPictureWindowRef.current?.close();
      clearChatMedia();
    },
    [],
  );

  const items = [audio, video].filter(
    (item): item is ActiveChatMedia => item !== null,
  );
  const minimizedItems = items.filter(
    (media) => activeMedia.minimized[media.kind],
  );
  const expandedItems = items.filter(
    (media) => !activeMedia.minimized[media.kind],
  );
  const floatingPillHeight = minimizedItems.length > 1 ? 112 : 52;

  useEffect(() => {
    if (!floatingPosition) return;
    const minY = layout.headerBottom;
    const maxY = Math.max(minY, layout.composerTop - floatingPillHeight);
    setFloatingPosition((current) => {
      if (!current) return current;
      const next = {
        x: Math.min(
          Math.max(8, layout.viewportWidth - 56),
          Math.max(8, current.x),
        ),
        y: Math.min(maxY, Math.max(minY, current.y)),
      };
      return next.x === current.x && next.y === current.y ? current : next;
    });
  }, [floatingPillHeight, floatingPosition, layout]);

  if (items.length === 0) return null;

  function setPlaybackState(
    kind: ChatMediaKind,
    patch: Partial<PlaybackProgress>,
  ) {
    setProgress((current) => ({
      ...current,
      [kind]: { ...current[kind], ...patch },
    }));
  }

  function postYouTubeCommand(func: string, args: unknown[] = []) {
    if (!youtubeReadyRef.current) {
      pendingYouTubeCommandsRef.current.push({ func, args });
      return;
    }
    youtubeFrameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*',
    );
  }

  function initializeYouTubePlayer() {
    const frame = youtubeFrameRef.current?.contentWindow;
    if (!frame) return;
    frame.postMessage(
      JSON.stringify({ event: 'listening', id: 'yazhichat-player' }),
      '*',
    );
    frame.postMessage(
      JSON.stringify({
        event: 'command',
        func: 'addEventListener',
        args: ['onReady'],
      }),
      '*',
    );
  }

  async function togglePictureInPicture(media: ActiveChatMedia) {
    setPictureInPictureError('');
    if (media.provider === 'youtube') {
      if (pictureInPictureWindowRef.current) {
        pictureInPictureWindowRef.current.close();
        return;
      }

      const pictureInPictureApi = (
        window as Window & {
          documentPictureInPicture?: DocumentPictureInPictureApi;
        }
      ).documentPictureInPicture;

      let openedWindow: Window | null = null;
      try {
        const pipWindow = pictureInPictureApi
          ? await pictureInPictureApi.requestWindow({
              width: 480,
              height: 270,
            })
          : window.open(
              getYouTubePopOutUrl(
                media,
                progressRef.current.video.playing,
                progressRef.current.video.currentTime,
              ),
              'yazhichat-picture-in-picture',
              'popup,width=480,height=270',
            );
        if (!pipWindow) {
          setPictureInPictureError(
            pictureInPictureApi
              ? 'Could not open picture-in-picture.'
              : 'Your browser blocked the video pop-out. Allow pop-ups and try again.',
          );
          return;
        }

        openedWindow = pipWindow;
        pipWindow.document.title = media.title;
        if (pictureInPictureApi) {
          const style = pipWindow.document.createElement('style');
          style.textContent =
            'html,body,#yazhichat-picture-in-picture{width:100%;height:100%;margin:0;overflow:hidden;background:#000}#yazhichat-picture-in-picture iframe{display:block;width:100%;height:100%;border:0}';
          pipWindow.document.head.append(style);
        }
        pipWindow.addEventListener(
          'pagehide',
          () => {
            setPictureInPictureStart({
              mediaId: media.id,
              seconds: Math.floor(progressRef.current.video.currentTime),
            });
            pictureInPictureWindowRef.current = null;
            setPictureInPictureWindow(null);
            setPictureInPictureMode(null);
          },
          { once: true },
        );
        pictureInPictureWindowRef.current = pipWindow;
        setPictureInPictureStart({
          mediaId: media.id,
          seconds: Math.floor(progressRef.current.video.currentTime),
        });
        setPictureInPictureWindow(pipWindow);
        setPictureInPictureMode(pictureInPictureApi ? 'document' : 'popup');
      } catch {
        openedWindow?.close();
        setPictureInPictureError('Could not open picture-in-picture.');
      }
      return;
    }

    const element = videoRef.current as
      | (HTMLVideoElement & {
          requestPictureInPicture?: () => Promise<unknown>;
          webkitPresentationMode?: string;
          webkitSetPresentationMode?: (mode: string) => void;
          webkitSupportsPresentationMode?: (mode: string) => boolean;
        })
      | null;
    if (!element) return;
    if (element.requestPictureInPicture) {
      try {
        const pictureInPictureDocument = document as Document & {
          pictureInPictureElement?: Element | null;
          exitPictureInPicture?: () => Promise<void>;
        };
        if (pictureInPictureDocument.pictureInPictureElement === element) {
          await pictureInPictureDocument.exitPictureInPicture?.();
        } else {
          await element.requestPictureInPicture();
        }
      } catch {
        setPictureInPictureError('Could not open picture-in-picture.');
      }
      return;
    }

    if (element.webkitSetPresentationMode) {
      if (
        element.webkitSupportsPresentationMode?.('picture-in-picture') ===
        false
      ) {
        setPictureInPictureError(
          'Picture-in-picture is not supported by this browser.',
        );
        return;
      }
      element.webkitSetPresentationMode(
        element.webkitPresentationMode === 'picture-in-picture'
          ? 'inline'
          : 'picture-in-picture',
      );
      return;
    }

    setPictureInPictureError(
      'Picture-in-picture is not supported by this browser.',
    );
  }

  function togglePlayback(media: ActiveChatMedia) {
    const nextPlaying =
      !progress[media.kind].playing || progress[media.kind].ended;
    if (media.provider === 'youtube') {
      if (nextPlaying && progress[media.kind].ended) {
        postYouTubeCommand('seekTo', [0, true]);
      }
      postYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
    } else {
      const element =
        media.kind === 'audio' ? audioRef.current : videoRef.current;
      if (!element) return;
      if (nextPlaying) {
        if (element.ended || progress[media.kind].ended) {
          element.currentTime = 0;
        }
        void element.play().catch(() => {
          setPlaybackState(media.kind, { playing: false });
        });
      } else {
        element.pause();
      }
    }
    setPlaybackState(media.kind, { playing: nextPlaying, ended: false });
  }

  function seek(media: ActiveChatMedia, offset: number) {
    const element =
      media.provider === 'file'
        ? media.kind === 'audio'
          ? audioRef.current
          : videoRef.current
        : null;
    const currentTime =
      element?.currentTime ?? progress[media.kind].currentTime;
    const duration = element?.duration ?? progress[media.kind].duration;
    seekTo(media, currentTime + offset, duration);
  }

  function seekTo(
    media: ActiveChatMedia,
    targetTime: number,
    knownDuration?: number,
  ) {
    const element =
      media.provider === 'file'
        ? media.kind === 'audio'
          ? audioRef.current
          : videoRef.current
        : null;
    const duration =
      knownDuration ?? element?.duration ?? progress[media.kind].duration;
    const nextTime = Math.max(0, Math.min(duration || targetTime, targetTime));
    if (media.provider === 'youtube') {
      postYouTubeCommand('seekTo', [nextTime, true]);
    } else if (element) {
      element.currentTime = nextTime;
    }
    setPlaybackState(media.kind, { currentTime: nextTime, ended: false });
  }

  function getDefaultPosition(): FloatingPosition {
    return {
      x: Math.max(8, layout.viewportWidth - FLOATING_PILL_WIDTH - 8),
      y: layout.headerBottom,
    };
  }

  function getPosition() {
    return floatingPosition ?? getDefaultPosition();
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const position = getPosition();
    dragRef.current = {
      pointerId: event.pointerId,
      x: position.x,
      y: position.y,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>('.chat-media-floating-button')
        : null;
    (button ?? event.currentTarget).setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;

    const minY = layout.headerBottom;
    const maxY = Math.max(minY, layout.composerTop - floatingPillHeight);
    setFloatingPosition({
      x: Math.max(
        8,
        Math.min(layout.viewportWidth - FLOATING_PILL_WIDTH - 8, drag.x + dx),
      ),
      y: Math.min(maxY, Math.max(minY, drag.y + dy)),
    });
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.moved) {
      const draggedX = drag.x + event.clientX - drag.startX;
      const draggedY = drag.y + event.clientY - drag.startY;
      const maxX = Math.max(8, layout.viewportWidth - FLOATING_PILL_WIDTH - 8);
      const minY = layout.headerBottom;
      const maxY = Math.max(minY, layout.composerTop - floatingPillHeight);
      setFloatingPosition({
        x:
          draggedX + FLOATING_PILL_WIDTH / 2 < layout.viewportWidth / 2
            ? 8
            : maxX,
        y: Math.min(maxY, Math.max(minY, draggedY)),
      });
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
  }

  function toggleMinimized(kind: ChatMediaKind) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setChatMediaMinimized(kind, !activeMedia.minimized[kind]);
  }

  function renderControls(media: ActiveChatMedia) {
    const Icon = media.kind === 'audio' ? Volume2 : Video;
    const playerState = progress[media.kind];
    const isPlaying = playerState.playing && !playerState.ended;
    const status = isPlaying
      ? 'Playing'
      : playerState.ended
        ? 'Finished'
        : 'Paused';
    const seekMax =
      playerState.duration || Math.max(60, playerState.currentTime + 60);

    return (
      <section
        className={`chat-media-player chat-media-player-${media.kind}`}
        key={media.kind}
        hidden={activeMedia.minimized[media.kind]}
      >
        <div className="chat-media-player-expanded">
          <div className="chat-media-player-heading">
            <Icon size={15} aria-hidden="true" />
            <span className="chat-media-player-title" title={media.title}>
              {media.title}
            </span>
            <span
              className={`chat-media-status ${isPlaying ? 'is-playing' : ''}`}
              aria-live="polite"
            >
              <span className="chat-media-status-dot" aria-hidden="true" />
              {status}
            </span>
            {media.kind === 'video' && (
              <button
                type="button"
                className="chat-media-minimize"
                onClick={() => void togglePictureInPicture(media)}
                aria-label={
                  pictureInPictureWindowRef.current
                    ? 'Close picture-in-picture'
                    : 'Open picture-in-picture'
                }
                title={
                  pictureInPictureWindowRef.current
                    ? 'Close picture-in-picture'
                    : 'Play in picture-in-picture'
                }
              >
                <PictureInPicture2 size={15} />
              </button>
            )}
            <button
              type="button"
              className="chat-media-minimize"
              onClick={() => setChatMediaMinimized(media.kind, true)}
              aria-label={`Minimize ${media.kind} playback`}
              title="Minimize player"
            >
              <Minimize2 size={15} />
            </button>
            <button
              type="button"
              className="chat-media-close"
              onClick={() => stopChatMedia(media.kind)}
              aria-label={`Stop ${media.kind}: ${media.title}`}
              title="Stop playback"
            >
              <X size={15} />
            </button>
          </div>
          {media.kind === 'video' &&
            (media.provider === 'youtube' ? (
              pictureInPictureWindow ? (
                <div className="chat-media-picture-in-picture-placeholder">
                  Playing in picture-in-picture
                </div>
              ) : (
                <iframe
                  ref={youtubeFrameRef}
                  onLoad={initializeYouTubePlayer}
                  className="chat-media-video"
                  src={getYouTubeEmbedUrl(
                    media,
                    pictureInPictureStart?.mediaId === media.id
                      ? progress.video.playing
                      : true,
                    pictureInPictureStart?.mediaId === media.id
                      ? pictureInPictureStart.seconds
                      : 0,
                  )}
                  title={media.title}
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              )
            ) : (
              <video
                ref={videoRef}
                className="chat-media-video"
                src={media.url}
                playsInline
                preload="metadata"
                onLoadedMetadata={(event) =>
                  setPlaybackState('video', {
                    duration: Number.isFinite(event.currentTarget.duration)
                      ? event.currentTarget.duration
                      : 0,
                    currentTime: event.currentTarget.currentTime,
                  })
                }
                onPlay={() =>
                  setPlaybackState('video', { playing: true, ended: false })
                }
                onPause={() => setPlaybackState('video', { playing: false })}
                onTimeUpdate={(event) =>
                  setPlaybackState('video', {
                    currentTime: event.currentTarget.currentTime,
                  })
                }
                onDurationChange={(event) =>
                  setPlaybackState('video', {
                    duration: Number.isFinite(event.currentTarget.duration)
                      ? event.currentTarget.duration
                      : 0,
                  })
                }
                onSeeked={(event) =>
                  setPlaybackState('video', {
                    currentTime: event.currentTarget.currentTime,
                  })
                }
                onEnded={(event) =>
                  setPlaybackState('video', {
                    playing: false,
                    ended: true,
                    currentTime: event.currentTarget.currentTime,
                  })
                }
              />
            ))}
          {pictureInPictureError && media.kind === 'video' && (
            <p className="chat-media-picture-in-picture-error" role="status">
              {pictureInPictureError}
            </p>
          )}
          {media.provider === 'file' && (
            <div className="chat-media-seek-row">
              <span>{formatTime(playerState.currentTime)}</span>
              <input
                type="range"
                min={0}
                max={seekMax}
                step={0.1}
                value={Math.min(playerState.currentTime, seekMax)}
                onInput={(event) =>
                  seekTo(media, event.currentTarget.valueAsNumber)
                }
                aria-valuetext={`${formatTime(playerState.currentTime)} of ${formatTime(playerState.duration)}`}
                aria-label={`Seek ${media.kind} playback`}
              />
              <span>
                {playerState.duration > 0
                  ? formatTime(playerState.duration)
                  : '--:--'}
              </span>
            </div>
          )}
          <div className="chat-media-player-controls">
            <button
              type="button"
              className="chat-media-skip"
              onClick={() => seek(media, -10)}
              aria-label={`Back 10 seconds in ${media.kind}`}
              title="Back 10 seconds"
            >
              <Rewind size={16} />
              <span>10</span>
            </button>
            <button
              type="button"
              className="chat-media-toggle"
              onClick={() => togglePlayback(media)}
              aria-label={`${isPlaying ? 'Pause' : 'Play'} ${media.kind}`}
              title={`${isPlaying ? 'Pause' : 'Play'} playback`}
            >
              {isPlaying ? (
                <Pause size={17} fill="currentColor" />
              ) : (
                <Play size={17} fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              className="chat-media-skip"
              onClick={() => seek(media, 10)}
              aria-label={`Forward 10 seconds in ${media.kind}`}
              title="Forward 10 seconds"
            >
              <FastForward size={16} />
              <span>10</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  function renderFloatingButton(media: ActiveChatMedia) {
    const Icon = media.kind === 'audio' ? Volume2 : Video;
    const playerState = progress[media.kind];
    const minimized = activeMedia.minimized[media.kind];
    const action = minimized ? 'Open' : 'Minimize';
    const isPlaying = playerState.playing && !playerState.ended;
    const status = isPlaying
      ? 'Playing'
      : playerState.ended
        ? 'Finished'
        : 'Paused';

    return (
      <button
        key={media.kind}
        type="button"
        className={`chat-media-floating-button ${!minimized ? 'active' : ''}`}
        onClick={() => toggleMinimized(media.kind)}
        aria-label={`${action} ${media.kind} playback controls: ${media.title} (${status})`}
        title={`${action} ${media.kind}: ${media.title} — ${status}`}
      >
        <Icon size={20} aria-hidden="true" />
        <span
          className={`chat-media-playing-indicator ${isPlaying ? 'is-playing' : playerState.ended ? 'is-finished' : 'is-paused'}`}
          aria-hidden="true"
        />
      </button>
    );
  }

  const pillPosition = getPosition();

  return (
    <div
      className="chat-media-controls"
      role="group"
      aria-label="Global media playback controls"
      style={
        {
          '--chat-media-composer-top': `${layout.composerTop}px`,
          '--chat-media-header-bottom': `${layout.headerBottom}px`,
        } as CSSProperties
      }
    >
      <div
        className={`chat-media-expanded-stack ${expandedItems.length > 1 ? 'has-multiple-expanded' : ''}`}
      >
        {items.map(renderControls)}
      </div>
      {minimizedItems.length > 0 && (
        <div
          className={`chat-media-floating-pill ${minimizedItems.length > 1 ? 'has-audio-and-video' : ''}`}
          style={{ left: pillPosition.x, top: pillPosition.y }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="group"
          aria-label="Minimized audio and video controls"
        >
          {minimizedItems
            .filter((media) => media.kind === 'audio')
            .map(renderFloatingButton)}
          {minimizedItems.length > 1 && (
            <span className="chat-media-floating-divider" aria-hidden="true">
              —
            </span>
          )}
          {minimizedItems
            .filter((media) => media.kind === 'video')
            .map(renderFloatingButton)}
        </div>
      )}
      {audio?.provider === 'file' && (
        <audio
          ref={audioRef}
          className="chat-media-audio"
          src={audio.url}
          preload="metadata"
          aria-label={audio.title}
          onLoadedMetadata={(event) =>
            setPlaybackState('audio', {
              duration: Number.isFinite(event.currentTarget.duration)
                ? event.currentTarget.duration
                : 0,
              currentTime: event.currentTarget.currentTime,
            })
          }
          onPlay={() =>
            setPlaybackState('audio', { playing: true, ended: false })
          }
          onPause={() => setPlaybackState('audio', { playing: false })}
          onTimeUpdate={(event) =>
            setPlaybackState('audio', {
              currentTime: event.currentTarget.currentTime,
            })
          }
          onDurationChange={(event) =>
            setPlaybackState('audio', {
              duration: Number.isFinite(event.currentTarget.duration)
                ? event.currentTarget.duration
                : 0,
            })
          }
          onSeeked={(event) =>
            setPlaybackState('audio', {
              currentTime: event.currentTarget.currentTime,
            })
          }
          onEnded={(event) =>
            setPlaybackState('audio', {
              playing: false,
              ended: true,
              currentTime: event.currentTarget.currentTime,
            })
          }
        />
      )}
      {pictureInPictureWindow &&
        video?.provider === 'youtube' &&
        pictureInPictureMode === 'document' &&
        createPortal(
          <div id="yazhichat-picture-in-picture">
            <iframe
              ref={youtubeFrameRef}
              onLoad={initializeYouTubePlayer}
              title={video.title}
              src={getYouTubeEmbedUrl(
                video,
                progress.video.playing,
                pictureInPictureStart?.mediaId === video.id
                  ? pictureInPictureStart.seconds
                  : Math.floor(progress.video.currentTime),
              )}
              allow="autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>,
          pictureInPictureWindow.document.body,
        )}
    </div>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getYouTubeEmbedUrl(
  media: ActiveChatMedia,
  autoplay: boolean,
  startTime: number,
) {
  const widgetReferrer = `${window.location.origin}/`;
  return `https://www.youtube-nocookie.com/embed/${media.youtubeId}?autoplay=${autoplay ? 1 : 0}&controls=1&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}&playsinline=1&start=${Math.max(0, Math.floor(startTime))}&widget_referrer=${encodeURIComponent(widgetReferrer)}`;
}

function getYouTubePopOutUrl(
  media: ActiveChatMedia,
  autoplay: boolean,
  startTime: number,
) {
  const params = new URLSearchParams({
    v: media.youtubeId ?? '',
    autoplay: autoplay ? '1' : '0',
    start: String(Math.max(0, Math.floor(startTime))),
    origin: window.location.origin,
  });
  return `${window.location.origin}/picture-in-picture.html?${params.toString()}`;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}
