## Two files, and nothing is sent

Almanac has no network code and no account. It stores **totals per day**: seconds per language, repository, folder and hour, and counts of edits, saves, files, sessions and commits.

It never stores

- what you type, or the name of a file
- a full path. A repository is its folder's name, and a folder is its path inside the repository
- a list of when you did what

`activity.json` holds what was tracked. `almanac-2.json` holds corrections and imports. With VS Code in a browser, over SSH, in WSL or in a dev container, both files are on that side and not on the computer in front of you.

An export is one readable JSON file with both, and an import shows what it would change before it writes.

Clients, rates and goals are VS Code settings. If you use Settings Sync, VS Code syncs them like any other setting.

**Almanac: Delete all tracked data** deletes both files and every copy Almanac made of them.
