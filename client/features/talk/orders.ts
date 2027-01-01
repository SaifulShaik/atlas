import { briefing } from '../../../shared/talk/briefing.ts';
import { isForCoach } from '../../../shared/talk/coach.ts';
import { understand, type Command } from '../../../shared/talk/fast.ts';
import { dueFor, MOST_ORDERS, nextDue, sayWhen, type Order } from '../../../shared/talk/orders.ts';
import { listed, sayTime } from '../../../shared/talk/words.ts';
import { minutesOf } from '../../../shared/times.ts';
import { messageOf } from '../../lib/api.ts';
import { keepPageWhile } from '../../lib/letGo.ts';
import { deskApp, hasDesk, hasVoice, voiceApp } from '../../lib/macApp.ts';
import { today } from '../../lib/time.ts';
import { loadOrders, onOrders, putOrders, useOrders } from '../../store/orders.ts';
import { lookOutside } from '../../store/outside.ts';
import type { Undo } from '../../store/tidy.ts';
import { toast, useUi } from '../../store/ui.ts';
import { useVault } from '../../store/vault.ts';
import { factsOf } from '../start/facts.ts';
import { carryOut, known } from './commands.ts';
import { aloneProblem, doAlone, useJob } from './job.ts';
import { keepForLater } from './mute.ts';
import { keepLine } from './save.ts';
import { useTalk } from './talk.ts';
import { findApps } from './windows.ts';

const ONLY_MAC = 'I can only do that by myself in the Atlas app on a Mac.';
/** Somebody talks, or a job is running. */
const AGAIN = 60_000;
/** These need somebody, or change what they said. */
const NEEDS_YOU = new Set<Command['do']>(['stop', 'undo', 'checkIn', 'out', 'back', 'forget', 'order', 'noOrder', 'name']);

/** Words for a job that nobody has to answer. Null when it is nothing for that. */
function readAlone(say: string): 'here' | 'job' | null {
  const commands = understand(say, known());
  if (commands) return commands.some((command) => NEEDS_YOU.has(command.do)) ? null : 'here';
  return isForCoach(say) ? null : 'job';
}

/** Makes one, and says what to answer. */
export async function addOrder({ at, days, say, aloud }: Pick<Order, 'at' | 'days' | 'say' | 'aloud'>): Promise<{ text: string; undo?: Undo }> {
  if (!hasDesk()) return { text: ONLY_MAC };
  if (!readAlone(say)) return { text: "That one needs you, so I can't do it by myself." };
  const problem = readAlone(say) === 'job' ? aloneProblem(say) : null;
  if (problem) return { text: problem };
  const orders = await loadOrders();
  const same = orders.find((one) => one.at === at && one.say.toLowerCase() === say.toLowerCase());
  if (!same && orders.length >= MOST_ORDERS) return { text: `I already do ${MOST_ORDERS} things by myself. Tell me first which one to stop.` };
  const order: Order = { id: same?.id ?? crypto.randomUUID(), at, days, say, aloud, since: Date.now(), ran: null, last: null };
  await putOrders((all) => [...all.filter(({ id }) => id !== order.id), order]);
  const how = aloud ? "and say it out loud" : 'and show you what I find';
  return { text: `Okay, ${sayWhen(order)} I'll ${mine(say)}, ${how}.`, undo: () => putOrders((all) => [...all.filter(({ id }) => id !== order.id), ...(same ? [same] : [])]) };
}

/** "check my email" stays, and "my" becomes "your" for the ear. */
const mine = (say: string): string => say.replace(/\bmy\b/gi, 'your').replace(/\bme\b/gi, 'you').replace(/\bi\b/gi, 'you').replace(/[.!?]+$/, '');

export async function stopOrders(ids: string[]): Promise<{ text: string; undo?: Undo }> {
  const gone = (await loadOrders()).filter(({ id }) => ids.includes(id));
  if (!gone.length) return { text: "I don't do anything by myself." };
  await putOrders((all) => all.filter(({ id }) => !ids.includes(id)));
  const text = gone.length === 1 ? `Okay, I won't ${mine(gone[0]!.say)} ${sayWhen(gone[0]!)} any more.` : `Okay, all ${gone.length} are off.`;
  return { text, undo: () => putOrders((all) => [...all.filter(({ id }) => !ids.includes(id)), ...gone]) };
}

export function sayOrders(): string {
  const { orders } = useOrders.getState();
  return orders.length ? `By myself I do ${orders.length === 1 ? 'one thing' : `${orders.length} things`}: ${listed(orders.map((order) => `${mine(order.say)} ${sayWhen(order)}`))}.` : 'Nothing yet. Say something like "every weekday at 8, check my school email for anything new".';
}

/** Does the words without a conversation, and gives what there is to say. */
async function carry({ say, last }: Order): Promise<string> {
  await findApps();
  const commands = understand(say, known());
  if (!commands) return doAlone(say, last ?? '');
  if (commands.some(({ do: what }) => NEEDS_YOU.has(what))) return "That one needs you, so I didn't do it.";
  // The day is told without leaving what is on the screen.
  if (commands.some(({ do: what }) => what === 'start')) {
    await lookOutside();
    return briefing(factsOf(useVault.getState(), new Date()), today()).map(({ text }) => text).join(' ');
  }
  return (await carryOut(commands)).text;
}

const sentences = (text: string): string[] => text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)|[^.!?]+[.!?]+/g)?.map((one) => one.trim()).filter(Boolean) ?? [];

export async function tellAlone(text: string, aloud: boolean): Promise<void> {
  if (keepForLater(text)) return;
  const isOnCall = aloud && hasVoice() && (await voiceApp.status().catch(() => null))?.why === 'call';
  toast(text);
  await deskApp.tell(sentences(text), aloud && !isOnCall).catch(() => {});
}

let isRunning = false;
/** Does one now. */
export async function runOrder(order: Order, due = Date.now()): Promise<void> {
  // Noted first, so that one that breaks Atlas is not done again and again.
  await putOrders((all) => all.map((one) => (one.id === order.id ? { ...one, ran: due } : one)));
  let text: string;
  try {
    text = (await carry(order)) || 'Done.';
  } catch (error) {
    text = `"${order.say}" didn't work. ${messageOf(error)}`;
  }
  await putOrders((all) => all.map((one) => (one.id === order.id ? { ...one, last: text.slice(0, 1200) } : one)));
  await keepLine('Done by Atlas', `${sayTime(minutesOf(new Date()))}, ${order.say}: ${text}`).catch(() => {});
  await tellAlone(text, order.aloud);
}

/** Looks what is due, does it, and tells the clock of the Mac app when to ask again. */
export async function followOrders(): Promise<void> {
  if (isRunning || !hasDesk()) return;
  isRunning = true;
  let next: number | null = null;
  try {
    for (const { id } of await loadOrders()) {
      const order = useOrders.getState().orders.find((one) => one.id === id);
      const due = order ? dueFor(order, Date.now()) : null;
      if (!order || due === null) continue;
      // Never into a conversation, and never two jobs at once.
      if (useUi.getState().talk || useTalk.getState().busy || useJob.getState().step) {
        next = Date.now() + AGAIN;
        break;
      }
      await runOrder(order, due);
    }
  } catch {
    next = Date.now() + 5 * AGAIN;
  } finally {
    isRunning = false;
  }
  await setClock(next);
}

const setClock = (next: number | null = null): Promise<unknown> => deskApp.nextOrder(next ?? nextDue(useOrders.getState().orders, Date.now())).catch(() => {});
onOrders.add(() => void (isRunning || !hasDesk() || setClock()));
keepPageWhile(() => isRunning);
