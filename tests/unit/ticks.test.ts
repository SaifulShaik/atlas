import { describe, expect, it } from 'vitest';
import { addDays } from '../../shared/dates.ts';
import { parseNote } from '../../shared/parse.ts';
import { readRoutines, type Routine } from '../../shared/routines.ts';
import { doneOn, recordOf, setTick, ticksByDay } from '../../shared/ticks.ts';
import type { NoteMeta } from '../../shared/types.ts';

const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };
const parse = (path: string, content: string): NoteMeta => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: [] });
const routineOf = (lines: string, props = ''): Routine => readRoutines([parse('Daily/Routines/Mine.md', `---\ntype: routine\n${props}---\n${lines}`)], settings)[0]!;

const { steps } = routineOf('- 06:00 Get up\n- 06:10-06:40 Run (15 min) on weekdays\n- 08:00 Water\n- 20:00 Water\n- Run: the long way\n');
const [up, run, morning, evening, long] = steps;
const keys = (content: string): string[] => [...doneOn(parse('Daily/2026-03-04.md', content), steps)];

describe('ticking a step', () => {
  it('writes a line into the note of the day, and only once', () => {
    const once = setTick('## Today\n\nWords.\n', run!, steps, true);
    expect(once).toBe('## Today\n\nWords.\n\n## Routine\n\n- [x] 06:10-06:40 Run (15 min)\n');
    expect(setTick(once, run!, steps, true)).toBe(once);
    expect(setTick(once, up!, steps, true)).toBe(`${once}- [x] 06:00 Get up\n`);
  });

  it('starts an empty note, and uses a heading that is there', () => {
    expect(setTick('', up!, steps, true)).toBe('## Routine\n\n- [x] 06:00 Get up\n');
    expect(setTick('## Routine\n\n## Notes\n', up!, steps, true)).toBe('## Routine\n\n- [x] 06:00 Get up\n\n## Notes\n');
    expect(setTick('## Routine\nWords.\n', up!, steps, true)).toBe('## Routine\n\n- [x] 06:00 Get up\nWords.\n');
  });

  it('takes its own line away again, but keeps what somebody wrote', () => {
    const once = setTick('Words.\n', up!, steps, true);
    expect(setTick(once, up!, steps, false)).toBe('Words.\n\n## Routine\n\n');
    const own = '## Routine\n\n- [x] 06:00 Get up: at seven, to be honest\n';
    expect(keys(own)).toEqual(['get up']);
    expect(setTick(own, up!, steps, false)).toBe(own.replace('[x]', '[ ]'));
    expect(setTick(setTick(own, up!, steps, false), up!, steps, true)).toBe(own);
  });

  it('understands other times and amounts, twins and longer names', () => {
    expect(keys('## Routine\n- [x] 07:30 Run (12 min)\n')).toEqual(['run']);
    expect(keys('## Routine\n- [x] Run: the long way\n')).toEqual(['run: the long way']);
    expect(keys('## Routine\n- [x] 20:00 Water\n- [ ] 08:00 Water\n')).toEqual(['water@20:00']);
    expect(keys('## Routine\n- [x] Water\n')).toEqual([]);
    expect(keys('- [x] Run\n\n## Later\n- [x] Get up\n')).toEqual([]);
    expect(keys(setTick(setTick('', morning!, steps, true), evening!, steps, true))).toEqual(['water@08:00', 'water@20:00']);
    expect(keys(setTick('', long!, steps, true))).toEqual(['run: the long way']);
  });

  it('keeps the line endings of Windows', () => expect(setTick('Words.\r\n', up!, steps, true)).toBe('Words.\r\n\r\n## Routine\r\n\r\n- [x] 06:00 Get up\r\n'));
});

describe('the record of a step', () => {
  const TODAY = '2026-03-04';
  const daily = (days: string[], text = '- [x] Run') => days.map((day) => parse(`Daily/${day}.md`, `## Routine\n\n${text}\n`));
  const back = (...ago: number[]): string[] => ago.map((days) => addDays(TODAY, -days));
  const record = (routine: Routine, days: string[]) => recordOf(routine.steps[0]!, routine, routine.steps, ticksByDay(daily(days), [routine], settings), TODAY);

  it('counts days kept and days in a row, and today only once it is done', () => {
    const routine = routineOf('- Run\n');
    expect(record(routine, back(1, 2, 3, 5))).toEqual({ kept: 4, due: 5, run: 3, missed: back(4)[0] });
    expect(record(routine, back(0, 1, 2, 3, 5))).toEqual({ kept: 5, due: 6, run: 4, missed: back(4)[0] });
    expect(record(routine, back(2))).toEqual({ kept: 1, due: 2, run: 0, missed: back(1)[0] });
    expect(record(routine, [])).toEqual({ kept: 0, due: 0, run: 0, missed: null });
  });

  it('skips days on which it is not due', () => {
    // The 4th of March 2026 is a Wednesday, so Friday and Monday came before it.
    const routine = routineOf('- Run on Mon, Fri\n', 'starts: 2026-02-20\n');
    expect(record(routine, ['2026-02-13', '2026-02-20', '2026-02-23', '2026-02-27', '2026-03-01', '2026-03-02'])).toEqual({ kept: 4, due: 4, run: 4, missed: null });
  });

  it('goes back four weeks for the days, and further for the run', () => {
    const routine = routineOf('- Run\n');
    expect(record(routine, Array.from({ length: 60 }, (_, i) => addDays(TODAY, -i)))).toEqual({ kept: 28, due: 28, run: 60, missed: null });
  });
});
