import type { Answer } from '../runs/stream.ts';
import { manyLines, oneLine, texts } from './read.ts';
import type { Sources } from './sources.ts';

/** The shape of an answer to a free question. */
export const QUESTION_ANSWER = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'What the answer is about, in two to eight words.' },
    answer: { type: 'string', description: 'The answer in plain Markdown, the most important sentence first.' },
    from: { type: 'array', items: { type: 'string' }, description: 'Paths of the notes used, exactly as given.' },
    missing: { type: 'array', items: { type: 'string' }, description: 'What the notes do not say and would be needed for a better answer.' },
  },
  required: ['title', 'answer', 'from', 'missing'],
  additionalProperties: false,
};

/** Makes a note of an answer, with the question on top and the notes it came from below. */
export function questionNote(question: string, output: Record<string, unknown>, sources: Sources): Answer | null {
  const text = sources.onlyReal(manyLines(output.answer)).trim();
  if (!text) return null;
  const used = (Array.isArray(output.from) ? output.from : []).map(sources.links).filter(Boolean);
  const missing = texts(output.missing, 8).map(sources.onlyReal);
  const parts = [
    `> ${oneLine(question, 600)}`,
    text,
    ...(missing.length ? [`## What your notes do not say\n\n${missing.map((one) => `- ${one}`).join('\n')}`] : []),
    `## From\n\n${used.length ? [...new Set(used)].slice(0, 20).map((link) => `- ${link}`).join('\n') : 'No note of yours was used for this. Check it well.'}`,
  ];
  return {
    title: oneLine(output.title, 100) || oneLine(question, 60),
    summary: used.length ? `From ${used.length === 1 ? '1 note' : `${new Set(used).size} notes`}.` : 'This does not come from your notes. Check it well.',
    content: parts.join('\n\n'),
  };
}
