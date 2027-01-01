import { expect, it } from 'vitest';
import { understand } from '../../shared/talk/fast.ts';
import { sayCheckup, type Check } from '../../shared/talk/checkup.ts';

const known = { today: '2026-12-28', areas: [], steps: [], noteNamed: () => null };

it.each(['Is everything working?', 'Hey Atlas, are you working right now', 'Run a self check', 'do a diagnostic', 'check yourself', "what's wrong with you", "Why can't you hear me?", 'status report'])('%s', (said) => expect(understand(said, known)).toEqual([{ do: 'checkup' }]));
it.each(['Is the site working?', "What's wrong with the kiosk", 'Check my email', 'Are you free tomorrow'])('not: %s', (said) => expect(understand(said, known)?.[0]?.do).not.toBe('checkup'));

it('says only what needs somebody', () => {
  const works: Check[] = [{ name: 'Claude', state: 'works', text: 'Fine.' }, { name: 'Your notes', state: 'works', text: 'Fine.' }, { name: 'Weather', state: 'off', text: 'Off.' }];
  expect(sayCheckup(works)).toBe('Everything works: Claude and your notes.');
  expect(sayCheckup([...works, { name: 'Sound', state: 'broken', text: 'The volume is at zero.' }])).toBe('One thing needs you. The volume is at zero. The rest works.');
});
