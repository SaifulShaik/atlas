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
