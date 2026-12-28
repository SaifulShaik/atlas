import { describe, expect, it } from 'vitest';
import { understand, type Command, type Known } from '../../shared/talk/fast.ts';
import { takeWhere } from '../../shared/talk/where.ts';

const today = '2026-12-28';
const known: Known = {
  today,
  areas: [{ id: 'health', name: 'Health' }],
  steps: [],
  noteNamed: (words) => (words.toLowerCase() === 'pricing' ? { title: 'Pricing', path: 'Pricing.md' } : null),
  apps: ['Notes', 'Safari', 'Calendar', 'Visual Studio Code'],
};
/** Such as "calendar@monitor/left", or only "calendar" for the window of Atlas. */
const short = (command: Command): string => {
  if (command.do !== 'open') return command.do;
  const { target, where } = command;
  const name = target.kind === 'note' ? target.title : target.kind === 'app' ? `app ${target.name}` : target.kind === 'view' ? target.view : target.kind;
  return where ? `${name}@${where.screen}${where.side ? `/${where.side}` : ''}` : name;
};
const opens = (text: string, more: Partial<Known> = {}): string[] | null => understand(text, { ...known, ...more })?.map(short) ?? null;

describe('where windows go', () => {
  it('knows screens by the names people use', () => {
    const screens: Record<string, string> = { 'on my monitor': 'monitor', 'on the big screen': 'monitor', 'on the other screen': 'other', 'on my mac': 'mac', 'on the laptop screen': 'mac', 'on both': 'both', 'on both screens': 'both', 'in a new window': 'here', 'on this screen': 'here' };
    for (const [words, screen] of Object.entries(screens)) expect(takeWhere(`my calendar ${words}`), words).toEqual({ rest: 'my calendar', where: { screen, side: null } });
    expect(takeWhere('my calendar on the left of my monitor')).toEqual({ rest: 'my calendar', where: { screen: 'monitor', side: 'left' } });
    expect(takeWhere('notes on the meeting')).toEqual({ rest: 'notes on the meeting', where: null });
  });

  it('opens things on screens, each on its own or all together', () => {
    expect(opens('open my calendar on my monitor')).toEqual(['calendar@monitor']);
    expect(opens('Hey Atlas, open my calendar and Pricing on both screens')).toEqual(['calendar@both', 'Pricing@both']);
    expect(opens("open my calendar on the monitor and today's meeting notes here")).toEqual(['calendar@monitor', 'meetings']);
    expect(opens('open the calendar and pricing side by side')).toEqual(['calendar@here/split', 'Pricing@here/split']);
    expect(opens('open the calendar and pricing side by side on the monitor')).toEqual(['calendar@monitor/split', 'Pricing@monitor/split']);
    expect(opens('put my calendar on the monitor')).toEqual(['calendar@monitor']);
    expect(opens('open my calendar')).toEqual(['calendar']);
    expect(opens('put milk on my list')).toEqual(['task']);
  });

  it('opens other apps by their names and never by an address, and what is in Atlas first', () => {
    expect(opens('open Notes')).toEqual(['app Notes']);
    expect(opens('open Safari and my calendar')).toEqual(['app Safari', 'calendar']);
    expect(opens('open calendar')).toEqual(['calendar']);
    expect(opens('open visual studio code')).toEqual(['app Visual Studio Code']);
    expect(opens('run Safari')).toEqual(['app Safari']);
    for (const text of ['open Saf', 'open Photoshop']) expect(opens(text), text).toEqual(['missing']);
    for (const text of ['open /Applications/Safari.app', 'open safari.com', 'open Mail']) expect(opens(text), text).toBeNull();
    expect(opens('open Notes', { apps: [] })).toBeNull();
  });
});

describe('setups', () => {
  const setups = [{ name: 'work time', say: "open my calendar on the monitor and today's meeting notes here" }];

  it('are made of words that open things', () => {
    expect(understand(`Hey Atlas, when I say work time, open my calendar on the monitor and today's meeting notes here.`, known)).toEqual([{ do: 'setup', ...setups[0] }]);
    expect(understand('when I say "deep work" open Pricing', known)).toEqual([{ do: 'setup', name: 'deep work', say: 'open Pricing' }]);
  });

  it('open the same things again, and only by their whole name', () => {
    for (const text of ['Work time.', 'hey atlas, work time', 'start work time', "it's work time"]) expect(opens(text, { setups }), text).toEqual(['calendar@monitor', 'meetings']);
    expect(opens('work time was long today', { setups })).toBeNull();
    expect(opens('work time')).toBeNull();
  });

  it('can do nothing else, and take no words that mean something', () => {
    for (const text of ['when I say go, open Pricing and remind me to call Ana', 'when I say stop, open Pricing', "when I say what's next open Pricing", 'when I say work time open the vault of the bank']) {
      expect(understand(text, known), text).toEqual([{ do: 'setup', name: expect.any(String), say: null }]);
    }
    // Written into the settings by hand, or by somebody else.
    for (const say of ['undo that', 'remind me to pay Ana', 'work time', 'open Pricing and undo that', 'when I say x open Pricing']) expect(understand('work time', { ...known, setups: [{ name: 'work time', say }] }), say).toEqual([{ do: 'setup', name: 'work time', say: null }]);
  });
});
