import type { Ask } from '../../shared/types.ts';
import { addDays, daysBetween, fromDay, isDay } from '../../shared/dates.ts';
import { PLAN_TYPE, planEnd, STAGES } from '../../shared/plans.ts';
import { parseTaskLine } from '../../shared/tasks.ts';
import type { Answer } from '../runs/stream.ts';
import { objects, oneLine, texts } from './read.ts';
import type { Sources } from './sources.ts';

const from = { type: 'array', items: { type: 'string' }, description: 'Paths of the notes this comes from, exactly as given. Empty when it is in none of them.' };

/** The shape of a marketing plan. Atlas makes a note of it. */
export const PLAN_ANSWER = {
  type: 'object',
  properties: {
    goal: { type: 'string', description: 'One sentence: what should be different when the time is over.' },
    audience: { type: 'string', description: 'One or two sentences: who this is for, from the notes.' },
    stages: {
      type: 'array',
      description: 'One entry for each stage, in this order: notice, interest, yes, keep.',
      items: {
        type: 'object',
        properties: {
          stage: { type: 'string', enum: STAGES.map(({ id }) => id) },
          ideas: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, from }, required: ['text', 'from'], additionalProperties: false } },
        },
        required: ['stage', 'ideas'],
        additionalProperties: false,
      },
    },
    schedule: {
      type: 'array',
      description: 'What to do on which day.',
      items: {
        type: 'object',
        properties: {
          day: { type: 'string', description: 'YYYY-MM-DD, one of the days given.' },
          task: { type: 'string', description: 'One thing one person can finish, starting with a verb. No date in it.' },
          minutes: { type: 'integer' },
          stage: { type: 'string', enum: STAGES.map(({ id }) => id) },
          carries: { type: 'integer', description: 'Number of the open task from the last plan that this continues, or 0.' },
        },
        required: ['day', 'task', 'minutes', 'stage', 'carries'],
        additionalProperties: false,
      },
    },
    numbers: {
      type: 'array',
      description: 'Two to four numbers to watch.',
      items: { type: 'object', properties: { name: { type: 'string' }, now: { type: 'string', description: 'What it is today, only if a note says so. Otherwise empty.' }, from }, required: ['name', 'now', 'from'], additionalProperties: false },
    },
    missing: { type: 'array', items: { type: 'string' }, description: 'What the notes do not say and the founder has to tell or decide.' },
  },
  required: ['goal', 'audience', 'stages', 'schedule', 'numbers', 'missing'],
  additionalProperties: false,
};

/** "45 min", "2 h", "1 h 30 min". */
export function duration(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ') || '0 min';
}

const dayName = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const withYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** "Marketing 10 March to 16 March 2031" */
export const planTitle = (first: string, last: string): string => `Marketing ${dayName.format(fromDay(first))} to ${withYear.format(fromDay(last))}`;

interface Step {
  day: string | null;
  text: string;
  minutes: number;
}

/** The schedule with days that Atlas has checked. One outside of the plan loses its day instead of landing anywhere. */
function readSteps(answer: Record<string, unknown>, first: string, last: string): (Step & { carries: number })[] {
  return objects(answer.schedule, 80)
    .map((item) => {
      const day = typeof item.day === 'string' && isDay(item.day) && item.day >= first && item.day <= last ? item.day : null;
      const minutes = typeof item.minutes === 'number' && item.minutes > 0 ? Math.min(Math.round(item.minutes), 16 * 60) : 30;
      // A day or a tick written into the words would count as the real one.
      const text = parseTaskLine(`- [ ] ${oneLine(item.task, 240)}`)?.text ?? '';
      return { day, text, minutes, carries: typeof item.carries === 'number' ? item.carries : 0 };
    })
    .filter(({ text }) => text)
    .sort((a, b) => (a.day ?? '~').localeCompare(b.day ?? '~'));
}

export interface MadePlan {
  answer: Answer;
  /** Which tasks of the last plan go on in this one. */
  carried: Ask['carried'];
}

