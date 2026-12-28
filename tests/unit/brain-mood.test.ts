import { describe, expect, it } from 'vitest';
import { Mood } from '../../client/features/brain/mood.ts';

/** Lets time pass in steps of a picture. Says how long the brain moved. */
function pass(mood: Mood, time: number, still = false, from = 0): number {
  let moved = 0;
  for (let at = 0; at < time; at += 33) if (mood.move(from + at, 33, still)) moved = at + 33;
  return moved;
}

describe('the brain in a conversation', () => {
  it('swells with the voice, and stands still while nobody speaks', () => {
    const mood = new Mood();
    expect(pass(mood, 500)).toBe(0);
    mood.hear('listening', 0);
    pass(mood, 2000);
    expect(pass(mood, 5000)).toBe(0);
    mood.hear('listening', 0.8);
    pass(mood, 600);
    expect(mood.look[0]).toBeGreaterThan(0.7);
    mood.hear('listening', 0);
    expect(pass(mood, 5000)).toBeLessThan(1500);
    expect(mood.look[0]).toBe(0);
  });

  it('sends a wave through the folds as long as it thinks', () => {
    const mood = new Mood();
    mood.hear('thinking', 0);
    pass(mood, 1000);
    const at = mood.look[2]!;
    expect(mood.look[1]).toBeGreaterThan(0.9);
    expect(mood.move(1000, 33, false)).toBe(true);
    expect(mood.look[2]).toBeGreaterThan(at);
  });

  it('sends a pulse out with each word, not with each level', () => {
    const mood = new Mood();
    const count = (): number => [1, 3, 5].filter((i) => mood.rings[i]! > 0).length;
    mood.hear('speaking', 0);
    pass(mood, 100);
    expect(count()).toBe(1);
    mood.hear('speaking', 0.5);
    pass(mood, 300, false, 300);
    expect(count()).toBe(2);
    mood.hear('speaking', 0.48);
    mood.hear('speaking', 0.5);
    pass(mood, 100, false, 600);
    expect(count()).toBe(2);
  });

  it('is at rest within two seconds, whatever it did', () => {
    for (const state of ['listening', 'thinking', 'speaking'] as const) {
      const mood = new Mood();
      for (const level of [0.1, 0.9, 0.2, 1]) {
        mood.hear(state, level);
        pass(mood, 300);
      }
      mood.hear('resting', 0);
      expect(pass(mood, 10_000, false, 1200), state).toBeLessThan(1700);
      expect([...mood.look.filter((_, i) => i !== 2), ...mood.rings].every((value) => value === 0)).toBe(true);
    }
  });

  it('only changes its brightness, once, with reduced motion', () => {
    const mood = new Mood();
    const tones = (['listening', 'thinking', 'speaking', 'resting'] as const).map((state) => {
      mood.hear(state, 0.9);
      expect(mood.move(0, 33, true)).toBe(true);
      expect(mood.move(33, 33, true)).toBe(false);
      expect([...mood.look.slice(0, 3), ...mood.rings].every((value) => value === 0)).toBe(true);
      return mood.look[3];
    });
    expect(new Set(tones).size).toBe(4);
    expect(tones[3]).toBe(0);
  });
});
