import { fromDay } from '../../shared/dates.ts';
import { STAGES } from '../../shared/plans.ts';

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
