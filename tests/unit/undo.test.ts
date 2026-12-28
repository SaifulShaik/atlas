import { expect, it } from 'vitest';
import { takeBack } from '../../shared/undo.ts';

const before = '## Today\n\n- [ ] \n\n## Notes\n';
const after = '## Today\n\n- [ ] Call Ana\n\n## Notes\n';

it('takes back a change as it was', () => {
  expect(takeBack(after, before, after)).toBe(before);
});

it('leaves everything that was written since then', () => {
  expect(takeBack(`${after}\nA thought.\n`, before, after)).toBe(`${before}\nA thought.\n`);
  expect(takeBack('One\nTwo\nThree\nFour\n', 'One\nThree\n', 'One\nTwo\nThree\n')).toBe('One\nThree\nFour\n');
});

it('gives up when its lines are gone, changed or there twice', () => {
  expect(takeBack('## Today\n\n- [x] Call Ana\n', before, after)).toBeNull();
  expect(takeBack(`${after}- [ ] Call Ana\n`, before, after)).toBeNull();
  expect(takeBack('One\n\n\n', 'One\n', 'One\n\n')).toBeNull();
});
