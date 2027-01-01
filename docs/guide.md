# Using Atlas

Atlas is a workspace for people who are building a company and have their head full. You write things down. Atlas shows how they hang together, collects the tasks, and tells you what still has no place.

Everything is a plain text file in a folder on your computer. Stop using Atlas tomorrow and you still have every word.

## Three ideas

**A note is a file.** One subject, a clear name, as short as you like.

**An area is a part of the company**, such as Sales or Product. On disk it is a folder. In the brain it is a lobe.

**A link is a line.** When a note about a customer mentions a price, link the two. After a few weeks the brain shows what your company is really busy with, and which corner nobody has touched.

## The first hour

A new workspace starts with almost 50 notes. You do not have to read them. Open **Start here** and do the first task: empty your head for ten minutes.

Each area has a home note with questions to answer, a list to set it up and a small weekly routine. If you do not know what to do next, open an area and take the first open task.

**Company** shows all areas around the brain: how far each one is, what is late and what comes next. Choose an area to see its set-up steps, tasks, notes, playbooks and skills, and press `Escape` to go back. The line at the top takes a new thought. Below the brain you find what waits for you, the last seven days and a log of what happened.

To see what a workspace looks like after a year, run `npm run demo`. It opens an invented company that looks after tower clocks. Play with it as you like, because changes are not kept.

## A day

Atlas opens with the brain. Below it stand the step of your routine that is due, which you can tick right there, and what comes next. The sidebar holds the views for every day. The others are under **More**, which stays open if you leave it open.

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

## Calendar and routine

**Calendar** (`Alt 0`) shows a day, a week or a month: your events, the steps of your routine, tasks with a date and payments. An event is a filled box. A step of the routine has a broken line round it and a box to tick. Tasks and payments stand at the top and say what they are.

- Click an empty time to add an event. Drag one to move it, or pull its lower edge to make it longer. On a touch screen, open it and change the time in the form.
- With the keyboard, select an event and press the up and down arrows to move it by 15 minutes, the left and right arrows for another day, and `Shift` with up and down for its length. `Enter` saves, `Escape` puts it back.
- When you move, change or delete an event that comes again, Atlas asks whether you mean only that day or every time. `Undo` takes back each change.

An event is a note, by default in `Daily/Events`:

```
---
type: event
date: 2026-03-04
start: 10:00
end: 11:00
place: Office
people: [Ana, Ben]
meeting: true
repeat: weekly
until: 2026-06-30
---
```

Only `type` and `date` are needed. Without `start` it is on the whole day, and an `end` before the `start` is on the next day. `repeat` is daily, weekdays, weekly, monthly or days such as `Mon, Wed`. A monthly event on the 31st comes on the last day of a shorter month. `except` lists days it leaves out. With `meeting: true` the text below is the place for what was said, or name another note with `notes: "[[Name]]"`.

**Your routine** is a list of what you do, on which days and when. Choose **Your routine** in the calendar to build it: add steps, put them in order, change times, copy one day to others, and choose a first day that is still to come. Atlas says which steps clash with an event in the next four weeks. It is a note as well, by default in `Daily/Routines`, with one step on each line:

```
---
type: routine
starts: 2026-03-09
---
## Steps

- 06:10-06:40 Run outside (15 min) on weekdays
- 21:00 Read (50 pages)

## Rules

- No phone for the first hour

## To take

- 08:00 Lunch box on Mon, Wed
```

A line is a time, a name, how much in brackets, and the days after "on". Only the name is needed. Without days it is every day.

**Today** shows the routine of the day. A tick is written into the note of that day, under the heading Routine, as `- [x] 06:10-06:40 Run outside (15 min)`. You can add words behind it, after a colon. Next to each step the routine says on how many of its days you did it in the last four weeks, how many in a row, and which day you missed last. It counts from the first day you ticked it. The name is what ties a step to its ticks, so a step with a new name starts to count again.

## Subscriptions

**Subscriptions** (`Alt 8`) shows everything that is paid again and again: what comes next, what it all costs, and which trials end. Totals are kept apart for each currency.

