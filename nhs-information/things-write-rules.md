# Things 3 write rules — what Claude may and may not do to Ray's tasks

A standing fact. Present tense. If it becomes wrong, edit this file.

## Contents

- The server and its tools
- When the MCP fails, read the log before guessing
- The MCP is the only route
- The MCP cannot delete
- The three iron rules
- What Claude may do
- Who wrote a task
- Someday is Ray's
- Rows Ray cannot see
- The daily-brief standing approval
- The write test
- Which Mac this session reads
- An appointment is not a task
- Naming a task for its layer
- Dates mean something
- Today holds only what must be done today
- What a conflict is
- The Sunday check
- Why the rules exist
- Where this came from

## The server and its tools

The `things` MCP is `mgomes/things-mcp` from GitHub (Ray, 2026-12-13). It
replaced the Python `Things3-MCP-server`, whose macOS "Python would like to
access data from other apps" dialog took Things down on any morning the server
had to start fresh. Ask `get_device_info` which servers are up; do not trust a
list written here.

Skills name the job, not an old tool. The tools, by job:

| Job | Tool |
|---|---|
| Today, Inbox, Upcoming, Anytime, Someday, Logbook, Trash | `things-todos` with `list` |
| Tasks in one project, area or tag | `things-todos` with `project`, `area` or `tag` |
| One task, or a project with its tasks | `things-get` |
| Projects | `things-projects` |
| Areas, tags | `things-areas`, `things-tags` |
| Find by text | `things-search` (`includeCompleted` adds the Logbook) |
| New task | `things-add` |
| New project | `things-add-project` |
| Change dates, notes, tags, project, area | `things-update` |
| Open an item in the Things window | `things-show` |

How it behaves, checked 2026-12-13:

- `things-todos` returns 50 items unless `limit` is set. Its `total` field says
  how many exist; raise `limit` when `total` is larger.
- The Logbook comes newest first and holds completed **and** canceled items;
  the `status` field tells them apart. Items carry no completion date, so read
  the Logbook with a `limit` (about 150 covers a week) rather than a period.
- `things-add` with no `when` puts the task in the Inbox. Always pass `when`
  (`anytime` for undated work) and an `area` or `project`.
- `things-update` changes only the fields passed. `appendNotes` adds a line;
  `notes` replaces them all.

## When the MCP fails, read the log before guessing

The `things` MCP server can fail in ways that look alike from here. Claude sees
only `get_device_info`, which reports `failed` and the server's own last words.
That is not a diagnosis. Claude Desktop's log is
`~/Library/Logs/Claude/mcp-server-things.log`, which Claude cannot read.

The rest of this section was found with the old Python server. Keep it until
the new server shows its own failures.

### Things app is not ready

Every read can succeed while a write fails with `Things app is not ready`.
The MCP is up; the Things **app** is still launching. Wait about thirty seconds
and try the write once more. Only a second failure means Things is unavailable
for the run. Found 2026-09-20, which is why a run tests one write before it
depends on writing (see "The write test").

### The AppleScript permission hang

This is what happened on 2026-09-17, and it is the one to check first.

**A timeout can mean a dialog is waiting on the screen right now.**

**It asks every session.** Confirmed 2026-09-19. Granting the permission once
does not make it stick; a fresh session raises the prompt again, and the first
Things call of every run is the one that trips it. So a timeout on the first
call is the expected case, not an outage. Ray answers the dialog and re-runs.
This is why `daily-brief` touches Things before it reads anything else.

**Count the dialogs: four.** Seen 2026-09-26. Three appear when Claude Desktop
starts, and one more when a run makes its first Things call. Miss any of them
and the server can come up `failed`. So after a restart, stay at the screen
until the first Things call has gone through, not just until the app opens.

The server drives Things through **AppleScript**, so macOS Automation
permission governs it. When the grant is missing, macOS puts up a prompt. The
server blocks until someone clicks it, and the handshake times out at about
sixty seconds. Answer it slowly and you get the timeout even though nothing is
broken.

In the Claude log it looks like this:

```
[things] Server started and connected successfully
[things] Message from client: method="initialize" id=0
[things] error Couldn't start ... Error: Request timed out
```

About sixty seconds between the second line and the third, with the process
alive the whole time. A crash looks nothing like this — it exits, with a
traceback.

**The grant is on the Python interpreter, not on Claude.** System Settings,
Privacy & Security, Automation lists `python3.13` (or whichever version runs
the server), with `Things.app` and `System Events.app` under it. Claude does
not appear. So:

- Reinstalling the server against a different Python starts over with no
  grant, and reproduces this exact hang.
- Running the server by hand in Terminal can go through a different
  interpreter than Claude Desktop uses. That is a misleading test.

Which interpreter: `head -1 ~/.local/bin/Things3-MCP-server`.

