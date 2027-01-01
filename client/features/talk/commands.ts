import { briefing, saySkip, type Line } from '../../../shared/talk/briefing.ts';
import { sayCheckup } from '../../../shared/talk/checkup.ts';
import { sayUsage } from '../../../shared/talk/usage.ts';
import { saySpent } from '../../../shared/expenses.ts';
import { sayMeals } from '../../../shared/meals.ts';
import { sayMemory, toYou } from '../../../shared/memory.ts';
import { sayNews, sayWeather, type WeatherQuestion } from '../../../shared/outside.ts';
import { money } from '../../../shared/money.ts';
import { nextPayment, priceText, soonestFirst, totalsOf, yearly } from '../../../shared/subscriptions.ts';
import { nextAim, planOn } from '../../../shared/training.ts';
import type { NotePath } from '../../../shared/types.ts';
import { api, messageOf } from '../../lib/api.ts';
import { windowsApp } from '../../lib/macApp.ts';
import { minutesOf } from '../../../shared/times.ts';
import { addDays, toDay } from '../../../shared/dates.ts';
import { allSteps, type Thing } from '../../../shared/schedule.ts';
import type { Step } from '../../../shared/routines.ts';
import type { Command, Known, NewEvent, Target } from '../../../shared/talk/fast.ts';
import { sayReceipts } from '../../../shared/talk/receipt.ts';
import { listed, onDay, sayDay, sayTime, sayWait } from '../../../shared/talk/words.ts';
import { go, type Route } from '../../app/router.ts';
import { today } from '../../lib/time.ts';
import { calendarOf, meetingNotesFor, nextThing, whatIsOn } from '../../store/calendar.ts';
import { copyMeals, dropFact, expensesOf, followPlan, homeCurrency, logOf, mealsOf, memoryOf, otherPlan, plansOf, saveBody } from '../../store/life.ts';
import { subscriptionsOf } from '../../store/records.ts';
import { updateSettings } from '../../store/actions.ts';
import { useOrders } from '../../store/orders.ts';
import { lookOutside } from '../../store/outside.ts';
import { light } from '../../store/day.ts';
import { factsOf } from '../start/facts.ts';
import type { Undo } from '../../store/tidy.ts';
import { useVault } from '../../store/vault.ts';
import { appNames, bringForward, keepSetup, launch, openPlaces, visit, type Opening } from './windows.ts';
import { atDesk, ringAt } from './desk.ts';
import { callMe, comeBack, goOut } from './home.ts';
import { names, noteNamed, save, type Outcome, type Saved } from './save.ts';

export interface Place {
  label: string;
  to: Route;
}

export interface Told {
  /** What to say. */
  text: string;
  saved: Saved[];
  /** Places it is about. */
  links: Place[];
  /** The day, sentence by sentence. The view of it follows them. */
  lines?: Line[];
}