/** Makes a note of a plan. Returns null when there is nothing in it to work with. */
export function planNote(output: Record<string, unknown>, ask: Ask, sources: Sources): MadePlan | null {
  const first = ask.start!;
  const last = planEnd(first, ask.kind === 'month' ? 'month' : 'week');
  const hours = ask.hours!;
  const goal = sources.onlyReal(oneLine(output.goal));
  const steps = readSteps(output, first, last);
  if (!goal || !steps.length) return null;

  const lines = ['---', `type: ${PLAN_TYPE}`, `from: ${first}`, `to: ${last}`, `hours a week: ${hours}`, '---', goal, ''];
  const audience = sources.onlyReal(oneLine(output.audience, 600));
  if (audience) lines.push(`**Who it is for:** ${audience}`, '');

  const stages = objects(output.stages, 12);
  for (const { id, title } of STAGES) {
    const ideas = stages.filter(({ stage }) => stage === id).flatMap(({ ideas: found }) => objects(found, 8));
    lines.push(`## ${title}`, '');
    const said = ideas.flatMap((idea) => {
      const text = sources.onlyReal(oneLine(idea.text));
      return text ? [`- ${text} (${sources.links(idea.from) ? `from ${sources.links(idea.from)}` : 'a new idea, not from your notes'})`] : [];
    });
    lines.push(...(said.length ? said : ['Nothing in the notes for this yet.']), '');
  }

  const over: string[] = [];
  lines.push('## Schedule', '');
  for (let week = first; week <= last; week = addDays(week, 7)) {
    const mine = steps.filter(({ day }) => day && daysBetween(week, day) >= 0 && daysBetween(week, day) < 7);
    const planned = mine.reduce((sum, { minutes }) => sum + minutes, 0);
    const name = `Week of ${dayName.format(fromDay(week))}`;
    if (planned > hours * 60) over.push(`${name} has ${duration(planned)} of work, and you have ${duration(hours * 60)}.`);
    lines.push(`${name}: ${duration(planned)} of ${duration(hours * 60)}`, '', ...mine.map(({ day, text, minutes }) => `- [ ] ${sources.onlyReal(text)} (${duration(minutes)}) due:${day}`), ...(mine.length ? [''] : []));
  }
  const loose = steps.filter(({ day }) => !day);
  if (loose.length) lines.push('Without a day:', '', ...loose.map(({ text, minutes }) => `- [ ] ${sources.onlyReal(text)} (${duration(minutes)})`), '');

  const numbers = objects(output.numbers, 6).flatMap((number) => {
    const name = oneLine(number.name, 160);
    const [now, links] = [oneLine(number.now, 160), sources.links(number.from)];
    // A number without a note behind it is a guess, and a guess does not look like a fact here.
    return name ? [`- ${name}. ${now && links ? `Now: ${now} (from ${links})` : 'Your notes do not say what it is now.'}`] : [];
  });
  lines.push('## Numbers to watch', '', ...(numbers.length ? numbers : ['- None yet.']), '');

  const taken = new Set(steps.map(({ carries }) => carries));
  const carried = ask.carried.filter((_, i) => taken.has(i + 1));
  const missing = [
    ...over.map((text) => `${text} Take something out.`),
    ...(loose.length ? ['Choose a day for what stands above without one.'] : []),
    ...texts(output.missing, 12).map(sources.onlyReal),
    ...ask.carried.filter((one) => !carried.includes(one)).map(({ path, line }) => `Still open in ${sources.links(path) || 'the last plan'}: ${parseTaskLine(line)?.text ?? line.trim()}`),
  ];
  lines.push('## What I need from you', '', ...(missing.length ? missing.map((text) => `- ${text}`) : ['- Nothing. Read it once more before you start.']), '');

  const summary = [
    `${steps.length} ${steps.length === 1 ? 'thing' : 'things'} to do for ${duration(hours * 60)} a week.`,
    ...over,
    missing.length ? 'The last part says what is missing.' : '',
  ].filter(Boolean).join(' ');
  return { answer: { title: planTitle(first, last), summary, content: lines.join('\n') }, carried };
}
