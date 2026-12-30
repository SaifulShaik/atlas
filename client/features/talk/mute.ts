import { hasHome, hasVoice, homeApp, voiceApp } from '../../lib/macApp.ts';
import { toast } from '../../store/ui.ts';

let isMuted = false;
/** What Atlas would have said meanwhile. */
let missed: string[] = [];

/** On mute Atlas says nothing by itself. Only somebody who left is still welcomed back. */
export function setMuted(on: boolean, isLeaving = false): void {
  if (!on && !isMuted) return;
  isMuted = on;
  if (hasHome()) void homeApp.mute(on && !isLeaving).catch(() => {});
  if (on) void sayHow();
}

async function sayHow(): Promise<void> {
  const status = hasVoice() ? await voiceApp.status().catch(() => null) : null;
  toast(status?.wake ? 'Atlas is on mute. Say "Hey Atlas" when you need it.' : 'Atlas is on mute. Open the conversation when you need it.');
}

/** Keeps something for later. False when nobody asked for quiet. */
export function keepForLater(text: string): boolean {
  if (isMuted) missed = [...missed, text].slice(-5);
  return isMuted;
}

/** Somebody talks to Atlas again. Gives what they have missed. */
export function unmute(): string {
  setMuted(false);
  const text = missed.join(' ');
  missed = [];
  return text && `While you were away: ${text}`;
}
