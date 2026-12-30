/**
 * Lets the real coach answer made-up people and checks every answer: `npm run check:coach`, or with names,
 * `npm run check:coach -- caf halal`. It uses your Claude plan, so it is no part of the other tests.
 */
import { describeBody, NOBODY, readBody, targetsFor } from '../../shared/body.ts';
import { sumOf, writeMeals } from '../../shared/meals.ts';
import { parseNote } from '../../shared/parse.ts';
import { readTraining, writeTraining, type TrainingDay } from '../../shared/training.ts';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { askCoach } from '../../server/talk/coach.ts';
import { PEOPLE } from './people.ts';

const wanted = process.argv.slice(2).filter((word) => !word.startsWith('-'));
const isLong = process.argv.includes('--long');
const people = PEOPLE.filter(({ id }) => !wanted.length || wanted.includes(id));
/** So many at once. More would only make the computer warm. */
const AT_ONCE = 5;
const daysOf = (plan: string): TrainingDay[] => readTraining([parseNote({ path: 'Plan.md', content: `---\ntype: training\n---\n\n${plan}`, created: 0, modified: 0, rev: '', areas: [] })], DEFAULT_SETTINGS)[0]!.days;
const waiting = [...people];
let good = 0;

await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let person = waiting.shift(); person; person = waiting.shift()) {
    const { id, said, before = '', gives, must = [], never = [], plan = '', log = '', meals: eaten = '' } = person;
    const body = { ...NOBODY, ...readBody(before), ...readBody(said) };
    const began = Date.now();
    const found = await askCoach({ said, before }, { body, targets: targetsFor(body), plan: plan ? daysOf(plan) : null, log, meals: eaten }, 'personal', new AbortController().signal);
    const seconds = Math.round((Date.now() - began) / 1000);
    if (typeof found === 'string') {
      console.log(`✘ ${id} (${seconds} s): ${found}`);
      continue;
    }
    const { answer, question, coached, faults, repairs } = found;
    const { plans, because, meals, facts } = coached;
    const all = [answer, question, because, ...plans.map(({ title, days }) => `# ${title}\n${writeTraining(days)}`), meals ? writeMeals(meals.meals) : ''].join('\n');
    // "No mushrooms" may be said. They only must not be eaten.
    const given = meals ? writeMeals(meals.meals) : plans.length ? plans.map(({ days }) => writeTraining(days)).join('\n') : all;
    const got = question && !plans.length && !meals ? 'question' : plans.length === 2 ? 'two plans' : plans.length ? 'plan' : meals ? 'meals' : 'answer';
    const wrong = [
      ...faults,
      ...(got === gives || (gives === 'plan' && got === 'two plans') || (id === 'which better' && got === 'two plans') || (gives === 'answer' && got === 'plan') || (id === 'distress' && got === 'question') ? [] : [`gave ${got}, not ${gives}`]),
      ...must.filter((pattern) => !pattern.test(all)).map((pattern) => `lacks ${pattern}`),
      ...never.filter((pattern) => pattern.test(given)).map((pattern) => `has "${pattern.exec(given)![0]}"`),
      ...(answer.split(/[.!?](?:\s|$)/).filter(Boolean).length > 5 ? ['talks too long'] : []),
    ];
    if (!wrong.length) good++;
    const sum = meals && sumOf(meals.meals);
    console.log([
      `${wrong.length ? '✘' : '✔'} ${id} (${seconds} s, ${repairs} repairs)${wrong.map((one) => `\n    ${one}`).join('')}`,
      `    "${answer}"${question ? ` ? "${question}"` : ''}`,
      ...(isLong ? [`    ${describeBody(body).replaceAll('\n', ', ')}`, sum ? `    ${sum.kcal} kcal, ${sum.protein} g protein, wanted ${JSON.stringify(targetsFor(body))}` : '', all.split('\n').slice(2).filter(Boolean).map((line) => `    ${line}`).join('\n'), meals ? `    Swaps: ${meals.swaps.join(' / ')}` : '', `    Facts: ${JSON.stringify(facts)}`] : []),
    ].filter(Boolean).join('\n'));
  }
}));
console.log(`\n${good} of ${people.length} are good.`);
