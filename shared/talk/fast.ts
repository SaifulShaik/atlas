import { readBody, type Body } from '../body.ts';
import { addDays } from '../dates.ts';
import { readCosts, readSpent, type CostQuestion, type ExpenseText } from '../expenses.ts';
import type { AreaId, NotePath } from '../types.ts';
import type { CheckIn } from './checkin.ts';
import type { ChromeProfile } from '../types.ts';
import { isNews, readCity, readWeather, type WeatherQuestion } from '../outside.ts';
import { readMemoryCommand, type Fact, type MemoryCommand } from '../memory.ts';
import { isCheckup } from './checkup.ts';
import { readSum } from './sums.ts';
import { readOrder, type Order, type OrderCommand } from './orders.ts';
import { readDesk, type DeskCommand } from './desk.ts';
import { profileNamed } from './chrome.ts';
import { appNamed, readSearch, siteNamed, type SearchSite } from './apps.ts';
import { stepNamed, type Step } from '../routines.ts';
import { readDay, readTask } from '../tidy/thoughts.ts';
import { takeWhere, type Where } from './where.ts';
import { isBack, readName, readOuting, type Outing } from './outing.ts';
import { lengthTo, readLength, TIME, timeFrom } from '../times.ts';

/** Views that can be opened by name. */
export type ViewName = 'brain' | 'company' | 'today' | 'tidy' | 'subscriptions' | 'money' | 'fitness' | 'defects' | 'ask' | 'skills' | 'review' | 'search' | 'settings' | 'start';

export type Target =
  | { kind: 'view'; view: ViewName }
  | { kind: 'calendar'; mode: 'day' | 'week' | 'month' | 'routine' | null; day: string | null }
  /** The notes of the meetings of a day. */
  | { kind: 'meetings'; day: string }
  /** The note of a day. */
  | { kind: 'daily'; day: string }
  | { kind: 'area'; id: AreaId; name: string }
  | { kind: 'note'; path: NotePath; title: string }
  /** Another app of this Mac, by the name it has there. */
  | { kind: 'app'; name: string }
  /** Another profile of Chrome, by what somebody calls it. */
  | { kind: 'chrome'; name: string; folder: string }
  /** A well-known website, by its name. */
  | { kind: 'site'; name: string };

/** Words of somebody's own that open several things at once. Only the words are kept, so it can never do more than they can. */
export interface Setup {
  name: string;
  /** Such as "open my calendar on the monitor and today's meeting notes here". */
  say: string;
}

export interface NewEvent {
  title: string;
  day: string;
  start: number | null;
  length: number | null;
  meeting: boolean;
}

/** What a clear sentence asks for. Nothing here can take anything away. */
export type Command =
  /** Without a place it opens in the window of Atlas. */
  | { do: 'open'; target: Target; where?: Where }
  /** Null when Atlas cannot tell what it should open. */
  | { do: 'setup'; name: string; say: string | null }
  /** With `only`, what stands in the calendar and not a step of the routine. */
  | { do: 'next'; only?: 'event' }
  /** "Did I run today?" and "When do I run?" */
  | { do: 'step'; ask: 'did' | 'when'; step: Step }
  /** "Am I free at 3?" Without a time it is about the whole day. */
  | { do: 'free'; day: string; start: number | null }
  | DeskCommand
  | MemoryCommand
  | OrderCommand
  | { do: 'weather'; ask: WeatherQuestion }
  | { do: 'news' }
  /** Where they live, for the weather. */
  | { do: 'city'; name: string }
  | { do: 'usage' }
  | { do: 'checkup' }
  /** The answer to a small sum. */
  | { do: 'sum'; text: string }
  | { do: 'spent'; expense: ExpenseText }
  | { do: 'costs'; ask: CostQuestion }
  /** What is paid again and again. */
  | { do: 'subs' }
  | { do: 'workout'; day: string }
  /** The meals that are planned for a day. */
  | { do: 'meals'; day: string }
  | { do: 'sameMeals'; from: string; to: string }
  /** Follows the other training plan from now on. */
  | { do: 'otherPlan' }
  | { do: 'body'; body: Partial<Body> }
  | { do: 'search'; site: SearchSite; words: string }
  /** Something to open that is neither here nor on this Mac. */
  | { do: 'missing'; name: string }
  | { do: 'day'; day: string }
  | { do: 'tasks' }
  /** The day in short, as in the morning. */
  | { do: 'brief' }
  /** The day in the view made for it, part by part. */
  | { do: 'start' }
  /** "Can I skip the gym?" */
  | { do: 'skip' }
  | { do: 'tick'; steps: Step[] }
  | { do: 'task'; text: string; due: string | null }
  /** With `rings`, Atlas also says it out loud at that time. */
  | { do: 'event'; event: NewEvent; rings?: true }
  /** Null picks the one that fits the time. */
  | { do: 'checkIn'; when: CheckIn | null }
  /** Goes out now, or is back. */
  | { do: 'out'; outing: Outing }
  | { do: 'back' }
  | { do: 'name'; name: string }
  | { do: 'undo' }
  | { do: 'stop' };

