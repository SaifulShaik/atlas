import nodePath from 'node:path';
import { toDay } from '../../shared/dates.ts';
import type { PhoneReminders, WorkspaceKind } from '../../shared/types.ts';
import { getPrivate, putPrivate } from '../config.ts';
import type { Ctx } from '../context.ts';
import { badRequest, conflict } from '../http.ts';
import { calendarFile } from './calendar.ts';
import type { AppLink } from './link.ts';
import { planReminders, type Found } from './plan.ts';
import { ringAt, wantedReminders, type Wanted } from './wanted.ts';

/** Business and private life go into lists of their own, on the phone too. */
export const LISTS: Record<WorkspaceKind, string> = { business: 'Atlas', personal: 'Atlas Personal' };

const DAY = 24 * 60 * 60_000;
/** Asking for permission waits for a person. */
const PATIENCE = 10 * 60_000;
const NOT_ALLOWED = 'macOS does not let Atlas use Reminders. Allow it in System Settings, under Privacy & Security, Reminders. Then switch this on again.';

interface Saved {
  on: boolean;
  tasks: boolean;
  routine: boolean;
  events: boolean;
  time: string;
  /** Which list was used last. */
  list: WorkspaceKind | null;
  /** What Atlas has put there, with a stamp of what it said. */
  known: Record<string, string>;
}

const OFF: Saved = { on: false, tasks: false, routine: false, events: false, time: '09:00', list: null, known: {} };
const isTime = (value: unknown): value is string => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

function readSaved(input: unknown): Saved {
  const from = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const known = from.known && typeof from.known === 'object' ? Object.entries(from.known) : [];
  return {
    on: from.on === true,
    tasks: from.tasks === true,
    routine: from.routine === true,
    events: from.events === true,
    time: isTime(from.time) ? from.time : OFF.time,
    list: from.list === 'business' || from.list === 'personal' ? from.list : null,
    known: Object.fromEntries(known.filter((pair): pair is [string, string] => typeof pair[1] === 'string')),
  };
}

export interface ReminderOptions {
  /** Folder for what belongs to this computer. The switches live there, so no vault can bring its own yes. */
  dir: string;
  /** Null in a browser. */
  link: AppLink | null;
  /** Called when the status changed. */
  tell: () => void;
  now?: () => Date;
  /** Milliseconds of quiet before a change of the notes reaches the list. */
  quiet?: number;
}

/**
 * Keeps the list in the Reminders app right. It looks after a change of the notes, at the start, when somebody
 * comes back on another day, and once a day. It never asks for permission by itself.
 */
export class ReminderDesk {
  readonly #file: string;
  readonly #options: ReminderOptions;
  readonly #saved = new Map<string, Saved>();
  #ctx: Ctx | null = null;
  #leave = (): void => {};
  #soon: NodeJS.Timeout | undefined;
  #daily: NodeJS.Timeout | undefined;
  #turn: Promise<unknown> = Promise.resolve();
  #seen: { workspace: string; account: string | null; checkedAt: number | null; problem: string | null } | null = null;

  private constructor(options: ReminderOptions) {
    this.#options = options;
    this.#file = nodePath.join(options.dir, 'phone-reminders.json');
  }

