import { HELP_TEXT, momentFrom, ringText, sayClock, sayLength, sayMoment, type DeskCommand, type Volume } from '../../../shared/talk/desk.ts';
import { listed } from '../../../shared/talk/words.ts';
import { deskApp, hasDesk } from '../../lib/macApp.ts';
import { today } from '../../lib/time.ts';

const ONLY_MAC = 'That works in the Atlas app on a Mac.';
const MORNING = 'Good morning. Time to get up.';
const LATER = "It's time. This is your alarm.";

async function setVolume(wish: Volume): Promise<string> {
  if ('isMuted' in wish) return (await deskApp.mute(wish.isMuted)) ? (wish.isMuted ? 'The sound is off.' : 'The sound is on.') : 'This loudspeaker does not let me do that.';
  const now = await deskApp.volume();
  if (now === null) return "This loudspeaker has a volume of its own. I can't change it from here.";
  const level = await deskApp.setVolume(Math.min(100, Math.max(0, 'to' in wish ? wish.to : now + wish.by)));
  return level === null ? "That didn't work." : `The volume is at ${level} percent.`;
}

/** What an alarm is about, from the words it will say. Null for a plain timer. */
function aboutOf(text: string): string | null {
  if (text === MORNING || text === LATER) return 'your alarm';
  const what = /^(?:Time's up|Remember): (.+)\.$/.exec(text)?.[1];
  return what ? `"${what}"` : null;
}

async function sayAlarms(now: Date): Promise<string> {
  const alarms = await deskApp.alarms();
  if (!alarms.length) return 'No timer is running.';
  // Something soon is counted, and something later has a time.
  const parts = alarms.slice(0, 4).map(({ at, text }) => {
    const left = Math.max(1, Math.round((at - now.getTime()) / 1000));
    const about = aboutOf(text);
    return `${left < 3600 ? `${sayLength(left)} left` : sayMoment(new Date(at), now, today())}${about ? ` for ${about}` : ''}`;
  });
  return `${alarms.length === 1 ? 'One is' : `${alarms.length} are`} running: ${listed(parts)}.`;
}

/** Does it, and says what to answer. */
export async function atDesk(command: DeskCommand): Promise<string> {
  const now = new Date();
  if (command.do === 'clock') return sayClock(command.ask, now, today());
  if (command.do === 'help') return HELP_TEXT;
  if (!hasDesk()) return ONLY_MAC;
  switch (command.do) {
    case 'volume':
      return setVolume(command.volume);
    case 'timers':
      return sayAlarms(now);
    case 'noTimers': {
      const { length } = await deskApp.alarms();
      if (!length) return 'No timer is running.';
      await deskApp.noAlarm(null);
      return length === 1 ? 'It is off.' : `All ${length} are off.`;
    }
    case 'timer': {
      const { after, what } = command;
      const id = await deskApp.alarm(ringText(what, after), new Date(now.getTime() + after * 1000));
      if (id === null) return "I couldn't set that timer.";
      return what ? `Okay, in ${sayLength(after)}: ${what}.` : `Your timer is set for ${sayLength(after)}.`;
    }
    case 'alarm': {
      const moment = momentFrom(command.at, command.day, now, today());
      if (moment <= now) return 'That time is over already.';
      const id = await deskApp.alarm(moment.getHours() < 12 ? MORNING : LATER, moment);
      if (id === null) return "I couldn't set that alarm.";
      return `Your alarm is set for ${sayMoment(moment, now, today()).slice(3)}. It rings while this Mac is open, so keep it plugged in.`;
    }
  }
}

/** Says it out loud at the time of an event that began with "remind me". Gives a way to take it back. */
export async function ringAt(title: string, day: string, start: number): Promise<(() => Promise<unknown>) | null> {
  if (!hasDesk()) return null;
  const id = await deskApp.alarm(`Remember: ${title}.`, momentFrom([start], day, new Date(), today())).catch(() => null);
  return id === null ? null : () => deskApp.noAlarm(id);
}
