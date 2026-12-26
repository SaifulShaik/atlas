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
shared/     Code both sides use: types, Markdown parser, links, tasks, dates
client/     The page
  app/      Shell, router, commands, themes
  store/    State (Zustand) and actions such as moveNote()
  ui/       Buttons, fields, menus, dialogs, rows
  lib/      API client, keys, time
  features/ One folder per view
templates/  The starter notes and the sample company
tests/      unit, server, e2e
```

A feature owns its folder and does not import from another feature, with two exceptions: `features/brain` and `features/notes` export pieces that other views show (`BrainCanvas`, `MiniBrain`, `Markdown`).

## How data moves

1. The page loads everything it needs from `GET /api/vault`: settings and a `NoteMeta` for every note, without the full text.
2. The link graph, task lists and counts are worked out in the page from those notes (`useGraph()`, `useNotes()`).
3. A change goes through an action in `client/store/actions.ts`, which calls the API. The server writes the file and sends the new `NoteMeta` to every open window over `/api/events`.
4. Edits made in other apps arrive the same way: the server watches the folder and sends what changed.

Every note has a `rev`, a hash of its content. A save sends the `rev` it started from. If the file changed in the meantime the server answers `409` with code `changed` and the newer text, and nothing is overwritten.

## Rules that keep notes safe

- Writes go to a temporary file first and are then renamed, so a crash never leaves half a note.
- Nothing is deleted for good. Notes move to `.atlas/trash` and every delete offers Undo.
- Nothing is overwritten. A taken name is an error, or gets a number.
- Skills can only suggest. A draft waits in `.atlas` until someone approves it.
- Plugins run in a sandboxed worker, and only after a yes that is kept outside the vault. Every call is checked in `client/features/plugins/calls.ts`. See [plugins.md](plugins.md).

## Security

A page on any website can send requests to `localhost`, so the server treats every request with suspicion. It listens on `127.0.0.1` only, and refuses requests with a foreign `Host`, `Origin` or `Sec-Fetch-Site`. Changes also need the header `x-atlas: 1`. Paths are checked, and symbolic links that lead out of the vault are refused. The page has a strict content policy: no inline scripts, no remote scripts, and no remote images unless you allow them. Markdown is sanitised before it is shown. See `server/guard.ts` and `tests/server/guard.test.ts`.

## Adding to the API

Add a route in `server/routes/`, throw `badRequest()`, `notFound()` or `conflict()` with a message people can read, and add a call to `client/lib/api.ts`. Shared shapes go in `shared/types.ts`.

TypeScript runs directly in Node, without a build step for the server. That means no enums, no parameter properties and `.ts` in every import path.

## Tests

```
npm test                         Unit and server tests
npm run build && npm run test:e2e   Browser tests, in your installed Chrome
node scripts/look.ts /today      A picture of one view, in shots/
node scripts/look.ts /company --theme light --size 1100x800 --vault demo
```

`tests/helpers/server.ts` starts a real server with a temporary vault. `tests/helpers/browser.ts` has `withApp()` for longer checks in a real browser: it opens a throwaway vault, collects console errors and cleans up.
