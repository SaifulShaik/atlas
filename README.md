# Atlas

A workspace for people who are building a company and have their head full. Your notes are plain Markdown files on your own computer. Atlas shows them as a brain, collects the tasks in them, helps you tidy up, and lets your Claude skills write drafts that wait for your yes.

![The brain view: a dotted brain, with every note as a coloured point in the area it belongs to, and red where something is wrong](docs/images/brain.png)

## Try it

You need [Node 22.18 or newer](https://nodejs.org) and Git.

```sh
git clone https://github.com/SaifulShaik/atlas.git
cd atlas
npm install
npm run demo
```

This opens the invented company you see in the pictures. Click on anything, because changes are not kept.

For your own notes, run `npm start`. They live in `~/Atlas`. After that, `npm start` opens the workspace you used last. To use another folder, such as an Obsidian vault, run `npm start -- ~/path/to/folder`.

### As a Mac app

`npm run app` builds `dist/mac/Atlas.app`, with a window and an icon of its own. Drag it into Applications. It needs Xcode's command line tools to build and Node to run. Quitting the app stops Atlas. Run `npm run app` again after an update.

## What it does

**Shows how things hang together.** Each area of the company is a part of the brain, and each note is a point in it. Choose a note to see what it is linked to.

**Gives you a framework to start from.** A new workspace has eight areas, each with questions to answer, a list to set it up, a weekly routine and templates.

**Keeps the mess in one place.** Press `Cmd J` or `Ctrl J` anywhere to write down a thought. Tidy up then goes through the inbox one note at a time and may suggest an area. You decide. Every step can be undone.

**Listens when you talk.** Press `Cmd .` and say or type what is on your mind. Atlas splits it into tasks, events, steps of your routine and notes, puts each where it belongs and tells you what it did. "Undo that" takes it back. It answers "What's next?" and opens "my calendar and meeting notes for today" at once and without Claude. In the Mac app you can talk out loud, and views open on the screen you name. Your voice never leaves your Mac. [How that works](docs/guide.md#talking-to-atlas).

**Starts your day.** Say "Start my day". The whole day stands in one ring of 24 hours, with training, food, routine and tasks around it. Atlas goes through it one sentence at a time and lights the part it talks about. It also answers "Am I free at 3?", and in the Mac app it sets timers, alarms and the volume. None of this needs Claude.

**Remembers, looks out and looks up.** "Remember that I'm allergic to nuts" holds in every conversation from then on. "Every weekday at 8, check my school email for anything new" makes Atlas do that by itself, and it only looks. "Research the best bikes for the city" gives you a note with sources that were really read. "Do I need an umbrella tomorrow?" and "Is everything working?" need no Claude. [More about these](docs/guide.md#what-atlas-remembers).

![Your day: a ring of 24 hours with events and routine, and the training card lit while Atlas talks about it](docs/images/day.png)

**Waits beside your other apps.** In the Mac app a little figure sleeps at the top right of the screen. Say "Hey Atlas" or click it, and it asks what it can do for you, right there. The app you are in keeps the keyboard.

![The little figure at four moments: it asks what it can do, listens, answers, and works on something](docs/images/figure.png)

**Collects your tasks.** A task is a line in any note, such as `- [ ] Ring the printer due:2027-03-05`. It turns up in Today when it is due. In the capture window you can type `friday` instead of the date.

**Coaches you.** Plan a week of training, compare two plans, log your sets, and get a day of meals that fits what your cafeteria serves.

**Knows what you pay for and what is wrong.** Say what you spent, or let it find receipts in a mailbox you name. Subscriptions remind you before a payment or the end of a trial. Defects turn their area of the brain red until they are solved.

**Ask Atlas.** Plan a week or a month of marketing from your ideas, let the open questions in your notes and playbooks be answered from the other notes, or just ask. Every answer names the notes it comes from, and every plan has days that show up in your tasks. It runs through your own Claude Code.

**Learn from Notion and Google Drive.** If you switch it on, Claude sums up your pages there, or those of one Drive folder, as notes with a link to the original. It only reads, and you look at the summaries before they are saved.

**Works with your Claude skills.** Atlas finds the skills you have in [Claude Code](https://claude.com/claude-code) and sorts them into your areas. A skill reads your notes and writes a draft. Nothing is saved until you approve it. Atlas comes without skills. The guide [says where to find some](docs/guide.md#skills-and-playbooks).

**Keeps business and private life apart.** Each has a workspace with its own folder, and only one is open at a time. [How that works](docs/guide.md#business-and-private-life).

**Holds your days together.** A calendar with your events, and a routine you build step by step and tick in Today. Both are plain notes.

**Reaches your phone, if you want it to.** On a Mac, payments and dated tasks can go into Apple Reminders, which rings on your iPhone. You can also open Atlas itself on a phone in the same Wi-Fi, after connecting it once with a code. Both are off until you switch them on. [How that works](docs/guide.md#your-phone).

**Can be extended.** [Write a plugin](docs/plugins.md) with a page or a command of its own. Plugins run in a closed room, and only after you switch them on.

![The company view: the brain in the middle, with progress and next tasks of all eight areas around it](docs/images/company.png)

![A note with its links, and the notes that link to it at the side](docs/images/note.png)

## Your notes stay yours

- Everything is a text file in a normal folder. You can open the same folder in Obsidian or any editor at the same time.
- There is no Atlas account, no Atlas cloud and no tracking. Atlas only answers to your own computer, and to phones you have connected if you switch that on.
- If you use Apple Reminders, the titles and amounts of those reminders go through iCloud.
- Atlas brings no AI of its own and no key. Everybody who installs it signs in to Claude Code with their own Claude account.
- If you name a city for the weather, Open-Meteo gets its position. If you pick sources for the news, Atlas loads their headlines. Both are off at first.
- When you talk to Atlas, ask it or run a skill, your words and the notes Claude reads are sent to Anthropic through your own Claude Code account, and count towards its limits.

[What Atlas protects you from, and what it cannot](SECURITY.md)

## Good to know

Atlas is young. Its tests run on macOS, Windows and Linux, and the browser tests use Chrome. Safari and Firefox are untested. Some things Obsidian has are missing: split view, footnotes, maths and diagrams.

To update, run `git pull`, `npm install` and `npm start`.

## Read more

- [Using Atlas](docs/guide.md)
- [Writing a plugin](docs/plugins.md)
- [How Atlas is built](docs/architecture.md)
- [How it should look and sound](DESIGN.md)
- [How to help](CONTRIBUTING.md)

## License

[MIT](LICENSE)