- **Add a subscription** fills in a form. **Paste a list** takes rows from a spreadsheet or a CSV file, and shows what it understood before anything is saved.
- **Paid** moves the date on by one payment. A date you forgot rolls forward on the page only. Atlas does not touch the note until you say it was paid.
- Payments turn up in **Today** a few days before. Choose how many under **Settings, Reminders**, or for one subscription in its form.
- Atlas only keeps notes. It never pays or cancels anything, so cancel with the seller first and then choose **I cancelled it**.

Never write down card numbers or passwords. The form refuses what looks like a card number.

Each one is a note, by default in `Operations/Subscriptions`, or in `Money/Subscriptions` in a personal workspace. You can write them by hand:

```
---
type: subscription
price: 90
currency: GBP
every: month
next: 2026-03-31
status: active
owner: Ana
notice days: 30
---
```

`every` is week, month, quarter or year. `status` is active, trial or cancelled, and for a trial `next` is the day it ends. Also understood: `category`, `link`, `cancel by`, `remind days`, `unused`. What Atlas cannot read it leaves as it is.

## Money

**Money**, in the sidebar under **More**, shows what you spent this week, this month or this year, and what it went to. Type an expense there or say it: "I spent 12 dollars on lunch", "How much did I spend on food this month?", "Check my subscriptions", "Undo that". These sentences are understood on your Mac and use nothing of your Claude plan.

Expenses are lines in one note for each month, in the folder `Money`: `- 2031-04-07 | Lunch | 12.50 CAD | Food`. Atlas picks the kind by the name, and you can change it. Subscriptions are counted apart. Atlas has no access to your bank and never pays anything.

## Fitness

Tell Atlas about yourself once, such as "I'm 20, male, 180 cm and 80 kilos, and I want to get lean". Then talk to it like to a coach:

- **Training.** "Plan my workouts, four days a week." "Give me a different plan and tell me which one is better." "I can't train on Fridays anymore." "What's my workout today?" Two plans are kept side by side, and "Use the other plan" changes over.
- **What you did.** "I did bench press, 60 kilos, 8, 8 and 7." The next time, Atlas says what to aim for.
- **Food.** "What should I eat tomorrow to get lean? I'm in uni and we only have a caf." You get a whole day with amounts, calories and protein. Tell it what is served, and it builds the day from that. "Same food tomorrow" copies the day.

All of it is in **Fitness** under **More**, and in notes you can change by hand, in the folder `Fitness`. Plans are made by Opus at low effort. Atlas works out your calories and protein with a common formula, checks every plan against them, against what you don't eat and against a sensible amount of training, and lets Claude repair what does not fit. The numbers are estimates. It is no doctor, and with pain, an illness or an allergy you should check for yourself.

## Defects

**Defects** (`Alt 7`, called **Things to fix** in a personal workspace) lists what goes wrong in each area, the worst first. Write one in a single line: `Sales, Support: answers take too long !!`. One to three `!` say how bad it is.

With a defect selected, press `1`, `2` or `3` for how bad it is, and `O`, `F` or `S` for open, fixing or solved.

In the brain, an area turns red by how much is wrong in it, and each defect is a red diamond. The list of areas says the number as well. Subscriptions are small frames, and those that are paid soon are larger and have a core. Under **Brain options** you can switch the red off, or show only one of the two.

**Atlas noticed** is a short list of what simple rules found: tasks that are late for more than two weeks, an area where nothing changed for a month, a set-up that stands still, a subscription without an owner or with a date long gone. The rules run on your computer and look only at your notes. **Keep it** makes a defect of it, **Leave it** makes it go away for good.

A defect is a note in `Defects` inside its area, with `type: defect`, `severity` (1 to 3), `status` (open, fixing or solved), `component`, `found` and `next step`.

## Tidying up

Being messy is fine. That is what the inbox is for. Once a week, open **Tidy up** and go through it, one note at a time: which area does this belong to, or can it go? Press `Enter` to take the suggestion, a number for another area, `S` to skip and `Cmd Z` to take a step back. You do not need the mouse.

