import type { AskKind, AskRequest, AskScope, NotePath, Run } from '../../../shared/types.ts';
import { nextMonday } from '../../../shared/plans.ts';
import { api, messageOf } from '../../lib/api.ts';
import { load, store } from '../../lib/storage.ts';
import { today } from '../../lib/time.ts';
import { unsaved } from '../../store/actions.ts';
import { putRun } from '../../store/runs.ts';

export interface AskForm {
  kind: AskKind;
  words: string;
  /** Choosing single notes keeps the area for later. */
  reads: 'all' | 'area' | 'notes';
  area: string | null;
  notes: NotePath[];
  strong: boolean;
  start: string;
  hours: string;
  carry: boolean;
  /** Notes to fill in. */
  fill: NotePath[];
}

let kept: AskForm | null = null;

/** What was typed stays while the page is open, so a look at a note loses nothing. The hours stay for good. */
export function firstForm(): AskForm {
  const form = kept ?? { kind: 'question', words: '', reads: 'all', area: null, notes: [], strong: false, start: '', hours: load('marketing-hours', '4'), carry: true, fill: [] };
  return form.start >= today() ? form : { ...form, start: nextMonday(today()) };
}

export function keepForm(form: AskForm): void {
  kept = form;
}

const scopeOf = ({ reads, area, notes }: AskForm): AskScope => ({ area: reads === 'area' ? area : null, notes: reads === 'notes' ? notes : [] });

export interface Started {
  runs: Run[];
  problem: string | null;
}

/** Puts everything that was asked in line. Several notes to fill in are one run each. */
export async function startAsking(form: AskForm): Promise<Started> {
  const { kind, words, strong, start, hours, carry, fill } = form;
  const plan = kind === 'week' || kind === 'month';
  const ask: AskRequest = { kind, scope: scopeOf(form), strong, ...(plan ? { start, hours: Number(hours), carry } : {}) };
  const runs: Run[] = [];
  try {
    // Atlas reads the files, so what is still being typed has to be in them.
    await Promise.all(Array.from(unsaved.values(), (save) => save()));
    for (const notePath of kind === 'fill' ? fill : [null]) {
      const run = await api.startRun({ skillId: '', notePath, instruction: words.trim(), mode: 'new', ask });
      putRun(run);
      runs.push(run);
    }
  } catch (error) {
    return { runs, problem: messageOf(error) };
  }
  if (plan) store('marketing-hours', hours);
  return { runs, problem: null };
}
