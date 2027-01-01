# How Atlas is built

Atlas is a small web app that runs on your own computer. A Node server reads a folder of Markdown files, and a React page shows them. There is no account, no database and no cloud.

## The idea

| In the company | On disk | In the brain |
| --- | --- | --- |
| An area, such as Sales | A top-level folder | A lobe |
| Something not sorted yet | The `Inbox` folder | The brainstem |
| A note | A `.md` file | A point on the surface |
| A link between notes | `[[Note name]]` | A line |
| A Claude skill | `~/.claude/skills` | A point in the cerebellum |

The files are always the truth. You can edit them in any other app while Atlas is open, and the page follows within a moment. Settings, drafts and the trash live in `.atlas` inside the same folder.

## Folders

```
bin/        The start command
server/     The local server: files, API, live updates
  routes/   One file per part of the API
  ask/      What Ask Atlas asks Claude, and what it accepts as an answer
  talk/     What Claude hears in a conversation, and the process it runs in
  sources/  Reading Notion and one Google Drive folder
shared/     Code both sides use: types, Markdown parser, links, tasks, dates
client/     The page
  app/      Shell, router, commands, themes
  store/    State (Zustand) and actions such as moveNote()
  ui/       Buttons, fields, menus, dialogs, rows
  lib/      API client, keys, time
  features/ One folder per view
templates/  The starter notes for both kinds of workspace, the sample company, and in ask/ and talk/ what Claude is told
desktop/    The Mac app
tests/      unit, server, e2e
```

A feature owns its folder and does not import from another feature, with two exceptions: `features/brain` and `features/notes` export pieces that other views show (`BrainCanvas`, `MiniBrain`, `Markdown`).

## How data moves

1. The page loads everything it needs from `GET /api/vault`: settings and a `NoteMeta` for every note, without the full text.
2. The link graph, task lists and counts are worked out in the page from those notes (`useGraph()`, `useNotes()`).
3. A change goes through an action in `client/store/actions.ts`, which calls the API. The server writes the file and sends the new `NoteMeta` to every open window over `/api/events`.
4. Edits made in other apps arrive the same way: the server watches the folder and sends what changed.

Every note has a `rev`, a hash of its content. A save sends the `rev` it started from. If the file changed in the meantime the server answers `409` with code `changed` and the newer text, and nothing is overwritten.

## Notes with a type

A subscription, a defect, an event or a routine is a note with `type:` in its front matter. There is no other storage.

- `shared/records.ts` reads single values from any front matter and never throws. `changeProps()` changes some and leaves the rest as written, with comments and order.
- `shared/subscriptions.ts` works out the next payment, totals and folders. `upcomingReminders()` lists what to be reminded of in the next days, with ids that stay the same. Nothing is written until someone says it was paid.
- `shared/defects.ts` reads defects and works out how red each area is. `shared/noticed.ts` holds the rules behind "Atlas noticed". What was left is kept in `.atlas/tidy.json` with keys that start with `noticed:`.
- `client/store/records.ts` reads both once after each change, for all views.
- `shared/times.ts` and `shared/repeats.ts` read times of day and days of the week the way people write them. A time is minutes since midnight and a day is a text, so a change of the clocks moves nothing. Only `momentOf()` makes a real moment of them.
- `shared/events.ts` reads events and says what to change when one moves, for all days or for one.
- `shared/routines.ts` reads and changes the lines of a routine. The server sends those lines with what is known of the note, so no view has to load it. `shared/ticks.ts` keeps what was done as checkbox lines in the note of the day. Ticking looks for the step first, so twice is the same as once, and each save compares the version of the note.
- `shared/schedule.ts` puts it all together: `whatIsOn()`, `nextThing()`, `meetingsOn()`, `clashesOf()`.
- `client/store/calendar.ts` is the way in for everything that acts for the person: `whatIsOn(day)`, `nextThing(now)`, `meetingNotesFor(day)`, `addEvent()`, `moveEvent()`, `addRoutineStep()`, `tickStep()`. What changes a note gives back a message and a way to undo it. `tickStep()` also takes some words of a name, and refuses when they fit more than one step.

