# Changelog

## 0.2.0

Setup in one command, an alias, and a guide that keeps notes to the point.

- `setup`: saves the tool key where every later run finds it (`~/.config/videvlog/key`, readable by the owner only). Without arguments it asks for the key and waits — the typing is hidden on a terminal, the key is never printed. `setup -k <key>` does the same in one run (the site shows the ready command). The key is checked on the site before it is saved: one that is not accepted is not stored. The projects of the key are listed right after.
- `setup` installs the tool globally (`npm i -g videvlog`) when it was started through npx; without the rights it warns and the key stays saved. `--no-global` skips the install.
- Without a key the tool says how to run setup. The key saved by setup is used when there is no `--key-file` and no `VIDEVOLOG_KEY_FILE`.
- Alias `vlog`: the second `bin` of the package — `videvlog` and `vlog` are the same command after a global install. (`npx vlog` is another package: a logger with that name.)
- Guide: a note is only about the current version — no plans; no project name — the note is shown inside the project; English only. The usage screen and the guide tell how to install the tool for good.
- Staying current (UD-137, card 297): once a day the tool asks the npm registry for the latest version and, when its own is older, warns on stderr with the ready command (`npx videvlog@latest setup` or `npm i -g videvlog@latest`). The answer is kept in `~/.config/videvlog/update-check` for the day; offline — silent. `VIDEVOLOG_NO_UPDATE_CHECK=1` turns the check off. `videvlog update` installs the newest version for a global install.
- Every request to the site carries the version in `x-videvlog-version`: the site knows its minimum and refuses an old tool with a clear message (426 `TOOL_OUTDATED`).
- Exit codes: `7` is new — the tool is too old for the site, or the update did not work.

## 0.1.0

First working version.

- `post`, `retract`, `list`, `projects`, `limits`, `guide`.
- The key is read from a file (`--key-file`, `VIDEVOLOG_KEY_FILE`); `VIDEVOLOG_KEY` works too. A translation tool key is refused.
- The project slug: `-p`, then `VIDEVOLOG_PROJECT`, then `videvlog.json` upward to the repository root.
- A note not in English is published with a warning: devlog notes are not translated.
- The note text from an argument, a file (`--file`) or stdin (`--file -`).
- Exit codes follow the answer of the site: 2 key, 3 not found, 4 not accepted, 5 daily limit, 6 unreachable.

## 0.0.0

The package held the name on npm until the first version.
