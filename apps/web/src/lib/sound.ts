// Synthesized Web Audio sound notifications and profile BGM playback

let audioCtx: AudioContext | null = null;
let bgmAudioEl: HTMLAudioElement | null = null;
let previewGain: GainNode | null = null;

const previewPatterns: Array<{
  baseFrequency: number;
  intervals: number[];
  offsets: number[];
  durations: number[];
  waveform: OscillatorType;
}> = [
  { baseFrequency: 440, intervals: [0], offsets: [0], durations: [0.2], waveform: 'sine' },
  { baseFrequency: 523.25, intervals: [0, 7], offsets: [0, 0.16], durations: [0.18, 0.24], waveform: 'triangle' },
  { baseFrequency: 392, intervals: [0, 4, 7], offsets: [0, 0.12, 0.25], durations: [0.16, 0.18, 0.28], waveform: 'sine' },
  { baseFrequency: 587.33, intervals: [0, 3, 10], offsets: [0, 0.14, 0.3], durations: [0.15, 0.18, 0.27], waveform: 'triangle' },
  { baseFrequency: 349.23, intervals: [0, 12], offsets: [0, 0.2], durations: [0.28, 0.32], waveform: 'sine' },
  { baseFrequency: 493.88, intervals: [0, 2, 5, 9], offsets: [0, 0.1, 0.22, 0.34], durations: [0.12, 0.14, 0.16, 0.25], waveform: 'triangle' },
  { baseFrequency: 659.25, intervals: [0, -5, 2], offsets: [0, 0.16, 0.32], durations: [0.18, 0.19, 0.3], waveform: 'sine' },
  { baseFrequency: 392, intervals: [0, 12, 7, 12], offsets: [0, 0.11, 0.24, 0.38], durations: [0.12, 0.14, 0.14, 0.22], waveform: 'triangle' },
  { baseFrequency: 440, intervals: [0, 5, 9, 12], offsets: [0, 0.13, 0.27, 0.4], durations: [0.14, 0.15, 0.17, 0.25], waveform: 'sine' },
  { baseFrequency: 523.25, intervals: [0, -2, 3], offsets: [0, 0.17, 0.34], durations: [0.2, 0.2, 0.32], waveform: 'triangle' },
];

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
    gain.gain.exponentialRampToValueAtTime(
      Math.min(note.volume * 2.5, 0.2),
      start + 0.02,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + note.duration);
  }
}

export function stopSoundPreview(): void {
  if (!previewGain || !audioCtx) return;
  const now = audioCtx.currentTime;
  previewGain.gain.cancelScheduledValues(now);
  previewGain.gain.setValueAtTime(Math.max(previewGain.gain.value, 0.0001), now);
  previewGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
  previewGain = null;
}

export function playSoundPreview(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= 100) return;
  const ctx = ensureContext();
  if (!ctx) return;

  stopSoundPreview();
  const pattern = previewPatterns[Math.floor(index / 10)];
  if (!pattern) return;
  const semitoneShift = index % 10;
  const pitchScale = 2 ** (semitoneShift / 12);
  const now = ctx.currentTime;
  const output = ctx.createGain();
  output.gain.setValueAtTime(0.9, now);
  output.connect(ctx.destination);
  previewGain = output;

  pattern.intervals.forEach((interval, noteIndex) => {
    const offset = pattern.offsets[noteIndex];
    const duration = pattern.durations[noteIndex];
    if (offset === undefined || duration === undefined) return;
    const start = now + offset;
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = pattern.waveform;
    oscillator.frequency.setValueAtTime(
      pattern.baseFrequency * pitchScale * 2 ** (interval / 12),
      start,
    );
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(0.25, start + 0.015);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(output);
    oscillator.start(start);
    oscillator.stop(start + duration);
  });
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
  playSoundPreview(19);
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
  gain.gain.exponentialRampToValueAtTime(0.2, now + 0.02);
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
