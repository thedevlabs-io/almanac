# Almanac

How you work in VS Code: days, repositories, languages and hours, counted honestly and sent nowhere.

![A week against the week before it: time in total, by time of day, by repository and by language](media/walkthrough/review.dark.webp)

- **Today** in the sidebar: your time, this repository, your goals, and why the clock is running or not.
- **Goals** for a day or a week, with days off that do not break a streak.
- **A review** of any week or month against the one before it.
- **Client reports** with hourly rates, as CSV or as a page to print.
- **Corrections** by hand, always shown apart from what was tracked.
- **Import and export**, so a new computer can carry on where the old one stopped.

There is no account and no network code.

## What counts

A minute counts when two things are true at once.

1. **This window has focus.** Switch to a browser or a chat and the clock stops at once.
2. **You did something in it** in the last 15 minutes. `almanac.idleMinutes` changes how long, so reading and thinking are not lost.

Typing, scrolling, a terminal, a debugger, a notebook: they are all equal. A day in the terminal is a day of work.

Output from a running command, a task, or an agent that edits your files shows that work goes on. It does not show that you are there. So it extends a clock that you started, up to 30 minutes after you last did something yourself (twice the idle time), and it never starts one. A dev server that prints through your lunch does not bank your lunch.

Time asleep is not counted. A window that VS Code restores at login counts nothing until you use it.

When a figure looks wrong, run **Almanac: Why am I idle right now?**. The sidebar and the status bar say the same.

## Screens

Every screen names the days its figures cover. Choose a week, a month, 52 weeks or your own dates, and step back and forward.

| Dashboard tab | What it answers |
| --- | --- |
| Overview | How much, on which days, and what a day held when you click it |
| Review | What changed since the range before, by repository, language and time of day |
| Where | Which repositories and folders, and which languages |
| When | Which hours and weekdays, and what kept the clock running |
| Corrections | What was added or removed by hand |

A range that is not over is compared with the same days of the one before, so a Wednesday is never held against a whole week.

### Repositories

Time belongs to the Git repository around the folder you opened. Open a monorepo, or one package in it, and both are counted under the same repository, with the folder beneath it.

With two windows on two repositories, an hour is one hour, divided by which window had focus. Turn on `almanac.concurrentProjects` to count each repository in its own window instead. Your day stays one hour, the repositories can add up to more, and every screen where they do says so.

### Goals and streaks

A daily goal, a weekly goal, both or neither. Weekdays and single dates can be days off: they ask nothing of you, and a streak steps over them. What you do on one still counts.

### Corrections

A workshop away from the desk, or a window left open: add or remove the time by hand, with a note. The tracked figures are never edited. Goals and client reports count both and show both. The calendar, streaks, hours and languages are tracked time only.

### Client reports

Give repositories a client with **Set the client for this repository**, and a client an hourly rate. A report lists each client per day, narrowed to the repositories and folders you choose, rounded per day if you like, and always with the exact tracked time beside it. A repository with no client is listed under its own name, and time that no amount includes is named.

A client's amount is all of its billable time at its rate, rounded to the cent once. Each day is rounded by itself, so the days can add up to a few cents more or less, and the report says when they do. In the CSV the cents are placed so that they add up: a day there can be a cent apart from the same day on the screen.

**Export report as CSV** writes a file for a spreadsheet. Names are written so that a spreadsheet shows them and does not run them as a formula. **Save report to print** writes one page that needs nothing else, for paper or for "Save as PDF" in a browser.

## Your data

Everything is in two files in this extension's storage folder on your computer. With VS Code in a browser, over SSH, in WSL or in a dev container, extensions run on the other side, so the files are there: with the server, the distribution or the container, and gone when it is deleted.

- `activity.json`: totals per day. Seconds per hour, language, repository, folder and kind of activity. Counts of edits, saves, files, sessions and your own commits.
- `almanac-2.json`: corrections and imports.

Almanac never stores what you type, file names, full paths, terminal output, commit messages, or a list of when you did what. Days older than `almanac.retentionDays` are deleted.