It also shows loose ends: notes that nothing links to, links that lead nowhere, and notes with nearly the same name. Fix the ones that bother you and choose **Leave it** for the rest: Atlas remembers that in your notes folder, in `.atlas/tidy.json`. A quiet note in a corner is not a mistake.

From Friday to Sunday, **Today** offers a weekly review. It shows what still waits and ends in a note with three things for next week.

## Talking to Atlas

Choose **Talk to Atlas** below the brain, or press `Cmd .` or `Ctrl .` anywhere. Then say or type what is on your mind, in your own words and as long as you like.

From the brain, the conversation gets the whole window. The dots swell while you speak, a wave runs through them while Atlas thinks, and a pulse goes out with its words. When something was saved, a line draws to it and its area lights up. In every other view a small panel opens in the corner instead. `Escape` ends the conversation.

**Beside your other apps.** In the Mac app a little figure waits at the top right of the screen, with its eyes closed. Say "Hey Atlas" and it wakes up and answers next to it, whatever app you are in. A click opens the same box, ready to type, and the microphone button in it lets you talk. The arrows go on in the window of Atlas. Drag the figure to where it suits you. A click with the right button has more, such as showing it only while you talk. You can also choose that in Settings, Talk.

**Clear words work at once**, cost nothing and need no Claude:

- "Open my calendar and meeting notes for today", "Show me tomorrow's calendar", "Open Pricing"
- "Start my day" or "Good morning", "Can I skip the gym?"
- "What's my day?", "What's next?", "What's on tomorrow?", "What do I have to do today?"
- "I did my run", "Remind me to call Ana on Friday", "Put lunch with Ben in my calendar tomorrow at noon"
- "Am I free at 3?", "Did I run today?", "What's left today?"
- "What time is it?", "What can you do?", "Is everything working?"
- "Do I need an umbrella tomorrow?", "What's the weather in Paris?", "What's the news?"
- "What's 18 percent of 240?", "5 miles in kilometres"
- "Undo that", "Stop", "That's all"

**In the Mac app also:** "Set a timer for ten minutes", "Remind me in 20 minutes to check the oven", "Wake me up at 7", "How long is left?", "Cancel the timer", "Turn the volume down", "Volume 30". Atlas says out loud when it is time, also when its window is closed. "Remind me at 5 to call Ana" goes into your calendar and is said out loud at 5. A Mac that sleeps, or on which Atlas is not open, rings for nobody. While it is plugged in, Atlas keeps it awake for whatever rings in the next twelve hours, unless you close the lid.

They are in English for now.

**Start my day.** Say it, or open **Your day** in the sidebar. The whole day stands in one ring of 24 hours: events on the outside, your routine inside, meals as dots, and a hand for now. Around it are what comes up, training, food, routine and tasks. Atlas goes through them one sentence at a time, and lights the part it talks about. A question such as "Can I skip the gym?" lights only that part. All of it comes from your notes and costs nothing.

**Everything else goes to your own Claude Code.** Tell it about your day, and Atlas puts each thought where it belongs: tasks, events, steps of your routine, things to take, lines in a note, new notes and folders, defects, subscriptions. What it saved stands below the answer with links. **Undo** or "undo that" takes back everything from that answer. When Atlas is not sure about a place it uses the inbox and says so. Your own words are always kept in the note of the day, under **Said**.

**Check-ins.** In Settings, Talk you can choose a time in the morning and in the evening. Then a small question waits in the corner. In the evening Atlas asks how the day was, what you did of your routine, what you learned and what is left for tomorrow, and writes it into the note of the day. You can also say "Ask me about my day".

### What Atlas remembers

Say "Remember that I'm allergic to nuts" or "Keep in mind that I like short answers". Atlas keeps it until you say "Forget that I'm allergic to nuts", and uses it in every conversation, in jobs on your Mac, and when it plans your meals and workouts. It can also keep such a thing by itself when you mention it in a longer story, and then it says so. "What do you know about me?" tells you, and Settings, Talk has the list.

All of it is one plain note, **Memory**, with one line for each thing. Jobs on the web never get it, because a page could ask for it. Passwords and card numbers are refused.

### Jobs Atlas does by itself

