/** Longer lines are nothing that somebody would say. */
const MOST = 8000;

/** What is left of Markdown when it is read out loud. */
const calm = (text: string): string =>
  text
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/^\s*(?:#{1,6}|[-*•]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, '')
    .replace(/[^\S\n]+/g, ' ');

/** The end of a sentence, after which it can be said. Not after "3.", "p.m." or "Dr." */
const END = /(?<![\s.][A-Za-z]|\b(?:Dr|Mr|Mrs|Ms|St|vs|e\.g|i\.e|[ap]\.m)|\d)[.!?…]+["')\]]*(?=\s)|\n+/;

/**
 * Reads an answer while it still arrives. A line that starts with "{" is a thing to save. Everything else is said out
 * loud, sentence by sentence.
 */
export class Reply {
  readonly #onItem: (item: unknown) => void;
  readonly #onSentence: (sentence: string) => void;
  #rest = '';

  constructor({ onItem, onSentence }: { onItem: (item: unknown) => void; onSentence: (sentence: string) => void }) {
    this.#onItem = onItem;
    this.#onSentence = onSentence;
  }

  add(text: string): void {
    this.#rest += text;
    while (this.#take()) {
      // One after the other.
    }
  }

  /** The last sentence has nothing behind it that would show its end. */
  end(): void {
    this.add('\n');
    this.#rest = '';
  }

  #take(): boolean {
    this.#rest = this.#rest.replace(/^\s+/, '');
    if (!this.#rest) return false;
    // A fence around the things to save says nothing.
    const fence = /^```\w*\s*\n/.exec(this.#rest);
    if (fence) {
      this.#rest = this.#rest.slice(fence[0].length);
      return true;
    }
    if (/^`{1,3}\w*$/.test(this.#rest)) return false;
    if (this.#rest.startsWith('{')) return this.#takeItem();
    const end = END.exec(this.#rest);
    if (!end) return false;
    const cut = end.index + end[0].length;
    this.#say(this.#rest.slice(0, cut));
    this.#rest = this.#rest.slice(cut);
    return true;
  }

  #takeItem(): boolean {
    const end = this.#rest.indexOf('\n');
    if (end < 0) {
      if (this.#rest.length > MOST) this.#rest = '';
      return false;
    }
    const text = this.#rest.slice(0, end).trim().replace(/,$/, '');
    this.#rest = this.#rest.slice(end + 1);
    try {
      this.#onItem(JSON.parse(text));
    } catch {
      // Half a thing is no thing. Nobody gets to hear it either.
      this.#onItem(null);
    }
    return true;
  }

  #say(text: string): void {
    const sentence = calm(text).replace(/\s+/g, ' ').trim();
    if (/[\p{L}\p{N}]/u.test(sentence)) this.#onSentence(sentence);
  }
}
