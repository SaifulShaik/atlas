import type { Ask, AskKind, AskRequest, AskScope, NotePath } from '../../shared/types.ts';
import { daysBetween, isDay } from '../../shared/dates.ts';
import { titleOf } from '../../shared/paths.ts';
import { latestPlan, leftOver, MAX_HOURS } from '../../shared/plans.ts';
import type { Core } from '../context.ts';
import { badRequest, notFound } from '../http.ts';
import { cleanNotePath } from '../vault.ts';

const KINDS: AskKind[] = ['week', 'month', 'fill', 'question'];
/** More notes than this are an area, or everything. */
const MAX_CHOSEN = 50;
const MAX_CARRIED = 20;

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : {});

export const isPlan = (kind: AskKind): kind is 'week' | 'month' => kind === 'week' || kind === 'month';

/** Which notes may be read. Everything named has to be there. */
function readScope(input: unknown, { settings, notebook }: Core): AskScope {
  const from = object(input);
  const notes = Array.isArray(from.notes) ? [...new Set(from.notes.map((path): NotePath => cleanNotePath(path)))] : [];
  if (notes.length > MAX_CHOSEN) throw badRequest(`Choose ${MAX_CHOSEN} notes or fewer, or a whole area.`);
  const gone = notes.find((path) => !notebook.has(path));
  if (gone) throw notFound(`"${titleOf(gone)}" is no longer there. Choose the notes again.`);
  const area = typeof from.area === 'string' && from.area ? from.area : null;
  if (area && !settings.value.areas.some(({ id }) => id === area)) throw notFound('That area is no longer there. Choose another one.');
  return { area: notes.length ? null : area, notes };
}

/** The open tasks of the last plan, word for word as they stand in its note. */
function readCarried({ settings, notebook }: Core, start: string): Ask['carried'] {
  const plan = latestPlan(notebook.list(), settings.value);
  const lines = plan ? notebook.peek(plan.note.path)!.content.split(/\r?\n/) : [];
  return leftOver(plan, start).slice(0, MAX_CARRIED).flatMap(({ path, line }) => (lines[line - 1] === undefined ? [] : [{ path, line: lines[line - 1]! }]));
}

/** Checks what the page sent and adds what only the server knows. */
export function readAsk(input: unknown, core: Core, today: string): Ask {
  const from = object(input) as Loose & Partial<AskRequest>;
  const kind = KINDS.find((one) => one === from.kind);
  if (!kind) throw badRequest('Say what to do: plan a week or a month, fill in a note, or answer a question.');
  const ask: Ask = { kind, scope: readScope(from.scope, core), strong: from.strong === true, start: null, hours: null, carried: [] };
  if (!isPlan(kind)) return ask;
  if (core.info.kind !== 'business') throw badRequest('Marketing plans are for a business workspace.');
  if (typeof from.start !== 'string' || !isDay(from.start) || daysBetween(today, from.start) < 0 || daysBetween(today, from.start) > 366) throw badRequest('Choose a first day from today on, within a year.');
  if (typeof from.hours !== 'number' || !(from.hours >= 1 && from.hours <= MAX_HOURS)) throw badRequest(`Say how many hours a week you have for marketing, from 1 to ${MAX_HOURS}.`);
  return { ...ask, start: from.start, hours: Math.round(from.hours * 2) / 2, carried: from.carry === true ? readCarried(core, from.start) : [] };
}
