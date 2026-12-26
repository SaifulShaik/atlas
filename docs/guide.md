# Using Atlas

Atlas is a workspace for people who are building a company and have their head full. You write things down. Atlas shows how they hang together, collects the tasks, and tells you what still has no place.

Everything is a plain text file in a folder on your computer. Stop using Atlas tomorrow and you still have every word.

## Three ideas

**A note is a file.** One subject, a clear name, as short as you like.

**An area is a part of the company**, such as Sales or Product. On disk it is a folder. In the brain it is a lobe.

**A link is a line.** When a note about a customer mentions a price, link the two. After a few weeks the brain shows what your company is really busy with, and which corner nobody has touched.

## The first hour

A new workspace starts with about 45 notes. You do not have to read them. Open **Start here** and do the first task: empty your head for ten minutes.

Each area has a home note with questions to answer, a list to set it up and a small weekly routine. If you do not know what to do next, open an area and take the first open task.

**Company** shows all areas around the brain: how far each one is, what is late and what comes next. Choose an area to see its set-up steps, tasks, notes, playbooks and skills, and press `Escape` to go back. The line at the top takes a new thought. Below the brain you find what waits for you, the last seven days and a log of what happened.

To see what a workspace looks like after a year, run `npm run demo`. It opens an invented company that looks after tower clocks. Play with it as you like, because changes are not kept.

## A day

Open **Today** in the morning. It shows what is late and what is due. Do one of those things before you read your mail.

When a thought turns up, press `Cmd J` (`Ctrl J` on Windows and Linux), type it and carry on. It lands in the inbox. A line such as `- [ ] call Ana friday` becomes a task with a day, and a list of thoughts can be saved as one note each. You can also drop in text files, pictures or a whole folder of old notes.

In the evening, open today's note with `Alt D` (`Option D` on a Mac) and write two lines: what moved, what is stuck.

To get anywhere fast, press `Cmd K` or `Ctrl K` and type a few letters.

## Writing and linking

Notes are Markdown. A line that starts with `##` is a heading, a line that starts with `-` is a list, and `**two stars**` make text bold.

Type `[[` to link to another note and choose it from the list. You may link to a note that does not exist yet. Click the link later and Atlas offers to create it. Rename a note, and the links to it change as well.

Use a tag such as `#idea` for things that turn up in every area. A handful is enough.

## Tasks

A task is a line in a note, wherever you happen to be writing:

```
- [ ] Ring the printer due:2026-03-06 priority:high
```

The date and the priority are optional. Leave the task where it belongs, for example in the note about the customer. Tick it in Today and it is ticked in the note.

## Tidying up

Being messy is fine. That is what the inbox is for. Once a week, open **Tidy up** and go through it, one note at a time: which area does this belong to, or can it go? Press `Enter` to take the suggestion, a number for another area, `S` to skip and `Cmd Z` to take a step back. You do not need the mouse.

It also shows loose ends: notes that nothing links to, links that lead nowhere, and notes with nearly the same name. Fix the ones that bother you and choose **Leave it** for the rest: Atlas remembers that in your notes folder, in `.atlas/tidy.json`. A quiet note in a corner is not a mistake.

From Friday to Sunday, **Today** offers a weekly review. It shows what still waits and ends in a note with three things for next week.

## Skills and playbooks

If you use Claude Code, Atlas finds the skills you have installed and sorts them into your areas. Sorted wrongly? Open the skill and choose another area. **Use this skill** asks what it should do and with which note, and the draft lands under **Waiting for you**.

A **playbook** is a note that says which skill to use and what to do. The starter has some, such as planning a week or testing a price. Change them, or press **Save as a playbook** on a skill to start your own:

```
---
skill: weekly-review
---
Read the daily notes of the last seven days and ...
```

What a skill can do in Atlas:

- read your notes and its own files
- draft a new note, or a change to an old one

What it cannot do:

- change, move or delete a note. Every draft sits under **Waiting for you** until you say yes.
- use the internet, run programs or send anything. Scripts that come with a skill are never run.
- go on for ever. Two skills work at a time, each for ten minutes at most, and Claude Code ends each one at about $2. Start Atlas with `ATLAS_RUN_BUDGET=0.50` for a lower limit.

Read a draft the way you would read one from a clever stranger. It can be wrong and sound sure, above all with numbers. The notes Claude reads for it are sent to Anthropic, under the terms of your own account. As long as no skill runs, your notes stay on your computer.

No skills yet? There is a large free collection under the MIT licence at [github.com/alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills). In Claude Code, add it with `/plugin marketplace add alirezarezvani/claude-skills` and install what you want, or copy single skill folders into `~/.claude/skills`. Claude follows what a skill says, so read one before you install it.

## Business and private life

Each gets a **workspace** of its own: its own folder, settings, tabs and drafts. Only one is open at a time. Search and skills never look into the others.

The name at the top of the sidebar says where you are, with the word Business or Personal next to it. Choose it to switch or to **Add a workspace**. A personal one starts with areas such as Health, Money, Home and Travel, and about 30 notes without any business talk. You can also add a folder that already holds notes.

Atlas saves what you typed before it switches, and asks when a skill is still working. Other open windows follow. The window for a quick thought always says which workspace it saves to.

Rename workspaces under Settings, Workspace. **Take off the list** only removes the entry: the folder and every note in it stay where they are. Atlas refuses a folder that lies inside another workspace or around it, because then the two would share notes.

Next time, Atlas opens the workspace you used last.

## Bringing your Obsidian vault

Start Atlas with the folder:

```
npm start -- ~/path/to/your/vault
```

Or add it as a workspace, from the name at the top of the sidebar.

Atlas makes areas out of your fullest folders. It adds a hidden folder called `.atlas` and leaves your notes as they are. You can keep both apps open. What you save in one shows up in the other a moment later.

Links, tags, properties and tasks work as you know them. Anything that needs an Obsidian plugin shows up as plain text.

## Plugins

Plugins add commands and pages. Open Settings, then Plugins, and add an example: *Board* shows your tasks in three columns, *Forgotten notes* opens a note you have not touched for a long time. A plugin stays off until you switch it on, and Atlas tells you before what it may do.

With a little JavaScript you can [write your own](plugins.md) in about ten minutes.

## Where things are

| What | Where |
| --- | --- |
| Your notes | `~/Atlas`, or the folder you chose |
| The list of your workspaces, and which plugins are on | `~/.config/atlas`, or `%APPDATA%\atlas` on Windows |
| Settings, drafts and deleted notes | `.atlas` inside that folder |
| Skills | `~/.claude/skills`, your Claude Code plugins, and `.claude/skills` inside your notes folder |

Deleted by mistake? Press Undo. Later on, the file is still in `.atlas/trash`.

## Backups and sync

Atlas has no cloud, so a backup is your job. It is an easy one: your workspace is only a folder. Let Time Machine or File History include it.

To work on two computers, put the folder into iCloud Drive, Dropbox or Syncthing, or keep it in a private Git repository. Let one computer finish syncing before you write on the other. If a note changes on disk while you are writing in it, Atlas shows you both versions and you choose.
