# Design

Atlas is a working tool for one person who has too much in their head. It should feel like a tidy desk at night: dark, quiet, and everything where you left it. The brain is the one thing with drama. Everything around it stays calm so the brain can be loud.

## What to protect

1. **The work comes first.** A view opens on the thing you do there, not on an introduction. No hero numbers, no welcome banners, no decoration.
2. **Show the effect next to the edit.** Moving a note shows where it lands. A draft shows what changes in the file.
3. **Always a way back.** Every change offers Undo or is easy to reverse. Nothing asks "Are you sure?" when Undo is enough.
4. **Only true numbers.** Every count comes from the notes. If something is empty, say so and say what to do.

## Colour

All colours are in `client/styles/tokens.css`, for the dark and the light theme.

- **Vermilion** (`--accent`) marks what is selected and the main action. Nothing else.
- **Red** (`--defect`) marks what is wrong: diamonds, and the dots of an area in the brain. Always with a word or a number next to it.
- **Area colours** (`--area-0` to `--area-7`) are for dots, lines and lobes. Never for text or large fills. The area's name always stands next to its dot. The set was checked for colour blindness; keep the order of the areas so neighbours stay different.
- **Text** has three steps: `--text`, `--text-2`, `--text-3`. All pass 4.5:1 on every surface.
- `--warn` is for late tasks, `--danger` for destructive actions and errors, `--ok` for "done".

## Type

Instrument Sans for everything. Geist Mono only for code. Sizes are the `--fs-*` steps; the interface is 14 px, notes are 16 px. Weights are 400, 500 and 600. Numbers that change or line up use `.num`.

## Space and shape

Space comes in the `--s1` to `--s8` steps. Tight inside a group, wide between groups, and more space above a heading than below it. Prefer space and alignment over boxes: lists are rows with thin lines, not cards. Never put a card in a card. Corners are 4, 6 or 10 px.

## Motion

120 to 200 ms, only to show that something changed state or place. The brain is the exception: it turns for a moment after someone opens or touches it, and lines draw themselves from the chosen note. Then it rests. Nothing on the page moves forever. With reduced motion everything jumps to its end state.

## Words

Plain words, short sentences, British date order (25 Dec). Buttons say what they do in two to four words: "Move to Sales", "Save the draft". Errors say what happened and how to fix it. Sentence case everywhere. No exclamation marks, no emoji, no invented claims.

## Every control

- has hover, focus, active and disabled states, and works with the keyboard
- is at least 24 px in both directions, 40 px on small screens
- has a name screen readers can read
- gives focus back when it closes

## Avoid

Glow, gradients on text, glass, badges, pills around every label, uppercase labels, small text above headings, numbered sections, a coloured bar on one side of a box, three equal cards in a row, and sparkles.
