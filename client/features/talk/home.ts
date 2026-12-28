import { greeting, type Outing } from '../../../shared/talk/outing.ts';
import { hasHome, homeApp } from '../../lib/macApp.ts';
import { load, store } from '../../lib/storage.ts';

/** Kept here as well, so that "I'm back" works in a browser and without a phone. */
const OUTING = 'outing';
const NAME = 'my-name';
const FRESH = 16 * 60 * 60_000;

/** Remembers what to ask. Says goodbye. */
export async function goOut({ wish, question }: Outing): Promise<string> {
  store(OUTING, { question, at: Date.now() });
  const status = hasHome() ? await homeApp.outing(question).catch(() => null) : null;
  return status?.phone && status.access === 'yes' ? wish : `${wish} Tell me when you're back.`;
}

export async function callMe(name: string): Promise<string> {
  store(NAME, name);
  if (hasHome()) await homeApp.call(name).catch(() => null);
  return `Alright, ${name}.`;
}

/** The greeting for somebody who says that they are back. */
export async function comeBack(): Promise<string> {
  const out = load<{ question: string; at: number } | null>(OUTING, null);
  store(OUTING, null);
  // They said it first, so the phone has nothing to say any more.
  const status = hasHome() ? await homeApp.outing(null).catch(() => null) : null;
  return greeting(status?.name || load(NAME, ''), out && Date.now() - out.at < FRESH ? out.question : null);
}

/** What the Mac just said to somebody who came home, or null. */
export async function takeGreeting(): Promise<string | null> {
  if (!hasHome()) return null;
  const { text } = await homeApp.greeting().catch(() => ({ text: null }));
  if (text) store(OUTING, null);
  return text;
}
