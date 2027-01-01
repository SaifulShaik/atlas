import { daysText } from '../repeats.ts';
import { sayExpense, sayMoney, sums } from '../expenses.ts';
import { money } from '../money.ts';
import { titleOf } from '../paths.ts';
import { writeLogged } from '../training.ts';
import type { Item } from './items.ts';
import { listed, onDay, sayDay, sayTime } from './words.ts';

/** One line about something that was saved: where, and what. */
export interface Receipt {
  where: string;
  what: string;
}

export interface Names {
  today: string;
  inbox: string;
  /** "Sales", or "Sales / Towns" for a folder inside. */
  placeName: (folder: string) => string;
}

const short = (text: string): string => (text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text).replace(/\s+/g, ' ');

/** What the panel shows for a thing that was saved. */
export function receiptOf(item: Item, { today, placeName }: Names): Receipt {
  switch (item.do) {
    case 'task':
      return { where: 'Task', what: item.due ? `${item.text}, ${sayDay(item.due, today)}` : item.text };
    case 'event':
      return { where: 'Calendar', what: `${item.title}, ${sayDay(item.day, today)}${item.start === null ? '' : ` at ${sayTime(item.start)}`}` };
    case 'step': {
      const { name, amount, start, days } = item.step;
      return { where: 'Routine', what: `${name}${amount ? ` (${amount})` : ''}${start === null ? '' : ` at ${sayTime(start)}`}, ${days.length === 7 ? 'every day' : daysText(days)}` };
    }
    case 'tick':
      return { where: 'Done today', what: item.step.name };
    case 'note':
      return { where: placeName(item.spot.folder), what: item.title };
    case 'add':
      return { where: titleOf(item.note), what: short(item.text) };
    case 'learned':
      return { where: 'Learned today', what: short(item.text) };
    case 'remember':
      return { where: 'Remembered', what: short(item.text) };
    case 'folder':
      return { where: 'New folder', what: placeName(item.spot.folder) };
    case 'defect':
      return { where: 'Defect', what: item.title };
    case 'spent':
      return { where: 'Money', what: sayExpense(item.expense, today) };
    case 'sets':
      return { where: 'Training', what: writeLogged(item.logged).split(' | ').slice(1).join(': ') };
    case 'subscription':
      return { where: 'Subscription', what: item.name };
  }
}

const isAre = (names: string[]): string => `${listed(names)} ${names.length > 1 ? 'are' : 'is'}`;

/** The same out loud, short however much it was: "Creatine and Vitamin D are in your routine, and there's a task for Friday." */
export function sayReceipts(items: Item[], { today, inbox, placeName }: Names): string {
  const all = <K extends Item['do']>(kind: K): Extract<Item, { do: K }>[] => items.filter((item): item is Extract<Item, { do: K }> => item.do === kind);
  const some = (names: string[], many: string): string => (names.length > 3 ? `${names.length} ${many} are` : isAre(names));
  const parts: string[] = [];
  const [ticks, steps, tasks, events, notes] = [all('tick'), all('step'), all('task'), all('event'), all('note')];

  if (ticks.length) parts.push(`${some(ticks.map(({ step }) => step.name), 'steps')} ticked off`);
  if (steps.length) parts.push(`${some(steps.map(({ step }) => step.name), 'things')} in your routine`);
  if (tasks.length === 1) parts.push(`there's a task${tasks[0]!.due ? ` for ${sayDay(tasks[0]!.due, today)}` : ''}`);
  else if (tasks.length) parts.push(`there are ${tasks.length} new tasks`);
  if (events.length === 1) parts.push(`${events[0]!.title} is in your calendar ${onDay(events[0]!.day, today)}`);
  else if (events.length) parts.push(`${events.length} things are in your calendar`);
  const placed = notes.filter(({ spot }) => spot.folder !== inbox);
  if (placed.length === 1) parts.push(`there's a note in ${placeName(placed[0]!.spot.folder)}`);
  else if (placed.length) parts.push(`there are ${placed.length} new notes`);
  if (notes.length > placed.length) parts.push(`${notes.length - placed.length === 1 ? 'one note waits' : `${notes.length - placed.length} notes wait`} in the inbox, because I wasn't sure where to put ${notes.length - placed.length === 1 ? 'it' : 'them'}`);
  for (const note of new Set(all('add').map(({ note }) => titleOf(note)))) parts.push(`I added that to ${note}`);
  if (all('learned').length) parts.push("what you learned is in today's note");
  if (all('remember').length) parts.push("I'll remember that");
  // A new folder for a note has been named with the note.
  const folders = all('folder').filter(({ spot }) => !notes.some((note) => note.spot.folder === spot.folder));
  if (folders.length) parts.push(`there's a new folder called ${listed(folders.map(({ spot }) => titleOf(spot.folder)))}`);
  if (all('defect').length) parts.push(all('defect').length === 1 ? "there's a new defect" : `there are ${all('defect').length} new defects`);
  if (all('subscription').length) parts.push(`${isAre(all('subscription').map(({ name }) => name))} with your subscriptions`);
  const spent = all('spent').map(({ expense }) => expense);
  if (spent.length === 1) parts.push(`${money(spent[0]!.amount, spent[0]!.currency)} for ${spent[0]!.what.toLowerCase()} is written down`);
  else if (spent.length) parts.push(`${spent.length} expenses are written down, ${sayMoney(sums(spent))} together`);
  if (all('sets').length) parts.push(`${isAre([...new Set(all('sets').map(({ logged }) => logged.name))])} in your training log`);
  if (!parts.length) return '';
  const text = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
