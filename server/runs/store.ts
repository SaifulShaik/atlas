import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Ask, AskKind, Draft, Learning, Run, RunStatus, SourceId, TaskLine } from '../../shared/types.ts';

const ID = /^[\w-]{1,64}$/;
const STATUSES: RunStatus[] = ['queued', 'running', 'waiting', 'approved', 'rejected', 'failed', 'stopped'];

type Loose = Record<string, unknown>;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const numberOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const readLines = (input: unknown): TaskLine[] =>
  (Array.isArray(input) ? (input as Loose[]) : []).filter((one) => one && typeof one.path === 'string' && typeof one.line === 'string').map(({ path, line }) => ({ path: path as string, line: line as string }));

function readDraft(input: unknown): Draft | null {
  if (!input || typeof input !== 'object') return null;
  const from = input as Loose;
  if (typeof from.content !== 'string' || typeof from.path !== 'string') return null;
  const moves = readLines(from.moves);
  return { title: text(from.title), summary: text(from.summary), content: from.content, path: from.path, before: textOrNull(from.before), baseRev: textOrNull(from.baseRev), ...(moves.length ? { moves } : {}) };
}

const SOURCES: SourceId[] = ['notion', 'drive'];
const count = (value: unknown): number => numberOrNull(value) ?? 0;

function readLearn(input: unknown): Learning | null {
  if (!input || typeof input !== 'object') return null;
  const from = input as Loose;
  const source = SOURCES.find((one) => one === from.source);
  if (!source) return null;
  const notes = (Array.isArray(from.notes) ? (from.notes as Loose[]) : []).flatMap((note) => {
    const draft = readDraft(note);
    // The address becomes a link in the page.
    if (!draft || typeof note.id !== 'string' || typeof note.url !== 'string' || !note.url.startsWith('https://')) return [];
    return [{ ...draft, id: note.id, url: note.url, cut: note.cut === true, savedPath: textOrNull(note.savedPath) }];
  });
  const failed = (Array.isArray(from.failed) ? from.failed : []).filter((title): title is string => typeof title === 'string');
  return { source, most: count(from.most), found: count(from.found), todo: count(from.todo), read: count(from.read), same: count(from.same), failed, notes, problem: textOrNull(from.problem) };
}

const KINDS: AskKind[] = ['week', 'month', 'fill', 'question'];

function readAsk(input: unknown): Ask | null {
  if (!input || typeof input !== 'object') return null;
  const from = input as Loose;
  const kind = KINDS.find((one) => one === from.kind);
  if (!kind) return null;
  const scope = (from.scope && typeof from.scope === 'object' ? from.scope : {}) as Loose;
  return {
    kind,
    scope: { area: textOrNull(scope.area), notes: Array.isArray(scope.notes) ? scope.notes.filter((path): path is string => typeof path === 'string') : [] },
    strong: from.strong === true,
    start: textOrNull(from.start),
    hours: numberOrNull(from.hours),
    carried: readLines(from.carried),
  };
}

/** Accepts only files that look like a run. Someone may have edited them, or the vault came from someone else. */
export function readRun(input: unknown): Run | null {
  if (!input || typeof input !== 'object') return null;
  const from = input as Loose;
  const status = STATUSES.find((one) => one === from.status);
  const createdAt = numberOrNull(from.createdAt);
  const draft = readDraft(from.draft);
  if (!status || createdAt === null || typeof from.id !== 'string' || !ID.test(from.id)) return null;
  const learn = readLearn(from.learn);
  if (status === 'waiting' && !draft && !learn?.notes.length) return null;
  const steps = Array.isArray(from.steps) ? (from.steps as Loose[]) : [];
  return {
    id: from.id,
    ask: readAsk(from.ask),
    learn,
    skillId: text(from.skillId),
    skillName: text(from.skillName) || text(from.skillId),
    notePath: textOrNull(from.notePath),
    instruction: text(from.instruction),
    mode: from.mode === 'edit' && textOrNull(from.notePath) ? 'edit' : 'new',
    status,
    createdAt,
    startedAt: numberOrNull(from.startedAt),
    finishedAt: numberOrNull(from.finishedAt),
    decidedAt: numberOrNull(from.decidedAt),
    costUsd: numberOrNull(from.costUsd),
    error: textOrNull(from.error),
    steps: steps.filter((step) => step && typeof step.at === 'number' && typeof step.text === 'string').map(({ at, text: said }) => ({ at: at as number, text: said as string })),
    draft,
    savedPath: textOrNull(from.savedPath),
    revises: textOrNull(from.revises),
  };
}

/** Keeps every run as one JSON file. */
export class RunStore {
  readonly #folder: string;
  /** Writes run one after the other, so an older state never lands on top of a newer one. */
  #turn: Promise<unknown> = Promise.resolve();

  constructor(folder: string) {
    this.#folder = folder;
  }

  async load(): Promise<Run[]> {
    const names = (await fs.readdir(this.#folder).catch(() => [])).filter((name) => name.endsWith('.json'));
    const runs = await Promise.all(
      names.map(async (name) => {
        try {
          const run = readRun(JSON.parse(await fs.readFile(nodePath.join(this.#folder, name), 'utf8')));
          return run && `${run.id}.json` === name ? [run] : [];
        } catch {
          // One damaged file must not hide the others. It stays where it is.
          return [];
        }
      }),
    );
    return runs.flat();
  }

  save(run: Run): Promise<void> {
    const body = `${JSON.stringify(run, null, 2)}\n`;
    return this.#next(async () => {
      await fs.mkdir(this.#folder, { recursive: true });
      const temporary = nodePath.join(this.#folder, `.${randomUUID()}.tmp`);
      try {
        // Notes are private, and so are drafts made from them.
        await fs.writeFile(temporary, body, { flag: 'wx', mode: 0o600 });
        await fs.rename(temporary, nodePath.join(this.#folder, `${run.id}.json`));
      } catch (error) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
    });
  }

  remove(id: string): Promise<void> {
    return this.#next(() => fs.rm(nodePath.join(this.#folder, `${id}.json`), { force: true }));
  }

  /** Resolves when everything is written. */
  settled(): Promise<void> {
    return this.#next(async () => {});
  }

  #next<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job, job);
    this.#turn = run.catch(() => {});
    return run;
  }
}