**After the permission is settled, quit and reopen Claude Desktop.** The app
does not re-spawn a failed server on its own, so until it restarts the session
still sees `failed`.

### The server never starts

A traceback in the log, or an exit. The usual cause is the server's unpinned
dependency; reinstall with `--with "mcp<2"`.

### Notes

The error line may name `context: 'shared-pool'`, which is the path that serves
Cowork and Code sessions.

Claude cannot debug any of this. `device_bash` sees only the connected folders,
so the logs, the config and Things itself are all out of reach. Claude's job is
to say Things is unavailable, skip every write, and put the held tasks in the
report.

Recorded 2026-09-17. Three runs named three causes — the Things app being
closed, Full Disk Access, and the wrong Python version — and all three were
wrong. The real cause was that the Automation prompt was on screen and was not
clicked within sixty seconds. Say Things is unavailable and stop. Do not name a
cause the log has not shown.

## The MCP is the only route

Claude reaches Things 3 only through the local `things` MCP. Nothing else,
ever. Not the SQLite database, not AppleScript of Claude's own, not a script,
not the x-callback URL scheme, not a copy of the file.

The database file is not reachable anyway — the shell on Ray's Mac sees only
the connected folders — and no one should make it reachable. If an MCP call
fails, the answer is that Things is unavailable this run. It is never to go
around the MCP.

Added 2026-09-12.

## The MCP can delete — Claude never does

`things-delete` moves a task or project to the Trash. **Claude never calls it.**
`things-update` can also set `status` to `completed` or `canceled`; Claude never
completes, and cancels only under "Canceling a task" below. The old server had
no delete tool, so this was once enforced by the tool set. Now the rule alone
stands between Claude and Ray's tasks.

Recorded 2026-09-13. Changed 2026-12-13 for the new server.

## The three iron rules

**1. Claude never deletes anything from Things. Ever.**

Not a task, not a project, not a heading, not a checklist item, not something
Claude created five minutes ago. There is no exception and no "unless."
Deletion is Ray's, alone.

When a task looks wrong but the fix is deletion, leave it and name it in the
report.

**2. Claude never completes a task.**

Not marked off, not rescheduled out of sight. If Ray typed it, it stays until
Ray closes it himself. A task Ray adds to Things must never disappear.

**3. Claude never changes a project's title or area.**

Adding tasks to a project Ray created is fine. Renaming it or moving it is not.

## What Claude may do

- Create tasks and projects, after showing Ray the full proposed list and
  getting a yes.
- When Ray says to just write it — "just update my Things list", "don't ask,
  write it" — that is the yes. Claude writes, then shows the table of what
  landed. It does not stall for a second confirmation he already gave.
