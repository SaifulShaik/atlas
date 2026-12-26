import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Area, LinkRef, NotePath, Run, SetupRequest, StarterNote, WorkspaceKind } from '../shared/types.ts';
import { areaNameProblem, areaOfPath, DEFAULT_AREAS, startAreas } from '../shared/areas.ts';
import { toDay } from '../shared/dates.ts';
import { makeResolver, rewriteLinks, type Resolver } from '../shared/links.ts';
import { findLinks, maskCode } from '../shared/parse.ts';
import { dirname, freePath, stripMd, titleOf, topFolder } from '../shared/paths.ts';
import type { Core } from './context.ts';
import { badRequest, conflict } from './http.ts';
import { PROJECT } from './project.ts';
import { APP_DIR, revOf, type Vault } from './vault.ts';

const START = 'Start here.md';
/** Tells Claude how the folder is organised. The app does not show it as a note. */
const INSTRUCTIONS = 'CLAUDE.md';

type Files = Map<NotePath, string>;

/** Reads the starter vault for a kind of workspace, with its default area names. */
export async function readStarter(kind: WorkspaceKind = 'business'): Promise<Files> {
  const dir = nodePath.join(PROJECT, 'templates', kind === 'personal' ? 'personal' : 'starter');
  const files: Files = new Map();
  for (const name of (await fs.readdir(dir, { recursive: true })).sort()) {
    if (!name.endsWith('.md')) continue;
    const text = await fs.readFile(nodePath.join(dir, name), 'utf8');
    files.set(name.replaceAll(nodePath.sep, '/'), text.replaceAll('\r\n', '\n'));
  }
  return files;
}

/** What a new workspace would hold, for the preview on the welcome screen. */
export function listStarter(files: Files, areas = DEFAULT_AREAS): StarterNote[] {
  const notes = [...files].filter(([path]) => path !== INSTRUCTIONS);
  const resolve = resolver(files.keys());
  return notes.map(([path, text]) => {
    const targets = findLinks(maskCode(text)).map((link) => resolve(link.target, path));
    return { path, area: areaOfPath(path, areas), links: [...new Set(targets)].filter((target) => target !== null) };
  });
}

const resolver = (paths: Iterable<NotePath>): Resolver => makeResolver(Array.from(paths, (path) => ({ path, aliases: [] })));

/** Takes out what points to notes that will not be there: a list item or table row as a whole, elsewhere one sentence. */
function withoutLinks(source: string, gone: (link: LinkRef) => boolean): string {
  const hit = new Set(findLinks(maskCode(source)).filter(gone).map((link) => link.line));
  if (!hit.size) return source;
  const lines = source.split('\n').map((line, i): string | null => {
    if (!hit.has(i + 1)) return line;
    if (/^\s*(?:[-*+|]|\d+[.)])/.test(line)) return null;
    return line.split(/(?<=[.?!])\s+/).filter((sentence) => !findLinks(sentence).some(gone)).join(' ') || null;
  });

  // A heading goes too when everything under it is gone.
  const level = (line: string | null | undefined): number => /^#{1,6}(?=\s)/.exec(line ?? '')?.[0].length ?? 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!level(lines[i])) continue;
    let end = i + 1;
    while (end < lines.length && !lines[end]?.trim()) end++;
    const empty = end === lines.length || (level(lines[end]) > 0 && level(lines[end]) <= level(lines[i]));
    if (empty && lines.slice(i, end).includes(null)) lines[i] = null;
  }

  const kept: string[] = [];
  let cut = false;
  for (const line of lines) {
    if (line === null) cut = true;
    // One blank line is enough where something was taken out.
    else if (!cut || line.trim() || kept.at(-1)?.trim()) {
      kept.push(line);
      cut = false;
    }
  }
  return kept.join('\n');
}

/**
 * Works out the notes for a new vault: only the chosen areas, under the names they got,
 * with every link following and nothing left that leads nowhere. `usual` are the areas the files were written for.
 */
export function planStarter(files: Files, areas: Area[], today: string, usual = DEFAULT_AREAS): Files {
  const homes = new Set(areas.map((area) => area.folder.toLowerCase()));
  const moved = new Map<NotePath, NotePath>();
  for (const path of files.keys()) {
    const from = usual.find((area) => area.folder === topFolder(path));
    const area = from && areas.find(({ id }) => id === from.id);
    if (!from) moved.set(path, path);
    else if (!area) continue;
    else if (path === `${from.folder}/${from.folder}.md`) moved.set(path, `${area.folder}/${area.folder}.md`);
    // An area can take the name of a note, such as "Pipeline". The area wins and the note gets a number.
    else moved.set(path, freePath(area.folder + dirname(path).slice(from.folder.length), titleOf(path), (free) => homes.has(titleOf(free).toLowerCase())));
  }

  const before = resolver(files.keys());
  const after = resolver(moved.values());
  const plan: Files = new Map();
  for (const [from, to] of moved) {
    const kept = withoutLinks(files.get(from)!, (link) => {
      const target = before(link.target, from);
      return target !== null && !moved.has(target);
    });
    const text = rewriteLinks(kept, (link) => {
      const target = moved.get(before(link.target, from) ?? '');
      if (!target) return null;
      return after(titleOf(target), to) === target ? titleOf(target) : stripMd(target);
    });
    // Templates keep the placeholder for the day somebody uses them.
    plan.set(to, topFolder(from) === 'Templates' ? text : text.replaceAll('{{date}}', today));
  }
  return plan;
}

