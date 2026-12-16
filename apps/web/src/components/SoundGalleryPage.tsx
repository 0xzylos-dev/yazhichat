import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, AudioLines, Play, Square, Volume2 } from 'lucide-react';
import { playSoundPreview, stopSoundPreview } from '../lib/sound';
import './SoundGalleryPage.css';

const sounds = Array.from({ length: 100 }, (_, index) => index);

export function SoundGalleryPage() {
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const finishTimer = useRef<number | null>(null);

  useEffect(() => {
    document.title = 'Sound Gallery | YazhiChat';
    return () => {
      if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);
      stopSoundPreview();
    };
  }, []);

  const handlePlay = (index: number) => {
    if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);

    if (playingIndex === index) {
      stopSoundPreview();
      setPlayingIndex(null);
      return;
    }

    playSoundPreview(index);
    setPlayingIndex(index);
    finishTimer.current = window.setTimeout(() => {
      setPlayingIndex(null);
      finishTimer.current = null;
    }, 1000);
  };

  return (
    <main className="sound-gallery">
      <div className="sound-gallery__glow" aria-hidden="true" />
      <div className="sound-gallery__content">
        <a className="sound-gallery__back" href="/">
          <ArrowLeft size={17} />
          Back to YazhiChat
        </a>

        <header className="sound-gallery__header">
          <div className="sound-gallery__eyebrow">
            <AudioLines size={16} />
            SYNTH SOUND LIBRARY
          </div>
          <h1>Find your sound.</h1>
          <p>
            Preview 100 original synthesized chimes. Use the number to tell us
            which sound you want for each alert.
          </p>
          <div className="sound-gallery__count">
            <Volume2 size={16} />
            100 sounds · generated in your browser
          </div>
        </header>

        <section className="sound-gallery__grid" aria-label="Sound previews">
          {sounds.map((index) => {
            const isPlaying = playingIndex === index;
            return (
              <article
                className={`sound-gallery__card${isPlaying ? ' is-playing' : ''}`}
                key={index}
              >
                <span className="sound-gallery__number">
                  {String(index + 1).padStart(3, '0')}
                </span>
                <span className="sound-gallery__name">Sound {index + 1}</span>
                <button
                  type="button"
                  className="sound-gallery__play"
                  onClick={() => handlePlay(index)}
                  aria-label={`${isPlaying ? 'Stop' : 'Play'} sound ${index + 1}`}
                >
                  {isPlaying ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                  <span>{isPlaying ? 'Stop' : 'Play'}</span>
                </button>
              </article>
            );
          })}
        </section>

        <footer className="sound-gallery__footer">
          <span>Pick a number and let us know which alert it should play for.</span>
          <a href="/">Return to YazhiChat <ArrowLeft size={14} /></a>
        </footer>
      </div>
    </main>
  );
}
