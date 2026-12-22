import type { GameEvent } from './simulation.ts';

type Voice = { isPlaying: boolean; seek: number; totalRate: number };

export function mixExplosion(events: readonly GameEvent[], voices: readonly Voice[]) {
  // A single impact can also hurt Bob and destroy multiple planes in one tick.
  const aircraft = events.some(event => event.type === 'plane-destroyed');
  if (!aircraft && !events.some(event => event.type === 'explosion' || event.type === 'hit')) return;

  const playing = voices.filter(voice => voice.isPlaying);
  // Fixed steps can share an audio frame. Merge attacks within 60 ms of
  // playback, accounting for the slower aircraft sample.
  if (playing.some(voice => voice.seek < 0.06 * voice.totalRate)) return;

  // Leave existing tails untouched. Each overlapping voice enters 6 dB
  // quieter, with at most three copies of the sample active at once.
  if (playing.length >= 3) return;
  return { volume: (aircraft ? 0.32 : 0.24) * 0.5 ** playing.length, rate: aircraft ? 0.8 : 1 };
}
