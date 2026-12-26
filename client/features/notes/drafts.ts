import type { NotePath } from '../../../shared/types.ts';
import { load, store } from '../../lib/storage.ts';
import type { Draft } from './saving.ts';

const KEY = 'drafts';

type Drafts = Record<NotePath, Draft>;

let drafts = load<Drafts>(KEY, {});

/** Text of a note that is not on disk yet. It survives a reload and a crash. */
export const draftOf = (path: NotePath): Draft | undefined => drafts[path];

/** False when the browser has no room or does not allow storage. */
export const isKept = (path: NotePath): boolean => path in load<Drafts>(KEY, {});

export function keepDraft(path: NotePath, draft: Draft | null): void {
  if (!draft && !drafts[path]) return;
  // Read again first: another window may have drafts of its own.
  const { [path]: _old, ...others } = load<Drafts>(KEY, {});
  drafts = draft ? { ...others, [path]: draft } : others;
  store(KEY, drafts);
}