## Workspaces

A workspace is one folder with its own `.atlas`. The list of them is `workspaces.json` in the config folder of this computer (`server/config.ts`), next to the consent for plugins. It holds an id, a name, a kind (`business` or `personal`) and a folder, and nothing else depends on it. When it is broken, Atlas puts it aside as `workspaces.broken-….json` and starts with the usual folder.

- `server/open.ts` opens one folder with everything that belongs to it: settings, notes, watcher, runs, skills, plugins, events. `close()` ends all of it.
- `server/workspaces.ts` holds the one that is open. A switch opens the new one first, then swaps, tells the old windows with the event `closed`, waits for requests that are still being answered (10 seconds at most) and closes the old one.
- A page carries the id of its workspace (`<meta name="atlas-workspace">`) and sends it with every request, as the header `x-atlas-workspace` or as `?workspace=` where no header is possible. `checkWorkspace()` answers `409` with code `other_workspace` when another one is open. Changes without an id are refused too. The page then loads itself again.
- Folders are compared by their number on the disk (`server/workspaces/folders.ts`), so links and letter case cannot hide that two are the same. This is checked when one is added and each time one is opened.
- Browser storage is kept under `atlas:<id>:…`. Only the look of the window is shared.
- A folder that a skill lives in must not touch another workspace, because Claude may read it.
- `--demo` and most tests run without a list. Then there is nothing to switch to.

What a personal workspace starts with is in `PERSONAL_AREAS` (`shared/areas.ts`) and `templates/personal`.

## Asking Claude

Skills and Ask Atlas share one queue (`server/runs.ts`): two at a time, a limit of time and money for each, and a draft at the end. `server/claude.ts` starts `claude -p` with the fewest rights that will do, and `server/runs/stream.ts` stops it when it reports a tool it should not have.

For Ask Atlas, one run goes like this:

1. `request.ts` checks what the page sent and adds the open tasks of the last plan.
2. `given.ts` chooses the notes. Up to 160,000 characters go into the prompt as text, and then Claude gets no tools. Only "all notes" of a big workspace is searched with `Glob`, `Grep` and `Read`.
3. `prompt.ts` puts it together: our instructions from `templates/ask`, the words of the person, and everything else between marks with a random number.
4. Claude Code returns data in a fixed shape. `plan.ts`, `fill.ts` or `question.ts` check it and write the note. They check days, add up hours, and accept as a source only a note that was given (`sources.ts`).

Open questions are found by `shared/gaps.ts`, which also fills them in. It can only add lines.

## Talking to Atlas

`client/features/talk` is the panel. It loads when somebody opens it. Every sentence, typed or spoken, takes one of two ways:

- **Fast.** `shared/talk/fast.ts` understands clear commands with plain code, and `commands.ts` carries them out. No Claude, no request to the server before the answer. If any part of a sentence is unclear, all of it goes the slow way.
- **Slow.** `server/talk/desk.ts` keeps one `claude` process open for a conversation and ends it after three quiet minutes. It starts when the panel opens, so the first answer does not wait for it. The process has no tools. `prompt.ts` gives it the areas, the day and the few notes that fit, between marks with a random number, and the words of the person last.

Claude answers in lines. A line that starts with `{` is a thing to save, everything else is said. `shared/talk/items.ts` checks each thing against the words of the person, `save.ts` saves it with the same functions the views use, and Atlas itself says what was saved, after it was. `store/talk.ts` holds the state of the conversation (resting, listening, thinking, speaking) and the level of the voice for whoever wants to show it. While nothing listens or speaks it does not change. `landed` names the notes in which something was just saved.

The brain follows that store without React: `brain/mood.ts` turns state and level into six numbers and three pulses, and the shader in `scene.ts` does the rest, so there is no work for single dots in JavaScript. `useIsHome()` in the router decides whether the conversation gets the whole window.

A check-in (`checkin.ts`) asks its questions with plain code. Claude only sorts the first answer in the meantime.

