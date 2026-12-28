import { addDays } from '../../../shared/dates.ts';
import { isNothing, readDone, type CheckIn } from '../../../shared/talk/checkin.ts';
import { LEARNED } from '../../../shared/talk/day.ts';
import { capital } from '../../../shared/talk/fast.ts';
import { listed } from '../../../shared/talk/words.ts';
import type { Step } from '../../../shared/routines.ts';
import { readTask } from '../../../shared/tidy.ts';
import { messageOf } from '../../lib/api.ts';
import { load, store } from '../../lib/storage.ts';
import { today } from '../../lib/time.ts';
import { whatIsOn } from '../../store/calendar.ts';
import { sayBrief, savedOf } from './commands.ts';
import { keepLine, save, type Outcome, type Saved } from './save.ts';
import { ask, checkIn, follow, interrupt, isSame, mouth, tell } from './talk.ts';

type Done = Partial<Record<CheckIn, string>>;
const DONE = 'checked-in';

export const isChecked = (kind: CheckIn): boolean => load<Done>(DONE, {})[kind] === today();
/** Once a day is enough, also when the answer was "not today". */
export const setChecked = (kind: CheckIn): void => store(DONE, { ...load<Done>(DONE, {}), [kind]: today() });

export const FIRST: Record<CheckIn, string> = { morning: 'Good morning', evening: 'How was your day?' };

interface Question {
  /** What to ask. Null leaves it out. */
  asks: () => string | null;
  /** What to do with an answer that says something. */
  take: (said: string) => Promise<Outcome[]>;
}

/** Longer answers are thoughts, and no task. */
const TASK_WORDS = 14;
/** So long the next question waits for what Claude makes of the last answer. */
const PATIENCE = 2500;

const pause = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));
const words = async (heading: string, said: string): Promise<Outcome[]> => [{ saved: { where: heading, what: said.length > 80 ? `${said.slice(0, 79)}…` : said, ...(await keepLine(heading, capital(said))) } }];

/** In the order somebody wrote them down. */
const openSteps = (): Step[] => whatIsOn(today()).flatMap((thing) => (thing.kind === 'step' && !thing.done && thing.step.kind !== 'rule' ? thing.step : [])).sort((a, b) => a.line - b.line);

/** "I have to call Ana and I want to write" becomes a task for a day, or stays words when it is long. */
async function plan(said: string, day: string): Promise<Outcome[]> {
  const { text } = readTask(said.replace(/^(?:(?:yes|yeah|well|so|um|just)[\s,]+)*(?:i(?:'ll| will| need to| have to| want to| should| must|'d like to)|to)\s+/i, ''), today());
  return text.split(/\s+/).length > TASK_WORDS ? words('Plans', said) : [await save({ do: 'task', text: capital(text.replace(/\.$/, '')), due: day })];
}

/** What Claude makes of the answers in the meantime. Without Claude the words are written down all the same. */
function questions(kind: CheckIn, later: (said: string) => void): Question[] {
  if (kind === 'morning') return [{ asks: () => `${sayBrief()} What matters most today?`, take: (said) => plan(said, today()) }];
  let steps: Step[] = [];
  return [
    {
      asks: () => FIRST.evening,
      take: async (said) => {
        const kept = await words('How the day was', said);
        later(said);
        return kept;
      },
    },
    {
      asks: () => {
        steps = openSteps();
        return steps.length ? `Did you do ${listed(steps.slice(0, 5).map(({ name }) => name))}${steps.length > 5 ? ` and the other ${steps.length - 5}` : ''}?` : null;
      },
      take: async (said) => {
        const done = readDone(said, steps);
        if (!done) return words('Routine, in my words', said);
        const outcomes: Outcome[] = [];
        for (const step of done) outcomes.push(await save({ do: 'tick', step }));
        return outcomes;
      },
    },
    { asks: () => 'What did you learn today?', take: (said) => words(LEARNED, said) },
    { asks: () => 'Anything for tomorrow?', take: (said) => plan(said, addDays(today(), 1)) },
  ];
}

/** Asks one question after the other. "Stop" ends it at any time, and what was said until then is written down. */
export function start(when: CheckIn | null): void {
  const kind = when ?? (new Date().getHours() < 12 ? 'morning' : 'evening');
  setChecked(kind);
  interrupt();
  const same = isSame();
  const outcomes: Outcome[] = [];
  let thinking: Promise<unknown> = Promise.resolve();
  const list = questions(kind, (said) => {
    thinking = ask(said, true).then((found) => void outcomes.push(...found.filter((outcome) => 'saved' in outcome)), () => {});
  });

  const next = async (): Promise<void> => {
    // Somebody who said "I ran" should not be asked about the run.
    await Promise.race([thinking, pause(PATIENCE)]);
    if (!same()) return;
    for (let question = list.shift(); question; question = list.shift()) {
      const text = question.asks();
      if (text === null) continue;
      const { take } = question;
      follow(async (said) => {
        if (!isNothing(said)) outcomes.push(...(await take(said).catch((error: unknown): Outcome[] => [{ failed: `That could not be saved. ${messageOf(error)}` }])));
        await next();
      });
      return tell(text);
    }
    follow(null);
    const saved: Saved[] = savedOf(outcomes);
    const failed = outcomes.flatMap((outcome) => ('failed' in outcome ? outcome.failed : []));
    const end = saved.length ? "It's all written down." : 'Nothing to write down then.';
    tell([...failed, failed.length ? '' : end, kind === 'evening' ? 'Sleep well.' : 'Have a good day.'].filter(Boolean).join(' '), { saved, isProblem: failed.length > 0 });
  };
  void next().then(() => mouth.rest());
}

checkIn.start = start;
