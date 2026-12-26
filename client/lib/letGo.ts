/**
 * The Mac app drops a page nobody looked at for a while, and loads it again later. That frees its memory.
 * It asks first, with this event. Whoever holds something that would be lost says no.
 */
const LET_GO = 'atlas:let-go';

/** `holds` says whether something would be lost right now. */
export function keepPageWhile(holds: () => boolean): void {
  addEventListener(LET_GO, (event) => {
    if (holds()) event.preventDefault();
  });
}

const FIELDS = 'textarea, input:not([type=checkbox], [type=radio], [type=file])';

/** Someone is in the middle of something: a dialog is open, or a field holds words. Fields inside [data-saves] save themselves, except the one with the cursor. */
export const isBusy = (): boolean =>
  !!document.querySelector('dialog[open]') ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(FIELDS)].some((field) => field.value.trim() !== '' && (field === document.activeElement || !field.closest('[data-saves]')));

/** A field outside of notes and settings holds words that would be lost. What only searches does not count. */
export const holdsWords = (): boolean =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`:is(${FIELDS}):not([type=search])`)].some((field) => field.value.trim() !== '' && !field.closest('[data-saves]'));

keepPageWhile(isBusy);
