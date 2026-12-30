# AGENTS.md

Almanac is a VS Code extension (`thedevlabs-io.almanac`) that shows how somebody works: time, repositories, languages, hours, goals and client reports. Two promises come before every feature: the numbers are **honest**, and the data **never leaves the computer**.

This repository is public. Keep real client names, private project names, personal addresses and local paths out of code, tests, pictures and commits.

## Layout

```
src/core/       every rule and every number, without VS Code, Node or DOM imports
  presence      what a tracked minute is, and the words for why the clock runs or not
  record read   a day of activity.json, how days combine, and how any old file is read
  extras        what 1.x has no place for: imports and corrections
  transfer      export, import, and how a merge avoids counting twice
  range goals corrections stats review report csv settings
src/storage/    the two files, the lock, and the merge between windows
src/tracking/   VS Code's events turned into signals, and the tick that credits time
src/ui/         *View.ts makes HTML from plain data. screen.ts and panels.ts connect it to VS Code
media/          panel.css and panel.js are the only style and script of every screen
test/           unit tests. fixtures/ was written by released 1.x code
scripts/        smoke test, previews, pictures, fixtures
```

## Rules

1. **Honesty.** `presence.ts` defines a tracked minute: the window has focus, and a person did something in it within the idle time. Nothing else may credit a day.
   - A signal is `human` only when software cannot produce it. Everything else is `machine`: it extends a clock for `MACHINE_GRACE_WINDOWS` idle windows after the last human signal, and never starts one.
   - `window.state.active` starts as true in every new window, so it is not believed until a person was seen, or `ACTIVE_SETTLE_MS` passed.
   - In a browser or a remote window the extension outlives the window by hours, with the last state it was told. So the window is asked something on every tick, and one that does not answer has no focus. What it sends when it is back is not dated, so it is no signal.
   - An interval longer than `SUSPEND_MS` is dropped whole. The computer slept.
   - Every figure on a screen says which days it covers. Tracked time and time added by hand are never one number without saying so.
2. **Privacy.** No network code, ever. Totals per day, never events. No file names, contents, full paths or terminal output. Distinct files are counted with a set in memory.
3. **No lost history.**
   - `activity.json` keeps the format of 1.x (version 2). A 1.x window sets a file with a higher version aside and erases fields it does not know, so new kinds of data go in `almanac-2.json`.
   - Several windows share the files. A window holds only what it has not written, and adds that to the file under the lock. Never write a whole state from memory.
   - Every field of a day only grows. `commits` is read whole from Git, so the larger reading wins.
   - A file that cannot be read is set aside, never written over. A copy is made before the first 2.0 write and before every import.
   - Whose days a file holds is settled by its id. Only a 1.x export, which has none, is judged by its days: every hour, language, kind and folder, never the totals alone. A made-up id for one starts with `unnamed-`.
   - A change to both files is written to `almanac-2.pending.json` first, so that a crash between the two is finished and not left half done.
4. **Explain it.** `explain` in `presence.ts` must always agree with what is credited. A test checks it.
5. **Ids are fixed.** The extension id, command ids and setting ids are in use. Add, do not rename.

## The look

The panels follow **The Dev Labs design** and not the editor's theme: its colours, controls and Geist fonts. The maintainer decided this in 2.0. The icon is Almanac's own, a day dial with the worked hours lit. Do not use the flask: it is the logo of The Dev Labs and of labd, and people mixed them up. `test/look.test.ts` holds the colours, their contrast, and the sizes and weights of text.

- Light or dark comes from the class VS Code puts on the body, never from the operating system.
- Text is light: 400 by default, 500 for controls and labels, 600 for titles and the large figures. Tell things apart with colour, size and space, never with weight.
- High contrast uses the editor's own colours and borders. That is for access, and stays.
- Text on orange is `#0e0e10`. One orange button per area. Charts use orange and neutrals only.
- Colour is never the only sign. Charts have a table, a legend with real values, and a label for a screen reader.
- Everything works by keyboard, at 220 pixels wide, and with motion turned off.

Webview rules: the policy has no `unsafe-inline`, so there are no `style` attributes. A size that depends on data goes through `Sizes`. All text goes through `esc`. A message from a webview is untrusted, and can only run a command that `OPENS` names.

## Working on it

- `npm test` runs the type check and the unit tests. `npm run lint`, `npm run smoke` and `npm audit` must pass too.
- `npm run preview` writes every screen to `dist/preview`, in dark, light and both high contrast themes, with invented data. Serve the repository root over HTTP and look at them after any change to a screen.
- `npm run pictures` draws the icon and the walkthrough again. It needs Chrome.
- No dependencies at run time.
- Comments say why, or what must stay true. No em dashes anywhere.
- Never commit to `main`. Use a branch and a pull request, and update the changelog.
- Before a pull request, have a sub agent read the diff with a skeptical eye, and fix what is real.
- Push back on what does not belong in this extension.
