import { randomUUID } from 'node:crypto';
import type { Ask, Draft, NoteMeta, NotePath, Run, RunMode, RunRequest, TaskLine } from '../shared/types.ts';
import { toDay } from '../shared/dates.ts';
import { dirname, titleOf } from '../shared/paths.ts';
import { movedLine } from '../shared/plans.ts';
import { plainName } from '../shared/skills.ts';
import { isPlaybook, openParts } from './ask/fill.ts';
import { askName, makeJob, modelFor } from './ask/job.ts';
import { readAsk } from './ask/request.ts';
import { claudeStatus, findClaude, NOT_FOUND, startClaude, type ClaudeProcess, type ClaudeTask } from './claude.ts';
import type { Core } from './context.ts';
import { badRequest, conflict, HttpError, notFound } from './http.ts';
import { baseOf, editDraft, isReserved, newDraft, rebase, type Base } from './runs/draft.ts';
import { relationOf } from './workspaces/folders.ts';
import { answerFor, buildPrompt, rulesFor } from './runs/prompt.ts';
import { RunStore } from './runs/store.ts';
import { ClaudeStream, UNREADABLE } from './runs/stream.ts';
import type { SkillLibrary } from './skills.ts';
import { cleanNewPath, cleanNotePath, revOf } from './vault.ts';

export interface RunLimits {
  atOnce: number;
  /** Runs that may wait for their turn. */
  waiting: number;
  /** Milliseconds one run may take. */
  time: number;
  /** US dollars one run may use. */
  budget: number;
  /** Decided runs to keep. */
  history: number;
}

const budget = Number(process.env.ATLAS_RUN_BUDGET);
const LIMITS: RunLimits = { atOnce: 2, waiting: 20, time: 10 * 60_000, budget: budget > 0 ? budget : 2, history: 200 };

const MAX_REQUEST = 20_000;
/** Claude has to write an edited note in full, and it can only write so much at once. */
const MAX_EDIT = 60_000;
const MAX_STEPS = 200;

const failed = (message: string): HttpError => new HttpError(502, 'failed', message);

const isActive = ({ status }: Run): boolean => status === 'queued' || status === 'running';

/** Runs skills and answers questions, at most two at the same time, and keeps their drafts until someone says yes or no. */
export class RunQueue {
  readonly #core: Core;
  readonly #skills: SkillLibrary;
  readonly #store: RunStore;
  readonly #limits: RunLimits;
  readonly #runs = new Map<string, Run>();
  readonly #processes = new Map<string, ClaudeProcess>();
  readonly #working = new Set<Promise<void>>();
  /** Runs with a decision on its way, so a double click cannot save twice. */
  readonly #deciding = new Set<string>();
  #closed = false;
  readonly #stopAll = (): void => {
    for (const process of this.#processes.values()) process.stop();
  };

  private constructor(core: Core, skills: SkillLibrary, limits: Partial<RunLimits>) {
    this.#core = core;
    this.#skills = skills;
    this.#limits = { ...LIMITS, ...limits };
    this.#store = new RunStore(core.vault.appPath('runs'));
  }

