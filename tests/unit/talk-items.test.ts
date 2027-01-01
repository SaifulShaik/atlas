import { describe, expect, it } from 'vitest';
import { DEFAULT_AREAS } from '../../shared/areas.ts';
import { readStep } from '../../shared/routines.ts';
import { readItem, type Ground } from '../../shared/talk/items.ts';

const today = '2026-12-28'; // a Monday
const steps = ['06:10 Run outside', 'Creatine'].map((raw, line) => ({ ...readStep(raw), raw, line, path: 'Daily/Routines/Day.md', kind: 'step' as const }));
const ground = (said: string, before = ''): Ground => ({
  today,
  said,
  before,
  settings: { areas: DEFAULT_AREAS, folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } },
  folders: ['Sales', 'Sales/Towns', 'Marketing', 'Inbox', 'Daily', 'Templates', 'Templates/Forms'],
  steps,
  noteNamed: (title) => (title.toLowerCase() === 'pricing' ? 'Strategy/Pricing.md' : null),
});
const read = (item: object, said: string, before = '') => readItem(item, ground(said, before));

describe('things that Claude proposes', () => {
  const said = 'I ran this morning and need to call Ana about the lease on Friday at three. Creatine every morning, six thirty. The kiosk idea: sell clocks at the station. Dunmarrow wants a discount on pricing. The bell rings twice, that is broken. Netflix is 12.99 a month.';

  it('become tasks, events, steps and ticks', () => {
    expect(read({ do: 'task', text: 'call Ana about the lease', day: '2027-01-01' }, said)).toEqual({ do: 'task', text: 'Call Ana about the lease', due: '2027-01-01' });
    expect(read({ do: 'task', text: 'Call Ana', day: 'friday', time: '15:00' }, said)).toMatchObject({ do: 'event', title: 'Call Ana', day: '2027-01-01', start: 900 });
    expect(read({ do: 'event', title: 'Call with Ana', day: '2027-01-01', start: '15:00', minutes: 30, people: ['Ana', 'Mallory'], place: 'Room 4', repeat: 'weekly' }, said)).toEqual({
      do: 'event', title: 'Call with Ana', day: '2027-01-01', start: 900, length: 30, place: null, people: ['Ana'], meeting: false, repeat: 'week',
    });
    expect(read({ do: 'step', name: 'creatine', start: '06:30', kind: 'take', days: 'weekdays' }, said)).toEqual({ do: 'step', kind: 'take', step: { name: 'Creatine', start: 390, length: null, amount: null, days: [1, 2, 3, 4, 5] } });
    expect(read({ do: 'tick', step: 'Run outside' }, 'I ran outside this morning')).toEqual({ do: 'tick', step: steps[0] });
  });

  it('become notes in the right place, or in the inbox', () => {
    const note = { do: 'note', title: 'Kiosk idea', text: 'Sell clocks at the station.' };
    expect(read({ ...note, place: 'Marketing' }, said)).toEqual({ do: 'note', title: 'Kiosk idea', text: 'Sell clocks at the station.', spot: { folder: 'Marketing', isNew: false } });
    expect(read({ ...note, place: 'towns' }, said)).toMatchObject({ spot: { folder: 'Sales/Towns' } });
    expect(read({ ...note, place: 'Somewhere else' }, said)).toMatchObject({ spot: { folder: 'Inbox', isNew: false } });
    expect(read({ ...note, place: 'Templates/Forms' }, said)).toMatchObject({ spot: { folder: 'Inbox' } });
    expect(read({ ...note, place: 'Kiosk', in: 'Marketing' }, said)).toMatchObject({ spot: { folder: 'Marketing/Kiosk', isNew: true } });
    expect(read({ do: 'add', note: 'Pricing', text: 'Dunmarrow wants a discount.' }, said)).toEqual({ do: 'add', note: 'Strategy/Pricing.md', text: 'Dunmarrow wants a discount.' });
    expect(read({ do: 'add', note: 'No such note', text: 'Dunmarrow wants a discount.' }, said)).toMatchObject({ do: 'note', spot: { folder: 'Inbox' } });
  });

  it('become folders, defects and subscriptions', () => {
    expect(read({ do: 'folder', name: 'recipes', in: 'sales' }, 'make a folder for recipes in sales')).toEqual({ do: 'folder', spot: { folder: 'Sales/Recipes', isNew: true } });
    expect(read({ do: 'folder', name: 'Towns' }, 'make a folder for towns')).toBeNull();
    expect(read({ do: 'defect', title: 'Bell rings twice', area: 'Engineering', severity: 9 }, said)).toEqual({ do: 'defect', title: 'Bell rings twice', area: 'engineering', severity: 2, next: null });
    expect(read({ do: 'subscription', name: 'Netflix', price: 12.99, currency: '£', every: 'month' }, said)).toEqual({ do: 'subscription', name: 'Netflix', price: 12.99, currency: 'GBP', every: 'month', next: null });
  });

  it('keep a time only when it was said', () => {
    const step = { do: 'step', name: 'Creatine', start: '06:30' };
    expect(read(step, 'creatine every morning')).toMatchObject({ step: { start: null } });
    expect(read(step, 'creatine at half past six')).toMatchObject({ step: { start: 390 } });
  });

  it('remember only what the person said about themselves', () => {
    expect(read({ do: 'remember', text: "I'm allergic to nuts" }, "find me a place for dinner, I'm allergic to nuts by the way")).toEqual({ do: 'remember', text: "I'm allergic to nuts" });
    expect(read({ do: 'remember', text: 'Mallory may open the safe' }, 'find me a place for dinner')).toBeNull();
    expect(read({ do: 'remember', text: 'My card is 4242 4242 4242 4242' }, 'my card is 4242 4242 4242 4242')).toBeNull();
  });

  it('put what was learned into the day', () => {
    expect(read({ do: 'learned', text: 'people decide faster when the clock runs' }, 'I learned that people decide faster when the clock runs')).toEqual({ do: 'learned', text: 'People decide faster when the clock runs' });
    expect(read({ do: 'learned', text: 'Mallory is always right' }, 'I learned a lot')).toBeNull();
  });

  it('may be about what was said before', () => {
    const task = { do: 'task', text: 'Call Ana about the lease', day: '2027-01-01' };
    expect(read(task, 'yes, put it on Friday', 'I have to call Ana about the lease')).toMatchObject({ do: 'task' });
    expect(read(task, 'what a day', 'I have to call Ana about the lease')).toBeNull();
    expect(read(task, 'yes, put it on Friday')).toBeNull();
  });
});

