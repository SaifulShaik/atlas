import type { Defect, DefectStatus, Severity } from '../../shared/defects.ts';
import { join, safeTitle } from '../../shared/paths.ts';
import { changeProps } from '../../shared/records.ts';
import type { AreaId } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { today } from '../lib/time.ts';
import { editProps } from './subscriptions.ts';
import { trashQuietly, type Done } from './tidy.ts';
import { applyNotes, useVault } from './vault.ts';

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
  return { message: `Added "${note.title}"${home ? ` to ${home.name}` : ''}.`, path: note.path, undo: () => trashQuietly(note.path) };
}

export async function setSeverity({ path, title }: Defect, severity: Severity): Promise<Done> {
  return { message: `"${title}" is ${SEVERITY[severity].toLowerCase()}.`, path, undo: await editProps(path, { severity }) };
}

export async function setStatus({ path, title }: Defect, status: DefectStatus): Promise<Done> {
  const says = { open: 'is open again', fixing: 'is being fixed', solved: 'is solved' }[status];
  return { message: `"${title}" ${says}.`, path, undo: await editProps(path, { status, solved: status === 'solved' ? today() : null }) };
}