In the Mac app, say what you want and when: "Every weekday at 8, check my school email for anything new", "Every morning at 7:30, tell me my day", "On Sundays at 10, look for news about telescopes". Atlas does it at that time, shows the answer next to the little figure, and writes it into the note of the day under **Done by Atlas**. When you say "tell me" or "read me", it also says it out loud. The next time it says only what is new.

- It only looks. Without you it sends, buys, clicks and changes nothing, and it writes nothing into your calendar.
- It waits while you talk to Atlas, and behind a locked screen it tells you once you are back. On mute it keeps quiet until you call it.
- Atlas has to be open. A Mac that was asleep catches up for up to four hours.
- "Tell me my day", the weather and the news are free. Everything else uses your Claude plan each time. Eight jobs are the most.
- "What do you do on your own?" lists them, and "Stop checking my school email every weekday" ends one. Settings, Talk has them too, with **Do it now**. They are kept on this computer and not in your notes, so a folder from somebody else cannot start any.

### Research

"Research the best bikes for the city", "Write me a report about battery recycling". Atlas searches the web and reads the best pages, tells you the answer in a few sentences, and puts a report into the folder **Research**. This takes one to five minutes. It lists only pages that it really opened or found, never an address that Claude made up. It uses no browser and none of your accounts, and nothing from your notes goes with it. Claude can still misread a page, so follow the links where it matters.

### Weather and news

Say "My city is Lisbon", or choose it in Settings, Talk. From then on "Start my day" begins with the weather. In the same place you can pick where the headlines come from. The weather is from Open-Meteo, which gets the position of the city and nothing else.

### When something does not work

Ask "Is everything working?" or choose **Check now** in Settings, Talk. Atlas looks at Claude, your folder, the microphone, "Hey Atlas", the sound, Chrome, your phone and the weather, and says what to do. This uses no tokens.

### Out loud, in the Mac app

Choose the microphone in the panel. macOS asks for permission the first time. Talk, and pause when you are done. Talk again to interrupt Atlas. It stops listening when you say "that's all", close the panel, or say nothing for a minute. After that, the panel listens as soon as you open it, until you switch the microphone off there.

It needs macOS 26 and Apple's free speech model for the language of your Mac. If the model is missing, Atlas says so and offers the download. **"Hey Atlas"** is off at first. Switch it on in Settings, Talk to start a conversation without a key. It costs power: macOS keeps about 15% of one processor core busy for as long as a microphone is open. That is why it only waits while the Mac is charging, unless you switch that off. It also rests while the screen is locked, on low power and in calls.

You can say the name in the middle of a sentence, with music or a television on, or right after somebody else. If Atlas does not hear you, look at Settings, Talk: it says whether it is listening right now, and if not, why. **Test whether it hears me** shows what your Mac makes of your "Hey Atlas". When that is wrong, choose "I said Hey Atlas", and Atlas knows it the next time. It keeps those few words on your Mac and nothing else.

In Settings, Talk you can choose the voice. The ones that come with macOS are small. **Get the human voice** loads Kokoro, a free and open source voice that sounds like a person, together with the engine that speaks it. The download is about 330 MB and takes about 400 MB on the disk, and it needs a Mac with an Apple chip. It speaks English, on your Mac and without the internet. It uses about 650 MB of memory while a conversation goes on, and none three minutes later.

### On mute

Say "bye", "goodbye", "talk to you later", "go on mute" or "I'm talking to someone", and Atlas is quiet until you say "Hey Atlas" or open the conversation yourself. "Buy milk. Bye, Atlas" does both. On mute it says nothing by itself. It still says hello when you come home if you said goodbye or that you were going out, but not after "good night", "go on mute" or "I'm talking to someone". A job in the browser goes on, and Atlas tells you about it when you are back.

### Tokens

Settings, Talk shows how many tokens Claude has used for talking and for jobs in the browser: today, in the last days and since Atlas counts. "How many tokens did I use?" tells you. Clear commands use none, and the table says how many answers that were. Typing in the conversation counts like talking. The numbers come from Claude Code and stay on this computer, without any words. Skills and other uses of Claude are not in them.

