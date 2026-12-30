import { describe, expect, it } from 'vitest';
import { readSettings } from '../../server/settings.ts';
import { profileFolder } from '../../shared/talk/chrome.ts';
import { understand, type Known } from '../../shared/talk/fast.ts';

const known: Known = { today: '2031-04-07', areas: [], steps: [], noteNamed: () => null, apps: ['Google Chrome', 'Safari'], chrome: [{ name: 'school', folder: 'Profile 2' }] };

describe('another profile of Chrome', () => {
  it.each(['Open my school Chrome', 'Hey Atlas, open my school Chrome profile please', 'open Chrome with my school account', 'Open Chrome in my school profile', 'switch to my school profile', 'open up my other Chrome', 'open my other account'])('%s', (said) =>
    expect(understand(said, known)).toMatchObject([{ do: 'open', target: { kind: 'chrome', folder: 'Profile 2' } }]));

  it('is not what plain Chrome or a school means', () => {
    expect(understand('Open Chrome', known)).toMatchObject([{ target: { kind: 'app', name: 'Google Chrome' } }]);
    for (const said of ['open my work Chrome', 'open school', 'open my school website']) expect(JSON.stringify(understand(said, known))).not.toContain('Profile 2');
    expect(JSON.stringify(understand('open my other Chrome', { ...known, chrome: [...known.chrome!, { name: 'work', folder: 'Default' }] }))).not.toContain('"chrome"');
  });

  it('takes the folder out of a path, and nothing else', () => {
    expect(profileFolder('/Users/ana/Library/Application Support/Google/Chrome/Profile 2')).toBe('Profile 2');
    expect(profileFolder(' Default ')).toBe('Default');
    for (const wrong of ['', 'school', 'Profile', 'Profile 2 --x', '/tmp/evil']) expect(profileFolder(wrong), wrong).toBeNull();
    expect(readSettings({ talk: { chrome: [{ name: 'School', folder: 'Profile 2' }, { name: 'x', folder: '--y' }] } }).talk.chrome).toEqual([{ name: 'school', folder: 'Profile 2' }]);
  });
});
