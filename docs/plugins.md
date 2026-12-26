# Write a plugin

A plugin adds commands, a page and small tools to Atlas. It is a folder with two files, and you need no build step and no packages. If you have written a little JavaScript before, your first one takes about ten minutes.

## Your first plugin

We build a page that lists notes nobody links to.

**1. Make the folder.** Open Settings, then Plugins. At the bottom is the path of your plugins folder: `.atlas/plugins` inside your notes. Make a folder called `lonely` in it. The name may have lower-case letters, digits and single dashes.

**2. Say what it is.** Save this as `manifest.json` in that folder:

```json
{
  "id": "lonely",
  "name": "Lonely notes",
  "version": "1.0.0",
  "description": "Lists notes that no other note links to.",
  "may": ["read"]
}
```

**3. Say what it does.** Save this as `main.js` next to it:

```js
export default function start(atlas) {
  atlas.page({
    title: 'Lonely notes',
    show: async () => {
      const lonely = [];
      for (const note of await atlas.notes.list()) {
        const { from } = await atlas.notes.links(note.path);
        if (!from.length) lonely.push({ title: note.title, detail: note.folder, note: note.path });
      }
      return ['Nothing links to these notes yet.', { rows: lonely, empty: 'Every note has a friend.' }];
    },
  });
}
```

**4. Switch it on.** It is in the list in Settings by now. Press the switch, read what it may do and say yes. Then press Cmd K or Ctrl K, type "lonely" and open your page.

**5. Change something.** Atlas asks again each time the files of a plugin change, so the switch goes off after you save. Switch it on once more to see your change. This is on purpose: your yes counts for the files you saw, and there is no way around it, not even for your own plugins.

When something is wrong, the list says what. A `console.log` in your plugin shows up in the browser's developer tools.

Two finished examples are in the same place in Settings. *Forgotten notes* is one command in fifteen lines. *Board* has a page, keeps a value and changes notes.

## manifest.json

| Field | |
| --- | --- |
| `id` | The same as the name of the folder |
| `name` | What people see |
| `version` | Three numbers, such as `1.0.0` |
| `description` | One sentence. Optional |
| `author` | Optional |
| `may` | `["read"]` to read notes, `["write"]` to read and change them. Leave it out if you need neither |
| `atlas` | The oldest version of Atlas it works with. Optional |

## What a plugin can do

`main.js` exports one function. Atlas calls it once with the `atlas` object. Almost every call goes to Atlas and comes back, so write `await` in front of it.

### Commands and pages

| Call | |
| --- | --- |
| `atlas.commands.add({ title, keys, run })` | Adds a command. `keys` is optional: `alt+` and a letter or digit. Atlas's own keys come first |
| `atlas.page({ title, wide, show })` | Gives the plugin one page. `show` returns what is on it |
| `atlas.refresh()` | Shows the page again. Atlas does this by itself after a button was used and after notes changed |

### Notes

| Call | Needs | |
| --- | --- | --- |
| `atlas.notes.list()` | read | All notes without their text: `path`, `title`, `folder`, `area`, `tags`, `tasks`, `links`, `modified` and more |
| `atlas.notes.current()` | read | The note on screen, or `null` |
| `atlas.notes.read(path)` | read | `{ content, rev }` |
| `atlas.notes.links(path)` | read | `{ to, from }`, two lists of paths |
| `atlas.notes.open(path, line)` | read | Shows a note |
| `atlas.notes.onChange(run)` | read | Calls `run` after notes changed |
| `atlas.areas()` | read | The parts of the company: `id`, `name`, `folder`, `purpose` |
| `atlas.notes.create(folder, title, content)` | write | Makes a note and returns it |
| `atlas.notes.save(path, content, rev)` | write | Saves the whole text. Pass the `rev` you got from `read`. If someone changed the note in between, it fails with `error.code === 'changed'` |

### Questions, values and days

| Call | |
| --- | --- |
| `atlas.ui.toast(message)` | A short message at the bottom |
| `atlas.ui.confirm({ title, text, yes })` | `true` or `false`. `yes` is the text on the button |
| `atlas.ui.ask({ title, label, value })` | One line of text, or `null` |
| `atlas.store.get(key, fallback)` | A value you kept |
| `atlas.store.set(key, value)` | Keeps a value in `data.json` in the plugin's folder. Up to 100 KB in all |
| `atlas.day.today()` | Today as `2026-01-31`. Needs no `await` |
| `atlas.day.add(day, count)` | Some days later, or earlier |
| `atlas.day.monday(day)` | The Monday of that week |

`notes.open`, `ui.confirm` and `ui.ask` work only after somebody used a command or a button of your plugin. So a plugin cannot interrupt people while they write.

### What goes on a page

`show` returns a list. Atlas draws it, so your page fits in, works with the keyboard and on a phone, and needs no CSS.

```js
return [
  'Some **Markdown** with a [[Link]].',
  { title: 'Rows', rows: [{ title: 'Acme', detail: 'Called twice', note: 'Sales/Acme.md' }], empty: 'Nothing here.' },
  { buttons: [{ label: 'Count', main: true, run: () => count++ }] },
  { field: 'Name', value: name, change: (value) => (name = value) },
  { field: 'Size', value: size, choices: [{ value: 's', label: 'Small' }], change: (value) => (size = value) },
  { columns: [{ id: 'todo', title: 'To do', rows: [{ id: 'a', title: 'Call Ana' }] }], move: (row, column) => {} },
];
```

A row opens its `note` (at `line`, if you give one), or calls its `run`. With `move`, people can drag rows from column to column or use the arrow keys, and each row needs an `id`.

### Help from your editor

[api.ts](../client/features/plugins/api.ts) describes every call with its types. Copy it next to `main.js` and put this line above your function, and your editor completes the names:

```js
/** @param {import('./api.ts').Atlas} atlas */
```

## What keeps your notes safe

- **Nothing runs without your yes.** A plugin that arrives with a folder from somebody else is off. Your yes is kept on this computer, outside your notes, and counts for this folder and for exactly these files.
- **A plugin runs in a closed room.** It is a worker inside a sandboxed frame. It has no network, no access to the page, to cookies or to files, and it can only talk to Atlas through the calls above.
- **Atlas checks every call** on its own side: the name, the values and what the plugin may do.
- **There is a way back.** Before a plugin changes a note for the first time on a day, Atlas copies it to `.atlas/before-plugins`. After 20 different notes in one window it asks you whether to go on.
- **A plugin that hangs is stopped** after about twelve seconds, and Atlas goes on.

## What it cannot promise

Only switch on a plugin when you trust where you got it. These things stay possible:

- **A plugin that may write can hide a web address in a note.** When you open such a link, or have allowed pictures from the web, the text in that address leaves your computer. On a plugin's own page Atlas never loads pictures from the web, and it shows you the address of a link before it opens.
- **It can write things that are wrong.** Claude may read those notes later and believe them.
- **It can use processor time and memory** for as long as it is on. Atlas only stops one that no longer answers or asks for far too much at once.
- **Its `data.json` is not part of your yes.** Someone who can change your notes folder can change what a plugin remembers, but not what it does.
- **The room is only as tight as your browser.** Keep the browser up to date.
