import { expect, it } from 'vitest';
import { addUnder } from '../../shared/talk/day.ts';

it('adds a part to a note, and then more lines to it', () => {
  const once = addUnder('## Today\n\n- [ ] \n', 'Said', '- 8 am: One.');
  expect(once).toBe('## Today\n\n- [ ]\n\n## Said\n\n- 8 am: One.\n');
  expect(addUnder(once, 'Said', '- 9 am: Two.')).toBe('## Today\n\n- [ ]\n\n## Said\n\n- 8 am: One.\n- 9 am: Two.\n');
});

it('finds the part between others, however it is written', () => {
  expect(addUnder('# said\n\n## Notes\n\nText\n', 'Said', '- One')).toBe('# said\n\n- One\n\n## Notes\n\nText\n');
  expect(addUnder('## Said\n\nWords\n\n## Notes\n', 'Said', '- One')).toBe('## Said\n\nWords\n\n- One\n\n## Notes\n');
  expect(addUnder('```\n## Said\n```\n', 'Said', '- One')).toBe('```\n## Said\n```\n\n## Said\n\n- One\n');
});

it('keeps the line ends of Windows', () => {
  expect(addUnder('## Said\r\n\r\n- One\r\n', 'Said', '- Two')).toBe('## Said\r\n\r\n- One\r\n- Two\r\n');
});