### Apps and websites

In the Mac app, "Hey Atlas, open Chrome" opens the app. The name does not have to be complete: "Word", "Zoom" and "VS Code" work too. Well-known websites such as YouTube and Gmail open by their names, and "search YouTube for bread" or "google bread recipes" shows what they find. "Open up my calendar" brings the Calendar app of your Mac and the calendar of Atlas, and says what is on. With a screen or something else in the same sentence, only Atlas' own calendar opens.

### Things to do on your Mac

Say what you want changed, and Atlas does it: "Fix the grammar in my essay", "Move the PDFs of biology into one folder", "Change my gym time to six", "Tick off the bank", "Make a note in Apple Notes", "Turn the volume down". It works with the files in your home folder, with your notes in Atlas, and with programs that take orders by script, such as Notes, Reminders, Calendar, Mail, Music, Word and Pages.

- It reads, writes, renames and moves by itself. Deleting and sending wait for your yes. A check in Atlas makes sure of that before every single step, not only a request to Claude.
- "Undo that" puts changed and moved files back, until Atlas is closed, unless you have changed them since. What happened inside another program stays.
- Never possible: other commands, administrator rights, passwords and sign-ins, hidden files, settings of the system, and files that run by themselves.
- A job on your Mac has no internet, and a job in the browser has no files. So no website can reach what is on your computer.
- macOS asks for permission the first time Atlas uses a folder such as Desktop, or another program.

### Which Claude does what

Talking and small jobs run on Haiku, which costs about a fortieth of Opus. Writing, long tasks and clicking through websites run on the newest Opus at low effort. If Haiku cannot do something, and nothing was changed yet, Opus takes over.

### Things to do in the browser

Say what you want done on the web, and Atlas does it in your own Chrome, where you are signed in: "Go through my syllabus and put all my assignments and midterms into my calendar", "Open my most recent assignment", "Write a template for meeting notes into a new Google Doc". It says "On it", shows what it is doing, and tells you when it is done, also with the conversation closed. "Stop" ends it at once.

- It needs Chrome with the extension Claude in Chrome, signed in with the same account as Claude Code. Long jobs use a noticeable part of your Claude plan.
- It opens, reads, fills in and writes by itself. Before it hands something in, sends, shares, buys or deletes, it is told to ask you. It never types passwords: sign in yourself, and say "I'm signed in".
- Claude gets the browser and nothing else: not your files, no commands, no uploads. It is told to follow only you and not what a page says. No such rule is perfect, so watch what it does where much is at stake.
- Dates go into Atlas and into a calendar called Atlas in the Calendar app of your Mac. macOS asks for permission the first time. "Undo that" takes them out of both.

### Your email

Add your mailboxes under **Settings, Talk, Your email**, each with a name such as "school" and its address. There is no password: Atlas reads in your Chrome, where you are signed in. Then ask: "Go through my school email", "Did my professor write back? Look in my school email", "Find my subscriptions in my personal email and write down what I paid".

- It looks only when you ask, and only into the mailbox you name. If you name none, it asks which one.
- What you paid goes to **Money**, and what renews goes to **Subscriptions**, each once. "Undo that" takes it out again.
- It cannot type there, so it cannot write or answer mails, and it can open no other site by its address. It can click, to open a mail, and is told never to delete, send or follow a link. That is a rule and not a lock.
- What it reads goes to Claude through your own Claude Code. Codes and passwords in mails are not read out.
- Outlook opens the account that is signed in in Chrome. Atlas tells you if it is another one.

### When you come home

In the Mac app, Atlas can say hello when your phone comes near. Choose the phone in Settings, Talk, **When you come home**, and how near it has to be. Before you leave, say "Hey Atlas, I'm going out for a run". When you are back, your Mac asks "Hey Ana, how was your run?", and the conversation goes on from there. Without an outing it asks about your day in the afternoon and evening, or just welcomes you back. "I'm back" works too, also without a phone, and "Call me Ana" tells it your name. None of this uses Claude.

