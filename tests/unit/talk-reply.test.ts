import { describe, expect, it } from 'vitest';
import { Reply } from '../../shared/talk/reply.ts';

function read(pieces: string[]) {
  const [items, said]: [unknown[], string[]] = [[], []];
  const reply = new Reply({ onItem: (item) => items.push(item), onSentence: (sentence) => said.push(sentence) });
  for (const piece of pieces) reply.add(piece);
  const before = said.length;
  reply.end();
  return { items, said, before };
}

const TEXT = '{"do":"task","text":"Call Ana"}\n{"do":"tick","step":"Run"}\nNice, you got the run in. How did it feel?';

describe('an answer that still arrives', () => {
  it('tells things to save from what is said, however it is cut', () => {
    for (const size of [1, 3, 7, 1000]) {
      const pieces = TEXT.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'))!;
      const { items, said } = read(pieces);
      expect(items).toEqual([{ do: 'task', text: 'Call Ana' }, { do: 'tick', step: 'Run' }]);
      expect(said).toEqual(['Nice, you got the run in.', 'How did it feel?']);
    }
  });

  it('says a sentence as soon as it is over', () => {
    expect(read(['That sounds good. And th']).before).toBe(1);
  });

  it('does not stop in the middle of a time or a name', () => {
    expect(read(['You meet Dr. Hall at 3 p.m. on Friday, for 1.5 hours. Then dinner.']).said).toEqual(['You meet Dr. Hall at 3 p.m. on Friday, for 1.5 hours.', 'Then dinner.']);
  });

  it('leaves out marks that nobody can say', () => {
    expect(read(['## Today\n\n- **Run** first, see [[Health/Run|the run]].\n- Then [rest](https://example.com/x).']).said).toEqual(['Today', 'Run first, see the run.', 'Then rest.']);
  });

  it('gives a broken thing as nothing, and never says it', () => {
    expect(read(['{"do":"task","text":\nOkay.'])).toMatchObject({ items: [null], said: ['Okay.'] });
    expect(read(['```json\n{"do":"task"}\n```\nOkay.'])).toMatchObject({ items: [{ do: 'task' }], said: ['Okay.'] });
  });
});
