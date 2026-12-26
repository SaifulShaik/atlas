import { dirname, join, safeTitle, titleOf } from '../../shared/paths.ts';
import { changeProps, type Change } from '../../shared/records.ts';
import type { ListRow } from '../../shared/subscription-list.ts';
import { paidChange, priceChange, subscriptionFolder, type Subscription } from '../../shared/subscriptions.ts';
import type { NotePath } from '../../shared/types.ts';
import { api, ApiFailure } from '../lib/api.ts';
import { dueLabel, today } from '../lib/time.ts';
import { plural } from '../lib/words.ts';
import { subscriptionsOf } from './records.ts';
import { editNote, fileNote, trashQuietly, undoAll, type Done, type Undo } from './tidy.ts';
import { applyNotes, useVault } from './vault.ts';

/** Changes properties and nothing else in the note. */
export const editProps = (path: NotePath, change: Change): Promise<Undo> =>
  editNote(path, (content) => {
    try {
      return changeProps(content, change);
    } catch (error) {
      throw new ApiFailure(0, 'props', (error as Error).message);
    }
  });

/** Where new ones go in this workspace. */
export const folderForNew = (): string => {
  const state = useVault.getState();
  return subscriptionFolder(subscriptionsOf(state), state.settings);
};

/** Words for the note itself, when there are none yet. */
const FIRST_WORDS = '\nWhat it is for, and what would happen without it.\n';

const textOfNew = (props: Change): string => changeProps(FIRST_WORDS, { type: 'subscription', ...props });

export async function addSubscription(name: string, props: Change): Promise<Done> {
  const note = await api.createNote(join(folderForNew(), `${safeTitle(name)}.md`), textOfNew(props), true);
  applyNotes([note], []);
  return { message: `Added "${note.title}".`, path: note.path, undo: () => trashQuietly(note.path), made: true };
}

/** Saves what the form says. A new name renames the note, and links to it follow. */
export async function editSubscription(sub: Subscription, name: string, props: Change): Promise<Done> {
  const undoProps = await editProps(sub.path, priceChange(sub, props, today()));
  if (safeTitle(name) === sub.title) return { message: `Saved "${sub.title}".`, path: sub.path, undo: undoProps };
  const moved = await fileNote(sub.path, dirname(sub.path), name);
  return { message: `Saved "${titleOf(moved.path!)}".`, path: moved.path, undo: undoAll([undoProps, moved.undo]) };
}

export async function markPaid(sub: Subscription): Promise<Done> {
  const now = today();
  const change = paidChange(sub, now);
  if (!change) throw new ApiFailure(0, 'props', `"${sub.title}" does not say when and how often it is paid. Fill that in first.`);
  return { message: `"${sub.title}" is paid. Next one: ${dueLabel(change.next as string, now)}.`, path: sub.path, undo: await editProps(sub.path, change) };
}

export async function cancelSubscription(sub: Subscription): Promise<Done> {
  return { message: `"${sub.title}" is marked as cancelled. Atlas does not tell the seller.`, path: sub.path, undo: await editProps(sub.path, { status: 'cancelled', cancelled: today() }) };
}

export async function useAgain(sub: Subscription): Promise<Done> {
  return { message: `"${sub.title}" is active again.`, path: sub.path, undo: await editProps(sub.path, { status: 'active', cancelled: null }) };
}

export async function setUnused(sub: Subscription, unused: boolean): Promise<Done> {
  return { message: unused ? `Nobody uses "${sub.title}".` : `"${sub.title}" is used.`, path: sub.path, undo: await editProps(sub.path, { unused: unused || null }) };
}

export async function addSubscriptions(rows: ListRow[]): Promise<Done> {
  const folder = folderForNew();
  const notes = await api.importNotes(rows.map(({ name, props }) => ({ path: join(folder, `${name}.md`), content: textOfNew(props) })));
  applyNotes(notes, []);
  const paths = notes.map(({ path }) => path);
  return {
    message: `Added ${plural(notes.length, 'subscription')}.`,
    undo: async () => {
      await api.trashAll(paths);
      applyNotes([], paths);
    },
    made: true,
  };
}
