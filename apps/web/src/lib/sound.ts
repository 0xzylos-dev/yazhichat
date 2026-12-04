// Synthesized Web Audio sound notifications and profile BGM playback

let audioCtx: AudioContext | null = null;
let bgmAudioEl: HTMLAudioElement | null = null;

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playToneSequence(
  notes: Array<{
    frequency: number;
    offset: number;
    duration: number;
    volume: number;
    type?: OscillatorType;
  }>,
  type: OscillatorType = 'sine',
): void {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  for (const note of notes) {
    const start = now + note.offset;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = note.type ?? type;
    oscillator.frequency.setValueAtTime(note.frequency, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(note.volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + note.duration);
  }
}

export function playChatChime(): void {
  playToneSequence([
    { frequency: 440, offset: 0, duration: 0.13, volume: 0.035 },
  ]);
}

export function playNotificationChime(): void {
  playToneSequence([
    { frequency: 587.33, offset: 0, duration: 0.2, volume: 0.045 },
    { frequency: 739.99, offset: 0.12, duration: 0.23, volume: 0.042 },
    { frequency: 880, offset: 0.25, duration: 0.34, volume: 0.038 },
    { frequency: 1174.66, offset: 0.32, duration: 0.28, volume: 0.025 },
  ]);
}

export function playCallChime(): void {
  playToneSequence(
    [
      { frequency: 523.25, offset: 0, duration: 0.28, volume: 0.07 },
      { frequency: 783.99, offset: 0.32, duration: 0.28, volume: 0.07 },
    ],
    'triangle',
  );
}

export function playMentionChime(): void {
  playToneSequence(
    [
      { frequency: 220, offset: 0, duration: 0.22, volume: 0.055 },
      { frequency: 293.66, offset: 0.1, duration: 0.32, volume: 0.05 },
    ],
    'triangle',
  );
}

export function playPmChime(): void {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(523.25, now);
  osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.25);
}

export function playLoungeReplyChime(): void {
  playToneSequence([
    {
      frequency: 261.63,
      offset: 0,
      duration: 0.31,
      volume: 0.05,
      type: 'triangle',
    },
    {
      frequency: 523.25,
      offset: 0.07,
      duration: 0.25,
      volume: 0.035,
    },
    {
      frequency: 659.25,
      offset: 0.21,
      duration: 0.3,
      volume: 0.035,
    },
    {
      frequency: 783.99,
      offset: 0.33,
      duration: 0.34,
      volume: 0.03,
    },
  ]);
}

export function stopBgmPlayback(): void {
  if (bgmAudioEl) {
    bgmAudioEl.pause();
    bgmAudioEl.src = '';
    bgmAudioEl = null;
  }
}

export function startBgmPlayback(url: string): void {
  stopBgmPlayback();

  const audioUrl = new URL(url, window.location.origin);
  if (audioUrl.protocol !== 'http:' && audioUrl.protocol !== 'https:') return;

  bgmAudioEl = new Audio(audioUrl.toString());
  bgmAudioEl.loop = true;
  bgmAudioEl.volume = 0.35;
  void bgmAudioEl.play().catch(() => undefined);
}
