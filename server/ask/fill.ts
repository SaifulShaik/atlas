import type { NoteMeta } from '../../shared/types.ts';
import { findGaps, type Gap } from '../../shared/gaps.ts';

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
