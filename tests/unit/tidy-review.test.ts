import { describe, expect, it } from 'vitest';
import { hasReview, plannedWeek, reviewNote, reviewTitle } from '../../client/features/today/review.ts';

describe('the weekly review', () => {
  it('plans the coming week from Friday on', () => {
    expect(['2026-12-24', '2026-12-25', '2026-12-27', '2026-12-28'].map(plannedWeek)).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2026-12-28']);
  });

  it('is offered once a week', () => {
    const paths = [`Daily/${reviewTitle('2026-12-25')}.md`, 'Daily/2026-12-20.md'];
    expect(hasReview(paths, 'Daily', '2026-12-27')).toBe(true);
    expect(hasReview(paths, 'Daily', '2027-01-01')).toBe(false);
    expect(hasReview(['Daily/2026-12-25.md'], 'Daily', '2026-12-25')).toBe(false);
  });

  it('writes a note with tasks for next week', () => {
    expect(reviewNote({ done: ['Send the quote'], wishes: ['Finish the search'], thoughts: ' Good week. ' }, '2026-12-25')).toBe(
      '## Three things that matter next\n\n- [ ] Finish the search priority:high due:2026-12-28\n\n## Thoughts\n\nGood week.\n\n## Done this week\n\n- Send the quote\n',
    );
    expect(reviewNote({ done: [], wishes: ['Rest'], thoughts: '' }, '2026-12-23')).toContain('due:2026-12-23');
  });
});