export function known(): Known {
  const state = useVault.getState();
  const now = today();
  return { today: now, currency: homeCurrency(), mealDays: mealsOf(state).flatMap(({ day }) => day ?? []), trains: plansOf(state).some(({ active }) => active), memory: memoryOf(state), orders: useOrders.getState().orders, areas: state.settings.areas, steps: allSteps(calendarOf(state, now)), noteNamed, setups: state.settings.talk.setups, apps: appNames(), chrome: state.settings.talk.chrome };
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function sayNext(): string {
  const next = nextThing();
  if (!next) return 'Nothing is planned for the next two weeks.';
  const { thing, at } = next;
  const wait = sayWait(Math.round((at.getTime() - Date.now()) / 60_000));
  const day = thing.day === today() ? '' : ` ${sayDay(thing.day, today())}`;
  return `Next is ${thing.title}${day} at ${sayTime(minutesOf(at))}${wait && !day ? `, ${wait}` : ''}.`;
}

/** The next thing in the calendar, without the steps of the routine. */
function sayNextEvent(): string {
  const now = today();
  const minutes = minutesOf(new Date());
  for (let i = 0; i < 60; i++) {
    const day = addDays(now, i);
    const next = whatIsOn(day).find(({ kind, start }) => kind === 'event' && (i > 0 || (start !== null && start > minutes)));
    if (next) return `Next in your calendar is ${sayThing({ ...next, title: i ? `${next.title} ${onDay(day, now)}` : next.title })}.`;
  }
  return 'Nothing is in your calendar for the next two months.';
}

function sayStep(ask: 'did' | 'when', { name, path, line }: Step): string {
  const thing = whatIsOn(today()).find((one) => one.kind === 'step' && one.step.path === path && one.step.line === line);
  if (thing?.kind !== 'step') return `${name} is not due today.`;
  const at = thing.start === null ? 'It has no fixed time.' : `It's planned for ${sayTime(thing.start)}.`;
  if (ask === 'when') return thing.start === null ? `${name} has no fixed time.` : `${name} is at ${sayTime(thing.start)}.`;
  return thing.done ? `Yes, ${name} is ticked off.` : `Not that I know. ${name} isn't ticked off yet. ${at}`;
}

/** An event without an end is taken for an hour. The routine can wait, so it does not count. */
function sayFree(day: string, start: number | null): string {
  const events = whatIsOn(day).filter((thing) => thing.kind === 'event' && thing.start !== null);
  if (start === null) {
    const minutes = day === today() ? minutesOf(new Date()) : 0;
    const all = whatIsOn(day).filter((thing) => thing.kind === 'event' && (thing.start === null || (thing.end ?? thing.start + 60) > minutes));
    const when = onDay(day, today());
    return all.length ? `Not all the time. ${capital(when)} you have ${listed(all.map(sayThing))}.` : `Yes, nothing is in your calendar ${when}.`;
  }
  const on = events.find((thing) => thing.start! <= start && (thing.end ?? thing.start! + 60) > start);
  if (on) return `No, ${sayThing(on)} is on then.`;
  const next = events.find((thing) => thing.start! > start);
  return `Yes, you are free at ${sayTime(start)}${next ? `, until ${sayThing(next)}` : ''}.`;
}

/** "Remind me to call Ana at 5" is an event, and also said out loud then. Taking it back takes back both. */
async function alsoRing(outcome: Outcome, { title, day, start }: NewEvent): Promise<boolean> {
  if (!('saved' in outcome) || start === null) return false;
  const quiet = await ringAt(title, day, start);
  if (!quiet) return false;
  const { undo } = outcome.saved;
  outcome.saved.undo = () => Promise.all([undo(), quiet()]);
  return true;
}

/** What still comes on a day. Steps of the routine are only counted. */
function sayDayOut(day: string): string {
  const now = today();
  const minutes = minutesOf(new Date());
  const isOver = ({ start, end }: Thing): boolean => day === now && start !== null && (end ?? start) < minutes;
  const things = whatIsOn(day).filter((thing) => !(thing.kind === 'step' ? thing.done : isOver(thing)));
  const of = (kind: Thing['kind']): Thing[] => things.filter((thing) => thing.kind === kind);
  const [events, tasks, payments, steps] = [of('event'), of('task'), of('payment'), of('step')];
  const parts = [
    ...(events.length > 4 ? [`${events.length} events, first ${sayThing(events[0]!)}`] : events.map(sayThing)),
    ...(tasks.length > 2 ? [`${tasks.length} tasks`] : tasks.map(({ title }) => `the task "${title}"`)),
    ...payments.map(({ title }) => `a payment for ${title}`),
    ...(steps.length ? [`${steps.length} ${steps.length === 1 ? 'step' : 'steps'} of your routine`] : []),
  ];
  return parts.length ? `${capital(sayDay(day, now))} you have ${listed(parts)}.` : `Nothing ${day === now ? 'more ' : ''}is planned ${onDay(day, now)}.`;
}

/** The day in at most three short sentences: what is on first, how much of the routine is left, and what is late. */
export function sayBrief(at = new Date()): string {
  const now = toDay(at);
  const minutes = minutesOf(at);
  const things = whatIsOn(now);
  const events = things.filter((thing) => thing.kind === 'event' && (thing.start === null || thing.start >= minutes));
  const steps = things.flatMap((thing) => (thing.kind === 'step' && !thing.done ? thing : []));
  const next = steps.find(({ start }) => start !== null && start >= minutes) ?? steps.toSorted((a, b) => a.step.line - b.step.line)[0];
  const { tasks } = calendarOf(useVault.getState(), now);
  const late = [...tasks].filter(([day]) => day < now).flatMap(([, list]) => list);
  const due = tasks.get(now) ?? [];
  const first = events.find(({ start }) => start !== null) ?? events[0];
  return [
    first ? `First thing on is ${sayThing(first)}.` : 'Your calendar is free today.',
    next && (steps.length === 1 ? `${next.title} is left of your routine.` : `Your routine has ${steps.length} steps left, next ${sayThing(next)}.`),
    late.length ? `${late.length === 1 ? `"${late[0]!.text}" is late` : `${late.length} tasks are late, such as "${late[0]!.text}"`}${due.length ? `, and ${due.length} more ${due.length === 1 ? 'is' : 'are'} due today` : ''}.` : due.length && `${due.length === 1 ? `"${due[0]!.text}" is` : `${due.length} tasks are`} due today.`,
  ].filter(Boolean).join(' ');
}

const sayThing = ({ title, start }: Thing): string => (start === null ? title : `${title} at ${sayTime(start)}`);

function sayTasks(): string {
  const now = today();
  const due = [...calendarOf(useVault.getState(), now).tasks].filter(([day]) => day <= now).flatMap(([, tasks]) => tasks.map(({ text }) => text));
  if (!due.length) return 'No task is due today.';
  return due.length > 4 ? `${due.length} tasks are due. The first ones are ${listed(due.slice(0, 3))}.` : `${due.length === 1 ? 'One task is' : `${due.length} tasks are`} due: ${listed(due)}.`;
}

/** The places a target stands for. The notes of the meetings can be several. A sentence says that there are none. */
export function placesOf(target: Exclude<Target, { kind: 'app' | 'site' | 'chrome' }>): Place[] | string {
  switch (target.kind) {
    case 'view':
      return [{ label: { brain: 'Brain', company: 'Areas', today: 'Today', tidy: 'Tidy up', subscriptions: 'Subscriptions', money: 'Money', fitness: 'Fitness', start: 'Your day', defects: 'Defects', ask: 'Ask Atlas', skills: 'Skills', review: 'Waiting for you', search: 'Search', settings: 'Settings' }[target.view], to: { view: target.view } }];
    case 'calendar':
      return [{ label: target.mode === 'routine' ? 'Your routine' : 'Calendar', to: { view: 'calendar', ...(target.mode && { mode: target.mode }), ...(target.day && { at: target.day }) } }];
    case 'area':
      return [{ label: target.name, to: { view: 'company', area: target.id } }];
    case 'note':
      return [{ label: target.title, to: { view: 'note', path: target.path } }];
    case 'daily':
      return [{ label: capital(`${sayDay(target.day, today())}'s note`), to: { view: 'note', path: `${useVault.getState().settings.folders.daily}/${target.day}.md` } }];
    case 'meetings': {
      const meetings = meetingNotesFor(target.day);
      return meetings.length ? meetings.map(({ title, path }) => ({ label: title, to: { view: 'note', path } })) : `There are no meetings ${onDay(target.day, today())}.`;
    }
  }
}

/** What is paid again and again: how much of it, what it costs, and what comes next. */
function saySubs(): string {
  const now = today();
  const paid = subscriptionsOf(useVault.getState()).filter(({ status }) => status !== 'cancelled');
  if (!paid.length) return "You haven't written down any subscriptions yet. Tell me one, or let me look for them in your email.";
  const { totals } = totalsOf(paid);
  const next = paid.filter((sub) => nextPayment(sub, now)).toSorted(soonestFirst(now)).slice(0, 3);
  const most = paid.filter((sub) => yearly(sub) !== null).toSorted((a, b) => yearly(b)! - yearly(a)!)[0];
  return [
    `You have ${paid.length} ${paid.length === 1 ? 'subscription' : 'subscriptions'}${totals.length ? `, ${listed(totals.map(({ month, currency }) => money(month, currency)))} a month` : ''}.`,
    next.length ? `Next ${next.length === 1 ? 'is' : 'are'} ${listed(next.map((sub) => `${sub.title} ${onDay(nextPayment(sub, now)!, now)}`))}.` : '',
    most && paid.length > 2 ? `The most expensive is ${most.title}, ${priceText(most)}.` : '',
  ].filter(Boolean).join(' ');
}

function sayWorkout(day: string): string {
  const state = useVault.getState();
  const plan = plansOf(state).find(({ active }) => active);
  const planned = planOn(plan, day);
  const when = sayDay(day, today());
  if (!planned?.exercises.length) {
    const next = [1, 2, 3, 4, 5, 6].map((ahead) => addDays(day, ahead)).find((one) => planOn(plan, one)?.exercises.length);
    return `${capital(when)} is a rest day.${next ? ` Next is ${planOn(plan, next)!.name} ${onDay(next, today())}.` : ''}`;
  }
  const log = logOf(state);
  const aims = planned.exercises.flatMap((exercise) => {
    const aim = nextAim(exercise, log, day);
    return aim ? [`${exercise.name}: ${aim}`] : [];
  });
  return [`${capital(when)} is ${planned.name}: ${listed(planned.exercises.map(({ name, sets, reps }) => `${name}, ${sets} sets of ${reps.replace(/(\d)-(\d)/, '$1 to $2')}`))}.`, ...aims.slice(0, 2)].join(' ');
}

async function sayTheWeather(ask: WeatherQuestion): Promise<string> {
  if (!ask.city && !useVault.getState().settings.talk.city) return 'Where are you? Say "my city is" and its name, and from then on I know the weather there.';
  const { found, weather } = await api.weather(ask.city);
  return weather ? sayWeather(weather, ask, today()) : found ? "I can't reach the weather right now." : `I don't know a city called ${ask.city}.`;
}

async function liveIn(name: string): Promise<string> {
  const { city } = await api.findCity(name);
  if (!city) return `I don't know a city called ${name}. Say it with the country, such as "my city is Paris, France".`;
  if (!(await updateSettings({ talk: { city } }))) return 'That could not be saved.';
  const { weather } = await api.weather(null).catch(() => ({ weather: null }));
  return `Okay, ${city.name} it is.${weather ? ` ${sayWeather(weather, { city: null, day: today(), ask: 'all' }, today())}` : ''}`;
}

async function doneAs(work: Promise<{ message: string; path?: NotePath; undo: Undo }>, where: string): Promise<Outcome> {
  try {
    const { message, path, undo } = await work;
    return { saved: { what: message, where, path, undo }, words: message };
  } catch (error) {
    return { failed: messageOf(error) };
  }
}

/** Does what clear words asked for, in their order. */
export async function carryOut(commands: Command[]): Promise<Told> {
  const outcomes: Outcome[] = [];
  const said: string[] = [];
  const links: Place[] = [];
  const opened: Opening[] = [];
  const apps: string[] = [];
  const sites: string[] = [];
  let lines: Line[] | undefined;
  for (const command of commands) {
    switch (command.do) {
      case 'task':
        outcomes.push(await save({ do: 'task', text: command.text, due: command.due }));
        break;
      case 'event':
        outcomes.push(await save({ do: 'event', ...command.event, place: null, people: [], repeat: null }));
        if (command.rings && (await alsoRing(outcomes.at(-1)!, command.event))) said.push("I'll tell you when it's time.");
        break;
      case 'tick':
        for (const step of command.steps) outcomes.push(await save({ do: 'tick', step }));
        break;
      case 'spent':
        outcomes.push(await save({ do: 'spent', expense: command.expense }));
        break;
      case 'costs':
        said.push(saySpent(expensesOf(useVault.getState()), command.ask.span, command.ask.category));
        links.push({ label: 'Money', to: { view: 'money' } });
        break;
      case 'subs':
        said.push(saySubs());
        light('money');
        links.push({ label: 'Subscriptions', to: { view: 'subscriptions' } });
        break;
      case 'workout':
        said.push(sayWorkout(command.day));
        light('training');
        links.push({ label: 'Fitness', to: { view: 'fitness' } });
        break;
      case 'meals': {
        const planned = mealsOf(useVault.getState()).find(({ day }) => day === command.day);
        said.push(planned ? `${capital(sayDay(command.day, today()))} you eat: ${sayMeals(planned.meals)}` : 'No meals are planned for that day.');
        light('food');
        links.push({ label: 'Fitness', to: { view: 'fitness' } });
        break;
      }
      case 'sameMeals': {
        const planned = mealsOf(useVault.getState()).find(({ day }) => day === command.from);
        if (planned) outcomes.push(await doneAs(copyMeals(planned, command.to), 'Food'));
        break;
      }
      case 'otherPlan': {
        const other = otherPlan();
        if (other) outcomes.push(await doneAs(followPlan(other), 'Training'));
        else said.push('There is no other plan yet. Ask me for a different one.');
        break;
      }
      case 'body':
        outcomes.push(await doneAs(saveBody(command.body).then((done) => ({ ...done, message: `Your weight is written down${command.body.weight ? `, ${command.body.weight} kilos` : ''}.` })), 'About me'));
        break;
      case 'usage':
        said.push(sayUsage(await api.talkUsage(), today()));
        break;
      case 'remember':
        if (command.text === null) said.push("Better not. I keep what you tell me in a plain note, and that is no place for passwords or card numbers.");
        else outcomes.push(await save({ do: 'remember', text: command.text }));
        break;
      case 'forget':
        if (command.facts.length > 1) said.push(`That fits ${command.facts.length} things: ${listed(command.facts.slice(0, 4).map(({ text }) => toYou(text)))}. Say a bit more of the one you mean.`);
        else outcomes.push(await doneAs(dropFact(command.facts[0]!), 'Forgotten'));
        break;
      case 'order':
      case 'noOrder': {
        const { addOrder, stopOrders } = await import('./orders.ts');
        const { text, undo } = await (command.do === 'order' ? addOrder(command.order) : stopOrders(command.ids));
        if (undo) outcomes.push({ saved: { where: 'By itself', what: command.do === 'order' ? command.order.say : 'Switched off', undo } });
        said.push(text);
        break;
      }
      case 'orders':
        said.push((await import('./orders.ts')).sayOrders());
        links.push({ label: 'What Atlas does by itself', to: { view: 'settings', section: 'talk' } });
        break;
      case 'sum':
        said.push(command.text);
        break;
      case 'checkup':
        said.push(sayCheckup(await (await import('./checkup.ts')).checkAll()));
        links.push({ label: 'What works', to: { view: 'settings', section: 'talk' } });
        break;
      case 'weather':
        said.push(await sayTheWeather(command.ask));
        light('weather');
        break;
      case 'news': {
        const news = await api.news();
        said.push(sayNews(news, 4));
        light('news');
        break;
      }
      case 'city':
        said.push(await liveIn(command.name));
        break;
      case 'recall': {
        const facts = memoryOf(useVault.getState());
        said.push(sayMemory(facts, command.about));
        if (facts.length) links.push({ label: 'What I remember', to: { view: 'note', path: facts.at(-1)!.path } });
        break;
      }
      case 'next':
        said.push(command.only ? sayNextEvent() : sayNext());
        light('events');
        break;
      case 'day':
        said.push(sayDayOut(command.day));
        light('events');
        links.push({ label: capital(sayDay(command.day, today())), to: { view: 'calendar', mode: 'day', at: command.day } });
        break;
      case 'brief':
        said.push(sayBrief());
        links.push({ label: 'Today', to: { view: 'today' } });
        break;
      case 'start':
        await lookOutside();
        lines = briefing(factsOf(useVault.getState(), new Date()), today());
        said.push(...lines.map(({ text }) => text));
        bringForward();
        go({ view: 'start' });
        break;
      case 'skip':
        said.push(saySkip(factsOf(useVault.getState(), new Date())));
        light('training');
        break;
      case 'step':
        said.push(sayStep(command.ask, command.step));
        light('routine');
        break;
      case 'free':
        said.push(sayFree(command.day, command.start));
        light('events');
        break;
      case 'timer':
      case 'alarm':
      case 'timers':
      case 'noTimers':
      case 'volume':
      case 'clock':
      case 'help':
        said.push(await atDesk(command));
        break;
      case 'out':
        said.push(await goOut(command.outing));
        break;
      case 'back':
        said.push(await comeBack());
        break;
      case 'name':
        said.push(await callMe(command.name));
        break;
      case 'tasks':
        said.push(sayTasks());
        light('tasks');
        links.push({ label: 'Today', to: { view: 'today' } });
        break;
      case 'open': {
        if (command.target.kind === 'app') {
          apps.push(command.target.name);
          break;
        }
        if (command.target.kind === 'chrome') {
          const { name, folder } = command.target;
          said.push((await windowsApp.chrome(folder).catch(() => false)) ? `Your ${name} Chrome is open.` : 'Chrome did not open.');
          break;
        }
        if (command.target.kind === 'site') {
          sites.push(command.target.name);
          break;
        }
        // "Open up my calendar" alone brings the calendar of the Mac too, and says what is on.
        if (command.target.kind === 'calendar' && !command.where && command.target.mode !== 'routine' && commands.length === 1 && appNames().includes('Calendar')) {
          apps.push('Calendar');
          said.push(sayDayOut(command.target.day ?? today()));
        }
        const places = placesOf(command.target);
        if (typeof places === 'string') said.push(places);
        else opened.push(...places.map((place) => ({ place, where: command.where })));
        break;
      }
      case 'search':
        said.push(await visit([command.site], command.words));
        break;
      case 'missing':
        said.push(`I can't find ${command.name} on this Mac.`);
        break;
      case 'setup':
        if (command.say === null) said.push(`I can't tell what "${command.name}" should open. It can open views, notes and apps, by their names.`);
        else {
          outcomes.push(await keepSetup({ name: command.name, say: command.say }));
          if ('saved' in outcomes.at(-1)!) said.push(`From now on, just say "${command.name}".`);
        }
    }
  }
  if (opened.length) {
    const other = await openPlaces(opened);
    said.push(`Here ${opened.length === 1 ? 'is' : 'are'} ${listed(opened.map(({ place }) => nameOf(place)))}.`, other);
  }
  if (apps.length) said.unshift(await launch(apps));
  if (sites.length) said.push(await visit(sites));
  return { text: [sayOutcomes(outcomes), ...said].filter(Boolean).join(' '), saved: savedOf(outcomes), links: [...links, ...opened.map(({ place }) => place)], lines };
}

const nameOf = ({ label, to }: Place): string => (to.view === 'note' ? label : to.view === 'calendar' ? (to.mode === 'routine' ? 'your routine' : 'your calendar') : label);

export const savedOf = (outcomes: Outcome[]): Saved[] => outcomes.flatMap((outcome) => ('saved' in outcome ? outcome.saved : []));

/** What was saved, what was there already and what did not work, in this order. */
export const sayOutcomes = (outcomes: Outcome[]): string =>
  [
    sayReceipts(savedOf(outcomes).flatMap(({ item }) => item ?? []), names()),
    ...outcomes.flatMap((outcome) => ('known' in outcome ? outcome.known : 'words' in outcome ? outcome.words : 'failed' in outcome ? outcome.failed : [])),
  ].filter(Boolean).join(' ');
