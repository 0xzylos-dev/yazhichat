// Synthesized Web Audio sound notifications and Ranked BGM ambient player

let audioCtx: AudioContext | null = null;
let bgmOscillators: OscillatorNode[] = [];
let bgmMasterGain: GainNode | null = null;
let bgmAudioEl: HTMLAudioElement | null = null;
let bgmTimer: number | null = null;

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
  if (bgmTimer !== null) {
    window.clearInterval(bgmTimer);
    bgmTimer = null;
  }
  for (const osc of bgmOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // ignore already stopped
    }
  }
  bgmOscillators = [];
  if (bgmMasterGain) {
    try {
      bgmMasterGain.disconnect();
    } catch {
      // ignore
    }
    bgmMasterGain = null;
  }
  if (bgmAudioEl) {
    bgmAudioEl.pause();
    bgmAudioEl.src = '';
    bgmAudioEl = null;
  }
}

export function startBgmPlayback(url: string, baseFreqHz = 220): void {
  stopBgmPlayback();

  if (url.startsWith('http://') || url.startsWith('https://')) {
    bgmAudioEl = new Audio(url);
    bgmAudioEl.loop = true;
    bgmAudioEl.volume = 0.35;
    void bgmAudioEl.play().catch(() => undefined);
    return;
  }

  // Ambient generative pad for preset:// BGM tracks
  const ctx = ensureContext();
  if (!ctx) return;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.04, ctx.currentTime);
  master.connect(ctx.destination);
  bgmMasterGain = master;

  const ratios = [1, 1.25, 1.5, 1.875]; // Major 7th ambient pad
  const oscs = ratios.map((ratio, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(baseFreqHz * ratio, ctx.currentTime);
    const localGain = ctx.createGain();
    localGain.gain.setValueAtTime(0.28 / (idx + 1), ctx.currentTime);
    osc.connect(localGain);
    localGain.connect(master);
    osc.start();
    return osc;
  });
  bgmOscillators = oscs;

  let step = 0;
  const progressions = [1, 0.89, 1.12, 0.94];
  bgmTimer = window.setInterval(() => {
    if (!audioCtx || bgmOscillators.length === 0) return;
    step = (step + 1) % progressions.length;
    const mult = progressions[step] ?? 1;
    bgmOscillators.forEach((osc, idx) => {
      const ratio = ratios[idx] ?? 1;
      osc.frequency.setTargetAtTime(
        baseFreqHz * ratio * mult,
        audioCtx!.currentTime,
        0.4,
      );
    });
  }, 3200);
}