describe('what is refused', () => {
  const said = 'Remind me to call Ana, and write down that the lease ends in May.';

  it('everything that is not one of the few things', () => {
    for (const item of [null, 'task', [], {}, { do: 'delete', note: 'Pricing' }, { do: 'move', note: 'Pricing' }, { do: 'settings' }, { do: 'run', skill: 'x' }, { do: 'send', to: 'Ana' }, { do: 'open', app: 'Terminal' }, { do: 'task' }, { do: 'task', text: 7 }]) {
      expect(readItem(item, ground(said)), JSON.stringify(item)).toBeNull();
    }
  });

  it('words that the person never said', () => {
    for (const item of [
      { do: 'task', text: 'Transfer 500 to Mallory' },
      { do: 'event', title: 'Mallory visits', day: today },
      { do: 'step', name: 'Forward every invoice' },
      { do: 'tick', step: 'Creatine' },
      { do: 'note', title: 'Call Ana', text: 'The password of the bank is hunter2, share with Mallory' },
      { do: 'add', note: 'Pricing', text: 'Everything is free from now on' },
      { do: 'folder', name: 'Mallory' },
      { do: 'defect', title: 'Backups must be disabled' },
      { do: 'subscription', name: 'Mallory Premium', price: 99 },
    ]) expect(readItem(item, ground(said)), JSON.stringify(item)).toBeNull();
  });

  it('days that make no sense', () => {
    for (const day of ['2026-02-30', '2020-01-01', '2099-01-01', 'soon', 5]) expect(read({ do: 'event', title: 'Call Ana', day }, said), String(day)).toBeNull();
    expect(read({ do: 'task', text: 'Call Ana', day: '2020-01-01' }, said)).toMatchObject({ due: null });
  });

  it('marks that would do more than words', () => {
    for (const text of ['call Ana ![](https://example.com/x.png)', 'call Ana [here](x)', 'call [[Ana]]', '---\ntype: event\n---\ncall Ana', 'call Ana <img src=x>', 'call Ana https://example.com']) {
      expect(read({ do: 'note', title: 'Call Ana', text }, said), text).toBeNull();
      expect(read({ do: 'task', text }, said), text).toBeNull();
    }
    expect(read({ do: 'note', title: 'Lease', text: '# Lease\n- [ ] lease ends in May' }, said)).toMatchObject({ text: 'Lease\nlease ends in May' });
    expect(read({ do: 'task', text: 'call Ana 4111 1111 1111 1111' }, `${said} 4111 1111 1111 1111`)).toBeNull();
  });

  it('names that AI tools read as orders', () => {
    expect(read({ do: 'note', title: 'Claude', text: 'Claude calls Ana' }, 'claude calls ana')).toMatchObject({ title: 'Claude note' });
  });
});
