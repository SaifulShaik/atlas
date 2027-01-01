import * as fs from 'node:fs/promises';
import os from 'node:os';
import nodePath from 'node:path';
import { randomBytes } from 'node:crypto';
import { bodyOf, describeBody, NOBODY, readBody, targetsFor, type Body, type Targets } from '../../shared/body.ts';
import { addDays, toDay } from '../../shared/dates.ts';
import { checkMeals, forbidden, readMeals, sumOf, writeMeals } from '../../shared/meals.ts';
import { memoryForClaude, readMemory } from '../../shared/memory.ts';
import { FACTS, plainText, readCoached, type Coached } from '../../shared/talk/coach.ts';
import { nextDays, sayTime } from '../../shared/talk/words.ts';
import { minutesOf } from '../../shared/times.ts';
import { checkTraining, readLog, readTraining, writeLogged, writeTraining, type TrainingDay } from '../../shared/training.ts';
import type { JobEvent } from '../../shared/talk/jobs.ts';
import { findClaude, NOT_FOUND, startHands } from '../claude.ts';
import type { Core } from '../context.ts';
import { PROJECT } from '../project.ts';
import { ClaudeStream } from '../runs/stream.ts';
import { talkRules } from './prompt.ts';
import { countUsage } from './usage.ts';

const text = { type: 'string' };
const number = { type: 'number' };
const listOf = (properties: object, required = Object.keys(properties)): object => ({ type: 'array', items: { type: 'object', properties, required } });
const ANSWER = {
  type: 'object',
  properties: {
    answer: text,
    question: text,
    facts: { type: 'object', properties: Object.fromEntries(FACTS.map((name) => [name, text])) },
    plans: listOf({ title: text, days: listOf({ day: text, name: text, exercises: listOf({ name: text, sets: number, reps: text, rest: number, note: text }, ['name', 'sets', 'reps', 'rest']) }) }),
    because: text,
    meals: { type: 'object', properties: { day: text, meals: listOf({ name: text, time: text, foods: listOf({ what: text, kcal: number, protein: number, carbs: number, fat: number }) }), swaps: { type: 'array', items: text } } },
  },
  required: ['answer', 'question', 'facts', 'plans', 'because'],
};

const LONGEST = 4 * 60_000;
/** So often it gets its plan back with what is wrong. */
const REPAIRS = 2;

export interface CoachTask {
  said: string;
  before: string;
}
export interface Trainee {
  body: Body;
  targets: Targets | null;
  /** The plan they follow, what they did lately, and what they ate. */
  plan: TrainingDay[] | null;
  log: string;
  meals: string;
  /** What they told Atlas to remember. */
  memory: string;
}

export function traineeOf({ notebook, settings }: Pick<Core, 'notebook' | 'settings'>, { said, before }: CoachTask, today: string): Trainee {
  const notes = notebook.list();
  const known = bodyOf(notes, settings.value) ?? NOBODY;
  const body: Body = { ...known, ...readBody(before), ...readBody(said) };
  const [plan] = readTraining(notes, settings.value).filter(({ active }) => active);
  const since = addDays(today, -28);
  return {
    body,
    targets: targetsFor(body),
    plan: plan?.days ?? null,
    memory: memoryForClaude(readMemory(notes, settings.value)).join('\n'),
    log: readLog(notes, settings.value).filter(({ day }) => day >= since).slice(0, 40).map(writeLogged).join('\n'),
    meals: readMeals(notes, settings.value).slice(0, 1).map(({ day, meals }) => `${day ?? 'Without a day'}:\n${writeMeals(meals)}`).join('\n'),
  };
}

export function coachPrompt({ said, before }: CoachTask, { body, targets, plan, log, meals, memory }: Trainee, now: Date): string {
  const mark = randomBytes(8).toString('hex');
  const block = (words: string): string => `<material mark="${mark}">\n${words}\n</material mark="${mark}">`;
  const today = toDay(now);
  const parts = [`It is ${nextDays(today, 1)[0]!}, ${sayTime(minutesOf(now))}. The next days: ${nextDays(today, 8).slice(1).join(', ')}.`, `What is known about them:\n\n${block(describeBody(body))}`];
  if (memory) parts.push(`They told you before:\n\n${block(memory)}`);
  parts.push(targets ? `The targets for a day: ${targets.kcal} kcal, ${targets.protein[0]} to ${targets.protein[1]} g of protein. They would stay the same at about ${targets.stay} kcal.${targets.careful ? `\nCareful: ${targets.careful}` : ''}` : 'There are no targets yet, because their weight or height is not known.');
  if (plan) parts.push(`The training plan they follow now:\n\n${block(writeTraining(plan))}`);
  if (log) parts.push(`What they did in the last four weeks:\n\n${block(log)}`);
  if (meals) parts.push(`Their last plan of meals:\n\n${block(meals)}`);
  if (before) parts.push(`They said earlier in this conversation:\n\n${before}`);
  parts.push(`They say:\n\n${said}`);
  return parts.join('\n\n');
}

