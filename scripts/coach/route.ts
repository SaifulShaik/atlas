/**
 * Whether the small model hands everyday sentences to the right place: `npm run check:routes`. It uses your Claude plan
 * and made-up notes. What is understood without a model is tested in tests/unit.
 */
import type { NoteMeta } from '../../shared/types.ts';
import { parseNote } from '../../shared/parse.ts';
import { DEFAULT_SETTINGS } from '../../server/settings.ts';
import { TalkDesk } from '../../server/talk/desk.ts';
import type { Core } from '../../server/context.ts';

const CASES: [said: string, wanted: RegExp][] = [
  ['Can you go through my school email and tell me if there is anything important?', /"on":"mail"/],
  ['Find all the subscriptions I pay for in my personal email.', /"on":"mail"/],
  ['Look at my receipts in my mail and track what I spent last month.', /"on":"mail"/],
  ['Did my prof write back? Check my uni email.', /"on":"mail"/],
  ["My options are limited because I'm in uni and we have a caf that serves us stuff, so help me out with my meals.", /"on":"coach"/],
  ["I don't like the second exercise, swap it for something else.", /"on":"coach"/],
  ['How many reps should I be doing on leg day?', /"on":"coach"/],
  ['Is creatine worth it?', /"on":"coach"/],
  ['Grabbed a coffee and a bagel at the caf, came to seven fifty.', /"do":"spent".*7\.5/],
  ['Did bench today, sixty kilos, three sets, eight, eight and then seven.', /"do":"sets".*60.*8,\s*8,\s*7/],
  ['I signed up for a music thing, it is eleven ninety nine every month starting today.', /"do":"subscription"/],
  ['Am I spending too much on food?', /food|76/i],
  ['Remind me to call my mom tomorrow at six.', /"do":"(?:task|event)"/],
  ['Look up when the library closes today.', /"on":"web"/],
  ['Write an email to my prof that I am sick.', /"on":"web"/],
];

const day = new Date().toLocaleDateString('en-CA');
const files = {
  [`Money/Expenses ${day.slice(0, 7)}.md`]: `---\ntype: expenses\n---\n\n- ${day} | Groceries | 76 CAD | Food\n- ${day} | Bus pass | 143 CAD | Transport\n`,
  'Fitness/Full body.md': `---\ntype: training\nstatus: active\n---\n\n${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((name) => `## ${name}: Full body\n\n- Back squat: 4 x 5-8\n- Leg press: 3 x 8-12\n`).join('\n')}`,
};
const notes: NoteMeta[] = Object.entries(files).map(([path, content]) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas: [] }));
const core = {
  info: { kind: 'personal' },
  settings: { value: { ...DEFAULT_SETTINGS, talk: { ...DEFAULT_SETTINGS.talk, accounts: [{ name: 'school', address: 'ana@uni.example', at: 'gmail' }, { name: 'personal', address: 'ana@example.com', at: 'gmail' }] } } },
  notebook: { list: () => notes, folders: ['Money', 'Fitness'], onChange: () => () => {}, peek: (path: string) => (files[path] ? { content: files[path] } : null) },
} as unknown as Core;

const waiting = [...CASES];
let good = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  const desk = new TalkDesk(core);
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [said, wanted] = next;
    let answer = '';
    const problem = await desk.say({ said } as Parameters<TalkDesk['say']>[0], (text) => void (answer += text), new AbortController().signal);
    const isGood = !problem && wanted.test(answer.replace(/(["\]\d}]): +/g, '$1:'));
    if (isGood) good++;
    console.log(`${isGood ? '✔' : '✘'} ${said}\n    ${(problem ?? answer).replaceAll('\n', '\n    ')}`);
  }
  await desk.close();
}));
console.log(`\n${good} of ${CASES.length} went to the right place.`);
