import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Pause, Play, Radio, Save, Settings, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { FmRadioResponse, FmRadioStation, SessionState } from '../types';
import { LoadingIndicator } from './LoadingIndicator';
import { ProfileMusicWave } from './ProfileMusicWave';

interface FmRadioPanelProps {
  session: SessionState;
  open: boolean;
  onClose: () => void;
  onNotify: (message: string, kind?: 'info' | 'error') => void;
}

const EMPTY_STATION: FmRadioStation = {
  streamUrl: '',
  title: '',
  artist: '',
  updatedAt: null,
};

export function FmRadioPanel({
  session,
  open,
  onClose,
  onNotify,
}: FmRadioPanelProps) {
  const [station, setStation] = useState(EMPTY_STATION);
  const [canControl, setCanControl] = useState(false);
  const [streamUrl, setStreamUrl] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [playbackError, setPlaybackError] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [editingStation, setEditingStation] = useState(false);
  const [streamRevision, setStreamRevision] = useState(0);
  const hasStartedPlaybackRef = useRef(false);
  const resyncingRef = useRef(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!open) return;

    let active = true;
    setLoading(true);
    setError('');
    setEditingStation(false);
    void apiRequest<FmRadioResponse>('/api/fm', { token: session.token })
      .then((response) => {
        if (!active) return;
        setStation(response.station);
        setCanControl(response.canControl);
        setStreamUrl(response.station.streamUrl);
        setTitle(response.station.title);
        setArtist(response.station.artist);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Unable to load the FM station.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    return () => {
      active = false;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, onClose, session.token]);

  useEffect(() => {
    if (streamRevision === 0 || !open || !station.streamUrl) return;
    const audio = audioRef.current;
    if (!audio) return;
    resyncingRef.current = true;
    void audio.play().catch(() => {
      resyncingRef.current = false;
      setIsPlaying(false);
      setPlaybackError(
        'This stream could not be refreshed. Check the station stream URL and try again.',
      );
    });
  }, [open, station.streamUrl, streamRevision]);

  async function saveStation(next: {
    streamUrl: string;
    title: string;
    artist: string;
  }) {
    setSaving(true);
    setError('');
    setPlaybackError('');
    audioRef.current?.pause();
    setIsPlaying(false);
    try {
      const response = await apiRequest<FmRadioResponse>('/api/fm', {
        method: 'PUT',
        token: session.token,
        body: next,
      });
      setStation(response.station);
      setStreamUrl(response.station.streamUrl);
      setTitle(response.station.title);
      setArtist(response.station.artist);
      setEditingStation(false);
      hasStartedPlaybackRef.current = false;
      resyncingRef.current = false;
      setStreamRevision(0);
      onNotify(
        response.station.streamUrl
          ? 'FM station updated. Members can open FM and listen.'
          : 'FM station cleared.',
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to save the FM station.',
      );
    } finally {
      setSaving(false);
    }
  }

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="sheet-backdrop report-modal-backdrop fm-radio-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="FM radio"
      hidden={!open}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="sheet-panel report-modal-panel fm-radio-panel">
        <header className="sheet-header fm-radio-header">
          <h3>
            <Radio size={18} aria-hidden="true" />
            {editingStation ? 'Manage station' : 'FM Radio'}
          </h3>
          <div className="fm-radio-header-actions">
            {canControl && !editingStation && !loading && (
              <button
                type="button"
                className="fm-radio-manage"
                onClick={() => setEditingStation(true)}
              >
                <Settings size={15} aria-hidden="true" />
                Manage
              </button>
            )}
            {canControl && editingStation && (
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setEditingStation(false)}
                aria-label="Back to FM player"
                title="Back to player"
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <button
              ref={closeButtonRef}
              type="button"
              className="mini-action-btn"
              onClick={onClose}
              aria-label="Close FM radio"
              title="Close"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="sheet-body fm-radio-body">
          {station.streamUrl && (
            <audio
              ref={audioRef}
              preload="none"
              key={`${station.streamUrl}:${streamRevision}`}
              src={station.streamUrl}
              aria-label={`FM stream: ${station.title || 'Yazhi FM'}`}
              onPlay={() => {
                hasStartedPlaybackRef.current = true;
                resyncingRef.current = false;
                setIsPlaying(true);
                setPlaybackError('');
              }}
              onPause={() => {
                if (!resyncingRef.current) setIsPlaying(false);
              }}
              onError={() => {
                setIsPlaying(false);
                setPlaybackError(
                  'This stream could not be played. The station must use a direct HTTPS audio stream URL.',
                );
              }}
            />
          )}
          {loading ? (
            <div className="fm-radio-loading">
              <LoadingIndicator ariaLabel="Loading FM radio" />
            </div>
          ) : (
            <>
              {error && (
                <p className="fm-radio-error" role="alert">
                  {error}
                </p>
              )}

              {editingStation && canControl ? (
                <form
                  className="fm-radio-controls"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveStation({ streamUrl, title, artist });
                  }}
                >
                  <h4>Radio Jacky controls</h4>
                  <label>
                    <span>Direct HTTPS audio stream URL</span>
                    <input
                      type="url"
                      inputMode="url"
                      maxLength={2048}
                      value={streamUrl}
                      onChange={(event) => setStreamUrl(event.target.value)}
                      placeholder="https://radio.example.com/live.mp3"
                      required
                      autoComplete="url"
                      aria-describedby="fm-radio-url-help"
                    />
                  </label>
                  <small id="fm-radio-url-help">
                    Use a direct audio stream link, not a webpage or YouTube
                    link.
                  </small>
                  <label>
                    <span>Show title</span>
                    <input
                      type="text"
                      maxLength={100}
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder="Yazhi FM"
                    />
                  </label>
                  <label>
                    <span>Artist or station name</span>
                    <input
                      type="text"
                      maxLength={100}
                      value={artist}
                      onChange={(event) => setArtist(event.target.value)}
                      placeholder="Radio Jacky"
                    />
                  </label>
                  <div className="fm-radio-actions">
                    <button
                      className="fm-radio-save"
                      type="submit"
                      disabled={saving}
                    >
                      <Save size={16} aria-hidden="true" />
                      {saving ? 'Saving…' : 'Save station'}
                    </button>
                    <button
                      className="fm-radio-clear"
                      type="button"
                      disabled={saving || !station.streamUrl}
                      onClick={() =>
                        void saveStation({
                          streamUrl: '',
                          title: '',
                          artist: '',
                        })
                      }
                    >
                      Clear station
                    </button>
                  </div>
                </form>
              ) : (
                <section className="fm-radio-now-playing" aria-live="polite">
                  <span
                    className={`fm-radio-eyebrow${station.streamUrl ? ' is-on-air' : ' is-off-air'}`}
                  >
                    <span aria-hidden="true" />
                    {station.streamUrl ? 'ON AIR' : 'OFF AIR'}
                  </span>
                  <div className="fm-radio-disc-stage">
                    <img
                      className={`fm-radio-disc-art${isPlaying ? ' is-playing' : ''}`}
                      src="/background/fm_cd.png"
                      alt="Yazhi FM CD artwork"
                    />
                  </div>
                  <div className="fm-radio-track-info">
                    <strong>{station.title || 'Yazhi FM'}</strong>
                    <span>{station.artist || 'Radio Jacky'}</span>
                  </div>
                  {station.streamUrl && (
                    <div className="fm-radio-listener-controls">
                      <button
                        type="button"
                        className={`profile-music-control fm-radio-play-button${isPlaying ? ' playing' : ''}`}
                        aria-label={
                          isPlaying ? 'Pause FM radio' : 'Play FM radio'
                        }
                        title={isPlaying ? 'Pause' : 'Play'}
                        onClick={() => {
                          const audio = audioRef.current;
                          if (!audio) return;
                          if (audio.paused) {
                            if (hasStartedPlaybackRef.current) {
                              resyncingRef.current = true;
                              setIsPlaying(false);
                              setStreamRevision((revision) => revision + 1);
                            } else {
                              void audio.play().catch(() => {
                                setPlaybackError(
                                  'This stream could not be played. Check the station stream URL and try again.',
                                );
                              });
                            }
                          } else {
                            audio.pause();
                          }
                        }}
                      >
                        {isPlaying ? (
                          <Pause size={24} aria-hidden="true" />
                        ) : (
                          <Play size={24} aria-hidden="true" />
                        )}
                      </button>
                      {isPlaying && (
                        <ProfileMusicWave
                          className="fm-radio-wave"
                          variant="single"
                        />
                      )}
                    </div>
                  )}
                  {playbackError && (
                    <p className="fm-radio-error" role="alert">
                      {playbackError}
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}