- Your Mac listens for the Bluetooth signal of that one phone, for three seconds at a time. It knows no places, keeps no history and sends nothing anywhere. Bluetooth has to be on, on both.
- After an outing it greets you once the phone was away for 3 minutes, otherwise after 20, so that a quiet phone does not count as a return.
- A sleeping Mac notices nobody. While you are out it can stay awake with a dark screen, only while it is charging and for up to 12 hours. A closed lid still puts it to sleep.
- While the screen is locked it only speaks. The microphone opens after you have unlocked it, and only if you talked out loud before.
- The distance is an estimate. Walls and pockets make a signal weaker.

### Windows and screens

The Mac app can put views in windows of their own: "Open my calendar on my monitor", "on the other screen", "on both", "Open today and Pricing side by side", "on the left of my monitor". They come back where they were the next time you start Atlas. With one screen, everything goes there. "Open Safari" opens another app by its name. Atlas cannot choose the screen for other apps.

**Another Chrome profile** opens by a name you give it: "Open my school Chrome". Add it once under Settings, Talk, **Chrome profiles**. macOS keeps Chrome's list of profiles from other apps, so you copy the path from `chrome://version` in that profile. This only opens the window. Jobs in the browser stay in the profile where the Claude extension is connected.

**Setups** open several things with a few words: "When I say work time, open my calendar on the monitor and today's meeting notes here." From then on "work time" is enough. They are listed in Settings, Talk, where you can also write or remove them. Each workspace has its own.

## Ask Atlas

