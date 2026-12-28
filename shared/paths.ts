/** Path helpers that work the same in Node and in the browser. */

export const dirname = (path: string): string => {
  const cut = path.lastIndexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
};

export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export const stripMd = (path: string): string => path.replace(/\.md$/i, '');

export const isNote = (path: string): boolean => /\.md$/i.test(path);

export const titleOf = (path: string): string => stripMd(basename(path));

export const join = (...parts: string[]): string => parts.filter(Boolean).join('/');

export const topFolder = (path: string): string => {
  const cut = path.indexOf('/');
  return cut < 0 ? '' : path.slice(0, cut);
};

export const inFolder = (path: string, folder: string): boolean =>
  folder === '' || path === folder || path.startsWith(`${folder}/`);

/** Characters that break file names on some systems, or break [[links]] everywhere. */
const UNSAFE = /[<>:"|?*\\/#^[\]\u0000-\u001f\u007f]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Turns any text into a note title that is safe as a file name and inside [[links]]. */
export function safeTitle(text: string, fallback = 'Untitled'): string {
  let title = text
    .normalize('NFC')
    .replace(UNSAFE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .replace(/[. ]+$/, '')
    .trim();
  if (RESERVED.test(title)) title = `${title} note`;
  return title || fallback;
}

/** Why a title cannot be used, or null when it is fine. */
export function titleProblem(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return 'Give the note a name.';
  if (trimmed.length > 120) return 'Use 120 characters or fewer.';
  if (trimmed.startsWith('.')) return 'A name cannot start with a dot.';
  const bad = trimmed.match(UNSAFE);
  if (bad) return `A name cannot contain ${[...new Set(bad)].map((c) => (c < ' ' ? 'control characters' : c)).join(' ')}`;
  if (/[. ]$/.test(trimmed)) return 'A name cannot end with a dot.';
  if (RESERVED.test(trimmed)) return 'Windows reserves this name. Pick another one.';
  return null;
}

/** Finds a free path by adding 2, 3, 4… to the title. */
export function freePath(folder: string, title: string, taken: (path: string) => boolean): string {
  const base = safeTitle(title);
  for (let n = 1; ; n++) {
    const path = join(folder, `${n === 1 ? base : `${base} ${n}`}.md`);
    if (!taken(path)) return path;
  }
}

/** AI tools read files with these names as orders, in any folder. Nothing that Claude writes may become one. */
export const isReserved = (path: string): boolean => /^(?:claude|claude\.local|agents|gemini)$/i.test(titleOf(path));
