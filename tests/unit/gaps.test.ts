import { describe, expect, it } from 'vitest';
import { fillGaps, findGaps, waits } from '../../shared/gaps.ts';

const asks = (source: string, playbook = false): string[] => findGaps(source, { playbook }).map((gap) => gap.asks);

const HOME = `---
owner: Ana
---
What we say.

## Questions to answer

- What is it, for whom? One sentence.
- Where did they hear about us?
  - Mostly from the town clerk.
- We carry on if:

## Next to try

- 

## In their words

> 

## Set up

- [ ] Ask five customers: who told you?

## Done

We asked all of them.
`;

describe('open parts of a note', () => {
  it('are questions without an answer and places with nothing in them', () => {
    expect(asks(HOME)).toEqual(['What is it, for whom? One sentence.', 'We carry on if:', 'Next to try', 'In their words']);
  });
});

it('knows a question with a hint from one with an answer', () => {
  for (const text of ['Who is it for?', 'What do we decide? One sentence with a question mark.', 'Is it "right"?', 'We stop if:']) expect(waits(text), text).toBe(true);
  for (const text of ['We are for small towns.', 'Who decides? [[Who decides what]]', 'I asked them. Why? They would not say anything about it to me at all.', '12:', '2031-03-04:', 'Would they pay? Four said yes and two wanted to ask their board first.']) expect(waits(text), text).toBe(false);
});

describe('in a playbook', () => {
  const PLAYBOOK = '---\nskill: launch-strategy\n---\nBefore something goes out. Ready?\n\n## Read first\n\n- [[Positioning]]\n\n## Do this\n\n1. Say who will be glad.\n2. Choose two numbers.\n   - For example visits.\n\n## Before you say yes\n\nDid you ask them?\n';
  it('only the steps wait for something', () => {
    expect(asks(PLAYBOOK, true)).toEqual(['Say who will be glad.']);
    expect(asks(PLAYBOOK)).toEqual(['Did you ask them?']);
  });
});

it('ignores code, comments and lines that only look empty', () => {
  expect(asks('## Example\n\n```\n- Who?\n```\n\n<!-- Why? -->\n\n## End\n\n---\n')).toEqual([]);
});