function chosenAreas(input: unknown, usual: Area[], folders: Core['settings']['value']['folders']): Area[] {
  if (!Array.isArray(input) || !input.length) throw badRequest('Keep at least one area.');
  const wanted = new Map<string, string>();
  for (const item of input as Partial<SetupRequest['areas'][number]>[]) {
    if (typeof item?.id !== 'string' || typeof item.name !== 'string') throw badRequest('Every area needs an id and a name.');
    wanted.set(item.id, item.name.normalize('NFC').replace(/\s+/g, ' ').trim());
  }
  const areas = usual.filter((area) => wanted.has(area.id)).map((area) => ({ ...area, name: wanted.get(area.id)!, folder: wanted.get(area.id)! }));
  if (areas.length !== input.length) throw badRequest('That is not one of the areas Atlas starts with.');
  for (const area of areas) {
    const problem = areaNameProblem(area.name, areas.filter((other) => other !== area).map((other) => other.name), folders);
    if (problem) throw badRequest(problem);
  }
  return areas;
}

/** Vaults that are being set up right now, so two windows cannot do it at the same time. */
const busy = new WeakSet<Vault>();

/** Prepares a vault that has no notes yet. Never overwrites a file. */
export async function setUp(core: Core, request: Partial<SetupRequest>): Promise<{ open: NotePath | null }> {
  const { info, vault, settings, notebook, events } = core;
  const { folders } = settings.value;
  const usual = startAreas(info.kind);
  const areas = chosenAreas(request.areas, usual, folders);
  if (typeof request.name !== 'string' || typeof request.starter !== 'boolean') throw badRequest('Send a name and whether to add the starter notes.');
  const taken = conflict('not_empty', 'There are notes in this folder already, so nothing was changed.');
  if (busy.has(vault)) throw taken;
  busy.add(vault);
  const made: NotePath[] = [];
  try {
    await notebook.rescan();
    if (notebook.size) {
      info.firstRun = false;
      throw taken;
    }
    const plan: Files = request.starter ? planStarter(await readStarter(info.kind), areas, toDay(new Date()), usual) : new Map();
    if (await vault.exists(INSTRUCTIONS)) plan.delete(INSTRUCTIONS);

    const value = await settings.update({ name: request.name, areas });
    for (const folder of [...Object.values(folders), ...areas.map((area) => area.folder)]) await vault.createFolder(folder);
    for (const [path, text] of plan) {
      await vault.create(path, text);
      made.push(path);
    }
    info.name = value.name;
    info.firstRun = false;
    events.send({ type: 'settings', settings: value });
    await notebook.rescan();
    return { open: plan.has(START) ? START : null };
  } catch (error) {
    // Take back the half that was written, so trying again starts clean.
    for (const path of made) await fs.rm(await vault.locate(path), { force: true });
    // The watcher may have seen some of them already.
    await notebook.rescan().catch(() => {});
    throw error;
  } finally {
    busy.delete(vault);
  }
}

/**
 * The example runs of the sample company say how many milliseconds ago things happened, as negative numbers.
 * Turns them into real times, and lets a waiting edit start from the note as it is in this copy.
 */
export async function settleDemoRuns(root: string, now = Date.now()): Promise<void> {
  const folder = nodePath.join(root, APP_DIR, 'runs');
  const since = <T extends number | null>(time: T) => (time === null ? null : now + time) as T;
  for (const name of await fs.readdir(folder)) {
    if (!name.endsWith('.json')) continue;
    const file = nodePath.join(folder, name);
    const run = JSON.parse(await fs.readFile(file, 'utf8')) as Run;
    run.createdAt = since(run.createdAt);
    run.startedAt = since(run.startedAt);
    run.finishedAt = since(run.finishedAt);
    run.decidedAt = since(run.decidedAt);
    for (const step of run.steps) step.at = since(step.at);
    if (run.draft && run.mode === 'edit' && run.notePath) {
      run.draft.before = await fs.readFile(nodePath.join(root, run.notePath), 'utf8');
      run.draft.baseRev = revOf(run.draft.before);
    }
    await fs.writeFile(file, `${JSON.stringify(run, null, 2)}\n`);
  }
}
