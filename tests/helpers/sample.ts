import { addDays, toDay } from '../../shared/dates.ts';

/** Small, fast, repeatable random numbers. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOPICS: Record<string, string[]> = {
  Strategy: ['Goals for this quarter', 'Who we are for', 'Pricing', 'Decision log', 'Why now', 'Fundraising plan', 'Risks', 'What we say no to', 'Competitors', 'Three year picture', 'Unit economics', 'Seed deck'],
  Product: ['Roadmap', 'Onboarding flow', 'Feedback themes', 'Weekly report', 'Mobile app', 'Search', 'Permissions', 'Import from sheets', 'Empty states', 'Notifications', 'Beta program', 'Feature requests'],
  Engineering: ['Architecture', 'Release checklist', 'Bug backlog', 'Database choice', 'Login', 'Backups', 'Error tracking', 'Test plan', 'Queue workers', 'Speed budget', 'Security review', 'API design'],
  Marketing: ['Positioning', 'Launch plan', 'Newsletter', 'Landing page', 'Content calendar', 'Case study Harbor', 'Community', 'Podcast list', 'Brand voice', 'Search terms', 'Webinar', 'Press kit'],
  Sales: ['Pipeline', 'Acme Foods', 'Harbor Hotels', 'Bright Dental', 'Demo script', 'Objections', 'Proposal template', 'Follow ups', 'Win loss notes', 'Referral ideas', 'Support inbox', 'Renewals'],
  Operations: ['Runway', 'Budget', 'Contracts', 'Tools we pay for', 'Weekly rhythm', 'Bank and cards', 'Insurance', 'Tax calendar', 'Privacy policy', 'Vendors', 'Office hours', 'Checklists'],
  People: ['Team', 'Hiring plan', 'First engineer', 'Ana Ruiz', 'Tom Becker', 'Advisors', 'Investors', 'Interview questions', 'Onboarding week', 'One to ones', 'Values', 'Freelancers'],
  Knowledge: ['Talking to users', 'Jobs to be done', 'Pricing models', 'Market size', 'Growth loops', 'Reading list', 'Good emails', 'Meeting notes method', 'Glossary', 'Research summary', 'Legal basics', 'Metrics we watch'],
};

const LINES = [
  'Two customers asked for the same thing this week, so it moves up.',
  'Keep this short and change it when we learn something new.',
  'The first version was too broad. This one names a single person with a single problem.',
  'Numbers come from the last four weeks. Check them again before the board call.',
  'We tried the opposite in spring and it cost us a month.',
  'Next step is small on purpose: ship it to five people and listen.',
];

/** A made-up company for tests: `size` notes with links, tags and tasks. The same every time. */
export function sampleVault(size = 110, today = toDay(new Date())): Record<string, string> {
  const next = random(size);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  const files: Record<string, string> = {};
  const titles: { area: string; title: string }[] = [];
  const areas = Object.keys(TOPICS);
  for (let i = 0; titles.length < Math.max(8, size - 16); i++) {
    const area = areas[i % areas.length]!;
    const at = Math.floor(i / areas.length);
    const topic = TOPICS[area]![at % 12]!;
    titles.push({ area, title: at < 12 ? topic : `${topic} ${Math.floor(at / 12) + 1}` });
  }
  const link = (from: number): string => {
    // Early notes collect most links, the way real hubs do.
    const near = next() < 0.45 ? (from + areas.length * (1 + Math.floor(next() * 4))) % titles.length : Math.floor(next() ** 2.6 * titles.length);
    return `[[${titles[near]!.title}]]`;
  };
  titles.forEach(({ area, title }, i) => {
    const tags = next() < 0.4 ? `---\ntags: [${pick(['q1', 'idea', 'customer', 'draft', 'important'])}]\n---\n` : '';
    const tasks = next() < 0.35 ? `\n## Next\n\n- [ ] ${pick(['Call', 'Write to', 'Review', 'Send'])} ${pick(['Ana', 'the team', 'Tom', 'the lawyer'])} about ${title.toLowerCase()} due:${addDays(today, Math.floor(next() * 16) - 4)}\n- [x] Collect notes done:${addDays(today, -2)}\n` : '';
    files[`${area}/${title}.md`] = `${tags}${pick(LINES)} See ${link(i)} and ${link(i)}.\n\n## Notes\n\n- ${pick(LINES)}\n- Linked to ${link(i)}\n${tasks}`;
  });
  ['call with sam re pricing', 'idea: referral credit', 'Screenshot from competitor', 'lawyer said check clause 4', 'todo list friday', 'podcast intro draft', 'random thoughts on onboarding'].forEach((title, i) => {
    files[`Inbox/${title.replace(':', '')}.md`] = `${title}\n\n${pick(LINES)}${i % 2 ? '' : ` ${link(i)}`}\n`;
  });
  for (let i = 0; i < 8; i++) files[`Daily/${addDays(today, -i)}.md`] = `## Today\n\n- [${i ? 'x' : ' '}] Look at ${link(i)}\n\n## Notes\n\n${pick(LINES)}\n`;
  files['Templates/Daily note.md'] = '## Today\n\n- [ ] \n\n## Notes\n\n';
  return files;
}
