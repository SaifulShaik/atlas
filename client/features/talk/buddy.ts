import type { BuddyWish } from '../../lib/macApp.ts';
import { useUi } from '../../store/ui.ts';
import { stopJob } from './job.ts';
import { followOrders } from './orders.ts';
import { interrupt, say, undo } from './talk.ts';
import { startVoice, stopVoice } from './voice.ts';

/** Does what somebody asked of the little figure. The conversation is the same as in the window, only shown elsewhere. */
export function obey({ do: wish, words = '' }: BuddyWish): void {
  if (wish === 'close') return useUi.setState({ talk: false });
  // The clock of the Mac app says that something is due.
  if (wish === 'orders') return void followOrders();
  if (wish === 'window') return useUi.setState({ talk: true, aside: false });
  // These need no conversation, and begin none.
  if (wish === 'quiet') return stopVoice();
  if (wish === 'stop') {
    interrupt();
    return stopJob();
  }
  const isNew = !useUi.getState().talk;
  if (wish === 'call') return useUi.setState({ talk: true, aside: true, called: words });
  useUi.setState({ aside: true, ...(isNew && { talk: true }) });
  if (wish === 'listen') void startVoice();
  else if (wish === 'undo') void undo();
  else if (wish === 'say') void say(words);
}
