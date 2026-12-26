import { readEvery } from './cycles.ts';
import { hasCardNumber, readAmount, readCurrency } from './money.ts';
import { safeTitle } from './paths.ts';
import { readDate, sameName, type Change } from './records.ts';

/** Splits a list from a spreadsheet, a CSV file or a Markdown table into cells. */
export function readCells(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !/^[\s|:-]+$/.test(line));
  const table = lines.length > 0 && lines.every((line) => /^\s*\|.*\|\s*$/.test(line));
  const mark = table ? '|' : (['\t', ';', ','].find((one) => lines.some((line) => line.includes(one))) ?? ',');
  return lines.map((line) => splitLine(table ? line.trim().slice(1, -1) : line, mark));
}

/** One line. A cell in quotes may hold the mark itself, and "" is one quote. */
function splitLine(line: string, mark: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const letter = line[i]!;
    if (letter === '"' && quoted && line[i + 1] === '"') cell += line[++i]!;
    else if (letter === '"' && (quoted || !cell.trim())) quoted = !quoted;
    else if (letter === mark && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else cell += letter;
  }
  return [...cells, cell.trim()];
}

export interface ListRow {
  name: string;
  /** Properties for the note. */
  props: Change;
}

export interface SubscriptionList {
  rows: ListRow[];
  /** Lines that were left out, and why. */
  skipped: { text: string; why: string }[];
}

type Column = 'name' | 'price' | 'currency' | 'every' | 'next' | 'owner' | 'category' | 'status' | 'cancel by' | 'link' | null;

const COLUMNS: [Exclude<Column, null>, RegExp][] = [
  ['name', /^(?:name|what|subscription|service|tool|title|vendor)$/],
  ['next', /^(?:next.*|renews.*|due.*|date|payment date)$/],
  ['cancel by', /^(?:cancel by|last day to cancel)$/],
  ['every', /^(?:every|billing|cycle|period|how often|frequency)$/],
  ['currency', /^currency$/],
  ['owner', /^(?:owner|who|used by)$/],
  ['category', /^(?:category|type|group)$/],
  ['status', /^status$/],
  ['link', /^(?:link|url|website)$/],
  ['price', /^(?:price|costs?|amount|fee|(?:costs? |price )?(?:a|per) (?:week|month|quarter|year)|monthly|yearly)$/],
];

const columnOf = (head: string): Column => COLUMNS.find(([, names]) => names.test(sameName(head)))?.[0] ?? null;

/** What a cell holds when nothing above it says so. */
function guess(cell: string): Column {
  if (!cell) return null;
  if (readDate(cell)) return 'next';
  if (readAmount(cell)) return 'price';
  if (readEvery(cell)) return 'every';
  if (/^[A-Z]{3}$|^[£€$¥₹]$/.test(cell)) return 'currency';
  return /^https?:\/\//.test(cell) ? 'link' : 'name';
}

/** Reads a list with or without a line of names above it. Values that make no sense stay out, so they can be filled in later. */
export function readSubscriptionList(text: string): SubscriptionList {
  const [first = [], ...others] = readCells(text);
  const heads = first.map(columnOf);
  const named = heads.includes('name');
  const list: SubscriptionList = { rows: [], skipped: [] };
  for (const cells of named ? others : [first, ...others]) {
    const line = cells.filter(Boolean).join(', ');
    if (!line) continue;
    if (hasCardNumber(line)) {
      list.skipped.push({ text: line.replace(/\d(?=(?:[ -]?\d){4})/g, '•'), why: 'It holds a card number, which Atlas does not keep.' });
      continue;
    }
    const found = new Map<Column, string>();
    cells.forEach((cell, i) => {
      const column = named ? (heads[i] ?? null) : guess(cell);
      if (cell && !found.has(column)) found.set(column, cell);
    });
    const name = found.get('name');
    if (!name) {
      list.skipped.push({ text: line, why: 'It has no name.' });
      continue;
    }
    const amount = readAmount(found.get('price') ?? '');
    const head = first[heads.indexOf('price')] ?? '';
    const every = readEvery(found.get('every') ?? '') ?? (named ? readEvery(sameName(head).replace(/^(?:costs?|price) /, '')) : null);
    const day = (column: Column): string | undefined => readDate(found.get(column) ?? '') ?? undefined;
    list.rows.push({
      name: safeTitle(name),
      props: {
        price: amount?.value,
        currency: readCurrency(found.get('currency') ?? '') ?? amount?.currency ?? undefined,
        every: every ?? undefined,
        next: day('next'),
        'cancel by': day('cancel by'),
        status: found.get('status') ?? 'active',
        owner: found.get('owner'),
        category: found.get('category'),
        link: found.get('link'),
      },
    });
  }
  return list;
}
