/** Fruit Merge's sounds: soft Web Audio plips and pops generated in the browser (no audio files). */
import { playSound, unlockAudio, type ToneOptions } from '../sharedSound';

export type SoundKind = 'drop' | 'land' | 'warning' | 'gameOver' | 'watermelon';

const arpeggio = (frequencies: number[], gapSeconds: number, durationSeconds: number, volume: number, type: OscillatorType = 'triangle'): ToneOptions[] =>
  frequencies.map((frequency, index) => ({ frequency, durationSeconds, startSeconds: index * gapSeconds, volume, type }));

const SOUNDS: Record<SoundKind, { play: (muted: boolean) => void; milliseconds: number }> = {
  drop: { milliseconds: 120, play: muted => playSound({ tones: [{ frequency: 520, endFrequency: 360, durationSeconds: 0.1, volume: 0.03, type: 'sine' }] }, muted) },
  land: { milliseconds: 90, play: muted => playSound({ tones: [{ frequency: 190, endFrequency: 140, durationSeconds: 0.07, volume: 0.03, type: 'sine' }], noises: [{ durationSeconds: 0.05, volume: 0.03, filterFrequency: 700 }] }, muted) },
  warning: { milliseconds: 700, play: muted => playSound({ tones: [{ frequency: 660, durationSeconds: 0.1, volume: 0.022, type: 'sine' }, { frequency: 660, durationSeconds: 0.1, startSeconds: 0.16, volume: 0.022, type: 'sine' }] }, muted) },
  gameOver: { milliseconds: 1200, play: muted => playSound({ tones: arpeggio([523, 440, 392, 330], 0.18, 0.3, 0.03, 'sine') }, muted) },
  watermelon: { milliseconds: 900, play: muted => playSound({ tones: [...arpeggio([523, 659, 784, 1047, 1319], 0.07, 0.2, 0.03, 'triangle'), { frequency: 1568, durationSeconds: 0.4, startSeconds: 0.35, volume: 0.014, type: 'sine' }] }, muted) },
};

// Each kind plays at most once per its own length, so a burst of events can't flood the mixer.
const lastPlayedAt: Partial<Record<SoundKind | 'merge', number>> = {};

export function playLimited(kind: SoundKind, muted: boolean) {
  if (muted) return;
  const now = performance.now();
  const sound = SOUNDS[kind];
  if (now - (lastPlayedAt[kind] ?? -1e9) < Math.min(sound.milliseconds, 90)) return;
  lastPlayedAt[kind] = now;
  sound.play(muted);
}

// a pentatonic scale: each bigger fruit pops a step lower, so merges play a little tune
const MERGE_NOTES = [1319, 1175, 988, 880, 784, 659, 587, 523, 440, 392, 330];
/** A bubbly "pop" for a merge into `tier`; big fruits add a soft chime. */
export function playMerge(tier: number, muted: boolean) {
  if (muted) return;
  const now = performance.now();
  if (now - (lastPlayedAt.merge ?? -1e9) < 50) return;
  lastPlayedAt.merge = now;
  const frequency = MERGE_NOTES[Math.min(tier, MERGE_NOTES.length - 1)];
  const tones: ToneOptions[] = [{ frequency: frequency * 0.7, endFrequency: frequency, durationSeconds: 0.09, volume: 0.034, type: 'sine' },
    { frequency: frequency * 1.5, durationSeconds: 0.14, startSeconds: 0.05, volume: 0.014, type: 'triangle' }];
  if (tier >= 7) tones.push(...arpeggio([frequency * 2, frequency * 2.5, frequency * 3], 0.06, 0.18, 0.016, 'sine'));
  playSound({ tones }, muted);
}

/** Create the AudioContext and run a silent tone on the first touch/key, so the first real sound doesn't stall a frame. */
export function primeAudio() {
  if (!unlockAudio()) return;
  playSound({ tones: [{ frequency: 440, durationSeconds: 0.02, volume: 0.0001 }] }, false);
}
