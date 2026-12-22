import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mixExplosion } from './explosion-mix.ts';

const mix = (types, voices = []) => mixExplosion(types.map(type => ({ type })), voices);
const voice = (seek, totalRate = 1) => ({ isPlaying: true, seek, totalRate });

test('one blast covers a direct hit, with aircraft priority regardless of event order', () => {
  const normal = { volume: 0.24, rate: 1 };
  assert.deepEqual(mix(['hit']), normal);
  assert.deepEqual(mix(['explosion']), normal);
  assert.deepEqual(mix(['explosion', 'hit', 'explosion']), normal);
  assert.deepEqual(mix(['explosion', 'hit', 'plane-destroyed', 'plane-destroyed']), { volume: 0.32, rate: 0.8 });
  assert.deepEqual(mix(['plane-destroyed', 'shot', 'explosion']), { volume: 0.32, rate: 0.8 });
  assert.equal(mix(['jump', 'shot', 'deflect', 'stomp']), undefined);
});

test('near-simultaneous impacts share the first attack across simulation ticks', () => {
  assert.equal(mix(['explosion'], [voice(0)]), undefined);
  assert.equal(mix(['hit'], [voice(0.7), voice(0.04, 0.8)]), undefined);
  assert.deepEqual(mix(['hit'], [voice(0.05, 0.8)]), { volume: 0.12, rate: 1 });
});

test('overlapping tails reduce new blast gain, cap voices and release naturally', () => {
  const active = [voice(1), voice(0.7), voice(0.25)];
  assert.equal(mix(['explosion'], active), undefined);
  active[0].isPlaying = false;
  assert.deepEqual(mix(['explosion'], active), { volume: 0.06, rate: 1 });
  active[1].isPlaying = false;
  assert.deepEqual(mix(['plane-destroyed'], active), { volume: 0.16, rate: 0.8 });
  active[2].isPlaying = false;
  assert.deepEqual(mix(['explosion'], active), { volume: 0.24, rate: 1 });
});
