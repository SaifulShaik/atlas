import type { TalkState } from '../../store/talk.ts';

const { exp, min } = Math;

/** Milliseconds a pulse takes from the middle to the edge, and the least time between two. */
const RING_TIME = 900;
const RING_GAP = 240;
/** A pulse ends a little outside of the brain. */
const RING_END = 0.72;
export const RINGS = 3;
/** Milliseconds a wave takes through the brain while it thinks. */
const WAVE_TIME = 3400;
/** How much louder the voice gets at the start of a word. */
const WORD = 0.07;

/** How much brighter the whole brain is. With reduced motion this is all that changes. */
const TONES: Record<TalkState, number> = { resting: 0, listening: 0.35, thinking: 0, speaking: 0.25 };
const STILL_TONES: Record<TalkState, number> = { resting: 0, listening: 0.5, thinking: -0.6, speaking: 0.9 };

/** What a conversation does to the brain, in a few numbers. The shader in scene.ts turns them into motion. */
export class Mood {
  /** How far the dots swell, how strong the wave is, where it is (0 to 1), and how much brighter everything is. */
  readonly look = new Float32Array(4);
  /** Pulses on their way out: distance from the middle, and strength. */
  readonly rings = new Float32Array(RINGS * 2);
  private state: TalkState = 'resting';
  private level = 0;
  private low = 0;
  private ringAt = -Infinity;
  private wanted = 0;

  hear(state: TalkState, level: number): void {
    if (state !== this.state) {
      this.low = 0;
      // An answer begins with a pulse.
      this.wanted = state === 'speaking' ? 0.6 : 0;
    }
    if (state === 'speaking') {
      if (level > this.low + WORD) this.wanted = Math.max(this.wanted, 0.35 + 0.65 * level);
      this.low = level;
    }
    this.state = state;
    this.level = level;
  }

  /** Moves on by a few milliseconds. Returns false when nothing changes any more, so that no picture is needed. */
  move(now: number, passed: number, still: boolean): boolean {
    const { look, rings, state } = this;
    const before = look[3]!;
    if (still) {
      look.fill(0);
      rings.fill(0);
      look[3] = STILL_TONES[state];
      return look[3] !== before;
    }
    let moving = false;
    const ease = (at: number, to: number, time: number): void => {
      // What is kept in the array is rounded, so the aim has to be as well, or it is never reached.
      const aim = Math.fround(to);
      const left = aim - look[at]!;
      if (left === 0) return;
      look[at] = Math.abs(left) < 0.006 ? aim : look[at]! + left * (1 - exp(-passed / time));
      moving = true;
    };
    ease(0, state === 'listening' ? this.level : 0, 110);
    ease(1, state === 'thinking' ? 1 : 0, 220);
    ease(3, TONES[state], 180);
    if (look[1]! > 0) {
      look[2] = (look[2]! + passed / WAVE_TIME) % 1;
      moving = true;
    }
    for (let i = 0; i < rings.length; i += 2) {
      if (rings[i + 1]! > 0) {
        rings[i] = rings[i]! + (passed * RING_END) / RING_TIME;
        if (rings[i]! >= RING_END) rings.fill(0, i, i + 2);
        moving = true;
      } else if (this.wanted > 0 && now - this.ringAt >= RING_GAP) {
        rings[i] = 0;
        rings[i + 1] = min(1, this.wanted);
        this.wanted = 0;
        this.ringAt = now;
        moving = true;
      }
    }
    return moving || this.wanted > 0;
  }
}
