/** Said by somebody who leaves. "Good night" is none of them: that phone lies next to the bed. */
const LEAVES = /^(?:(?:good ?)?bye(?: ?bye)?(?: for now)?|see (?:you|ya)(?: (?:later|soon|tomorrow))?|(?:talk|speak) to you (?:later|soon|tomorrow)|catch you later|(?:i(?:'ve| have)? )?(?:gotta|got to|have to|need to) go(?: now)?)$/i;
/** Clauses that say goodbye, or that somebody else is being talked to. */
const MUTE = [
  /^(?:good ?)?bye(?: ?bye)?(?: for now)?$/i,
  /^(?:good ?night|see (?:you|ya)(?: (?:later|soon|tomorrow))?|(?:talk|speak) to you (?:later|soon|tomorrow)|catch you later|(?:i(?:'ve| have)? )?(?:gotta|got to|have to|need to) go(?: now)?)$/i,
  /^(?:go (?:on |to )?mute|mute(?: yourself)?|(?:go|be) (?:quiet|silent)|stop listening|go to sleep)(?: (?:for )?now)?$/i,
  /^(?:sorry )?i(?:'m| am) (?:just )?(?:talking|speaking) (?:to|with) (?:someone|somebody|some people|people|him|her|them|(?:my|a|the) [\p{L}'-]+)(?: else)?(?: (?:right now|now|at the moment|here))?$/iu,
  // A name begins with a capital letter. "I'm talking to investors" is a thought.
  /^(?:[Ss]orry )?[Ii](?:'m| am) (?:just )?(?:talking|speaking) (?:to|with) (?!Atlas\b)\p{Lu}[\p{L}'-]+(?: (?:right now|now|at the moment))?$/u,
  /^(?:sorry )?i(?:'m| am) (?:on|in) (?:a|the|another) (?:phone |video |zoom )?(?:call|phone|meeting)(?: (?:right now|now|at the moment))?$/i,
  /^(?:i(?:'m| am|'m| was) )?not (?:talking|speaking) to you$/i,
  /^someone(?:'s| is) (?:here|talking to me)$/i,
];
/** Said around it, and nothing by itself. */
const AROUND = /^(?:(?:hey )?atlas|ok(?:ay)?|alright|all right|thanks(?: a lot)?|thank you(?: so much)?|no|yes|well|so|sorry|please|hold on|hang on|wait|(?:give me |just )?(?:a|one) (?:sec(?:ond)?|minute|moment)|that's (?:all|it)(?: for now)?|i'm done|we're done)$/i;
const EDGE = /^(?:(?:hey atlas|ok(?:ay)?|alright|thanks|thank you|well|so|and|but|sorry|please|hold on|atlas) )+|(?: (?:atlas|then|please|thanks|thank you))+$/gi;

/**
 * Whether somebody says goodbye at the end, and what they said before it. "Buy milk. Bye, Atlas" is both a task and a
 * goodbye.
 */
export function readGoodbye(said: string): { isGoodbye: boolean; isLeaving: boolean; rest: string } {
  const text = said.replace(/[’]/g, "'");
  const clauses = [...text.matchAll(/[^.,;!?]+[.,;!?]*\s*/g)];
  let isGoodbye = false;
  let isStaying = false;
  let from = text.length;
  for (const clause of clauses.toReversed()) {
    const words = clause[0].replace(/[.,;!?]+\s*$/, '').replace(/\s+/g, ' ').trim();
    const inner = words.replace(EDGE, '').trim();
    if (MUTE.some((pattern) => pattern.test(words) || pattern.test(inner))) {
      isGoodbye = true;
      isStaying ||= !LEAVES.test(words) && !LEAVES.test(inner);
    }
    else if (words && !AROUND.test(words)) break;
    from = clause.index;
  }
  return isGoodbye ? { isGoodbye, isLeaving: !isStaying, rest: said.slice(0, from).trim() } : { isGoodbye, isLeaving: false, rest: said };
}
