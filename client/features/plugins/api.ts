import type { Area, NoteMeta } from '../../../shared/types.ts';

/**
 * Everything a plugin can do. main.js exports one function and gets this object:
 *
 *   export default function start(atlas) { … }
 *
 * The plugin runs in a closed room, and each call travels to Atlas, which checks it there. So every call that asks
 * Atlas for something answers later: write `await` in front of it. The guide is docs/plugins.md.
 */
export interface Atlas {
  commands: {
    /** Adds a command to the list behind Cmd K. `keys` is "alt+" and a letter or digit, such as "alt+f". */
    add(command: { title: string; keys?: string; run: () => unknown }): Promise<void>;
  };

  /** Gives the plugin a page. `show` returns what is on it. Atlas asks again after a button was used and after notes changed. */
  page(page: { title: string; wide?: boolean; show: () => Block[] | Promise<Block[]> }): Promise<void>;
  /** Asks Atlas to show the page again, for example after a timer. */
  refresh(): Promise<void>;

  /** Reading needs "read" in the manifest. */
  notes: {
    /** Every note without its text: title, path, tags, links, tasks, dates. Templates are left out. */
    list(): Promise<NoteMeta[]>;
    /** The note on screen, or null. */
    current(): Promise<NoteMeta | null>;
    /** The text of a note, and the `rev` that `save` wants back. */
    read(path: string): Promise<{ content: string; rev: string }>;
    /** Paths of the notes it links to, and of the notes that link to it. */
    links(path: string): Promise<{ to: string[]; from: string[] }>;
    /** Shows a note. Works only after the founder used a command or a button of the plugin. */
    open(path: string, line?: number): Promise<void>;
    /** Needs "write". Makes a note in a folder and returns it. A taken name gets a number. */
    create(folder: string, title: string, content?: string): Promise<NoteMeta>;
    /** Needs "write". Saves the whole text. Fails with `error.code` "changed" when the note changed after you read it. */
    save(path: string, content: string, rev: string): Promise<NoteMeta>;
    /** Runs `callback` after notes changed, whoever changed them. */
    onChange(callback: () => unknown): void;
  };

  /** The parts of the company. Needs "read". */
  areas(): Promise<Pick<Area, 'id' | 'name' | 'folder' | 'purpose'>[]>;

  /** Questions work only after the founder used a command or a button of the plugin. */
  ui: {
    /** A short message at the bottom of the window. */
    toast(message: string): Promise<void>;
    confirm(question: { title: string; text?: string; yes: string }): Promise<boolean>;
    /** One line of text, or null when the founder closes the window. */
    ask(question: { title: string; label: string; value?: string }): Promise<string | null>;
  };

  /** Small values that stay, in data.json next to the plugin. Up to 100 KB. */
  store: {
    get<T>(key: string, fallback: T): Promise<T>;
    /** `undefined` forgets the value. */
    set(key: string, value: unknown): Promise<void>;
  };

  /** Days are written YYYY-MM-DD. These answer at once. */
  day: {
    today(): string;
    add(day: string, count: number): string;
    /** The Monday of the week that holds this day. */
    monday(day: string): string;
  };
}

/** One piece of a page. A text is Markdown, and [[links]] in it work. */
export type Block =
  | string
  | { title?: string; rows: Row[]; empty?: string }
  /** Lists next to each other. With `move`, rows can be dragged or moved with the arrow keys. */
  | { columns: Column[]; move?: (row: string, column: string) => unknown }
  | { buttons: { label: string; run: () => unknown; main?: boolean }[] }
  /** A line to type in, or a choice. `change` runs when the founder is done. */
  | { field: string; value?: string; choices?: { value: string; label: string }[]; change: (value: string) => unknown };

export interface Row {
  title: string;
  detail?: string;
  /** Opens this note, at this line. */
  note?: string;
  line?: number;
  /** Runs when the row is chosen, if it has no note. */
  run?: () => unknown;
  /** Needed inside columns that have `move`. */
  id?: string;
}

export interface Column {
  id: string;
  title: string;
  rows: Row[];
  empty?: string;
}
