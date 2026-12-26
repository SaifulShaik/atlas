import * as fs from 'node:fs/promises';
import nodePath from 'node:path';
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
  expect(waits('"Something with bells?" No, and I still see why.')).toBe(false);
  expect(waits('"Who is it for?"')).toBe(true);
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

describe('filling them', () => {
  const all = (source: string, text: string, playbook = false): string => fillGaps(source, new Map(findGaps(source, { playbook }).map(({ id }) => [id, text])), { playbook });

  it('puts each answer where it belongs', () => {
    expect(fillGaps(HOME, new Map([[1, 'A clock that sends mail.'], [3, 'The letter\nand the paper'], [4, 'It was wrong for years.']]))).toBe(
      HOME.replace('One sentence.\n', 'One sentence.\n  - A clock that sends mail.\n').replace('- \n\n## In', '- The letter\n  and the paper\n\n## In').replace('> \n', '> It was wrong for years.\n'),
    );
    expect(all('What is new?\n\n## Notes\n## Done\n\nYes.\n', 'This')).toBe('What is new?\n\nThis\n\n## Notes\n\nThis\n\n## Done\n\nYes.\n');
  });

  it('keeps every line with words in it, in all notes that come with Atlas', async () => {
    const root = nodePath.join(import.meta.dirname, '../../templates');
    let filled = 0;
    for (const file of await fs.readdir(root, { recursive: true })) {
      if (!file.endsWith('.md')) continue;
      const source = await fs.readFile(nodePath.join(root, file), 'utf8');
      const playbook = file.includes('Playbooks');
      const after = all(source, 'NEW\nNEW', playbook).split('\n');
      for (const line of source.split('\n')) {
        if (!/\p{L}/u.test(line)) continue;
        const at = after.indexOf(line);
        expect(at, `${file}: ${line}`).toBeGreaterThanOrEqual(0);
        after.splice(0, at + 1);
      }
      if (source !== all(source, 'NEW', playbook)) filled++;
    }
    expect(filled).toBeGreaterThan(40);
  });

  it('leaves out what has no answer, and keeps the line ends of Windows', () => {
    expect(fillGaps(HOME, new Map([[1, '  '], [99, 'x']]))).toBe(HOME);
    expect(all('- Who?\r\n- What?\r\n', 'Ana')).toBe('- Who?\r\n  - Ana\r\n- What?\r\n  - Ana\r\n');
  });
});
