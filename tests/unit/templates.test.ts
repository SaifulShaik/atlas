import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Area, NoteMeta, Run } from '../../shared/types.ts';
import { DEFAULT_AREAS, PERSONAL_AREAS } from '../../shared/areas.ts';
import { addDays } from '../../shared/dates.ts';
import { isOn, readEvents } from '../../shared/events.ts';
import { buildGraph, type Graph } from '../../shared/links.ts';
import { parseNote } from '../../shared/parse.ts';
import { TICKS, ticksByDay } from '../../shared/ticks.ts';
import { titleProblem } from '../../shared/paths.ts';
import { readRoutines } from '../../shared/routines.ts';
import { clashesOf } from '../../shared/schedule.ts';
import { DEMO_DAY } from '../../server/demo.ts';

interface TestVault {
  areas: Area[];
  texts: Map<string, string>;
  notes: NoteMeta[];
  graph: Graph;
}

const folderOf = (name: string): string => nodePath.join(import.meta.dirname, '../../templates', name);

async function open(name: string, areas = DEFAULT_AREAS): Promise<TestVault> {
  const root = folderOf(name);
  const texts = new Map<string, string>();
  for (const file of await fs.readdir(root, { recursive: true })) {
    if (file.endsWith('.md')) texts.set(file.replaceAll(nodePath.sep, '/'), await fs.readFile(nodePath.join(root, file), 'utf8'));
  }
  const notes = [...texts]
    .filter(([path]) => path !== 'CLAUDE.md')
    .map(([path, content]) => parseNote({ path, content, created: 0, modified: 0, rev: '', areas }));
  return { areas, texts, notes, graph: buildGraph(notes) };
}

const [starter, personal, demo] = await Promise.all([open('starter'), open('personal', PERSONAL_AREAS), open('demo')]);
const homesOf = (areas: Area[]): string[] => areas.map((area) => `${area.folder}/${area.folder}.md`);
const isPlaybook = (note: NoteMeta): boolean => note.path.includes('/Playbooks/');

/** What every vault owes to somebody who opens them for the first time. */
function wellFormed({ areas, texts, notes }: TestVault): void {
  it('has file names that work on every system and are used only once', () => {
    const titles = notes.map((note) => note.title.toLowerCase());
    expect(titles.filter((title, i) => titles.indexOf(title) !== i)).toEqual([]);
    for (const path of texts.keys()) expect(path.split('/').map(titleProblem).filter(Boolean), path).toEqual([]);
  });

  it('has front matter that can be read, with plain values', () => {
    for (const note of notes) {
      expect(note.propsError, note.path).toBeNull();
      for (const value of Object.values(note.props)) expect(typeof value === 'object' && value !== null && !Array.isArray(value), note.path).toBe(false);
    }
  });

  it('has a home note for every area and a skill in every playbook', () => {
    expect(notes.map((note) => note.path)).toEqual(expect.arrayContaining(['Start here.md', ...homesOf(areas)]));
    for (const note of notes.filter(isPlaybook)) {
      expect(note.props.skill, note.path).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(note.words, note.path).toBeGreaterThan(40);
    }
  });

  it('has no tasks that were meant as tasks but are written wrongly', () => {
    for (const [path, text] of texts) {
      if (path === 'CLAUDE.md') continue;
      const boxes = text.match(/^\s*(?:[-*+]|\d+[.)]) \[.?\] ?\S/gm)?.length ?? 0;
      expect(notes.find((note) => note.path === path)?.tasks.length, path).toBe(boxes);
      expect(text, path).not.toMatch(/\b(?:due|done): |\b(?:due|done):(?!\d{4}-\d{2}-\d{2}|\{\{date\}\})/);
    }
  });

  it('says nothing that gives away a template', () => {
    for (const [path, text] of texts) {
      expect(text, path).not.toMatch(/lorem|ipsum|\bTBD\b|\bTODO\b|foo ?bar|john doe|jane doe|acme/i);
      for (const [address] of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+/g)) expect(address, path).toMatch(/@example\.com$/);
      expect(text, path).not.toMatch(/https?:\/\/(?!(?:www\.)?example\.com)/);
    }
  });
}