/** What the words can mean in this workspace. */
export interface Known {
  today: string;
  /** The currency somebody pays with, days with planned meals, and whether they follow a training plan. */
  currency?: string | null;
  mealDays?: string[];
  trains?: boolean;
  /** What Atlas was told to remember. */
  memory?: Fact[];
  /** What Atlas does by itself. */
  orders?: Order[];
  areas: { id: AreaId; name: string }[];
  /** Steps of today's routine. */
  steps: Step[];
  /** The one note somebody means by its name, or null. */
  noteNamed: (words: string) => { path: NotePath; title: string } | null;
  setups?: Setup[];
  /** Names of the apps on this Mac. Only the Mac app knows them. */
  apps?: string[];
  chrome?: ChromeProfile[];
}

/** Longer than this is somebody thinking aloud, and that is for Claude. */
const MOST_WORDS = 30;

/** After "hey", a Mac sometimes hears "at last" or "antlers". The Mac app knows the same, in Wake.swift. */
const WAKE = /^(?:(?:hey|hi|ok|okay|hello)[\s,]+a[dnt]{1,2}[\s-]?l+[aeu]r?s+t?|(?:(?:hey|hi|ok|okay|hello)[\s,]+)?atlas)\b[\s,.!:?]*/i;
const PLEASE = /^(?:(?:please|now|then|and|so|ok|okay|um|uh|well|alright|all right)[\s,]+|(?:can|could|would|will) you (?:please )?|i(?:'d| would) like (?:you )?to |i want (?:you )?to |let's |go ahead and )+/i;
const TAIL = /(?:[\s,]+(?:please|for me|now|thanks|thank you|atlas))+$/i;

/** Takes off the name and the politeness. */
export function core(text: string): string {
  const calm = text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(WAKE, '').replace(PLEASE, '');
  const end = (words: string): string => words.replace(/[\s.!?,;:]+$/, '');
  return end(end(calm).replace(TAIL, ''));
}

const STARTS = String.raw`(?:open|launch|show|bring up|pull up|go to|take me to|what(?:'s| is| do| are| have)|remind me|add|put|schedule|tick|check off|mark|undo|stop)\b`;
/** Where one command ends and the next begins. "3 p.m. about the lease" goes on. */
const SPLIT = new RegExp(String.raw`(?<!\b[ap]\.?m)[.?!;]+\s+(?=\S)|,?\s+(?:and then|then|and|also)\s+(?=(?:please\s+)?${STARTS})|,\s+(?=${STARTS})`, 'i');

/** The commands in a sentence, in order. Null when any part of it is not clear, because then Claude hears all of it. */
export function understand(text: string, known: Known): Command[] | null {
  const words = core(text).replace(/^tell me (?=(?:what|whats|when|how)\b)/i, '').replace(/^(?:read|tell|give)(?: me)? my (?=(?:calendar|schedule|agenda)\b)/i, "what's on my ");
  if (!words || words.split(' ').length > MOST_WORDS) return null;
  const setup = madeSetup(words, known) ?? usedSetup(words, known);
  if (setup) return setup;
  // All of it belongs to the order, also when it names two things.
  const order = readOrder(words, known.orders ?? []);
  if (order) return [order];
  const commands: Command[] = [];
  for (const part of words.split(SPLIT).map(core).filter(Boolean)) {
    const found = one(part, known);
    if (!found) return null;
    commands.push(...found);
  }
  return commands.length ? commands : null;
}

/* ---------- Setups ---------- */

const WHEN = /^(?:when(?:ever)?|if) i say (?:["“]([^"”]+)["”]|(.+?)),?\s+(?:then |you |please |should )*((?:open|show|bring up|pull up|put|go to)\s.+)$/i;
const BEGIN = /^(?:(?:start|begin|switch to|open|it's|it is|time for|set up|let's (?:start|begin))\s+)?(?:my |the )?/i;
const sameName = (a: string, b: string): boolean => core(a).toLowerCase() === core(b).toLowerCase();

/** What a setup opens, or null. It can open things, and nothing else. */
export function readSetup(say: string, known: Known): Command[] | null {
  const commands = understand(say, { ...known, setups: [] });
  return commands?.every((command) => command.do === 'open') ? commands : null;
}

/** Whether words can be the name of a setup. Words that mean something already cannot. */
export const isSetupName = (name: string, known: Known): boolean => /^[\p{L}\p{N}][\p{L}\p{N}' -]{1,39}$/u.test(name) && name.split(' ').length <= 5 && understand(name, { ...known, setups: [] }) === null;

function madeSetup(text: string, known: Known): Command[] | null {
  const found = WHEN.exec(text);
  if (!found) return null;
  const name = core((found[1] ?? found[2])!).toLowerCase();
  const say = found[3]!;
  return [{ do: 'setup', name, say: isSetupName(name, known) && readSetup(say, known) ? say : null }];
}

function usedSetup(text: string, known: Known): Command[] | null {
  const setup = known.setups?.find(({ name }) => sameName(name, text) || sameName(name, text.replace(BEGIN, '')));
  return setup ? (readSetup(setup.say, known) ?? [{ do: 'setup', name: setup.name, say: null }]) : null;
}

const CHECK_IN = /^(?:(?:let's |start |do |begin )*(?:do )?(?:my |the |an? )?(?:(morning|evening) )?check[- ]?in|ask me (?:about|how) my day(?: was)?|(?:let's )?talk about my day)$/i;

const SUBS = /^(?:(?:check|go through|show(?: me)?|list|read(?: me)?|tell me(?: about)?) (?:all )?(?:of )?my subscriptions?|what(?:'s| is| are) my subscriptions?|what subscriptions? do i (?:have|pay(?: for)?)|how much (?:do i (?:pay|spend) (?:for|on)|are|do) (?:all )?(?:of )?(?:my )?subscriptions?(?: cost(?: me)?)?|what do my subscriptions? cost(?: me)?|which subscriptions? (?:are|is) (?:due|next))\??$/i;
const WORKOUT = /^(?:what(?:'?s| is) (?:my |the |today's )?(?:workout|training|gym(?: session)?)(?: plan)?|what (?:am i|do i|should i) (?:train(?:ing)?|work(?:ing)? ?out|do(?:ing)? (?:at|in) the gym)|(?:tell|read|give) me my (?:workout|training))(?: (?:for |on )?(.+?))?\??$/i;
const MEALS = /^(?:what (?:should|do|can|am) i (?:eat|eating|have to eat)|what(?:'s| is) (?:my|the) (?:meal plan|food|diet)|what are my meals|(?:tell|read|give) me my (?:meals|meal plan|food))(?: (?:for |on )?(.+?))?\??$/i;
const SAME_FOOD = /^(?:(?:i(?:'ll| will| want to| wanna)|let me|let's) )?(?:(?:eat|have|copy|repeat|use|do|keep) )?(?:the )?same (?:food|meals?|thing to eat|meal plan|diet)(?: as today)?(?: again)?(?: (?:for|on|to) )?\s*(.+)?$|^(?:copy|repeat) (?:my |today's |the )*(?:food|meals?|meal plan|diet)(?: (?:for|on|to|again) )?\s*(.+)?$/i;
const OTHER_PLAN = /^(?:(?:use|switch to|follow|take|go with|i(?:'ll| want to| wanna)? (?:take|use|follow|go with)) )(?:the )?(?:other|second) (?:(?:training|workout|gym) )?(?:plan|one|split)$/i;

/** Money, training and food, as far as it is written down already. */
function ownThings(text: string, { today, currency = null, mealDays = [], trains = false }: Known): Command[] | null {
  const expense = readSpent(text, today, currency);
  if (expense) return [{ do: 'spent', expense }];
  const ask = readCosts(text, today);
  if (ask) return [{ do: 'costs', ask }];
  if (SUBS.test(text)) return [{ do: 'subs' }];
  const dayIn = (words: string | undefined): string | null => (words ? (/^(?:today|now|tonight)$/i.test(words) ? today : readDay(words.replace(/^(?:for|on) /i, ''), today)) : today);
  const workout = trains && WORKOUT.exec(text);
  if (workout) {
    const day = dayIn(workout[1]);
    if (day) return [{ do: 'workout', day }];
  }
  const same = mealDays.length ? SAME_FOOD.exec(text) : null;
  if (same) {
    const to = (same[1] ?? same[2]) ? dayIn(same[1] ?? same[2]) : addDays(today, 1);
    const from = mealDays.filter((day) => day !== to).toSorted().findLast((day) => day <= (to ?? '')) ?? null;
    if (to && from) return [{ do: 'sameMeals', from, to }];
  }
  const meals = MEALS.exec(text);
  const day = meals && dayIn(meals[1]);
  if (day && mealDays.includes(day)) return [{ do: 'meals', day }];
  if (trains && OTHER_PLAN.test(text)) return [{ do: 'otherPlan' }];
  if (/^i (?:now )?weigh(?:ed(?: in at)?)?(?: now)? [\d.]+ ?(?:kg|kilos?|kilograms?|lbs?|pounds)(?: (?:now|today|this morning))?$/i.test(text)) return [{ do: 'body', body: readBody(text) }];
  return null;
}

function one(text: string, known: Known): Command[] | null {
  const own = ownThings(text, known);
  if (own) return own;
  if (/^(?:stop(?: it| talking| listening)?|shut up|shush|hush|that's enough|go to sleep|(?:be )?quiet|never ?mind|that's (?:all|it)(?: for now)?|(?:good)?bye(?: bye)?|good ?night|(?:thanks|thank you)(?:,? that's all)?|we're done|end(?: the)? conversation)$/i.test(text)) return [{ do: 'stop' }];
  if (/^(?:undo(?: (?:that|this|it|the last (?:one|thing)))?|take (?:that|it) back|scrap that|(?:no,? )?(?:remove|delete) that(?: again)?)$/i.test(text)) return [{ do: 'undo' }];
  if (/^(?:(?:how many|how much|what's my|what are my|show me my|tell me my) )(?:claude )?(?:tokens?|usage)(?: usage| use)?(?: (?:did|have|do) (?:i|we) (?:used?|spent|spend))?(?: (?:with|on|for) (?:you|atlas))?(?: (?:so far|today|this week))*$/i.test(text)) return [{ do: 'usage' }];
  const desk = readDesk(text, { today: known.today, hasDesk: !!known.apps?.length }, (words) => readDay(words, known.today));
  if (desk) return [desk];
  const sum = readSum(text);
  if (sum) return [{ do: 'sum', text: sum }];
  if (isCheckup(text)) return [{ do: 'checkup' }];
  const weather = readWeather(text, known.today, (words) => readDay(words, known.today));
  if (weather) return [{ do: 'weather', ask: weather }];
  if (isNews(text)) return [{ do: 'news' }];
  const both = /^((?:.+ )?weather) and (?:the |today's )?(?:news|headlines)$|^(?:(.+ ))?(?:the )?(?:news|headlines) and ((?:the )?weather)$/i.exec(text);
  const first = both && readWeather(both[1] ?? both[3]!, known.today, () => null);
  if (first) return both[1] ? [{ do: 'weather', ask: first }, { do: 'news' }] : [{ do: 'news' }, { do: 'weather', ask: first }];
  const city = readCity(text);
  if (city) return [{ do: 'city', name: city }];
  const memory = readMemoryCommand(text, known.memory ?? []);
  if (memory) return [memory];
  const checkIn = CHECK_IN.exec(text);
  if (checkIn) return [{ do: 'checkIn', when: (checkIn[1]?.toLowerCase() as CheckIn | undefined) ?? null }];
  if (isBack(text)) return [{ do: 'back' }];
  const name = readName(text);
  if (name) return [{ do: 'name', name }];
  const outing = readOuting(text);
  if (outing) return [{ do: 'out', outing }];
  const search = known.apps?.length ? readSearch(text) : null;
  if (search) return [{ do: 'search', ...search }];
  return asked(text, known) ?? ticked(text, known) ?? opened(text, known) ?? added(text, known);
}

/* ---------- Questions ---------- */

const NEXT = /^(?:what (?:should|can) i do(?: now| next)?|what do i do (?:now|next)|(?:what's|whats|what is|what do i have|what have i got)(?: coming)?(?: up)? next(?: up)?(?: today)?|next up|what now)$/i;
const START = /^(?:(?:good )?morning(?:,? (?:atlas|jarvis))?(?:,? (?:let's )?(?:start|begin) (?:my|the) (?:day|life|morning))?|(?:let's )?(?:start|begin|kick off) (?:my|the) (?:day|life|morning)|(?:run|walk|take) me through (?:my|the) day|(?:read|tell) me (?:about )?my day|catch me up|(?:give me )?(?:a|the) (?:run ?down|overview)(?: of (?:my|the) day)?|(?:give me )?(?:my|the) (?:morning )?brief(?:ing)?|brief me|wake up|all systems online)$/i;
const SKIP = /^(?:(?:can|could|may|should|do) i (?:have to |need to |really )*(?:(?:skip|go to|do|miss) (?:my |the |today's )*(?:gym|workout|work out|training|leg day|exercises?)|work ?out|train)|i (?:don't|do not) (?:want|feel like|wanna) (?:to )?(?:go(?:ing)? to the gym|work(?:ing)? ?out|train(?:ing)?))(?: today| tonight)?$/i;
const BRIEF = /^(?:(?:what's|whats|what is|how's|how is) my day(?: (?:look(?:ing)?(?: like)?|like))?(?: today)?)$/i;
const NEXT_EVENT = /^(?:when(?:'s| is)|what(?:'s| is)) my next (?:meeting|event|appointment|class|lecture|thing)$/i;
const LEFT = /^what(?:'s| is| else is)?(?: still)? (?:left|remaining|else)(?: (?:to do|for|on|do i have|do i have to do|is there|is there to do))*(?: today)?$/i;
const FREE = /^(?:am i|will i be|are we) (?:free|busy|available)(?: (.+))?$|^(?:do i|have i) (?:have|got) (?:some )?(?:free )?time(?: (.+))?$/i;
const DID = /^(?:did i|have i)(?: already)? (.+?)(?: (?:already|yet|today|this morning))*$/i;
const WHEN_STEP = /^(?:when (?:do|should|am) i|what time (?:do|should|am) i|when(?:'s| is) my|what time(?:'s| is) my) (.+?)(?: today)?$/i;
const TASKS = /^(?:what do i (?:have|need|still have) to do(?: today)?|what(?:'s| is) due(?: today)?|what(?:'s| is) on my (?:to[- ]?do )?list(?: today)?|what are my tasks(?: (?:for )?today)?)$/i;
const ABOUT_DAY = /^(?:what|whats|what's|how|how's|do i have|is there|have i got)\b/i;
const DAY_WORDS = /\b(?:on|have|got|happening|planned|calendar|schedule|agenda|day|doing|plans?)\b/i;
const FILLER = /\b(?:what's|whats|how's|what|how|is|are|am|do|does|i|have|got|doing|on|my|the|schedule|calendar|agenda|day|looks?|looking|like|planned|happening|going|for|there|anything|plans?|coming up)\b/gi;

function asked(text: string, { today, steps }: Known): Command[] | null {
  if (START.test(text)) return [{ do: 'start' }];
  if (SKIP.test(text)) return [{ do: 'skip' }];
  if (BRIEF.test(text)) return [{ do: 'brief' }];
  if (NEXT.test(text)) return [{ do: 'next' }];
  if (NEXT_EVENT.test(text)) return [{ do: 'next', only: 'event' }];
  if (LEFT.test(text)) return [{ do: 'day', day: today }];
  const free = FREE.exec(text);
  if (free) {
    const { rest, start } = takeTime(free[1] ?? free[2] ?? '');
    const day = rest ? readDay(rest, today) : today;
    if (day) return [{ do: 'free', day, start }];
  }
  for (const [pattern, ask] of [[DID, 'did'], [WHEN_STEP, 'when']] as const) {
    const said = pattern.exec(text)?.[1]?.replace(/^(?:do|take|have|did|done|took|taken|had|go for|start) /i, '').replace(OWN, '');
    const step = said ? stepCalled(steps, said) : null;
    if (step) return [{ do: 'step', ask, step }];
  }
  if (TASKS.test(text)) return [{ do: 'tasks' }];
  if (!ABOUT_DAY.test(text) || !DAY_WORDS.test(text)) return null;
  const when = text.replace(/'s (?=calendar|schedule|agenda)/i, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  const day = when ? readDay(when, today) : today;
  return day ? [{ do: 'day', day }] : null;
}

/* ---------- Ticks ---------- */

const DONE = [
  /^(?:tick(?: off)?|check off) (.+?)(?: off)?$/i,
  /^mark (.+?)(?: as)? (?:done|complete|completed|finished)$/i,
  /^i(?:'ve| have)?(?: just| already)? (?:did|done|finished|completed|took|taken|had) (.+)$/i,
  /^(?:i'm |i am )?(?:done|finished) (?:with )?(.+)$/i,
];
const OWN = /^(?:my|the|a|some) /i;

/** "Reading" is the step "Read". */
const stepCalled = (steps: Step[], words: string): Step | null => stepNamed(steps, words) ?? (/^\p{L}+ing$/iu.test(words) ? stepNamed(steps, words.replace(/ing$/i, '')) : null);

function ticked(text: string, { steps }: Known): Command[] | null {
  const said = DONE.map((pattern) => pattern.exec(text)?.[1]).find(Boolean)?.replace(/ (?:today|this morning|this evening|tonight)$/i, '');
  if (!said) return null;
  const whole = stepCalled(steps, said.replace(OWN, ''));
  const found = whole ? [whole] : said.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map((name) => stepCalled(steps, name.replace(/^(?:i )?(?:did|took|had|finished|went for) /i, '').replace(OWN, '')));
  return found.every((step) => step !== null) ? [{ do: 'tick', steps: [...new Set(found)] }] : null;
}

/* ---------- Opening ---------- */

const OPEN = /^(?:open(?: up)?|launch|start(?: up)?|run|fire up|show(?: me)?|bring up|pull up|go to|take me to|let me see|switch to)\s+(.+)$/i;
/** What is on the web and not on this Mac. Claude looks for it there. */
const ONLINE = /\b(?:brightspace|canvas|blackboard|moodle|classroom|syllabus|assignments?|homework|docs?|documents?|sheet|slides|site|website|page|portal|account|e?mails?|inbox)\b|\.\w{2,}/i;
/** With these, nothing but opening can be meant. */
const SURELY = /^(?:open(?: up)?|launch|pull up|bring up|fire up)\s/i;
/** These mean opening only together with a place: "put my calendar on the monitor". */
const MOVE = /^(?:put|move|throw|send|get)(?: up)?\s+(.+)$/i;
const VIEWS: [RegExp, ViewName][] = [
  [/^(?:brain|graph|map)$/, 'brain'],
  [/^(?:company|areas|life|overview)$/, 'company'],
  [/^(?:today|to[- ]?dos?|to[- ]?do list|tasks?|task list)$/, 'today'],
  [/^(?:inbox|tidy up)$/, 'tidy'],
  [/^(?:subscriptions?|payments|bills)$/, 'subscriptions'],
  [/^(?:money|expenses|spending|finances|budget|costs)$/, 'money'],
  [/^(?:fitness|training|gym|workouts?|(?:training|workout|gym|meal|food) plan|meals|meal prep|diet)$/, 'fitness'],
  [/^(?:defects?|issues|problems)$/, 'defects'],
  [/^(?:dashboard|start page|day view|my day|mission control)$/, 'start'],
  [/^ask atlas$/, 'ask'],
  [/^skills$/, 'skills'],
  [/^(?:drafts?|waiting for (?:me|you)|reviews?)$/, 'review'],
  [/^search$/, 'search'],
  [/^(?:settings|preferences)$/, 'settings'],
];

/** Takes a day off the end or the front: "calendar for tomorrow", "Friday's meeting notes". */
function withDay(text: string, today: string): { rest: string; day: string | null } {
  const front = /^([\w ]+?)'s (.+)$/.exec(text);
  const first = front && readDay(front[1]!, today);
  if (first) return { rest: front[2]!, day: first };
  const parts = text.split(' ');
  // The longest day wins, so that "next friday" is not only "friday".
  for (let i = 1; i < parts.length; i++) {
    const day = readDay(parts.slice(i).join(' ').replace(/^(?:for|from|of|on) /, ''), today);
    if (day) return { rest: parts.slice(0, i).join(' ').replace(/ (?:for|from|of|on)$/, ''), day };
  }
  return { rest: text, day: null };
}

/** An app of this Mac, or else a website. A browser can open neither. */
function outside(name: string, { apps }: Known): Target | null {
  if (!apps?.length) return null;
  const app = appNamed(name, apps);
  if (app) return { kind: 'app', name: app };
  const site = siteNamed(name);
  return site ? { kind: 'site', name: site } : null;
}

function targetOf(name: string, day: string | null, known: Known): Target | null {
  const text = name.replace(/^(?:(?:up|my|the|a|our) )+/i, '').replace(/ (?:view|page|tab)$/i, '');
  const low = text.toLowerCase();
  const profile = known.apps?.length ? profileNamed(name, known.chrome ?? []) : null;
  if (profile) return { kind: 'chrome', ...profile };
  // "Notes" can be an app. "My notes" are the ones in Atlas, and the brain shows them all.
  if (/^(?:all )?my notes$/i.test(name)) return { kind: 'view', view: 'brain' };
  if (/^(?:calendar|schedule|agenda)$/.test(low)) return { kind: 'calendar', mode: day ? 'day' : null, day };
  if (/^(?:week|month|day)$/.test(low)) return { kind: 'calendar', mode: low as 'week', day };
  if (/^(?:routine|habits)$/.test(low)) return { kind: 'calendar', mode: 'routine', day: null };
  if (/^(?:(?:notes (?:of|for|from) )?(?:the )?meetings?|meeting notes?)$/.test(low)) return { kind: 'meetings', day: day ?? known.today };
  if (/^(?:daily note|journal|diary|day's note)$/.test(low) || (low === 'note' && day)) return { kind: 'daily', day: day ?? known.today };
  const view = VIEWS.find(([pattern]) => pattern.test(low));
  if (view) return { kind: 'view', view: view[1] };
  // "The Spotify app" is never a note about Spotify.
  if (/ app(?:lication)?$/i.test(text)) return outside(name, known);
  const area = known.areas.find((one) => one.name.toLowerCase() === low);
  if (area) return { kind: 'area', ...area };
  const exact = known.apps?.find((app) => app.toLowerCase() === low);
  if (exact) return { kind: 'app', name: exact };
  const note = known.noteNamed(text) ?? known.noteNamed(text.replace(/ notes?$/i, ''));
  if (note) return { kind: 'note', ...note };
  return outside(name, known);
}

function opened(text: string, known: Known): Command[] | null {
  const said = OPEN.exec(text)?.[1] ?? (takeWhere(text).where ? MOVE.exec(text)?.[1] : undefined);
  if (!said) return null;
  // A note can have an "and" in its name, or a day.
  const whole = known.noteNamed(said.replace(/^(?:my|the) /i, ''));
  if (whole && !known.apps?.some((app) => app.toLowerCase() === whole.title.toLowerCase())) return [{ do: 'open', target: { kind: 'note', ...whole } }];
  const names = said.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean).map((name) => {
    const { rest, where } = takeWhere(name);
    return { ...withDay(rest, known.today), where };
  });
  // "My calendar and meeting notes for today" is about today twice.
  const last = names.at(-1)!.day;
  // And "my calendar and Pricing on the monitor" is about the monitor twice.
  const place = names.at(-1)!.where;
  const isSplit = names.some(({ where }) => where?.side === 'split');
  const commands: Command[] = [];
  for (const { rest, day, where } of names) {
    const target = targetOf(rest, day ?? last, known) ?? targetOf(rest, null, known);
    if (!target) return SURELY.test(text) && !ONLINE.test(rest) && known.apps?.length && names.length === 1 && rest.split(' ').length <= 3 ? [{ do: 'missing', name: rest.replace(/^(?:(?:up|my|the) )+/i, '') }] : null;
    const there = where ?? place;
    const isHere = there?.screen === 'here' && !there.side && names.some((one) => one.where && one.where.screen !== 'here');
    commands.push({ do: 'open', target, ...(there && !isHere && { where: isSplit ? { ...there, side: 'split' } : there }) });
  }
  return commands;
}

/* ---------- Adding ---------- */

const REMIND = /^(?:remind me to|remember to|don't let me forget to|add (?:a |the )?(?:new )?(?:task|to[- ]?do|reminder)(?: to|:)?|new task:?|to[- ]?do:) (.+)$/i;
/** "Remind me at 5 to call Mum", which is the same as "to call Mum at 5". */
const REMIND_FIRST = /^remind me (?!to )((?:at|on|tomorrow|today|tonight|this|next)\b.*?) (?:to|about|that) (.+)$/i;
const ON_LIST = /^(?:add|put) (.+?) (?:to|on|in) (?:my|the) (?:(?:to[- ]?do|task) list|to[- ]?dos|tasks|list)(?: (.+))?$/i;
const PUT = /^(?:add|put|schedule|create|make|set up|new|plan)\s+(.+)$/i;
const IN_CALENDAR = /\s+(?:to|in|into|on) (?:my|the) (?:calendar|schedule|diary|agenda)\b/i;
const EVENT = /^(?:an? |the |new )*(event|meeting|appointment)\b(?:\s+(called|named|titled|for|to|:))?\s*/i;

const AT = new RegExp(String.raw`(?:^|\s)(?:(?:at|from)\s+)?${TIME}(?:\s*(?:-|–|to|until|till)\s*${TIME})?(?=[\s,]|$)`, 'i');
const AT_NAME = /\s+at (noon|midday|midnight)\b/i;
/** "at 3" is three in the afternoon for nearly everybody, and "at 9" is nine in the morning. */
const AT_BARE = /\s+at (\d{1,2})(?::([0-5]\d))?(?=[\s,]|$)/i;
const LONG = /\s+for (an hour|half an hour|(?:\d{1,2}\s*(?:h|hours?|hrs?))?\s*(?:\d{1,3}\s*(?:m|mins?|minutes?))?)(?=[\s,]|$)/i;

/** Finds a time and a length in a sentence and takes them out. */
export function takeTime(text: string): { rest: string; start: number | null; length: number | null } {
  let rest = ` ${text}`;
  let start: number | null = null;
  let length: number | null = null;
  const long = LONG.exec(rest);
  if (long) {
    length = /^an hour$/i.test(long[1]!) ? 60 : /^half/i.test(long[1]!) ? 30 : readLength(long[1]!);
    if (length) rest = rest.replace(long[0], ' ');
  }
  const [at, name, bare] = [AT.exec(rest), AT_NAME.exec(rest), AT_BARE.exec(rest)];
  if (at && timeFrom(at.slice(1, 7)) !== null) {
    start = timeFrom(at.slice(1, 7));
    const end = timeFrom(at.slice(7, 13));
    if (at.slice(7, 13).some(Boolean) && end !== null) length = lengthTo(start!, end) || length;
    rest = rest.replace(at[0], ' ');
  } else if (name) {
    start = /midnight/i.test(name[1]!) ? 0 : 720;
    rest = rest.replace(name[0], ' ');
  } else if (bare && Number(bare[1]) <= 23) {
    const hour = Number(bare[1]);
    start = (hour >= 1 && hour < 8 ? hour + 12 : hour) * 60 + Number(bare[2] ?? 0);
    rest = rest.replace(bare[0], ' ');
  }
  return { rest: rest.replace(/\s+/g, ' ').trim(), start, length };
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
/** "On the first" and "on the 15th" become the next such day, and "tomorrow morning" is tomorrow. */
function onTheDay(words: string, today: string): string {
  const text = words.replace(/\b(today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day) (?:morning|afternoon|evening|night)\b/i, '$1').replace(/\bthis (?:morning|afternoon|evening)\b/i, 'today');
  return text.replace(new RegExp(String.raw`\b(?:on|by|due|before) the (?:(\d{1,2})(?:st|nd|rd|th)|(${ORDINALS.join('|')}))(?: of the month)?$`, 'i'), (all: string, digit?: string, name?: string) => {
    const wanted = String(digit ?? ORDINALS.indexOf(name!.toLowerCase()) + 1).padStart(2, '0');
    for (let day = today, i = 0; i < 62; i++, day = addDays(day, 1)) if (day.endsWith(`-${wanted}`)) return `on ${day}`;
    return all;
  });
}

/** With a time it goes into the calendar, because a task only has a day. */
function toDo(said: string, { today }: Known, rings = false): Command[] | null {
  const words = onTheDay(said, today);
  const { rest, start, length } = takeTime(words);
  const { text, due } = readTask(rest, today);
  if (!text) return null;
  if (start === null) return [{ do: 'task', text: capital(readTask(words, today).text), due: readTask(words, today).due }];
  return [{ do: 'event', event: { title: capital(text), day: due ?? today, start, length, meeting: false }, ...(rings && { rings }) }];
}

function added(text: string, known: Known): Command[] | null {
  const listedAs = ON_LIST.exec(text);
  const turned = REMIND_FIRST.exec(text);
  if (turned && (readDay(takeTime(onTheDay(turned[1]!, known.today)).rest || 'today', known.today) !== null)) return added(`remind me to ${turned[2]} ${turned[1]}`, known);
  const words = listedAs ? [listedAs[1], listedAs[2]].filter(Boolean).join(' ') : REMIND.exec(text)?.[1];
  if (words) return toDo(words, known, !listedAs && !!known.apps?.length);
  const said = PUT.exec(text)?.[1];
  if (!said) return null;
  const event = EVENT.exec(said);
  const inCalendar = IN_CALENDAR.test(said);
  const { rest, start, length } = takeTime(said.replace(IN_CALENDAR, ''));
  const { text: name, due } = readTask(rest, known.today);
  if (start === null && !(due && (event || inCalendar))) return null;
  // "A meeting with Ana" keeps the word. "A meeting called Ana" does not.
  const title = name.replace(EVENT, (_, kind: string, called?: string) => (called ? '' : `${kind} `)).trim();
  if (!title || (!event && !inCalendar && !/^schedule/i.test(text) && due === null)) return null;
  return [{ do: 'event', event: { title: capital(title), day: due ?? known.today, start, length, meeting: /^meeting$/i.test(event?.[1] ?? '') } }];
}
