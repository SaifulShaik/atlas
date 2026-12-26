import { oneLine } from '../../../shared/plugins.ts';
import { join, safeTitle, titleOf } from '../../../shared/paths.ts';
import type { NoteMeta, PluginInfo, PluginRight } from '../../../shared/types.ts';
import { currentRoute } from '../../app/router.ts';
import { api } from '../../lib/api.ts';
import { unsaved } from '../../store/actions.ts';
import { openNote } from '../../store/tabs.ts';
import { askText, confirm, toast, useUi } from '../../store/ui.ts';
import { applyNotes, graphOf, isTemplate, useVault } from '../../store/vault.ts';
import { handle } from './blocks.ts';

/** What the host adds to the app for a plugin. */
export interface Desk {
  info: PluginInfo;
  /** How often, and until when, the plugin may ask or move the founder. Each command and button they use fills it up. */
  turns: number;
  until: number;
  /** Notes it changed in this window, and how many it may change before Atlas asks. */
  changed: Set<string>;
  limit: number;
  toasts: number[];
  /** Changes wait for each other. */
  writing: Promise<unknown>;
  closed: boolean;
  addCommand: (title: string, keys: string | undefined, run: number) => void;
  setPage: (title: string, wide: boolean, show: number) => void;
  refresh: () => void;
  switchOff: () => void;
}

const TURNS = 8;
const TURN_TIME = 60_000;
const FIRST_LIMIT = 20;
const TEXT = 5 * 1024 * 1024;

export const newDesk = (own: Pick<Desk, 'info' | 'addCommand' | 'setPage' | 'refresh' | 'switchOff'>): Desk => ({ ...own, turns: 0, until: 0, changed: new Set(), limit: FIRST_LIMIT, toasts: [], writing: Promise.resolve(), closed: false });

/** The founder used something of the plugin, so it may ask questions and open notes again. */
export const giveTurns = (desk: Desk): void => {
  desk.turns = TURNS;
  desk.until = Date.now() + TURN_TIME;
};

const text = (value: unknown, what: string, max = TEXT): string => {
  if (typeof value !== 'string') throw new Error(`${what} must be text.`);
  if (value.length > max) throw new Error(`${what} is too long.`);
  return value;
};
const line = (value: unknown, what: string, max = 100): string => {
  const found = oneLine(value, max);
  if (!found) throw new Error(`${what} is missing.`);
  return found;
};
const fields = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object') throw new Error('Pass an object in curly brackets.');
  return value as Record<string, unknown>;
};
const run = (value: unknown, what: string): number => {
  const found = handle(value);
  if (found === null) throw new Error(`${what} must be a function.`);
  return found;
};
/** A plugin only ever names notes that Atlas shows. Settings, plugins and other files stay out of reach. */
const note = (value: unknown): NoteMeta => {
  const found = useVault.getState().notes.get(text(value, 'The path', 1000));
  if (!found) throw new Error('There is no such note.');
  return found;
};
/** Claude Code follows files with these names, so a plugin must not write them. */
const isInstruction = (title: string): boolean => /^(?:claude|agents|gemini)(?:\.local)?$/i.test(title);

function takeTurn(desk: Desk): void {
  if (desk.turns < 1 || Date.now() > desk.until) throw new Error('This works only after the founder used a command or a button of the plugin, and only a few times.');
  if (useUi.getState().dialog) throw new Error('Another question is open.');
  desk.turns--;
}

/** The time to think about a question does not count. */
async function answered<T>(desk: Desk, question: Promise<T>): Promise<T> {
  const reply = await question;
  desk.until = Date.now() + TURN_TIME;
  return reply;
}

/** Runs one change after the other. After many different notes, Atlas asks before it goes on. */
function write<T>(desk: Desk, path: string, job: () => Promise<T>): Promise<T> {
  const next = desk.writing.then(async () => {
    if (desk.closed) throw new Error('The plugin is switched off.');
    if (!desk.changed.has(path) && desk.changed.size >= desk.limit) {
      const { name } = desk.info;
      if (useUi.getState().dialog) throw new Error('Another question is open.');
      const goOn = await confirm({ title: `Let ${name} change more notes?`, body: `It has changed ${desk.changed.size} notes since you opened this window. Go on only if you expected that.`, confirm: 'Let it go on', cancel: `Switch ${name} off` });
      if (!goOn) {
        desk.switchOff();
        throw new Error('The founder switched the plugin off.');
      }
      desk.limit *= 5;
    }
    desk.changed.add(path);
    return job();
  });
  desk.writing = next.catch(() => {});
  return next;
}

interface Call {
  needs?: PluginRight;
  run: (desk: Desk, ...args: unknown[]) => unknown;
}