  static async open(core: Core, skills: SkillLibrary, limits: Partial<RunLimits> = {}): Promise<RunQueue> {
    const queue = new RunQueue(core, skills, limits);
    const runs = await queue.#store.load();
    for (const run of runs) queue.#runs.set(run.id, run);
    for (const run of runs.filter(isActive)) {
      await queue.#fail(run, 'Atlas was closed while this was running. Nothing was changed. Start it again if you still need it.');
    }
    // Also when Atlas ends without closing properly: nothing may go on using the founder's plan.
    process.once('exit', queue.#stopAll);
    return queue;
  }

  list(): Run[] {
    return [...this.#runs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Runs that work or wait for their turn. */
  active(): Run[] {
    return this.list().filter(isActive);
  }

  async stopAll(): Promise<void> {
    // One that ends by itself in this moment needs no stopping.
    await Promise.all(this.active().map(({ id }) => this.stop(id).catch(() => {})));
  }

  async close(): Promise<void> {
    this.#closed = true;
    process.off('exit', this.#stopAll);
    this.#stopAll();
    await Promise.all(this.#working);
    await this.#store.settled();
  }

  /** Checks a request and puts it in line. */
  async start(request: Partial<RunRequest> & { revises?: string | null }): Promise<Run> {
    const instruction = typeof request.instruction === 'string' ? request.instruction.trim() : '';
    const revised = request.revises ? this.#get(request.revises) : null;
    const ask = revised ? revised.ask : request.ask ? readAsk(request.ask, this.#core, toDay(new Date())) : null;
    // A plan needs no more words than its days and hours, and a note to fill in says itself what is open.
    if (!instruction && (revised || !ask || ask.kind === 'question')) throw badRequest(ask ? 'Write what you want to know.' : 'Say what the skill should do.');
    if (instruction.length > MAX_REQUEST) throw badRequest('Use 20,000 characters or fewer. Put longer texts in a note and choose that note.');
    const checkQueue = (): void => {
      if (this.active().length >= this.#limits.waiting) throw conflict('too_many', 'Enough runs are waiting already. Let some of them finish first.');
      if (revised && (revised.status !== 'waiting' || !revised.draft || this.#deciding.has(revised.id))) throw conflict('decided', 'That draft is no longer waiting for you.');
    };
    checkQueue();
    const { skillId, notePath, mode } = revised ?? {
      skillId: request.skillId,
      notePath: request.notePath ? cleanNotePath(request.notePath) : null,
      mode: request.mode === 'edit' ? ('edit' as const) : ('new' as const),
    };
    if (notePath && !this.#core.notebook.has(notePath)) throw notFound(`"${titleOf(notePath)}" is no longer there. Choose another note.`);
    if (mode === 'edit' && !notePath) throw badRequest('Choose the note to change.');
    if (mode === 'edit' && this.#core.notebook.peek(notePath!)!.content.length > MAX_EDIT) {
      throw badRequest('This note is too long to be changed in one go. Ask for a new note instead.');
    }
    // Atlas knows by itself what happens to a note it fills in, so nobody has to say.
    const outcome = !ask ? mode : ask.kind === 'fill' ? this.#modeToFill(notePath) : 'new';
    const skill = !ask && typeof skillId === 'string' ? await this.#skills.read(skillId) : null;
    if (!ask && !skill) throw notFound('That skill is not on this computer any more.');
    const { problem } = await claudeStatus();
    if (problem) throw conflict('claude', problem);
    // Another window may have decided or started something in the meantime.
    checkQueue();

    const run: Run = {
      id: randomUUID(),
      ask,
      skillId: skill?.meta.id ?? '',
      skillName: skill ? plainName(skill.meta.name) : askName(ask!, notePath),
      notePath: ask && ask.kind !== 'fill' ? null : notePath,
      instruction,
      mode: outcome,
      status: 'queued',
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      decidedAt: null,
      costUsd: null,
      error: null,
      steps: [],
      draft: null,
      savedPath: null,
      revises: revised?.id ?? null,
    };
    // Both at once, so nothing can come between the check and the new state.
    await Promise.all([revised && this.#change(revised, { status: 'rejected', decidedAt: run.createdAt }), this.#change(run, {})]);
    this.#fill();
    return run;
  }

  /** A playbook stays as it is, and a new note works through it. Any other note gets the answers itself. */
  #modeToFill(notePath: NotePath | null): RunMode {
    if (!notePath) throw badRequest('Choose the note to fill in.');
    const { meta, content } = this.#core.notebook.peek(notePath)!;
    if (!openParts(meta, content).length) throw conflict('nothing', `Nothing is open in "${meta.title}".`);
    return isPlaybook(meta) ? 'new' : 'edit';
  }

  async stop(id: string): Promise<Run> {
    const run = this.#get(id);
    if (!isActive(run)) throw conflict('finished', 'This run is over already.');
    const changed = [this.#change(run, { status: 'stopped', finishedAt: Date.now() }), this.#reopen(run)];
    this.#processes.get(id)?.stop();
    await Promise.all(changed);
    return run;
  }

  /** Saves the draft, with the changes the founder made to it. The only way anything from a skill reaches a note. */
  approve(id: string, { path, content }: { path?: unknown; content?: unknown }): Promise<Run> {
    return this.#decide(id, 'waiting', async (run) => {
      const { notebook } = this.#core;
      if (typeof content !== 'string') throw badRequest('Send the text to save.');
      const draft = { ...run.draft!, content };
      let saved: NoteMeta;
      if (run.mode === 'edit') {
        const target = this.#findNote(run);
        if (!target) {
          await this.#change(run, { mode: 'new', draft: { ...draft, before: null, baseRev: null } });
          throw conflict('gone', 'The note is no longer there. Your draft is now a new note: check its name and folder, then save it.');
        }
        try {
          saved = await notebook.save(target, content, baseOf(draft));
        } catch (error) {
          if (!(error instanceof HttpError) || error.code !== 'changed') throw error;
          const newer = rebase(draft, error.details as { content: string; rev: string });
          await this.#change(run, { draft: newer.draft });
          throw conflict(
            'changed',
            newer.fits
              ? 'The note changed after this draft was written, so nothing was saved yet. The draft now fits the newer text. Check it and apply it.'
              : 'The note changed in the same places after this draft was written, so nothing was saved yet. Lines with a minus are what would be lost now.',
          );
        }
      } else {
        const wanted = cleanNewPath(path);
        if (isReserved(wanted)) throw badRequest('AI tools read notes with this name as instructions. Choose another name.');
        saved = await notebook.create(wanted, content);
        await this.#changeLines(draft.moves, (line) => movedLine(line, saved.title));
      }
      await this.#change(run, { status: 'approved', decidedAt: Date.now(), savedPath: saved.path, draft: { ...draft, title: saved.title, path: saved.path } });
    });
  }

  reject(id: string): Promise<Run> {
    return this.#decide(id, 'waiting', (run) => this.#change(run, { status: 'rejected', decidedAt: Date.now() }));
  }

  /** Takes a decision back. A saved note goes to the trash, a changed one gets its earlier text, and the draft waits again. */
  undo(id: string): Promise<Run> {
    return this.#decide(id, ['approved', 'rejected'], async (run) => {
      const { notebook } = this.#core;
      const { draft, savedPath } = run;
      if (!draft) throw conflict('no_draft', 'There is no draft left to go back to.');
      if (run.status === 'approved' && savedPath) {
        const note = notebook.has(savedPath) ? await notebook.read(savedPath).catch(() => null) : null;
        if (note && note.meta.rev !== revOf(draft.content)) throw conflict('changed', `"${titleOf(savedPath)}" was changed since, so it stays as it is.`);
        if (run.mode === 'edit') {
          if (!note || draft.before === null) throw conflict('gone', `"${titleOf(savedPath)}" is no longer there.`);
          const { rev } = await notebook.save(savedPath, draft.before, note.meta.rev);
          draft.baseRev = rev;
        } else {
          await this.#changeLines(draft.moves, (line) => movedLine(line, titleOf(savedPath)), true);
          if (note) await notebook.trash(savedPath);
        }
      }
      await this.#change(run, { status: 'waiting', decidedAt: null, savedPath: null });
    });
  }

  /** Marks tasks of the last plan as moved, or takes that back. A line that somebody changed since then stays as it is. */
  async #changeLines(moves: TaskLine[] | undefined, change: (line: string) => string | null, back = false): Promise<void> {
    const { notebook } = this.#core;
    for (const path of new Set(moves?.map((move) => move.path))) {
      const note = notebook.has(path) ? await notebook.read(path).catch(() => null) : null;
      if (!note) continue;
      const lines = note.content.split('\n');
      for (const { line } of moves!.filter((move) => move.path === path)) {
        const now = change(line);
        const at = now === null ? -1 : lines.findIndex((one) => one.replace(/\r$/, '') === (back ? now : line));
        if (at >= 0) lines[at] = (back ? line : now!) + (lines[at]!.endsWith('\r') ? '\r' : '');
      }
      // The new plan is saved already. A note that changes in this very moment keeps its tasks, which does no harm.
      await notebook.save(path, lines.join('\n'), note.meta.rev).catch(() => {});
    }
  }

  #get(id: string): Run {
    const run = this.#runs.get(id);
    if (!run) throw notFound('That run is no longer there.');
    return run;
  }

  async #decide(id: string, from: Run['status'] | Run['status'][], act: (run: Run) => Promise<void>): Promise<Run> {
    const run = this.#get(id);
    if (this.#deciding.has(id) || ![from].flat().includes(run.status)) throw conflict('decided', 'This draft was decided already.');
    this.#deciding.add(id);
    try {
      await act(run);
      return run;
    } finally {
      this.#deciding.delete(id);
    }
  }

  /** The note an edit belongs to, also after it was moved. */
  #findNote({ notePath, draft }: Run): NotePath | null {
    const { notebook } = this.#core;
    if (notePath && notebook.has(notePath)) return notePath;
    const same = notebook.list().filter(({ rev }) => rev === baseOf(draft!));
    return same.length === 1 ? same[0]!.path : null;
  }

  /** Every change of a run goes through here: it is kept on disk and told to the open windows. */
  async #change(run: Run, change: Partial<Run>): Promise<void> {
    Object.assign(run, change);
    this.#runs.set(run.id, run);
    this.#core.events.send({ type: 'run', run });
    await this.#store.save(run);
    await this.#trim();
  }

  async #trim(): Promise<void> {
    const old = this.list()
      .filter((run) => !isActive(run) && run.status !== 'waiting')
      .slice(this.#limits.history);
    for (const { id } of old) {
      this.#runs.delete(id);
      await this.#store.remove(id);
    }
  }

  async #fail(run: Run, error: string): Promise<void> {
    // Both at once, so there is no moment without a draft that waits.
    await Promise.all([this.#change(run, { status: 'failed', error, finishedAt: Date.now() }), this.#reopen(run)]);
  }

  /** The new version did not work out, so the draft it should have replaced waits again. */
  async #reopen({ revises }: Run): Promise<void> {
    const earlier = revises ? this.#runs.get(revises) : undefined;
    if (earlier?.status === 'rejected') await this.#change(earlier, { status: 'waiting', decidedAt: null });
  }

  /** Starts what is waiting, as long as there is room. */
  #fill(): void {
    const next = this.list().reverse().filter(({ status }) => status === 'queued');
    while (!this.#closed && next.length && this.#working.size < this.#limits.atOnce) {
      const work = this.#work(next.shift()!).finally(() => {
        this.#working.delete(work);
        this.#fill();
      });
      this.#working.add(work);
    }
  }

  async #work(run: Run): Promise<void> {
    // The status changes right away, so the next look at the queue does not find this run again.
    const started = this.#change(run, { status: 'running', startedAt: Date.now(), steps: run.ask ? [] : [{ at: Date.now(), text: 'Reading the skill' }] });
    try {
      await started;
      const draft = await (run.ask ? this.#answer(run as Run & { ask: Ask }) : this.#draft(run));
      if (run.status === 'running') await this.#change(run, { status: 'waiting', finishedAt: Date.now(), draft });
    } catch (error) {
      // Somebody stopped it, and that is already written down.
      if (run.status !== 'running') return;
      const known = error instanceof HttpError;
      if (!known) console.error('A run failed:', error instanceof Error ? error.message : 'unknown reason');
      await this.#fail(run, known ? error.message : 'Something went wrong on the Atlas side. Nothing was changed.').catch(() => {});
    }
  }

  async #draft(run: Run): Promise<Draft> {
    const { notebook, settings, info: { kind }, others } = this.#core;
    const skill = await this.#skills.read(run.skillId);
    if (!skill) throw failed('That skill is not on this computer any more.');
    // Claude may read the folder of the skill. A link could make that a folder of another workspace.
    for (const other of others()) if (await relationOf(skill.folder, other)) throw failed('This skill lies in the folder of another workspace, so it was not started. Skills only read the workspace that is open.');
    let note: Base | null = null;
    if (run.notePath) {
      const { meta, content } = await notebook.read(run.notePath);
      note = { path: run.notePath, content, rev: meta.rev };
    }
    const chain = this.#chain(run);
    const prompt = buildPrompt({
      kind,
      skill: { name: run.skillName, content: skill.content, folder: skill.folder, files: skill.files },
      requests: chain.map(({ instruction }) => instruction),
      mode: run.mode,
      note,
      earlier: chain.at(-2)?.draft?.content ?? null,
      notes: notebook.list(),
      areas: settings.value.areas,
      today: toDay(new Date()),
    });

    const { model } = settings.value.skills;
    const { answer } = await this.#claude(run, { prompt, rules: rulesFor(kind), answer: answerFor(kind), extra: skill.folder, model }, (stream) => !!stream.answer);
    return note && run.mode === 'edit' ? editDraft(answer!, note) : newDraft(answer!, this.#folderFor(note?.path ?? null, skill.meta.area), (path) => notebook.has(path));
  }

  /** Does what Atlas has instructions of its own for. */
  async #answer(run: Run & { ask: Ask }): Promise<Draft> {
    const chain = this.#chain(run);
    const job = await makeJob(run, chain.map(({ instruction }) => instruction), chain.at(-2)?.draft?.content ?? null, this.#core);
    run.steps.push({ at: Date.now(), text: job.begins });
    this.#core.events.send({ type: 'run', run });
    const { output } = await this.#claude(run, { prompt: job.prompt, rules: job.rules, answer: job.answer, extra: null, tools: job.tools, model: modelFor(run.ask) }, (stream) => !!stream.output);
    const made = job.finish(output!);
    if (!made) throw failed(run.ask.kind === 'fill' ? 'Your notes do not answer anything that is open here. Write more down first, or let it read more notes.' : UNREADABLE);
    return made;
  }

  /** Lets Claude Code do one task for a run, within its limits. Fails in plain words when there is no `useful` answer. */
  async #claude(run: Run, task: Omit<ClaudeTask, 'cwd' | 'budget'>, useful: (stream: ClaudeStream) => boolean): Promise<ClaudeStream> {
    const { vault, events } = this.#core;
    const file = await findClaude();
    if (!file) throw failed(NOT_FOUND);
    const tell = (text: string): void => {
      if (run.status !== 'running' || run.steps.at(-1)?.text === text || run.steps.length >= MAX_STEPS) return;
      run.steps.push({ at: Date.now(), text });
      events.send({ type: 'run', run });
    };
    const stream = new ClaudeStream({ vault: vault.root, skill: task.extra, tools: task.tools, onStep: tell });
    if (run.status !== 'running' || this.#closed) throw failed('Stopped.');
    const child = startClaude(file, { ...task, cwd: vault.root, budget: this.#limits.budget }, (line) => {
      if (!stream.read(line)) child.stop();
    });
    this.#processes.set(run.id, child);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.stop();
    }, this.#limits.time);
    const { code, errors } = await child.ended;
    clearTimeout(timer);
    this.#processes.delete(run.id);

    run.costUsd = stream.costUsd;
    if (this.#closed) throw failed('Atlas was closed while this was running. Nothing was changed. Start it again if you still need it.');
    if (late) throw failed(`This took longer than ${Math.round(this.#limits.time / 60_000)} minutes, so Atlas stopped it. Try again with a smaller task.`);
    if (!useful(stream)) throw failed(stream.explain(code, errors));
    return stream;
  }

  /** The run and the ones it improves on, oldest first. */
  #chain(run: Run): Run[] {
    const chain = [run];
    for (let earlier = run.revises; earlier && chain.length < 20; earlier = chain[0]!.revises) {
      const before = this.#runs.get(earlier);
      if (!before) break;
      chain.unshift(before);
    }
    return chain;
  }

  /** Next to the note it is about, otherwise in the area of the skill. */
  #folderFor(notePath: NotePath | null, skillArea: string | null): string {
    const { areas, folders } = this.#core.settings.value;
    const area = notePath && this.#core.notebook.peek(notePath)?.meta.area;
    if (notePath && area) return dirname(notePath).replace(/\/Playbooks$/, '');
    return areas.find(({ id }) => id === skillArea)?.folder ?? folders.inbox;
  }
}
