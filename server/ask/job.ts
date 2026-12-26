import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
import type { Ask, AskKind, Draft, Run } from '../../shared/types.ts';
import { toDay } from '../../shared/dates.ts';
import { dirname, join, titleOf } from '../../shared/paths.ts';
import { TOOLS } from '../claude.ts';
import type { Core } from '../context.ts';
import { conflict } from '../http.ts';
import { PROJECT } from '../project.ts';
import { newDraft } from '../runs/draft.ts';
import { FILL_ANSWER, fillNote, openParts } from './fill.ts';
import { giveNotes } from './given.ts';
import { PLAN_ANSWER, planNote } from './plan.ts';
import { askPrompt, askRules } from './prompt.ts';
import { QUESTION_ANSWER, questionNote } from './question.ts';
import { isPlan } from './request.ts';
import { makeSources } from './sources.ts';

/** The small model does this well and costs little. The large one is a choice. */
export const modelFor = ({ strong }: Pick<Ask, 'strong'>): string => (strong ? 'opus' : 'haiku');

/** What a run is called before there is a draft. */
export function askName({ kind }: Pick<Ask, 'kind'>, notePath: string | null): string {
  if (kind === 'week') return 'Plan a week';
  if (kind === 'month') return 'Plan a month';
  return kind === 'fill' ? `Fill in ${titleOf(notePath ?? '')}` : 'Question';
}

const METHODS: Record<AskKind, string> = { week: 'plan', month: 'plan', fill: 'fill', question: 'question' };

/** The instructions that come with Atlas. */
const methodOf = (kind: AskKind): Promise<string> => fs.readFile(nodePath.join(PROJECT, 'templates', 'ask', `${METHODS[kind]}.md`), 'utf8');

export interface Job {
  prompt: string;
  rules: string;
  /** JSON schema of the answer. */
  answer: object;
  tools: string[];
  /** The first step, for people. */
  begins: string;
  /** Checks the answer and makes a draft of it. Null when there is nothing to use in it. */
  finish: (output: Record<string, unknown>) => { draft: Draft; carried?: Ask['carried'] } | null;
}

/** Where a new note of this kind goes. */
function folderFor({ kind, scope }: Ask, notePath: string | null, { settings }: Core): string {
  const { areas, folders } = settings.value;
  const folderOf = (id: string | null): string | undefined => areas.find((area) => area.id === id)?.folder;
  if (isPlan(kind)) return join(folderOf('marketing') ?? folderOf(scope.area) ?? folders.inbox, 'Plans');
  if (notePath) return dirname(notePath).replace(/(?:^|\/)Playbooks$/i, '') || folders.inbox;
  return folderOf(scope.area) ?? folders.inbox;
}

/** Everything one question to Claude needs. `requests` holds the founder's words, oldest first. */
export async function makeJob(run: Run & { ask: Ask }, requests: string[], earlier: string | null, core: Core): Promise<Job> {
  const { notebook, info: { kind } } = core;
  const { ask, notePath } = run;
  const given = giveNotes(core, ask.scope, notePath);
  const folder = folderFor(ask, notePath, core);
  const all = notebook.list();
  const from = notePath && run.mode === 'edit' ? notePath : join(folder, 'New.md');
  const sources = makeSources(given.sources, all, from);
  const taken = (path: string): boolean => notebook.has(path);

  const note = notePath ? await notebook.read(notePath) : null;
  const parts = note ? openParts(note.meta, note.content) : [];
  if (ask.kind === 'fill' && !parts.length) throw conflict('nothing', 'Nothing is open in this note any more.');
  const prompt = askPrompt({
    kind, ask, requests, given, earlier,
    method: await methodOf(ask.kind),
    target: note && { path: note.meta.path, content: note.content, parts },
    today: toDay(new Date()),
  });
  const count = given.sources.length;
  const begins = given.notes ? `Reading ${count === 1 ? '1 note' : `${count} notes`}${given.left ? `. ${given.left} more did not fit` : ''}` : 'Looking through the notes';
  // Nobody should take an answer from half of the notes for one from all of them.
  const told = (draft: Draft): Draft => (given.left ? { ...draft, summary: `${draft.summary} ${given.left === 1 ? '1 note was' : `${given.left} notes were`} left out, because together they are too long.` } : draft);
  const base = { prompt, rules: askRules(kind, !given.notes), tools: given.notes ? [] : TOOLS, begins };

  if (isPlan(ask.kind)) {
    return {
      ...base,
      answer: PLAN_ANSWER,
      finish: (output) => {
        const made = planNote(output, ask, sources);
        return made && { draft: told(newDraft(made.answer, folder, taken)), carried: made.carried };
      },
    };
  }
  if (note) {
    return {
      ...base,
      answer: FILL_ANSWER,
      finish: (output) => {
        const filled = fillNote(note.meta, note.content, output, sources);
        if (!filled) return null;
        if (run.mode === 'edit') return { draft: told({ ...filled, path: note.meta.path, before: note.content, baseRev: note.meta.rev }) };
        return { draft: told(newDraft(filled, folder, taken)) };
      },
    };
  }
  return {
    ...base,
    answer: QUESTION_ANSWER,
    finish: (output) => {
      const answer = questionNote(requests[0]!, output, sources);
      return answer && { draft: told(newDraft(answer, folder, taken)) };
    },
  };
}