- Change dates on future-dated (Upcoming) tasks when the sheet or the
  calendar moved under them. **Never move any task off Today** (see "Today
  holds only what must be done today").
- Edit the notes on a task it created, and on any task whose notes it wrote,
  to correct reasoning that turned out wrong.
- Cancel a task, but only under the rule below.

That is the whole list. Everything not on it is Ray's.

## Canceling a task

The MCP can cancel a task (`things-update` with `status: canceled`). It can also check
one off (`completed`). Rule 2 still forbids checking off. Canceling is allowed
only like this:

- **Ray names the task in the same conversation and says to remove or cancel
  it.** "Remove all the KDP tasks" names them. A task Claude thinks is dead is
  not named.
- **Never during `daily-brief`** or any other run under a standing approval.
  The standing approval covers creating and re-dating, not removing.
- **Every cancel is reported by title** in the reply, so Ray sees what left his
  list.

A canceled task is not deleted. It moves to the Logbook marked canceled, and
Ray can bring it back from there.

Recorded 2026-10-10, Ray. He chose this over never canceling and over letting
Claude cancel on its own judgment, because he does not want tasks leaving
Things by accident.

When Claude cannot tell whether Ray or Claude wrote a task, it is Ray's. Ask,
do not guess.

## Who wrote a task

Things does not record who made a task. Claude marks its own: every note Claude
writes on a task it creates ends with the line `— Claude` (from 2026-11-13 on).
Older Claude tasks show it in their notes: dates explained against the sheet,
`CORRECTED` lines, "Depends on", "From [Template]". Anything else is Ray's — a bare
title, a forwarded email, a note in his words. When unsure, it is Ray's.

Claude never moves a task Ray wrote, and **never moves any task off Today**
(Ray's or Claude's). Ray, 2026-11-13: "As usual, leave things I created alone."
Ray, 2026-12-21: "I don't want you to move Today tasks to any other date. I put
them there for a reason." A task on Today stays on Today and is never asked
about: the daily brief runs unattended and gives no action items (Ray,
2026-12-10).

## Someday is Ray's

Claude does not read Someday and does not write to it. Ray reviews it himself
on a Check Someday task that repeats three months after each completion.

Someday also holds his five `[Template]` projects. That is correct — it is how
a template stays out of Anytime. Template projects are never dated and their
tasks are never counted as open.

Recorded 2026-09-13.

## Rows Ray cannot see

Things keeps hidden copies of repeating projects and their children. The MCP
returns those rows as ordinary undated to-dos. The Things window never shows
them, so Ray cannot open them, date them, or delete them.

Every one of them lacks both a project and an area, and every real task has
one or the other. That test is the only way to tell them apart. Never name one
in a report — it is work Ray has no way to act on.

Found 2026-09-13, when a sweep of undated tasks returned about a hundred rows
Ray could not find in Things. None were in the trash.

## The daily-brief standing approval

The `daily-brief` skill writes without asking, every run. Ray runs it at his
desk each morning and expects the list to be correct when it finishes. It
creates tasks and moves dates on its own authority. It still never deletes,
never completes, and never cancels.

This is the only standing approval. Every other thread shows Ray the proposed
list first.

## The write test

`daily-brief` and `physics-lesson-tasks` prove Things accepts writes before they
depend on it. **Use `things-update` with `when` set to the task's current start
date.** Nothing changes, and every task on Today has a start date.
Pick a task whose start date is today or later. A past start date appears to be
reset to today by the write: on 2026-10-16 the test moved an overdue task from
10/14 to 10/16. Today lists overdue tasks too, so check the date first.

Do not use `notes` for this. A task with no notes has nothing to set it back to,
and an empty `notes` value cannot be sent — the call fails before it reaches
Things. Found 2026-09-21.

**Pick the task from a Today read made in the same run, and only after
that call returns.** Never reuse a task id from an earlier run or from memory,
and never fire the write test in parallel with the read. A task Ray has checked
off since then is no longer open, and setting `when` on it appears to reopen
it. On 2026-10-11 a write test aimed at a remembered id left "Grade the 2.3
lab — Red 2" open after Ray had checked it off, and he had to check it off
again.

## Which Mac this session reads

A Cowork session reads Things on whichever Mac it is linked to — usually the home
Mac. Ray often works from the school laptop. A change he makes there reaches the
home Mac only when Things Cloud syncs, so for a while the session reads the old
list.

When Ray says a task is gone, it is gone. Do not argue from a read, and do not
raise it again that run. Found 2026-09-22.

## An appointment is not a task

A meeting on Ray's calendar is already handled. He accepted it, it has a time,
and it will happen. It does not need a task, and inventing prep for it is how a
list fills with work nobody asked for.

An appointment earns a task only when it displaces something dated, and then
the task is the displaced work's new date, not the meeting.

Visitors are the easy case to get wrong. Someone coming to see a class or a
club during its normal meeting costs no extra time and usually needs nothing
done. Do not write "have something ready" against it. If Ray wants to prepare,
he knows.

Recorded 2026-09-19. A daily-brief run turned a MathWorks visit to RoboNatick
into a prep task, having first called it a conflict on the grounds that it
overlapped the club it was visiting.

## Naming a task for its layer

**Build** means the source does not exist. **Deploy** means it exists in the
vault and not in Drive. **Print** means it is deployed and needs paper.
**Schedule** means it exists everywhere and is missing from the sheet. See
`course-material-layers.md`. A task named for the wrong layer sends Ray to
remake something he already has.

## Dates mean something

A date on a task is a commitment to do it that day, not a way to keep it from
being forgotten. A task that slips past its date means either the date was
wrong or the work is sliding, and both are worth knowing the day it happens.

A deadline is not a date. A deadline with no start date has no mechanism for
beginning the work in time to finish it, so it surfaces on the day it is
already too late.

An undated task inside a project is correct. The tasks in a repeating project
sit undated until the project goes active.

Recorded 2026-09-13.

## Today holds only what must be done today

Ray's Today list is the list of things he NEEDS to do that day. Nothing else
goes on it. A day he is doing nothing shows an empty list.

**The test for every task: if this is not done today, what breaks, and how
badly?** Priority is measured by how much it hurts Ray if the task is not done.

- **It hurts today.** The task gets today's date. Printing a worksheet the
  class uses tomorrow is the shape.
- **It hurts on a later day.** The task gets that later day as its start date,
  not an earlier one. Never date a task early "so there is time", and never
  pull one earlier because the days before its deadline look full.
- **It never hurts.** The task gets no date. It sits in Anytime, where Ray
  picks it up when he has the time and the energy. A survey he may skip is
  the shape.

Never date a task so that it "shows up". A date that is not a must-do day is
how Today fills with work Ray cannot do, and a full list on an empty day
teaches him to stop trusting the list.

A day Ray is away gets no tasks. These dating rules govern **creating new
tasks** and **re-dating future (Upcoming) tasks** when the sheet or calendar
changes. **Never move any task off Today to another date or to Anytime — not
even a Claude-created task or an overdue task.** Ray often pulls future tasks
onto Today (or leaves them from the day before) because he intends to do them
today (Ray, 2026-12-21: "I don't want you to move Today tasks to any other
date. I put them there for a reason.").

When Today has more block-cost work than blocks, leave the dates where they are
and tell Ray in one line which day is over-full. He picks what moves.

Corrected 2026-10-04. The first version said to work the must-do day out from
the free blocks before the deadline. That put a build on a Sunday that was not
due until Tuesday, and Ray asked why it was on his list.

Recorded 2026-10-03, stated by Ray.

**Tasks left on Today stay on Today.** Superseded the 2026-11-01 / 2026-11-13
auto-move rule on 2026-12-21: moving Claude tasks off Today caused items Ray
had intentionally placed there to disappear from his Today list. Leave every
task on Today untouched and never ask about it in the daily brief (Ray,
2026-12-10, 2026-12-21).

## What a conflict is

Two tasks on the same day is not a conflict. Neither is a full day, an evening
appointment, or a deadline that is merely close. Do not name any of those.

A conflict is one of these:

- A hard deadline with no usable block left before it.
- An appointment that eats the only block a dated task could have used.
- Two jobs needing the same 80 minutes or the same room, where neither can move.

When there is one, say what collides and which side has slack. Ray picks.

Moved here from the `daily-brief` skill on 2026-10-09, to keep that skill under
Anthropic's 500-line guideline.

## The Sunday check

Run by `daily-brief` on Sundays only. Read the Anytime list and `things-projects` and
build two lists.

**Open items only** (Ray, 2026-12-06). The old server's Anytime read also
returned trashed and canceled items. Keep the check: drop anything whose
`status` is not `open`, and anything that also appears in the Trash list. Trashed or
canceled work is never named in a report.

**Undated projects** — a project with no start date. A deadline does not count
as a date (see "Dates mean something"); print the deadline beside the project
when it has one, because those are the urgent entries. Skip:

- Any project in Someday, and every `[Template] ...` project. Someday is Ray's.
- Any project tagged `Repeating`. Things owns the date on those, not Ray.
  Nothing else in the data tells a paused repeating project from a neglected
  one, so an untagged repeater keeps appearing until Ray tags it.
- Any project whose own tasks carry dates. An undated project running dated
  work already has a mechanism. `Unit 01 Kinematics Exam` is the shape — no
  start date on the project, thirty dated tasks inside it.

The line to Ray is "date it or move it to Someday." Never do either for him.

**Loose undated work** — a to-do with no start date, an area, and no project.
An undated task inside a project is correct and is never flagged.

Anything with neither a project nor an area is a hidden row Ray cannot see.
Never name it (see "Rows Ray cannot see").

Moved here from the `daily-brief` skill on 2026-10-09.

## Why the rules exist

Nothing enforces them. Cowork has no read-only tier, so these sentences are
most of the protection. Unlike the Obsidian vaults there is no git undo, and
unlike Google Calendar the connector is not scope-limited.

Ray's trust in Things depends on it holding what he puts in it. A task that
vanishes costs more than a task Claude never created.

## Where this came from

Ray, 2026-09-07. Tightens the earlier posture in DECISIONS 2026-09-06, which
barred Claude from writing to Things 3 at all. Writing is now allowed with
Ray's approval; destroying Ray's own entries is not.

Changed 2026-09-10: the "just write it" exception, the project-editing limit,
and the layer naming rule.

Changed 2026-09-11: the daily-brief standing approval, the blanket no-delete
rule, and permission to move dates on Ray's own tasks.

Changed 2026-09-12: use only the MCP, and never delete anything. The old file
said "Claude may delete or edit tasks Claude created" in the permissions list
while rule 3 said never delete any task — a contradiction that left a thread
room to argue itself into a deletion.

Changed 2026-09-13: Someday handed to Ray, the hidden rows recorded, the
absence of a delete tool recorded, and the meaning of a date written down.

Changed 2026-09-17: recorded the AppleScript permission hang and how to tell
it from a server that never starts.

Changed 2026-12-13: the server is now `mgomes/things-mcp`. Tool map added, the
delete rule rewritten for a server that has a delete tool.

Changed 2026-12-21: never move any task off Today (Ray's or Claude's). Ray puts
tasks on Today on purpose; dating rules apply to new and future-dated tasks
only.

Moved here from Google Drive `FACTS/` on 2026-09-16. Things 3 runs on both of
Ray's Macs, so these rules have to travel with him. Drive does not. See
`teaching-schedule.md`, "Why this file is here and not in Drive".
