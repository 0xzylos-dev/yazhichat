import { LottieLight } from 'lottie-react';
import profileMusicWaveAnimation from '../assets/profile-music-wave.json';

export function ProfileMusicWave({
  className = '',
  variant = 'full',
}: {
  className?: string;
  variant?: 'full' | 'single';
}) {
  return (
    <div
      className={`profile-hero-music-wave ${variant === 'single' ? 'profile-hero-music-wave--single' : ''} ${className}`.trim()}
      aria-hidden="true"
    >
      {variant === 'full' && (
        <div className="profile-hero-music-wave-side profile-hero-music-wave-side--left">
          {(['outer', 'middle', 'inner'] as const).map((size) => (
            <LottieLight
              key={size}
              className={`profile-hero-music-wave-item profile-hero-music-wave-item--${size}`}
              src={profileMusicWaveAnimation}
              loop
              autoplay
              rendererSettings={{ preserveAspectRatio: 'xMidYMid meet' }}
            />
          ))}
        </div>
      )}
      <LottieLight
        className="profile-hero-music-wave-center"
        src={profileMusicWaveAnimation}
        loop
        autoplay
        rendererSettings={{ preserveAspectRatio: 'xMidYMid meet' }}
      />
      {variant === 'full' && (
        <div className="profile-hero-music-wave-side profile-hero-music-wave-side--right">
          {(['inner', 'middle', 'outer'] as const).map((size) => (
            <LottieLight
              key={size}
              className={`profile-hero-music-wave-item profile-hero-music-wave-item--${size}`}
              src={profileMusicWaveAnimation}
              loop
              autoplay
              rendererSettings={{ preserveAspectRatio: 'xMidYMid meet' }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
