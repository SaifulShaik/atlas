import type { MailAccount } from '../../shared/types.ts';
import type { Verdict } from './guard.ts';

const HOSTS: Record<MailAccount['at'], string[]> = { gmail: ['mail.google.com'], outlook: ['outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft'] };

/** Where a mailbox opens. Google opens the one that is named here, also when several are signed in. */
export const addressOf = ({ at, address }: MailAccount): string => (at === 'gmail' ? `https://mail.google.com/mail/u/${encodeURIComponent(address)}/` : /@(?:outlook|hotmail|live|msn)\./i.test(address) ? 'https://outlook.live.com/mail/0/' : 'https://outlook.office.com/mail/');

const LOOKS = new Set(['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'get_page_text', 'read_page', 'find']);
/** Nothing here writes, presses or drags. Without a letter typed no mail can be written, answered or passed on. */
const MOVES = new Set(['screenshot', 'left_click', 'scroll', 'scroll_to', 'wait', 'zoom', 'hover']);
const no = (why: string): Verdict => ({ ok: false, why });

/** What a job in a mailbox may do: open this one mailbox, search it by its address, click a mail open and read. */
export function judgeMail(tool: string, input: Record<string, unknown>, account: MailAccount): Verdict {
  if (tool === 'StructuredOutput') return { ok: true };
  const name = tool.replace(/^mcp__claude-in-chrome__/, '');
  if (name === tool) return no('Only the browser is there.');
  if (LOOKS.has(name)) return { ok: true };
  if (name === 'navigate') {
    const url = String(input.url ?? '');
    if (url === 'back' || url === 'forward') return { ok: true };
    const to = URL.parse(/^[a-z]+:/i.test(url) ? url : `https://${url}`);
    if (!to || to.protocol !== 'https:' || !HOSTS[account.at].includes(to.hostname)) return no(`Only the mailbox can be opened: ${addressOf(account)}`);
    if (/[?&#](?:compose|view=cm|to|body)=|compose|deeplink/i.test(to.search + to.hash + to.pathname)) return no('Mails can only be read.');
    if (account.at === 'gmail') {
      const user = /^\/mail\/u\/([^/]+)/.exec(to.pathname)?.[1];
      if (!user || decodeURIComponent(user).toLowerCase() !== account.address.toLowerCase()) return no(`Stay in the mailbox they named. Its address begins with ${addressOf(account)}`);
    }
    return { ok: true };
  }
  if (name === 'computer') return MOVES.has(String(input.action)) && !input.modifiers && !input.text ? { ok: true } : no('Only looking, clicking and scrolling. To search, put the words into the address.');
  if (name === 'browser_batch') {
    const steps = Array.isArray(input.actions) ? (input.actions as { name?: unknown; input?: unknown }[]) : [];
    if (!steps.length) return no('There are no steps in it.');
    for (const step of steps) {
      const verdict = judgeMail(`mcp__claude-in-chrome__${String(step?.name).replace(/^mcp__claude-in-chrome__/, '')}`, (step?.input ?? {}) as Record<string, unknown>, account);
      if (!verdict.ok || step?.name === 'browser_batch') return verdict.ok ? no('No steps inside of steps.') : verdict;
    }
    return { ok: true };
  }
  return no('This is not possible in a mailbox.');
}