  static async open(options: ReminderOptions): Promise<ReminderDesk> {
    const desk = new ReminderDesk(options);
    for (const [id, saved] of Object.entries((await getPrivate(desk.#file)) ?? {})) desk.#saved.set(id, readSaved(saved));
    return desk;
  }

  /** From now on this workspace counts. The reminders of the one before stay as they are. */
  follow(ctx: Ctx): void {
    this.#leave();
    this.#ctx = ctx;
    this.#seen = null;
    let day = this.#today();
    const forget = [
      ctx.notebook.onChange(() => this.later()),
      ctx.events.onWatched((watched) => {
        if (!watched || day === this.#today()) return;
        day = this.#today();
        this.later();
      }),
    ];
    this.#leave = () => forget.forEach((stop) => stop());
    this.later();
  }

  status(ctx: Ctx): PhoneReminders {
    const { on, tasks, routine, events, time } = this.#of(ctx);
    const seen = this.#seen?.workspace === ctx.info.workspace ? this.#seen : null;
    return { able: !!this.#options.link, on, tasks, routine, events, time, count: this.#wanted(ctx).length, list: LISTS[ctx.info.kind], account: seen?.account ?? null, checkedAt: seen?.checkedAt ?? null, problem: seen?.problem ?? null };
  }

  /** Only a press on the switch comes here, so only here macOS may ask for permission. */
  change(ctx: Ctx, input: { on?: unknown; tasks?: unknown; routine?: unknown; events?: unknown; time?: unknown }): Promise<void> {
    const { on, tasks, routine, events, time } = input;
    if ([on, tasks, routine, events].some((value) => value !== undefined && typeof value !== 'boolean')) throw badRequest('Say true or false.');
    if (time !== undefined && !isTime(time)) throw badRequest('Write the time as 09:00.');
    if (ctx.info.demo) throw conflict('demo', 'This is a sample company. Its reminders are not real, so they stay here.');
    return this.#next(async () => {
      const { link } = this.#options;
      const before = this.#of(ctx);
      if (on !== undefined && !link) throw conflict('no_app', 'Only the Mac app can write into Reminders. Open Atlas there to change this.');
      const next: Saved = { ...before, on: (on as boolean | undefined) ?? before.on, tasks: (tasks as boolean | undefined) ?? before.tasks, routine: (routine as boolean | undefined) ?? before.routine, events: (events as boolean | undefined) ?? before.events, time: time ?? before.time };
      if (next.on && !before.on) {
        const { access } = await link!.ask<{ access: string }>('reminders.access', { prompt: true }, PATIENCE);
        if (access !== 'yes') throw conflict('not_allowed', NOT_ALLOWED);
        // A fresh start: what was deleted earlier may come back now.
        next.known = {};
      }
      if (before.on && !next.on) {
        next.known = {};
        // It goes off in any case, also when macOS has taken the permission back.
        const problem = await this.#clear(ctx.info.workspace).then(
          () => null,
          () => `Atlas could not take its reminders out. Delete the list "${LISTS[ctx.info.kind]}" in Reminders if you do not need it.`,
        );
        this.#seen = problem === null ? null : { workspace: ctx.info.workspace, account: null, checkedAt: null, problem };
      }
      await this.#save(ctx.info.workspace, next);
      await this.#sync(ctx, true);
      this.#options.tell();
    });
  }

  /** A workspace that is not on the list of this computer any more reminds of nothing. */
  forget(workspace: string): Promise<void> {
    return this.#next(async () => {
      if (!this.#saved.has(workspace)) return;
      if (this.#saved.get(workspace)!.on) await this.#clear(workspace).catch(() => {});
      await this.#save(workspace, null);
    });
  }

  /** The same as a file, for phones and calendars that Atlas cannot reach. */
  file(ctx: Ctx): string {
    if (ctx.info.demo) throw conflict('demo', 'This is a sample company. There is nothing real to remind of.');
    return calendarFile(this.#wanted(ctx), { name: LISTS[ctx.info.kind], time: this.#of(ctx).time, now: this.#now() });
  }

  /** Soon, after things have become quiet. */
  later(): void {
    const { link, quiet = 5000 } = this.#options;
    clearTimeout(this.#soon);
    if (!link || !this.#ctx || !this.#of(this.#ctx).on) return;
    this.#soon = setTimeout(() => {
      const ctx = this.#ctx!;
      void this.#next(async () => {
        await this.#sync(ctx);
        this.#options.tell();
      });
    }, quiet).unref();
  }

  async close(): Promise<void> {
    this.#leave();
    clearTimeout(this.#soon);
    clearTimeout(this.#daily);
    this.#ctx = null;
  }

  /** Puts the list right. Problems are kept for the settings: nobody is there to see them now. */
  async #sync(ctx: Ctx, always = false): Promise<void> {
    const { link } = this.#options;
    const saved = this.#of(ctx);
    const { workspace, kind, demo } = ctx.info;
    if (!link || !saved.on || demo) return;
    clearTimeout(this.#daily);
    this.#daily = setTimeout(() => this.later(), DAY).unref();
    const seen = this.#seen?.workspace === workspace ? this.#seen : null;
    try {
      const wanted = this.#wanted(ctx);
      const stampOf = (one: Wanted): string => [one.title, one.from, one.date, one.at ?? saved.time].join('|');
      const same = wanted.length === Object.keys(saved.known).length && wanted.every((one) => saved.known[one.key] === stampOf(one));
      // Most changes to notes change nothing here, so the app is left alone.
      if (same && !always && seen?.checkedAt && !seen.problem && toDay(new Date(seen.checkedAt)) === this.#today()) return;
      const { access } = await link.ask<{ access: string }>('reminders.access', { prompt: false });
      if (access !== 'yes') throw new Error(NOT_ALLOWED);
      if (saved.list && saved.list !== kind) {
        await this.#clear(workspace);
        saved.known = {};
      }
      const { items, account } = await link.ask<{ items: Found[]; account: string | null }>('reminders.read', { list: kind, workspace });
      const plan = planReminders(wanted, items, saved.known, stampOf);
      if (plan.put.length || plan.remove.length) {
        const note = `From "${ctx.info.name}" in Atlas. What you change here is not sent back.`;
        const put = plan.put.map((one) => ({ key: one.key, title: one.title, note, at: ringAt(one, saved.time, this.#now()) }));
        await link.ask('reminders.write', { list: kind, workspace, put, remove: plan.remove });
      }
      await this.#save(workspace, { ...saved, list: kind, known: plan.known });
      this.#seen = { workspace, account: typeof account === 'string' ? account : null, checkedAt: this.#now().getTime(), problem: null };
    } catch (error) {
      this.#seen = { workspace, account: seen?.account ?? null, checkedAt: seen?.checkedAt ?? null, problem: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Takes out what Atlas has put in for this workspace, from both lists. What was ticked stays. */
  async #clear(workspace: string): Promise<void> {
    const { link } = this.#options;
    if (!link) return;
    for (const list of Object.keys(LISTS)) {
      const { items } = await link.ask<{ items: Found[] }>('reminders.read', { list, workspace });
      const remove = items.filter(({ done }) => !done).map(({ key }) => key);
      if (remove.length) await link.ask('reminders.write', { list, workspace, put: [], remove });
    }
  }

  #wanted(ctx: Ctx): Wanted[] {
    const { info, settings, notebook } = ctx;
    const { tasks, routine, events } = this.#of(ctx);
    return wantedReminders(notebook.list(), { settings: settings.value, workspace: info.workspace, today: this.#today(), tasks, routine, events });
  }

  #of(ctx: Ctx): Saved {
    return this.#saved.get(ctx.info.workspace) ?? { ...OFF };
  }

  async #save(workspace: string, next: Saved | null): Promise<void> {
    // Another Atlas on this computer may have written its own workspace meanwhile.
    const { [workspace]: _, ...others } = (await getPrivate(this.#file)) ?? {};
    await putPrivate(this.#file, next ? { ...others, [workspace]: next } : others);
    if (next) this.#saved.set(workspace, next);
    else this.#saved.delete(workspace);
  }

  #now = (): Date => this.#options.now?.() ?? new Date();
  #today = (): string => toDay(this.#now());

  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job);
    this.#turn = run.catch(() => {});
    return run;
  }
}
