import { describe, expect, it } from 'vitest';
import { appendBlock, dateTasks, insertTasks, readDay, readTask, readThought, splitThoughts, taskLine } from '../../shared/tidy.ts';

const friday = '2026-12-25';

describe('reading a thought', () => {
  it('takes the name from the first line', () => {
    expect(readThought('Call with Sam\n\nHe wants a lower price.')).toEqual({ title: 'Call with Sam', content: 'He wants a lower price.\n' });
    expect(readThought('# Call with Sam\r\nHe wants less.')).toEqual({ title: 'Call with Sam', content: 'He wants less.\n' });
  });

  it('keeps every word when the name cannot hold them', () => {
    expect(readThought('Raise prices: 10%?')).toEqual({ title: 'Raise prices 10%', content: 'Raise prices: 10%?\n' });
    expect(readThought('Ask [[Acme Foods|Acme]] about it\nsoon').content).toBe('Ask [[Acme Foods|Acme]] about it\nsoon\n');
    const long = 'We could ask every hotel whether they would like to pay once a year instead of every month and give them something back.';
    expect(readThought(long)).toEqual({ title: 'We could ask every hotel whether they would like to pay once a year instead of', content: `${long}\n` });
  });

  it('survives half a link and names a picture after its file', () => {
    expect(readThought('see [[Acm').title).toBe('see Acm');
    expect(readThought('![[Files/Whiteboard 3.png]]').title).toBe('Whiteboard 3');
  });
});

describe('taking a brain dump apart', () => {
  it('splits a list and keeps what belongs to an item', () => {
    expect(splitThoughts('- call ana\n  she prefers mornings\n- pricing page\n- [ ] book flights')).toEqual(['call ana\nshe prefers mornings', 'pricing page', '[ ] book flights']);
  });

  it('splits paragraphs and short lines', () => {
    expect(splitThoughts('call ana\n\npricing needs a faq\n\nreferral idea, a month free')).toHaveLength(3);
    expect(splitThoughts('call ana\npricing faq\nreferral idea')).toHaveLength(3);
  });

  it('leaves a normal note in one piece', () => {
    for (const note of [
      'Call with Sam\n\nHe wants a lower price.\n\nHe decides in May.',
      'Call with Sam\n- lower price\n- decides in May',
      '# Plan\n\none\n\ntwo\n\nthree',
      'Ideas for the launch:\nposter\nradio',
      'We met on Monday and talked about the price for a long time,\nand then about the contract, which he had not read before the\ncall, so we agreed to speak again at the end of the week.',
      'Just one line',
    ]) {
      expect(splitThoughts(note), note).toHaveLength(1);
    }
  });
});

describe('reading a day', () => {
  it.each([
    ['friday', '2027-01-01'],
    ['next monday', '2026-12-28'],
    ['next friday', '2027-01-01'],
    ['in two weeks', '2027-01-08'],
    ['5 jan', '2027-01-05'],
    ['3rd of', null],
    ['December 31', '2026-12-31'],
    ['31 feb', null],
    ['tonight', friday],
  ])('%s', (words, day) => expect(readDay(words, friday)).toBe(day));

  it('takes "next" as the week after this one', () => {
    expect(readDay('friday', '2026-12-23')).toBe('2026-12-25');
    expect(readDay('next friday', '2026-12-23')).toBe('2027-01-01');
  });
});

describe('reading a task', () => {
  it.each([
    ['call Ana friday', 'call Ana', '2027-01-01'],
    ['send invoice to Ana tomorrow', 'send invoice to Ana', '2026-12-26'],
    ['send the invoice tomorrow to Ana', 'send the invoice to Ana', '2026-12-26'],
    ['finish the deck by monday for Tom', 'finish the deck for Tom', '2026-12-28'],
    ['call Ana friday 3pm', 'call Ana 3pm', '2027-01-01'],
    ['Friday: clean the van', 'clean the van', '2027-01-01'],
    ['- [ ] pay rent due:2026-12-31', 'pay rent', '2026-12-31'],
    ['book flights, 5 January.', 'book flights', '2027-01-05'],
  ])('%s', (input, text, due) => expect(readTask(input, friday)).toMatchObject({ text, due }));

  it.each(['write the friday report', 'standup every friday', 'plan for black friday', "check today's numbers", 'tomorrow', 'buy 5 chairs', 'compare the may numbers'])('finds no day in "%s"', (text) => {
    expect(readTask(text, friday)).toEqual({ text, due: null, high: false });
  });

  it('writes a task line', () => {
    expect(taskLine({ text: 'Ship', due: friday, high: true })).toBe('- [ ] Ship priority:high due:2026-12-25');
    expect(dateTasks('Sam\n- [ ] send deck tomorrow\n- [x] old friday', friday)).toBe('Sam\n- [ ] send deck due:2026-12-26\n- [x] old friday');
  });
});

describe('putting tasks into a note', () => {
  it('uses the empty box of a new daily note first', () => {
    expect(insertTasks('## Today\n\n- [ ] \n\n## Notes\n', '- [ ] A')).toBe('## Today\n\n- [ ] A\n\n## Notes\n');
  });

  it('goes below the last task and its details', () => {
    expect(insertTasks('---\na: 1\n---\n- [x] A\n  detail\n- [ ] B\n\nText', '- [ ] C')).toBe('---\na: 1\n---\n- [x] A\n  detail\n- [ ] B\n- [ ] C\n\nText');
  });

  it('goes to the end of a note without tasks', () => {
    expect(insertTasks('Text\n', '- [ ] A')).toBe('Text\n\n- [ ] A\n');
    expect(appendBlock('', 'A')).toBe('A\n');
  });
});