**Voice** is in the Mac app. `Voice.swift` decides whose turn it is and knows nothing about microphones. `Ear.swift` turns sound into words with the SpeechAnalyzer of macOS 26, `Mouth.swift` speaks, and both go through one `Sound.swift`, so that macOS can take Atlas' own voice out of what it hears. `Bridge.swift` is the only way in from the page, and `client/lib/macApp.ts` the only way out. The parts behind `Ear` and `Mouth` have stand-ins in `desktop/mac/check`, so tests need no microphone.

**Windows** are placed by `Places.swift`, which only calculates, and opened by `Windows.swift`. A setup is kept as the words of the person and understood again each time, so it can never do more than those words.

**Your day.** `shared/talk/briefing.ts` turns what the notes say about a day into sentences, each with the part of the view it is about. `Mouth.swift` tells the page when a sentence begins to be heard, and `client/store/day.ts` lights that part. Without a voice, the time somebody needs to read it decides.

**The figure.** `Sprite.swift` draws it from numbers, so there is no picture file. `Buddy.swift` shows it in a panel that never activates the app. It has no conversation of its own: `client/features/talk/Aside.tsx` tells it what the conversation of the page looks like, and `buddy.ts` does what somebody asks of it. While `aside` is set, the page itself shows nothing. The page works like this in a window that nobody sees, and one that was dropped to save memory loads again first.

**The desk.** `shared/talk/desk.ts` understands timers, alarms, the volume and the time. In the app, `Desk.swift` keeps the alarms over a restart and says them, in the conversation if there is one. `Alarms` only calculates, so tests can let hours pass at once.

**Memory.** `shared/memory.ts` reads the notes with `type: memory`. Their lines go first into what Claude hears at the start of a conversation, to the coach, and to jobs on this computer. `jobPrompt()` never gets them for the web.

**Jobs at a certain time.** `shared/talk/orders.ts` understands them and says when one is due. `server/orders.ts` keeps them in the folder of this computer, because a vault must not start anything. The clock is in `Desk.swift`: it knows only the next moment and then sends the page the wish `orders`. `client/features/talk/orders.ts` does everything that is due, notes it first so that nothing runs twice, and sets the clock again. With `alone`, a job in `hands.ts` gets only tools that look, and the large model never takes over.

**Research.** `server/talk/research.ts` starts Claude with WebSearch and WebFetch only, in an empty folder. It collects every address that was in a result, and `readReport()` drops links and sources that are not among them.

**Weather and news.** `server/world/outside.ts` asks Open-Meteo and a fixed list of feeds, keeps an answer for twenty minutes, and takes only numbers, titles and links from it. Nothing is asked before somebody has chosen a city or a source, or asks a question about it.

**The self-check.** `server/checkup.ts` looks at what the server needs, `client/features/talk/checkup.ts` at what the app needs. Nothing in it costs tokens or asks macOS for anything.

**"Hey Atlas"** (`Wake.swift`) is off until somebody switches it on in Settings, Talk. It looks at how loud the room is and looks for words only while somebody speaks. That costs Atlas under 1 % of a core, but macOS itself spends about 15 % on a sound device that stays open, measured with silent speakers. Nobody has measured a real microphone yet. So `WakeRule` in `Power.swift` keeps the microphone closed on battery, unless somebody allows it, and also in a conversation, behind a locked or dark screen and on low power. macOS tells the app when the power changes; nothing asks again and again. The name counts anywhere in what is said, because people call in the middle of things. `WakeWords` knows it by its sound and by the second thoughts of the recogniser, since a short name is rarely written down right. Sound without words, such as music, gets a rest until something louder comes. A microphone that goes silent is opened again. `npm run check:hearing` measures all of this in made-up rooms; run it after every change to `Wake.swift`.

Measured in December 2026 on an M2, with sentences made by `say` and the check programs in `desktop/mac/check`:

