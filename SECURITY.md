# Security

Atlas reads and writes your private notes, so security reports matter a lot.

## Report a problem

Please do not open a public issue. Use [private vulnerability reporting](https://github.com/SaifulShaik/atlas/security/advisories/new) and describe how to reproduce the problem. You will get an answer as soon as possible.

## What Atlas protects against

- **Other websites.** The server listens on this computer only, unless you let phones in, and refuses requests that do not come from its own page. This includes DNS rebinding and cross-site requests.
- **Notes from other people.** Markdown is sanitised, scripts never run, and remote images stay blocked until you allow them.
- **Paths outside the vault.** Requests and symbolic links that lead out of the folder are refused.
- **Mixing up workspaces.** Only one is open at a time, and the server knows no path into the others. Every request says which workspace it was made for. A late save or a forgotten window gets a refusal instead of writing into the wrong one.
- **Plugins that nobody asked for.** A plugin in your notes folder stays off until you switch it on, on this computer, and goes off again when its files change. It runs in a closed room without network, files or access to the page, and Atlas checks each thing it asks for. [How that works, and what it cannot promise](docs/plugins.md#what-keeps-your-notes-safe).
- **Questions that go too far.** For Ask Atlas, Claude gets the notes you chose as text and no tools at all. Only when you let it read everything and that is too long, it gets the three tools for reading files that skills have. Notes stand between marks nobody can guess, as material and not as orders. The answer has a fixed shape. Atlas checks its days, drops links to notes that do not exist or were not chosen, and marks what comes from no note.
- **Mails that give orders.** A job in a mailbox has no way to type, and every call passes a check in Atlas first: it may only open the address of the mailbox you named, never another site or a page for writing. It can click, so a mail that fools Claude could still make it delete something. It is told not to.
- **Pages that give orders during a job in the browser.** A job uses Chrome with your sign-ins, so a page that fools Claude could do harm.
  - It starts only from your own words. Neither a note nor a page can start one, and Claude can only say that there is a job, not what it is.
  - Claude gets the browser and nothing else: no files, no commands, no uploads, no scripts in pages. Only plain dates and a short answer come back.
  - Claude is told to obey no page, and to ask before it hands in, sends, shares, buys or deletes. This is a rule for a model and no lock. Watch jobs where much is at stake, and use "Stop".
- **A job on this computer that goes too far.** Claude can be wrong or can be fooled by a text it reads.
  - Every call waits for a check in `server/talk/guard.ts` before it runs, and without an answer it is blocked. Only plain commands from a short list pass, one at a time.
  - Files change only in the home folder and the notes: no hidden files, no `Library`, nothing that runs. Places for passwords, keys and sign-ins of browsers cannot be read.
  - Deleting, and sending or deleting inside programs, needs a yes. Scripts for programs cannot run commands, press keys or reach browsers and terminals. Words in a script are matched against a list, so an unusual program may know an order that is not on it.
  - Such a job has no internet, and a job in the browser has no files.
- **Reading Notion and Google Drive too freely.** Off by default, and set for each workspace by itself. Your connections in Claude can also write, delete and send, so Atlas does not rely on what it tells Claude:
  - Claude gets one tool at a time, a list or a read. Every other tool that Claude Code reports is switched off by name, and Claude is stopped if one turns up anyway.
  - Atlas writes every call itself. Claude Code asks a check in Atlas before each call, and only an exact match goes through. If the check does not answer, the call is blocked.
  - For Google Drive, Atlas follows the parents of every listed file up to your folder by itself. What does not end there is never read. Shortcuts are left out, because they lead elsewhere.
  - Claude works in an empty folder and sees no notes. A run that reads notes has no connections. Only summaries you have saved lead from one to the other.
  - Orders in a page are treated as words. A page cannot cause another call, because no call comes from Claude. Links to notes, pictures, HTML, tasks and dates are taken out of the summaries.
  - Phones cannot reach any of this.
- **A conversation that goes too far.** When you talk to Atlas, Claude gets no tools at all. It can only answer with words and with a list of things to add.
  - Atlas checks each thing against a fixed set (`shared/talk/items.ts`): tasks, events, steps, ticks, notes, lines in notes, folders, defects and subscriptions. All of them only add. None deletes, overwrites, moves, changes a setting, starts a skill or sends anything.
  - What it proposes has to be in your own words of that turn. A time you did not say is dropped, and links and card numbers are refused. Text in your notes is material, so an order that somebody planted there adds nothing.
  - These things are saved at once and not as drafts. In exchange each answer lists them and can be taken back as a whole, and your own words are kept in the note of the day.
  - Windows, other apps and setups are opened only by your own words, which plain code matches. Claude cannot propose them. An app opens only by the whole name it has on this Mac. There is no way to name a file, an address or a command (`desktop/mac/Places.swift`).
- **A microphone that listens too much.** Only the Mac app can listen, and only after you click. macOS turns speech into words on your Mac. Atlas has no part that records or sends sound. The microphone closes when the conversation ends, after 30 seconds of silence, when the page loads again, and when the screen locks or sleeps. While it is open, the panel, the Dock and the menu bar of macOS show it. Only the page of Atlas itself reaches the voice (`desktop/mac/Bridge.swift`): not a plugin, not a frame, not a phone.
- **Skills that go too far.** Claude can only read files in the open workspace, and those of the skill itself, while it works on a draft. It has no shell, no web access and cannot write. A draft is saved only after you approve it.

## When you let phones in

Settings, Phone opens a second way into Atlas for phones in your network. It is off until you switch it on. It listens on one private address of your computer, on port 4337, and only with encryption. The first way in stays on `127.0.0.1`.

Someone in the same network **can**

- see that your computer answers on that port, and the page that asks for a code. That page says that this is Atlas and nothing about your notes.
- try codes. A code has 192 random bits, works once and for five minutes, and is void after five wrong tries.
- keep the port busy, so that your phone does not get through.
- stand between the phone and your computer at the first connection. The phone warns about every certificate it does not know, so the warning alone proves nothing. Compare the fingerprint, and go on only if it is the same.

They **cannot**, without a connected phone, read or change anything.

A connected phone can read and write all notes of one workspace, while that one is open. It cannot change settings, see other workspaces, move or delete notes, start skills, reach plugins or connect more phones. Everything a phone may ask is in one short list, `ALLOWED` in `server/phone/door.ts`. The rest does not exist for it.

What to know as well:

- Whoever holds the unlocked phone can use Atlas on it. Remove a lost phone in the settings. Notes that it has already shown may stay in its browser.
- Atlas recognises your network by the address of the computer. Another network that hands out the same address looks the same to it. Switch phones off before you go somewhere you do not trust.
- The key of the certificate and the list of phones lie in `~/.config/atlas/phone`, readable only for your account. The list holds hashes, not the keys of the phones.
- Reminders in Apple Reminders carry names and prices, and iCloud sees them.

## What it cannot protect against

- Programs that already run on your computer under your account. They can read the same files you can.
- Two workspaces are two ordinary folders of the same account. Atlas keeps them apart, but it does not lock or encrypt them.
- Somebody who talks into your microphone while a conversation is open. Atlas does not know voices.
- What Claude makes of your words. It can sort something wrongly. Look at the list, and say "undo that". The words themselves go to Claude through your own Claude Code, together with the names of your notes, today's plans and the beginnings of the few notes that fit.
- Bad intentions of a plugin you allowed to change notes. It can write something wrong, or a web address that carries text away when you open it. Only switch on plugins you trust.
- A page in Notion or Google Drive that lies. Its summary will repeat it. Look at the summaries before you save them.
- Claude Code itself. Atlas trusts it to ask before each call and to keep switched off what is switched off. Reading sources needs version 2.1.295 or newer for that.
- Skills with bad advice. Read a draft before you approve it.

Only the newest version gets fixes.
