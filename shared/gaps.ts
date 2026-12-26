import { maskCode, plainText, splitFrontMatter } from './parse.ts';

/**
 * Open parts of a note: questions nobody answered, and headings or list items with nothing in them.
 * Templates and home notes are full of them. Filling only ever adds text. What somebody wrote stays as it is.
 */
export interface Gap {
  /** Counts from 1, from top to bottom. */
  id: number;
  /** 1-based line in the file. */
  line: number;
  /** The heading above it, or null. */
  heading: string | null;
  /** What is asked, in the words of the note. */
  asks: string;
  /** "in" fills an empty list item or quote, "under" adds below a list item, "after" adds a paragraph. */
  how: 'in' | 'under' | 'after';
  /** What a line of the answer starts with. */
  indent: string;
}

/** A question comes first and has at most a short hint after it: "Who is it for? One sentence." */
const QUESTION = /^[^.!]*\?["'’”)\]]*(?:\s+[^?]{1,60})?$/;

/** Whether a line waits for words: a question, or "We stop if:". */
export function waits(text: string): boolean {
  const plain = plainText(text).trim();
  if (plain.length > 240 || !/\p{L}/u.test(plain)) return false;
  return QUESTION.test(plain) || /\p{L}["'’”)\]]*:$/u.test(plain);
}
