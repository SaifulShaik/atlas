# How this workspace is organised

This folder is the memory of a small company. People read and write it with Atlas and with other Markdown editors. Every note is a plain file. Leave the folder tidier than you found it, and never leave it emptier.

## Where things go

Each area is a folder with a home note of the same name:

- [[Strategy]]: goals, decisions, pricing, fundraising and the plan
- [[Product]]: specs, roadmap, feedback and research
- [[Engineering]]: how it works, bugs, releases and technical choices
- [[Marketing]]: positioning, content, launches and channels
- [[Sales]]: customers, leads, calls, proposals and support
- [[Operations]]: money, legal, tools and routines
- [[People]]: team, hiring, contacts, advisors and investors
- [[Knowledge]]: what we learned from books, articles, the market and our own work

The other folders:

- `Inbox/` takes everything you are not sure about. One idea per note.
- `Daily/` has one note per day, named `YYYY-MM-DD.md`. Add to it, do not rewrite it.
- `Templates/` holds starting points. Copy them, do not change them.
- `Files/` holds pictures, PDFs and other attachments.
- `Playbooks/` inside an area holds jobs that come back. The property `skill` names the Claude skill to use, and the text is the instruction.
- `.atlas/` belongs to the app: settings, drafts and the trash. Leave it alone.

## Notes

- One note, one subject. The file name is the title, so do not repeat it as a heading.
- Every file name is used only once in the whole folder. Search before you make a new note, and add to the old one if it exists.
- Do not use `# ^ [ ] | \ / : * ? " < >` in file names.
- Link with `[[Note name]]`, without the folder and without `.md`. Link the first time a note mentions a customer, a person, a project or a decision that has its own note.
- A new note is linked from at least one other note. The home note of its area is always a good place.
- Properties go between two `---` lines at the top, one per line, as `name: value`.
- Tags are for things that cut across areas, such as `#idea`. Use the ones that are already there.
- Write short, plain sentences. Keep what people said word for word, in quotes, with a name and a date.

## Notes with a type

- `type: subscription` is something that is paid again and again: `price`, `currency`, `every` (week, month, quarter or year), `next` (a date), `owner`, `status` (active, trial or cancelled). It goes into `Operations/Subscriptions/`.
- `type: defect` is something that is wrong: `severity` (1 to 3), `status` (open, fixing or solved), `component`, `next step`. It goes into `Defects/` inside its area.
- `type: event` is something on a day: `date`, `start`, `end`, `place`, `people`, `repeat` (daily, weekdays, weekly, monthly or days such as Mon, Wed), `until`. With `meeting: true` the text of the note is what was said. It goes into `Daily/Events/`.
- `type: routine` is what somebody does on certain days: `starts`, and a list with one step per line, such as `- 06:10-06:40 Walk (15 min) on weekdays`. It goes into `Daily/Routines/`. Do not tick steps for anybody.

## Tasks

- A task is one line: `- [ ] Call the printer due:{{date}} priority:high`. The date and the priority are optional.
- A finished task: `- [x] Call the printer done:{{date}}`.
- Put a task in the note it belongs to. Atlas collects them all by itself.
- Do not tick a task unless you know it was done.

## Always

- When you do not know where something goes, put it in `Inbox/` and say why.
- When two notes say the same thing, tell the person. Do not merge them on your own.
- When you rename or move a note, change every link to it.
- When a number, a name or a date is missing, write that it is missing and add a task to find out.

## Never

- Never delete a note, or text somebody else wrote.
- Never invent numbers, names, quotes or dates.
- Never write passwords, keys or bank details into a note.
- Never send, publish or sign anything. Prepare it and stop there.
