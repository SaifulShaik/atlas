import type { AppLink } from '../../server/phone/link.ts';

export interface FakeReminder {
  key: string;
  title: string;
  note: string;
  at: string;
  done: boolean;
}

/** Stands in for the Mac app and its Reminders, so that no test touches the real ones. */
export function fakeMac({ access = 'yes' }: { access?: 'yes' | 'no' | 'unasked' } = {}) {
  const mac = {
    access,
    /** What the person says when macOS asks. */
    says: 'yes' as 'yes' | 'no',
    lists: { business: [], personal: [] } as Record<string, FakeReminder[]>,
    /** Every question, in order. */
    asked: [] as { ask: string; [detail: string]: unknown }[],
    tell: (_news: string): void => {},
  };
  const link: AppLink = {
    ask: async (what, detail = {}) => {
      const question = { ...detail, ask: what } as { ask: string; list: string; workspace: string; put: FakeReminder[]; remove: string[] };
      mac.asked.push({ ...question });
      if (what === 'reminders.access') {
        if ('prompt' in detail && detail.prompt === true && mac.access === 'unasked') mac.access = mac.says;
        return { access: mac.access } as never;
      }
      if (!what.startsWith('reminders.')) return {} as never;
      if (mac.access !== 'yes') throw new Error('Not allowed.');
      const list = mac.lists[question.list]!;
      if (what === 'reminders.read') return { items: list.filter(({ key }) => key.startsWith(`${question.workspace}.`)).map(({ key, done }) => ({ key, done })), account: 'iCloud' } as never;
      const gone = new Set([...question.remove, ...question.put.map(({ key }) => key)]);
      mac.lists[question.list] = [...list.filter(({ key }) => !gone.has(key)), ...question.put.map((one) => ({ ...one, done: false }))];
      return {} as never;
    },
    onNews: (listener) => void (mac.tell = listener),
  };
  return { mac, link };
}