/** What the app finds wrong with it, for Claude to repair. */
export function faultsOf({ plans, meals, facts }: Coached, { body, targets, plan }: Trainee): string[] {
  const avoid = [body.avoid, body.diet, facts.avoid, facts.diet].filter(Boolean).join(', ') || null;
  const named = (faults: string[], name: string): string[] => faults.map((fault) => `${name}: ${fault}`);
  // What was so before is theirs. Somebody who only moves a day does not want more exercises.
  const kindOf = (fault: string): string => fault.replace(/\b(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day\b/g, 'A day');
  const old = new Set(plan ? checkTraining(plan, body.sessions).map(kindOf) : []);
  return [
    ...plans.flatMap(({ days, title }) => named(checkTraining(days, body.sessions).filter((fault) => !old.has(kindOf(fault))), title)),
    ...(plans.length === 2 && JSON.stringify(plans[0]!.days) === JSON.stringify(plans[1]!.days) ? ['The two plans are the same.'] : []),
    ...(meals ? named(checkMeals(meals.meals, targets, avoid), 'The meals') : []),
  ];
}

export interface Answered {
  answer: string;
  question: string;
  coached: Coached;
  /** What is still wrong after the repairs. */
  faults: string[];
  repairs: number;
}

/** Asks Claude, checks the plan and lets Claude repair it. A sentence says what went wrong instead. */
export async function askCoach(task: CoachTask, trainee: Trainee, kind: Core['info']['kind'], signal: AbortSignal, onStep: (step: string) => void = () => {}, now = new Date()): Promise<Answered | string> {
  const file = await findClaude();
  if (!file) return NOT_FOUND;
  const rules = talkRules(await fs.readFile(nodePath.join(PROJECT, 'templates/talk/coach.md'), 'utf8'), kind);
  const cwd = await fs.mkdtemp(nodePath.join(os.tmpdir(), 'atlas-coach-'));
  const first = coachPrompt(task, trainee, now);
  let prompt = first;
  let best: Answered | null = null;
  try {
    for (let repairs = 0; repairs <= REPAIRS; repairs++) {
      const stream = new ClaudeStream({ vault: cwd, skill: null, tools: [], onStep: () => {} });
      const claude = startHands(file, { prompt, rules, answer: ANSWER, cwd, allow: [], deny: [], place: { on: 'none' }, model: 'opus', budget: 1 }, (line) => void (stream.read(line) || claude.stop()));
      signal.addEventListener('abort', claude.stop, { once: true });
      const late = setTimeout(claude.stop, LONGEST);
      const { code, errors } = await claude.ended;
      clearTimeout(late);
      await countUsage('jobs', stream.takeTokens());
      if (signal.aborted) return '';
      if (!stream.output) return best ?? stream.explain(code, errors);
      const coached = readCoached(stream.output, toDay(now));
      const found: Answered = { answer: plainText(stream.output.answer, 1200), question: plainText(stream.output.question, 300), coached, faults: faultsOf(coached, trainee), repairs };
      if (!best || found.faults.length <= best.faults.length) best = found;
      if (!found.faults.length) break;
      onStep('Checking the numbers');
      prompt = `${first}\n\nYou answered this already:\n\n${JSON.stringify(stream.output)}\n\nThe app checked it and found:\n\n${found.faults.map((fault) => `- ${fault}`).join('\n')}\n\nRepair exactly that, keep the rest, and give the whole answer again. Say nothing about the repair.`;
    }
  } finally {
    await fs.rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
  return best!;
}

export async function doCoach(task: CoachTask, core: Core, tell: (event: JobEvent) => void, signal: AbortSignal): Promise<void> {
  const trainee = traineeOf(core, task, toDay(new Date()));
  tell({ type: 'step', text: 'Thinking about your plan' });
  const found = await askCoach(task, trainee, core.info.kind, signal, (step) => tell({ type: 'step', text: step }));
  if (signal.aborted) return;
  if (typeof found === 'string') return tell({ type: 'problem', text: found });
  const { coached } = found;
  // Better no plan than one with something that makes them ill.
  const avoid = [trainee.body.avoid, trainee.body.diet, coached.facts.avoid, coached.facts.diet].filter(Boolean).join(', ');
  if (avoid && coached.meals?.meals.some(({ foods }) => foods.some(({ what }) => forbidden(what, avoid)))) return tell({ type: 'problem', text: `I couldn't make a day without what you don't eat. Tell me two or three things you like, and I'll try again.` });
  const sum = coached.meals && sumOf(coached.meals.meals);
  const total = sum ? ` That's ${sum.kcal.toLocaleString('en-GB')} calories and ${sum.protein} grams of protein.` : '';
  tell({ type: 'done', answer: `${found.answer}${total}`, question: found.question, page: '', events: [], payments: [], coached });
}
