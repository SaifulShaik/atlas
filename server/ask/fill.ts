import type { NoteMeta } from '../../shared/types.ts';
import { fillGaps, findGaps, type Gap } from '../../shared/gaps.ts';
import { splitFrontMatter } from '../../shared/parse.ts';
import type { Answer } from '../runs/stream.ts';
import { manyLines, objects } from './read.ts';
import type { Sources } from './sources.ts';

/** The shape of answers to the open parts of one note. */
export const FILL_ANSWER = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          part: { type: 'integer', description: 'Number of the open part.' },
          answer: { type: 'string', description: 'One to five short sentences or lines in plain Markdown. No headings. Empty when the notes do not say.' },
          from: { type: 'array', items: { type: 'string' }, description: 'Paths of the notes the answer comes from, exactly as given.' },
        },
        required: ['part', 'answer', 'from'],
        additionalProperties: false,
      },
    },
  },
  required: ['answers'],
  additionalProperties: false,
};

/** A note that says how to do something. It stays as it is, and a new note works through it. */
export const isPlaybook = (note: Pick<NoteMeta, 'path' | 'props'>): boolean => (typeof note.props.skill === 'string' && !!note.props.skill.trim()) || /(?:^|\/)Playbooks\//i.test(note.path);

export const openParts = (note: Pick<NoteMeta, 'path' | 'props'>, content: string): Gap[] => findGaps(content, { playbook: isPlaybook(note) });

/** Without the marks that would tear a list or a note apart. */
const calm = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.replace(/^(\s*)#{1,6}\s+/, '$1').replace(/^\s*(?:---|\.\.\.|```.*|~~~.*)\s*$/, '').trimEnd())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

/** Puts the answers that name a source into the note. The others stay open. */
export function fillNote(note: Pick<NoteMeta, 'path' | 'props' | 'title'>, content: string, output: Record<string, unknown>, sources: Sources): Answer | null {
  const playbook = isPlaybook(note);
  const parts = findGaps(content, { playbook });
  const answers = new Map<number, string>();
  for (const { part, answer, from } of objects(output.answers, parts.length * 2)) {
    const text = calm(sources.onlyReal(manyLines(answer, 3000)));
    const links = sources.links(from);
    // An answer from nowhere is a guess. The question is better left open.
    if (text && links && typeof part === 'number' && parts.some(({ id }) => id === part)) answers.set(part, `${text} (from ${links})`);
  }
  if (!answers.size) return null;
  const open = parts.filter(({ id }) => !answers.has(id));
  const filled = fillGaps(content, answers, { playbook });
  const summary = `${answers.size} of ${parts.length} answered from your notes.${open.length ? ` Still open: ${open.slice(0, 3).map(({ asks }) => `"${asks}"`).join(', ')}${open.length > 3 ? ` and ${open.length - 3} more` : ''}.` : ''}`;
  return { title: playbook ? `${note.title}, worked through` : note.title, summary, content: playbook ? workedThrough(note, filled) : filled };
}

/** The copy of a playbook is a normal note: it names the playbook and no longer asks for a skill. */
function workedThrough({ title }: Pick<NoteMeta, 'title'>, content: string): string {
  const { body } = splitFrontMatter(content.replaceAll('\r\n', '\n'));
  return `Works through [[${title}]].\n\n${body.trim()}\n`;
}