/** What a workspace starts with has to hold together, whatever kind it is. */
function goodStart({ areas, texts, notes, graph }: TestVault): void {
  it('has no dead ends', () => {
    expect(graph.broken).toEqual([]);
    expect(notes.filter((note) => graph.degree(note.path) === 0).map((note) => note.path)).toEqual([]);
  });

  it('leads to every area from the first page', () => {
    const start = notes.find((note) => note.path === 'Start here.md')!;
    expect(start.links.map((link) => link.target)).toEqual(expect.arrayContaining(areas.map((area) => area.name)));
  });

  it.each(homesOf(areas))('%s asks questions, sets up the area and keeps it alive', (path) => {
    const home = notes.find((note) => note.path === path)!;
    const sections = home.headings.map((heading) => heading.text);
    expect(sections.slice(0, 2)).toEqual(['Questions to answer', 'Set up']);
    expect(sections.some((text) => text.startsWith('Every '))).toBe(true);
    expect(home.tasks.length).toBeGreaterThanOrEqual(4);
    expect(home.tasks.length).toBeLessThanOrEqual(7);
    // Every step says where it is done.
    for (const task of home.tasks) expect(home.links.some((link) => link.line === task.line), task.text).toBe(true);
    // The home note leads to everything in its area.
    const reached = graph.out.get(path)!;
    for (const note of notes) if (note.area === home.area && note.path !== path) expect(reached, note.path).toContain(note.path);
  });

  it('holds no fixed dates, only the placeholder', () => {
    for (const [path, text] of texts) {
      expect(text, path).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(text.match(/\{\{(?!date\}\})/), path).toBeNull();
    }
  });

  it('tells Claude how the folder is organised', () => {
    const text = texts.get('CLAUDE.md')!;
    for (const area of areas) expect(text).toContain(`[[${area.name}]]`);
    for (const folder of ['Inbox/', 'Daily/', 'Templates/', 'Files/', 'Playbooks/', '.atlas/']) expect(text).toContain(`\`${folder}\``);
  });
}

describe('starter workspace', () => {
  const { notes } = starter;
  wellFormed(starter);
  goodStart(starter);

  it('is small enough not to scare', () => {
    expect(notes.length).toBeGreaterThanOrEqual(35);
    expect(notes.length).toBeLessThanOrEqual(50);
    expect(notes.filter(isPlaybook).length).toBeGreaterThanOrEqual(12);
    expect(notes.filter(isPlaybook).length).toBeLessThanOrEqual(16);
    for (const note of notes) expect(note.words, note.path).toBeLessThan(450);
  });

  it('starts with five steps', () => {
    const start = notes.find((note) => note.path === 'Start here.md')!;
    expect(start.tasks).toHaveLength(5);
  });

  it('has playbooks a person can follow without Claude', () => {
    for (const note of notes.filter(isPlaybook)) expect(note.headings.map((heading) => heading.text), note.path).toEqual(['Read first', 'Do this', 'Before you say yes']);
  });

  it('has a template for everything that comes back', () => {
    const templates = notes.filter((note) => note.folder === 'Templates').map((note) => note.title);
    expect(templates.sort()).toEqual(['Brain dump', 'Customer', 'Daily note', 'Decision', 'Defect', 'Event', 'Experiment', 'Meeting', 'Person', 'Playbook', 'Project', 'Routine', 'Subscription', 'Weekly review']);
  });
});

describe('personal workspace', () => {
  const { texts, notes } = personal;
  wellFormed(personal);
  goodStart(personal);

  it('is smaller than the one for a company', () => {
    expect(notes.length).toBeGreaterThanOrEqual(24);
    expect(notes.length).toBeLessThanOrEqual(34);
    for (const note of notes) expect(note.words, note.path).toBeLessThan(400);
  });

  it('says nothing about running a company', () => {
    expect(notes.filter(isPlaybook)).toEqual([]);
    for (const [path, text] of texts) if (path !== 'Start here.md') expect(text, path).not.toMatch(/\b(?:compan(?:y|ies)|customers?|startup|sales|pipeline|runway|investors?|founders?|business)\b/i);
  });
});