/** Every call a plugin can make. A name that is not here does nothing. */
const CALLS = new Map<string, Call>(
  Object.entries({
    'commands.add': {
      run(desk, command) {
        const { title, keys, run: action } = fields(command);
        if (keys !== undefined && !/^alt\+(?:shift\+)?[a-z\d]$/.test(text(keys, '"keys"', 20))) throw new Error('"keys" is "alt+" and a letter or digit, such as "alt+f".');
        desk.addCommand(line(title, 'The title of a command'), keys as string | undefined, run(action, '"run"'));
      },
    },
    page: {
      run(desk, page) {
        const { title, wide, show } = fields(page);
        desk.setPage(line(title, 'The title of the page', 40), wide === true, run(show, '"show"'));
      },
    },
    refresh: { run: (desk) => desk.refresh() },

    'notes.list': {
      needs: 'read',
      run() {
        const { notes, settings } = useVault.getState();
        return [...notes.values()].filter(({ path }) => !isTemplate(path, settings));
      },
    },
    'notes.current': {
      needs: 'read',
      run() {
        const route = currentRoute();
        return (route.view === 'note' && useVault.getState().notes.get(route.path)) || null;
      },
    },
    'notes.read': {
      needs: 'read',
      async run(_desk, path) {
        const { path: from } = note(path);
        await unsaved.get(from)?.();
        const { content, meta } = await api.readNote(from);
        return { content, rev: meta.rev };
      },
    },
    'notes.links': {
      needs: 'read',
      run(_desk, path) {
        const { path: from } = note(path);
        const { out, back } = graphOf(useVault.getState().notes);
        return { to: out.get(from) ?? [], from: [...new Set(back.get(from)?.map((link) => link.from))] };
      },
    },
    'notes.open': {
      needs: 'read',
      run(desk, path, at) {
        const { path: to } = note(path);
        takeTurn(desk);
        openNote(to, { line: Number.isInteger(at) && Number(at) > 0 ? Number(at) : undefined });
      },
    },
    'notes.create': {
      needs: 'write',
      async run(desk, folder, title, content = '') {
        const name = safeTitle(line(title, 'The title', 120));
        if (isInstruction(name)) throw new Error('A plugin cannot make a note with that name.');
        const path = `${join(line(folder, 'The folder', 500), name)}.md`;
        const body = text(content, 'The text');
        const made = await write(desk, path, () => api.createNote(path, body, true));
        applyNotes([made], []);
        return made;
      },
    },
    'notes.save': {
      needs: 'write',
      async run(desk, path, content, rev) {
        const { path: to } = note(path);
        if (isInstruction(titleOf(to))) throw new Error('A plugin cannot change that note.');
        const body = text(content, 'The text');
        const from = text(rev, 'The rev from notes.read', 100);
        const saved = await write(desk, to, async () => {
          await unsaved.get(to)?.();
          return api.savePluginNote(desk.info.id, to, body, from);
        });
        applyNotes([saved], []);
        return saved;
      },
    },
    areas: { needs: 'read', run: () => useVault.getState().settings.areas.map(({ id, name, folder, purpose }) => ({ id, name, folder, purpose })) },

    'ui.toast': {
      run(desk, message) {
        const now = Date.now();
        desk.toasts = desk.toasts.filter((time) => now - time < 10_000);
        if (desk.toasts.length >= 5) throw new Error('Too many messages at once.');
        desk.toasts.push(now);
        toast(`${desk.info.name}: ${line(message, 'The message', 200)}`);
      },
    },
    'ui.confirm': {
      run(desk, question) {
        const { title, text: body, yes } = fields(question);
        const words = { title: line(title, 'The title'), confirm: line(yes, '"yes"', 40) };
        takeTurn(desk);
        return answered(desk, confirm({ ...words, body: `${oneLine(body, 400)} The plugin ${desk.info.name} asks this.`.trim() }));
      },
    },
    'ui.ask': {
      run(desk, question) {
        const { title, label, value } = fields(question);
        const words = { title: line(title, 'The title'), label: line(label, 'The label') };
        takeTurn(desk);
        return answered(desk, askText({ ...words, value: oneLine(value, 1000), confirm: 'OK', hint: `The plugin ${desk.info.name} asks this. Do not type a password here.` }));
      },
    },

    'store.get': {
      async run(desk, key) {
        const data = await api.pluginData(desk.info.id);
        const name = text(key, 'The key', 100);
        return Object.hasOwn(data, name) ? data[name] : undefined;
      },
    },
    'store.set': { run: (desk, key, value) => api.keepPluginData(desk.info.id, text(key, 'The key', 100), value).then(() => undefined) },
  } satisfies Record<string, Call>),
);

/** Answers one call of a plugin, or says in plain words why not. Everything a plugin can reach goes through here. */
export async function answer(desk: Desk, name: string, args: unknown[]): Promise<unknown> {
  const call = CALLS.get(name);
  if (!call) throw new Error(`Atlas has no "${oneLine(name, 40)}".`);
  if (desk.closed) throw new Error('The plugin is switched off.');
  if (call.needs && !desk.info.may.includes(call.needs)) throw new Error(`Add "${call.needs}" to "may" in manifest.json to use ${name}.`);
  return call.run(desk, ...args);
}
