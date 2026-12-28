import { beforeEach, expect, it, vi } from 'vitest';
import { setTalkLevel, setTalkState, useTalkState } from '../../client/store/talk.ts';

beforeEach(() => setTalkState('resting'));

it('has no level while nothing listens or speaks', () => {
  const heard = vi.fn();
  const stop = useTalkState.subscribe(heard);
  for (const at of [1000, 2000, 3000]) setTalkLevel(1, at);
  setTalkState('thinking');
  setTalkLevel(1, 4000);
  expect(heard).toHaveBeenCalledTimes(1);
  expect(useTalkState.getState()).toMatchObject({ state: 'thinking', level: 0 });
  stop();
});

it('smooths the voice and changes at most ten times a second', () => {
  setTalkState('listening');
  const heard = vi.fn();
  const stop = useTalkState.subscribe(heard);
  for (let at = 1000; at < 2000; at += 10) setTalkLevel(at < 1500 ? 5 : 0, at);
  stop();
  expect(heard.mock.calls.length).toBeLessThanOrEqual(10);
  const levels = heard.mock.calls.map(([{ level }]) => level as number);
  expect(Math.max(...levels)).toBeLessThanOrEqual(1);
  expect(levels[0]).toBe(0.6);
  setTalkState('resting');
  expect(useTalkState.getState().level).toBe(0);
});
