import { invertedEffects } from '@codemirror/commands';
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { splitFrontMatter } from '../../../../shared/parse.ts';

/** Replaces the properties block at the top of the file, "---" lines included. */
export const setFront = StateEffect.define<string>();

/** The properties are edited above the text, so they are not part of the document. They do share its undo history. */
export const frontField = StateField.define<string>({
  create: () => '',
  update: (value, transaction) => transaction.effects.findLast((effect) => effect.is(setFront))?.value ?? value,
});

export const front = (text: string): Extension => [
  frontField.init(() => text),
  invertedEffects.of((transaction) => {
    const before = transaction.startState.field(frontField);
    return transaction.effects.some((effect) => effect.is(setFront)) ? [setFront.of(before)] : [];
  }),
];

/** Cuts a file into its properties block and its text. */
export function splitFile(content: string): { front: string; body: string } {
  const { body } = splitFrontMatter(content);
  return { front: content.slice(0, content.length - body.length), body };
}

export const joinFile = (front: string, body: string): string => (front && body && !front.endsWith('\n') ? `${front}\n${body}` : front + body);

/** How many lines of the file come before the text. */
export const frontLines = (front: string): number => front.split('\n').length - 1;
