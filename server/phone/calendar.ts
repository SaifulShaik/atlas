import { ringAt, type Wanted } from './wanted.ts';

/** Text in a calendar file. A comma or a line break would otherwise end it. */
const escape = (text: string): string => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');

/** Lines hold 75 bytes at most. Longer ones go on in the next line after a space. Letters are never cut in half. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const letter of line) {
    const bytes = Buffer.byteLength(letter);
    if (size + bytes > 75) {
      parts.push(part);
      part = '';
      // The space at the start of the next line counts too.
      size = 1;
    }
    part += letter;
    size += bytes;
  }
  return [...parts, part].join('\r\n ');
}

const stamp = (time: Date): string => time.toISOString().replace(/[-:]|\.\d+/g, '');

/**
 * A calendar file with one short entry per reminder and an alarm at its start. Times are local to the phone.
 * An entry keeps its UID and gets a higher SEQUENCE each time, so a calendar that is given a newer file updates it.
 */
export function calendarFile(wanted: Wanted[], { name, time, now }: { name: string; time: string; now: Date }): string {
  const entries = wanted.flatMap((one) => [
    'BEGIN:VEVENT',
    `UID:${one.key}@atlas`,
    `DTSTAMP:${stamp(now)}`,
    `SEQUENCE:${Math.floor(now.getTime() / 60_000)}`,
    `DTSTART:${ringAt(one, time, now).replace(/[-:]/g, '')}00`,
    'DURATION:PT15M',
    `SUMMARY:${escape(one.title)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escape(one.title)}`,
    'TRIGGER:PT0S',
    'END:VALARM',
    'END:VEVENT',
  ]);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Atlas//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escape(name)}`, ...entries, 'END:VCALENDAR'];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
