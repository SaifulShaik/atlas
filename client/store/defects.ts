import { useMemo } from 'react';
import type { Defect, DefectStatus, Severity } from '../../shared/defects.ts';
import type { Noticed } from '../../shared/noticed.ts';
import { join, safeTitle, titleOf } from '../../shared/paths.ts';
import { changeProps } from '../../shared/records.ts';
import type { AreaId } from '../../shared/types.ts';
import { linkName } from '../../shared/tidy.ts';
import { whatAtlasNoticed } from '../../shared/noticed.ts';
import { areaFacts, realNotes } from '../../shared/company.ts';
import { api } from '../lib/api.ts';
import { today } from '../lib/time.ts';
import { subscriptionsOf } from './records.ts';
import { editProps } from './subscriptions.ts';
import { leaveEnds, trashQuietly, undoAll, useLeftKeys, type Done } from './tidy.ts';
import { applyNotes, graphOf, lastOf, useVault } from './vault.ts';

export const SEVERITY: Record<Severity, string> = { 1: 'Small', 2: 'Medium', 3: 'Serious' };
export const STATUS: Record<DefectStatus, string> = { open: 'Open', fixing: 'Fixing', solved: 'Solved' };

export interface NewDefect {
  title: string;
  area: AreaId | null;
  component?: string | null;
  severity: Severity;
  nextStep?: string | null;
  /** The text of the note. */
  text?: string;
}

/** Without an area it waits in the inbox, like every other thought without a place. */
export async function addDefect({ title, area, component = null, severity, nextStep = null, text = 'What happens, and who notices it.\n' }: NewDefect): Promise<Done> {
  const { settings } = useVault.getState();
  const home = settings.areas.find(({ id }) => id === area);
  const content = changeProps(`\n${text}`, { type: 'defect', severity, status: 'open', component, found: today(), 'next step': nextStep });
  const note = await api.createNote(join(home ? join(home.folder, 'Defects') : settings.folders.inbox, `${safeTitle(title)}.md`), content, true);
  applyNotes([note], []);
  return { message: `Added "${note.title}"${home ? ` to ${home.name}` : ''}.`, path: note.path, undo: () => trashQuietly(note.path), made: true };
}

export async function setSeverity({ path, title }: Defect, severity: Severity): Promise<Done> {
  return { message: `"${title}" is ${SEVERITY[severity].toLowerCase()}.`, path, undo: await editProps(path, { severity }) };
}

export async function setStatus({ path, title }: Defect, status: DefectStatus): Promise<Done> {
  const says = { open: 'is open again', fixing: 'is being fixed', solved: 'is solved' }[status];
  return { message: `"${title}" ${says}.`, path, undo: await editProps(path, { status, solved: status === 'solved' ? today() : null }) };
}

/** Everything the rules find on this day, without what somebody left. */
export function noticedOn(day: string, left: ReadonlySet<string>): Noticed[] {
  const state = useVault.getState();
  return whatAtlasNoticed({ ...factsOf(state, day), subs: subscriptionsOf(state), today: day, kind: state.info.kind, left });
}

/** Null until the list of what was left is here. */
export function useNoticed(day: string): Noticed[] | null {
  const left = useLeftKeys();
  const notes = useVault((state) => state.notes);
  const settings = useVault((state) => state.settings);
  return useMemo(() => left && noticedOn(day, left), [day, left, notes, settings]);
}

/** Keys that belong to what Atlas noticed, among everything that was left. */
export const isNoticedKey = (key: string): boolean => key.startsWith('noticed:');

/** The facts take a moment to work out, so they are kept until the notes change. */
const factsOf = lastOf((state, day) => {
  const notes = realNotes(state.notes.values(), state.settings);
  return { notes, facts: areaFacts(notes, graphOf(state.notes), state.settings.areas, day) };
});

const keysOf = ({ things }: Noticed): string[] => things.map(({ key }) => key);

export async function leaveNoticed(noticed: Noticed): Promise<Done> {
  const keys = keysOf(noticed);
  await leaveEnds({ add: keys });
  return { message: `Atlas leaves "${noticed.title}" alone.`, undo: () => leaveEnds({ remove: keys }) };
}

/** Writes it down as a defect, with links to what it is about. Atlas does not say the same thing again. */
export async function keepNoticed(noticed: Noticed): Promise<Done> {
  const { title, area, why, nextStep, things } = noticed;
  const resolve = graphOf(useVault.getState().notes).resolve;
  const links = [...new Set(things.flatMap(({ path }) => path ?? []))].map((path) => `- [[${linkName(path, '', resolve)}|${titleOf(path)}]]`);
  const done = await addDefect({ title, area, severity: 2, nextStep, text: [why, ...(links.length ? ['', ...links] : []), ''].join('\n') });
  const left = await leaveNoticed(noticed);
  return { ...done, undo: undoAll([left.undo, done.undo]) };
}