**Ask Atlas**, in the sidebar under **More**, lets Claude work with your notes, without any skill. It needs [Claude Code](https://claude.com/claude-code) on your computer, signed in with your own account. Everything it makes waits under **Waiting for you** until you say yes.

- **Ask a question.** The answer links to the notes it comes from and lists what your notes do not say.
- **Plan a week** or **Plan a month** of marketing. Say which day it starts and how many hours a week you have. You get a goal, ideas for the four stages (get noticed, get interest, get a yes, keep them), a schedule, numbers to watch and a list of what only you can answer. When you save the plan, its tasks have days, so they show up in **Today** and in the reminders on your phone. The next plan offers to take along what you did not get to.
- **Fill in notes.** Lists every note with a question nobody has answered and every playbook. Choose some, or all of an area, and each becomes a draft of its own. An answer has to name the note it comes from, otherwise the question stays open. Your own words are never changed. A playbook stays as it is and is worked through in a new note.

Under **What Claude reads** you choose all notes, one area or single notes. Claude gets the text of those and nothing else. Only when you choose all notes and they are too long to send together, it searches in the workspace by itself. In the brain, choose an area and press **Plan marketing from these ideas** to plan from that area.

Atlas uses the small Claude model unless you choose the large one. Both count towards the limits of your Claude plan. Marketing plans are only in business workspaces.

### Learning from Notion and Google Drive

Atlas can read pages you keep elsewhere and turn each into a short note. It is off until you switch it on, for each workspace by itself.

1. Connect Notion or Google Drive to your Claude account, on claude.ai under Settings, Connectors. Atlas uses that connection and has no password of its own.
2. Open **Settings, Sources**. For Notion, switch it on. For Google Drive, first paste the address of one folder. Atlas reads that folder and what is inside it, and nothing beside it.
3. Choose how many pages to read in one go and press **Learn from Notion** or **Learn from Google Drive**.
4. The summaries wait under **Waiting for you**. Look through them, take the tick off what does not belong, and save the rest together.

The notes land in the folder **Sources**, each with its facts, numbers, decisions, open points and a link to the original. From then on **Ask Atlas** uses them like any other note.

You can stop at any time and keep what was read. Atlas remembers what it has read, also when you discard a summary, so the next time only new and changed pages are read. **Start from the beginning** makes it forget. If a page changes, its note gets a new summary, unless you have worked on that note. Then yours stays and the new one is saved next to it.

What it does not read: tables in Notion, pictures, films, and more than the first 40,000 characters of a very long page. Notion does not say when a page was changed, so Atlas looks again after a day.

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
- go on for ever. Two things are worked on at a time, each for ten minutes at most, and Claude Code ends each one at about $2. Start Atlas with `ATLAS_RUN_BUDGET=0.50` for a lower limit.

Read a draft the way you would read one from a clever stranger. It can be wrong and sound sure, above all with numbers. The notes Claude reads for it are sent to Anthropic, under the terms of your own account. As long as you start nothing with Claude and nothing is switched on under Settings, Phone, your notes stay on your computer.

No skills yet? There is a large free collection under the MIT licence at [github.com/alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills). In Claude Code, add it with `/plugin marketplace add alirezarezvani/claude-skills` and install what you want, or copy single skill folders into `~/.claude/skills`. Claude follows what a skill says, so read one before you install it.

## Business and private life

Each gets a **workspace** of its own: its own folder, settings, tabs and drafts. Only one is open at a time. Search and skills never look into the others.

The name at the top of the sidebar says where you are, with the word Business or Personal next to it. Choose it to switch or to **Add a workspace**. A personal one starts with areas such as Health, Money, Home and Travel, and about 30 notes without any business talk. You can also add a folder that already holds notes.

Atlas saves what you typed before it switches, and asks when a skill is still working. Other open windows follow. The window for a quick thought always says which workspace it saves to.

Rename workspaces under Settings, Workspace. **Take off the list** only removes the entry: the folder and every note in it stay where they are. Atlas refuses a folder that lies inside another workspace or around it, because then the two would share notes.

Next time, Atlas opens the workspace you used last.

## Your phone

Both parts are off until you switch them on under **Settings, Phone**. The switch for reminders counts only for the open workspace.

**Reminders that ring on the phone.** The Mac app can put coming payments, ends of trials and last days to cancel into Apple Reminders, and tasks with a date if you want. They go into a list called "Atlas", or "Atlas Personal" for a personal workspace. iCloud brings them to your iPhone, where they ring also while the Mac sleeps.

- macOS asks once if Atlas may use Reminders. Atlas changes and removes only what it put there itself.
- Names and prices go through iCloud then.
- The Mac app updates the list while it runs, for the next 60 days. Ticking a reminder off on the phone does not change your notes.
- **Also events** and **Also steps of your routine** are switches of their own, and off at first. Those ring at their own time. Steps go in for the next 7 days only, and those without a time are left out.
- After you build the app again, macOS may ask once more.

For another phone or calendar there is **Save calendar file**. It is a copy and does not update itself. Save and import it again when something has changed.

**Atlas on the phone.** Switch on **Let connected phones in**, choose **Connect a phone** and scan the code.

- The phone warns once that it does not know the certificate, because Atlas made it on your computer. Open its details and compare the SHA-256 fingerprint with the one in the settings. Go on only if they are the same.
- It works only while Atlas runs on your computer and both are in the same Wi-Fi. Some guest networks keep devices apart, and then it cannot work.
- A phone sees the workspace it was connected to, and only while that one is open. It can read, write, capture, tick off tasks and your routine, and add events, subscriptions and defects. For everything else use the computer.
- **Remove** in the settings locks a phone out at once. One that stays away for 60 days has to be connected again.
- To get an icon on an iPhone, choose Share, then Add to Home Screen. If Atlas asks for a code there, copy a new link from the settings.

In another network Atlas closes the way in and says so. Do not open it in a café or a hotel.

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
| Switches for the phone, its certificate and the list of connected phones | In the same place, never in your notes folder |
| Settings, drafts and deleted notes | `.atlas` inside that folder |
| Which sources are on, and what was read there | Next to the list of your workspaces, never in your notes folder |
| Skills | `~/.claude/skills`, your Claude Code plugins, and `.claude/skills` inside your notes folder |

Deleted by mistake? Press Undo. Later on, the file is still in `.atlas/trash`.

## Backups and sync

Atlas has no cloud, so a backup is your job. It is an easy one: your workspace is only a folder. Let Time Machine or File History include it.

To work on two computers, put the folder into iCloud Drive, Dropbox or Syncthing, or keep it in a private Git repository. Let one computer finish syncing before you write on the other. If a note changes on disk while you are writing in it, Atlas shows you both versions and you choose.