| | |
| --- | --- |
| A clear command, from the end of the sentence to the answer | 6 to 23 ms |
| From the last sound to the end of the turn | about 0.9 s, of which 0.75 s is the pause |
| Claude (haiku) to its first words | 0.7 to 1.1 s, 2.7 s after a long story |
| First sound of a sentence once the voice is warm | 50 ms |
| Listening to somebody | 1.4 % of a core, and the sound device of macOS on top |

## Reading Notion and Google Drive

`server/sources` lets Claude Code use the connections of the person's own Claude account. A run of this kind is several short starts of `claude -p` (`learn.ts`):

1. The first start only lists the tools by name and ends before Claude is asked anything. All of them but one are switched off in the next starts.
2. The list. `drive.ts` or `notion.ts` writes the calls and reads the raw results. Claude does not see them. The next part of a long list needs a new start, because Claude rightly does not follow orders from a tool result.
3. The pages, four at a time. Claude sees the text between marks and answers in a fixed shape. `summary.ts` makes it harmless and builds the note. Title, link and date come from the raw result and not from Claude.

`gate.ts` stands in between. It is a small server on `127.0.0.1` with a secret address, open for one start only. Claude Code reports every call to it before and after (`PreToolUse` and `PostToolUse` hooks with `"onFailure": "block"`). A call goes through only if its tool and input equal one that Atlas planned.

`store.ts` remembers what was read, in the settings folder of the computer and apart for each vault. A new source is a file with the `Connector` interface (`connector.ts`). Try it with the invented world in `tests/helpers/skills.ts`, never with real pages.

## Rules that keep notes safe

- Writes go to a temporary file first and are then renamed, so a crash never leaves half a note.
- Nothing is deleted for good. Notes move to `.atlas/trash` and every delete offers Undo.
- Nothing is overwritten. A taken name is an error, or gets a number.
- Skills can only suggest. A draft waits in `.atlas` until someone approves it.
- Plugins run in a sandboxed worker, and only after a yes that is kept outside the vault. Every call is checked in `client/features/plugins/calls.ts`. See [plugins.md](plugins.md).

## Security

A page on any website can send requests to `localhost`, so the server treats every request with suspicion. The main server listens on `127.0.0.1` only, and refuses requests with a foreign `Host`, `Origin` or `Sec-Fetch-Site`. Changes also need the header `x-atlas: 1` and the id of the open workspace. Paths are checked, and symbolic links that lead out of the vault are refused. The page has a strict content policy: no inline scripts, no remote scripts, and no remote images unless you allow them. Markdown is sanitised before it is shown. See `server/guard.ts` and `tests/server/guard.test.ts`.

## The phone

Everything is in `server/phone/`, and all of it is off until somebody switches it on. The switches live in the config folder of this computer, so no vault can bring its own yes.

**Reminders.** `wanted.ts` lists what to be reminded of, with keys that stay the same. `plan.ts` compares that with what is in the list and says what to put in and take out: only what Atlas made, and nothing that was ticked. The Mac app does the writing (`desktop/mac/Reminders.swift`). It talks to its server over the pipes of the process, and each line carries a secret made at that start. No page or plugin takes part (`link.ts`, `desktop/mac/Line.swift`). A sync follows a change of the notes after five quiet seconds, and there is one a day. `calendar.ts` writes the same list as a calendar file.

**The way in over the Wi-Fi.** `door.ts` is a second server with its own rules.

- It binds to one address, the private one of the default route, never to all of them. A public address is refused (`address.ts`). When the address changes it closes and says so. The Mac app tells it about changes, so nothing polls.
- HTTPS only, TLS 1.2 or newer. The key and the certificate are made here with the `openssl` of the system (`certificate.ts`). Without it the door stays closed.
- A phone trades a code from the QR code for a token in a cookie that no script can read. The code stands behind the `#`, which no browser sends, and leaves the address bar at once. Only a hash of the token is kept (`pairing.ts`, `devices.ts`).
- `ALLOWED` names every route a phone may use. `Router.only()` makes a router of those, so a route added later is closed until somebody adds it to the list. Both servers answer through `server/answer.ts`, with the same limits and headers.
- The page is the normal one with `<meta name="atlas-phone" content="yes">`. `ON_PHONE` in `client/lib/phone.ts` hides what would not work. That is only for the eyes: the server decides.