describe('sample company', async () => {
  const { texts, notes, graph } = demo;
  const inbox = notes.filter((note) => note.folder === 'Inbox');
  const daily = notes.filter((note) => note.folder === 'Daily');
  const inAreas = notes.filter((note) => note.area);
  const runFolder = nodePath.join(folderOf('demo'), '.atlas/runs');
  const runTexts = await Promise.all((await fs.readdir(runFolder)).map((name) => fs.readFile(nodePath.join(runFolder, name), 'utf8')));
  const runs = runTexts.map((text) => JSON.parse(text) as Run);
  wellFormed(demo);

  it('is a company somebody has worked in for a while', () => {
    expect(notes.length).toBeGreaterThanOrEqual(120);
    expect(notes.length).toBeLessThanOrEqual(170);
    expect(inbox.length).toBeGreaterThanOrEqual(6);
    expect(inbox.length).toBeLessThanOrEqual(8);
    expect(daily).toHaveLength(10);
    for (const area of DEFAULT_AREAS) expect(inAreas.filter((note) => note.area === area.id).length, area.name).toBeGreaterThanOrEqual(10);
    // Long pages next to notes of a few lines.
    const lengths = inAreas.map((note) => note.words).sort((a, b) => a - b);
    expect(lengths[4]).toBeLessThan(80);
    expect(lengths.at(-5)).toBeGreaterThan(220);
  });

  it('says that it is invented', () => {
    expect(texts.get('Start here.md')).toContain('does not exist');
  });

  it('has only the loose ends that were left on purpose', () => {
    expect(graph.broken.map(({ from, target }) => `${from}: ${target}`).sort()).toEqual(['Product/Roadmap.md: Jack 4', 'Sales/All Souls Skelbeck.md: Church clock fund']);
    expect(inAreas.filter((note) => graph.degree(note.path) === 0).map((note) => note.title).sort()).toEqual(['Biscuits Walter likes', 'Names we did not choose']);
    expect(notes.map((note) => note.title)).toEqual(expect.arrayContaining(['Tower visit checklist', 'Tower visits checklist']));
  });

  it('has hubs for the brain', () => {
    const hubs = notes.filter((note) => graph.degree(note.path) >= 12).map((note) => note.title);
    expect(hubs).toEqual(expect.arrayContaining(['Jack', 'Harrowmere Town Council', 'Price per town', 'Clock pages']));
  });

  it('has work that is late, due today and ahead', () => {
    // Ticks of the routine stand in the note of their day.
    const tasks = notes.flatMap((note) => note.tasks.filter(({ line }) => note.headings.findLast((heading) => heading.line < line)?.text !== TICKS));
    const due = tasks.filter((task) => !task.done && task.due).map((task) => task.due!);
    expect(due.filter((day) => day < DEMO_DAY).sort()).toEqual([-3, -2, -1].map((days) => addDays(DEMO_DAY, days)));
    expect(due.filter((day) => day === DEMO_DAY).length).toBeGreaterThanOrEqual(3);
    expect(due.filter((day) => day > addDays(DEMO_DAY, 21)).length).toBeGreaterThanOrEqual(5);
    expect(due.every((day) => day <= addDays(DEMO_DAY, 45))).toBe(true);
    expect(tasks.filter((task) => !task.done && !task.due).length).toBeGreaterThanOrEqual(10);
    // Finished work has a day, and it is not in the future.
    for (const task of tasks.filter((other) => other.done)) expect(task.doneOn !== null && task.doneOn <= DEMO_DAY, `${task.path}: ${task.text}`).toBe(true);
    expect(new Set(tasks.map((task) => task.text)).size).toBe(tasks.length);
  });

  it('can move to another day: no names of days, months or seasons, and no odd dates', () => {
    const names = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(?:january|february|april|june|july|august|september|october|november|december|spring|summer|autumn|winter|christmas|easter)\b|\bMarch\b/i;
    for (const [path, text] of [...texts, ...runTexts.map((run, i) => [`run ${i}`, run] as const)]) {
      expect(names.exec(text)?.[0], path).toBeUndefined();
      // Written as text in JSON, a line break glues to the date behind it and the loader misses it.
      expect(text, path).not.toMatch(/\\n\d{4}-\d{2}-\d{2}/);
      for (const [day] of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) expect(day >= '2024-06-01' && day <= '2027-03-04', `${path}: ${day}`).toBe(true);
    }
    for (const note of daily) expect(note.title <= DEMO_DAY && note.title > addDays(DEMO_DAY, -30), note.title).toBe(true);
    expect(daily.map((note) => note.title)).toContain(DEMO_DAY);
  });

  it('has a routine that is ticked on some days, and events around today', () => {
    const settings = { folders: { inbox: 'Inbox', daily: 'Daily', templates: 'Templates', files: 'Files' } };
    const routines = readRoutines(notes, settings);
    const days = ticksByDay(notes, routines, settings);
    expect(routines).toHaveLength(1);
    expect(routines[0]!.steps.length).toBeGreaterThanOrEqual(6);
    expect(days.get(DEMO_DAY)?.size).toBeGreaterThan(1);
    // Every tick is about a step.
    for (const [day, done] of days) expect(done.size, day).toBe(texts.get(`Daily/${day}.md`)!.split(`## ${TICKS}`)[1]!.match(/- \[x\]/g)!.length);
    const events = readEvents(notes, settings);
    expect(events.length).toBeGreaterThanOrEqual(5);
    expect(events.some((event) => isOn(event, DEMO_DAY))).toBe(true);
    expect(clashesOf(routines[0]!, events, DEMO_DAY)).toHaveLength(1);
  });

  it('has drafts on the approval desk that fit the notes', () => {
    expect(runs.map((run) => `${run.id} ${run.status} ${run.mode}`).sort()).toEqual(['demo-1 waiting edit', 'demo-2 waiting new', 'demo-3 approved new', 'demo-4 failed new']);
    const paths = new Set(notes.map((note) => note.path));
    for (const run of runs) {
      if (run.notePath) expect(paths).toContain(run.notePath);
      if (run.mode === 'edit') expect(run.draft!.before).toBe(texts.get(run.notePath!));
      if (run.savedPath) expect(paths).toContain(run.savedPath);
      if (run.status === 'waiting' && run.mode === 'new') expect(paths).not.toContain(run.draft!.path);
      if (!run.draft) continue;
      for (const link of parseNote({ path: run.draft.path, content: run.draft.content, created: 0, modified: 0, rev: '', areas: DEFAULT_AREAS }).links) {
        expect(graph.resolve(link.target, run.draft.path), `${run.id}: ${link.target}`).not.toBeNull();
      }
    }
  });
});