**Export my data to JSON** writes all of it to one file. **Import data from an export** shows what a file would change before anything is written, and saves a copy of what you have first.

- **Merge** adds what is missing. Importing the same file twice, or files from two computers that already hold each other's days, never counts anything twice.
  A file from Almanac 1.x does not say which computer made it. Almanac works that out from its days, and the preview says what it took it for.
- **Replace** puts the file in place of everything here.

Clients, rates and goals are VS Code settings and are not in an export.

**Delete all tracked data** deletes both files and every copy that Almanac made. Files you exported stay where you saved them.

### Coming from 1.x

Your history is all there, with the same totals. Before 2.0 first writes, it keeps your old file as `activity.before-2.0.json` in the same folder. A window that still runs 1.x can stay open beside one with 2.0, and neither loses what the other counted.

Milestones and the typed against pasted figures are gone from the screens. What 1.x stored for them is still in the file.

## Commands

All of them start with **Almanac:** in the command palette.

| Command | What it does |
| --- | --- |
| Show today in the sidebar | Today, this window, goals and a range |
| Open dashboard | The dashboard |
| Review this week | The dashboard, at the review |
| Open client report | The client report |
| Add or remove time by hand | The dashboard, at the corrections |
| Set goals and days off | Asks for a daily goal, a weekly goal and weekdays off |
| Mark today as a day off, or not | One date off, such as a holiday |
| Set the client for this repository | Who a repository is billed to |
| Set an hourly rate for a client | Used by the report |
| Export report as CSV, Save report to print | The report as a file |
| Export my data to JSON, Import data from an export | Everything stored, out and in |
| Why am I idle right now? | Why the clock runs or does not |
| Pause tracking, Resume tracking | Stops and starts recording |
| Choose how several windows count | Divide time by focus, or count each window |
| Show the introduction | The walkthrough |
| Delete all tracked data | Deletes everything, after asking |

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `almanac.enabled` | `true` | Track at all |
| `almanac.idleMinutes` | `15` | Minutes the clock runs after you last did something |
| `almanac.countTerminal` | `true` | Count the terminal, and output from running commands |
| `almanac.countDebug` | `true` | Count stepping through a debug session |
| `almanac.trackProjects` | `true` | Record repository and folder names |
| `almanac.concurrentProjects` | `false` | Count each repository in its own window |
| `almanac.trackGitCommits` | `true` | Count the commits you authored |
| `almanac.statusBar.enabled` | `true` | Show today's time in the status bar |
| `almanac.goals.dailyHours` | `0` | Hours for a working day, 0 for no goal |
| `almanac.goals.weeklyHours` | `0` | Hours from Monday to Sunday, 0 for no goal |
| `almanac.goals.daysOff` | `[]` | Weekdays off |
| `almanac.goals.datesOff` | `[]` | Single dates off |
| `almanac.streak.minMinutes` | `5` | Minutes that a day needs for the streak |
| `almanac.clients` | `{}` | The client of each repository |
| `almanac.report.rates` | `{}` | The hourly rate of each client |
| `almanac.report.currency` | `USD` | The currency of the rates |
| `almanac.report.rounding` | `none` | Round each client's day up to 15 minutes, 30 minutes or an hour |
| `almanac.retentionDays` | `730` | Days of history to keep |

## What it cannot know

- **Who wrote something.** A paste, a formatter and an agent look the same to an extension. Edits are counted and credited to no one.
- **Whether you were reading or daydreaming.** Fifteen quiet minutes with the window in front count. After that they do not.
- **What you do inside a web page in VS Code**, such as the Simple Browser or these screens. VS Code does not pass that on, so it does not keep the clock running.
- **The first two minutes in a terminal of a new window.** VS Code marks every new window as used, whether it is or not, so that mark is not believed right away. A key or a click in an editor is.

## Requirements

VS Code 1.94 or later. Output from commands is noticed when terminal shell integration is on, which it is by default.

## Licence

[MIT](LICENSE). The Geist fonts ship with their own [licence](media/fonts/LICENSE).
