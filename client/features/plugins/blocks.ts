import { oneLine } from '../../../shared/plugins.ts';

/** A page as Atlas shows it. Functions of the plugin are numbers here. */
export type Shown =
  | { kind: 'text'; text: string }
  | { kind: 'rows'; title: string; rows: ShownRow[]; empty: string; more: number }
  | { kind: 'columns'; columns: ShownColumn[]; move: number | null }
  | { kind: 'buttons'; buttons: { label: string; run: number; main: boolean }[] }
  | { kind: 'field'; label: string; value: string; choices: { value: string; label: string }[] | null; change: number };

export interface ShownRow {
  id: string;
  title: string;
  detail: string;
  note: string | null;
  line?: number;
  run: number | null;
}

export interface ShownColumn {
  id: string;
  title: string;
  rows: ShownRow[];
  empty: string;
  more: number;
}

const MAX_ROWS = 200;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** The number that stands for a function of the plugin. */
export const handle = (value: unknown): number | null => (isObject(value) && Number.isInteger(value.$run) ? (value.$run as number) : null);

/** Any list the plugin sends, cut to a length the page can show. */
const some = (value: unknown, limit: number, what: string): Record<string, unknown>[] => {
  if (!Array.isArray(value)) throw new Error(`${what} must be a list.`);
  return value.slice(0, limit).map((item, index) => {
    if (!isObject(item)) throw new Error(`${what}: number ${index + 1} is not an object.`);
    return item;
  });
};

const needed = (value: unknown, what: string): string => {
  const text = oneLine(value, 300);
  if (!text) throw new Error(`${what} is missing.`);
  return text;
};

const readRows = (value: unknown): { rows: ShownRow[]; more: number } => ({
  rows: some(value, MAX_ROWS, '"rows"').map((row, index) => ({
    id: typeof row.id === 'string' && row.id ? row.id.slice(0, 1000) : String(index),
    title: needed(row.title, `The title of row ${index + 1}`),
    detail: oneLine(row.detail, 300),
    note: typeof row.note === 'string' ? row.note : null,
    line: Number.isInteger(row.line) && Number(row.line) > 0 ? Number(row.line) : undefined,
    run: handle(row.run),
  })),
  more: Math.max(0, (value as unknown[]).length - MAX_ROWS),
});

/** Reads what `show` returned. The plugin may send anything, so nothing is taken over without a look. */
export function readBlocks(value: unknown): Shown[] {
  if (!Array.isArray(value)) throw new Error('show must return a list, such as ["Hello"].');
  // A page has one main button at most, like every other page of Atlas.
  let main = false;
  return value.slice(0, 50).map((block: unknown, index): Shown => {
    if (typeof block === 'string') return { kind: 'text', text: block.slice(0, 50_000) };
    if (isObject(block)) {
      if ('rows' in block) return { kind: 'rows', title: oneLine(block.title, 100), empty: oneLine(block.empty, 200), ...readRows(block.rows) };
      if ('columns' in block) {
        const columns = some(block.columns, 8, '"columns"').map((column) => ({ id: needed(column.id, 'The id of a column'), title: needed(column.title, 'The title of a column'), empty: oneLine(column.empty, 200), ...readRows(column.rows) }));
        return { kind: 'columns', columns, move: handle(block.move) };
      }
      if ('buttons' in block) {
        const buttons = some(block.buttons, 20, '"buttons"').map((button) => {
          const run = handle(button.run);
          if (run === null) throw new Error('A button needs a "run" function.');
          const first = button.main === true && !main;
          main ||= first;
          return { label: needed(button.label, 'The label of a button').slice(0, 60), run, main: first };
        });
        return { kind: 'buttons', buttons };
      }
      if ('field' in block) {
        const change = handle(block.change);
        if (change === null) throw new Error('A field needs a "change" function.');
        const choices = block.choices === undefined ? null : some(block.choices, 500, '"choices"').map((choice) => ({ value: oneLine(choice.value, 300), label: needed(choice.label, 'The label of a choice') }));
        return { kind: 'field', label: needed(block.field, 'The label of a field'), value: oneLine(block.value, 1000), choices, change };
      }
    }
    throw new Error(`Part ${index + 1} of the page is not something Atlas knows. Use a text, rows, columns, buttons or a field.`);
  });
}
