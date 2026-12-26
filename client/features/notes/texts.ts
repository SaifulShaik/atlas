import { useEffect } from 'react';
import { create } from 'zustand';
import type { NotePath } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { useNotes, useVault } from '../../store/vault.ts';

interface Entry {
  rev: string;
  text: string;
}

/** Text of notes that other notes show parts of. Read once per version. */
const useCache = create<{ texts: Map<NotePath, Entry> }>()(() => ({ texts: new Map() }));

const loading = new Map<string, Promise<string | null>>();
/** Reading many notes at once must not hold up saving. */
const LANES = 4;
const queue: (() => void)[] = [];
let busy = 0;

async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (busy >= LANES) await new Promise<void>((go) => queue.push(go));
  busy++;
  try {
    return await job();
  } finally {
    busy--;
    queue.shift()?.();
  }
}

/** The text of a note, from memory when it did not change. Null when it cannot be read. */
export function readText(path: NotePath): Promise<string | null> {
  const rev = useVault.getState().notes.get(path)?.rev;
  const known = useCache.getState().texts.get(path);
  if (known && known.rev === rev) return Promise.resolve(known.text);
  const key = `${path}\n${rev}`;
  let job = loading.get(key);
  if (!job) {
    job = inTurn(() => api.readNote(path))
      .then(({ content, meta }) => {
        useCache.setState(({ texts }) => ({ texts: new Map(texts).set(path, { rev: meta.rev, text: content }) }));
        return content;
      })
      .catch(() => null)
      .finally(() => loading.delete(key));
    loading.set(key, job);
  }
  return job;
}

/** Texts of some notes. Each is null until it was read; an older version stays until the new one is there. */
export function useTexts(paths: readonly NotePath[]): (path: NotePath) => string | null {
  const texts = useCache((state) => state.texts);
  const notes = useNotes();
  const key = paths.join('\n');
  useEffect(() => {
    for (const path of key ? key.split('\n') : []) void readText(path);
  }, [key, notes]);
  return (path) => texts.get(path)?.text ?? null;
}