`shared/qr.ts` draws the code. It is written here because the code holds a secret, and it is small. `tests/server/phone-door.test.ts` attacks all of this.

## At rest

Atlas is open all day, so it must cost nothing while nobody uses it.

- The brain draws only when something changes. After a touch it turns by itself for 20 seconds, at most 30 pictures a second, and then stops: no frames and no timers. It also stops while another window is in front, and at once when the page is hidden.
- Leaving a view with a brain gives its WebGL context and buffers back. The points of the brain (0.6 MB) stay, because making them again costs more. The code of three.js stays in memory until the page loads again.
- Views without a brain load neither three.js nor the skills. The small brain in the side panel is one still 2D picture, made when the panel is in sight.
- The line for the time in the calendar looks at the clock once a minute, only in a view that shows today and only while the page can be seen.
- A page tells the server when it is hidden (`PUT /api/looking`). The server follows the notes folder through the system. In case the system drops a change it also looks itself: every 30 seconds while someone watches, every 5 minutes otherwise, and right when someone comes back.
- The Mac app drops a page that nobody saw for ten minutes and loads it again on return. The page can refuse with the event `atlas:let-go`, see `client/lib/letGo.ts`: it does while something is not saved, a dialog is open, a field holds words or a plugin runs.

Measured in December 2026 with `node scripts/measure.ts` on an M2, in Chrome without a window, 1280 by 800 at double resolution, with the sample company. Percent of one processor core, over 20 seconds:

| | Before: page + graphics | After: page + graphics | Frames a second |
| --- | --- | --- | --- |
| Brain, just opened | 12.9 + 12.9 | 8.4 + 7.0 | 60, now 30 |
| Brain, left alone | 13.1 + 13.1 | 0 + 0 | 60, now 0 |
| Today, a note, the company | about 0 | about 0 | 0 |

A conversation in front of the brain, `node scripts/measure.ts --talk`, with a voice that only pretends. The brain that turns by itself cost 10.4 + 8.3 in the same run:

| | Page + graphics | Frames a second |
| --- | --- | --- |
| Listening, nobody speaks | below 1 + 1 | under 3 on average, 0 once it has settled |
| Listening to a voice | 7.0 + 7.1 | 29 |
| Thinking | 5.8 + 7.8 | 30 |
| Speaking | 5.4 + 6.3 | 29 |
| Two seconds after the talk | 0.1 + 0.1 | 0 |

The page works about 0.3 ms for one frame. Speech recognition in the Mac app is not in these numbers.

The first load of Today went from 866 to 707 KB. The memory of the browser hardly changed: about 100 MB for graphics and 7 MB of JavaScript after a visit to the brain, before and after. Dropping the page is what frees memory. `tests/e2e/rest.spec.ts` keeps all this true.

## Adding to the API

A new route is closed for phones, see `ALLOWED` in `server/phone/door.ts`. Add a route in `server/routes/`, throw `badRequest()`, `notFound()` or `conflict()` with a message people can read, and add a call to `client/lib/api.ts`. Shared shapes go in `shared/types.ts`.

TypeScript runs directly in Node, without a build step for the server. That means no enums, no parameter properties and `.ts` in every import path.

## Tests

```
npm test                         Unit and server tests
npm run build && npm run test:e2e   Browser tests, in your installed Chrome
node scripts/look.ts /today      A picture of one view, in shots/
node scripts/look.ts /company --theme light --size 1100x800 --vault demo
npm run build && node scripts/measure.ts   What Atlas costs while idle, in about four minutes
node scripts/measure.ts --talk   The same for a conversation, in about two minutes
```

`tests/helpers/server.ts` starts a real server with a temporary vault. `tests/helpers/workspaces.ts` does the same with a list of workspaces. `tests/helpers/browser.ts` has `withApp()` for longer checks in a real browser: it opens a throwaway vault, collects console errors and cleans up.
