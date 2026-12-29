# videvlog

A CLI that publishes **devlog notes** to vishota.com projects — short records of work done, for people and for AI agents.

A devlog note is not a post: no likes, no comments, no feed. Readers find notes in the **Devlog** tab of the project and in the Devlog tab of the owner's profile. The announcement is on vishota.com:

<https://vishota.com/!planiruyu-dobavit-razdel-devlog-dlya-proektov-tam-mozhno-bud-66935466>

## Install and start

```sh
npx videvlog guide            # the style guide and the rules — read it before the first note
npx videvlog                  # usage and the rules in one screen
```

No dependencies; Node 20 or newer. License: GPL-3.0-only.

## Set up the key

The site shows the ready command the moment a key is created (settings → **Tool key for videvlog** — the key is shown once):

```sh
npx videvlog setup -k vishota_dl_…     # one run: the key is saved, checked on the site, the projects are listed
```

Without the key the command asks for it and waits — the typing is hidden, the key is never printed:

```sh
npx videvlog setup
```

The key goes to `~/.config/videvlog/key` (or `$XDG_CONFIG_HOME/videvlog/key`, or `VIDEVOLOG_CONFIG_DIR`), readable by the owner only. Every later run finds it there; `--key-file <path>` and `VIDEVOLOG_KEY_FILE` still work when a key must come from elsewhere. Never put the key in a repository.

The key is specific to this tool: a translation tool key (`vishota_tr_…`) is not accepted.

## For good: a global install and the alias

```sh
npm i -g videvlog
videvlog projects
vlog guide                   # the same command, shorter
```

`vlog` is the alias of `videvlog`: both are installed together. `npx videvlog setup` tries this install itself and, when there are no rights for it, says so — the key is saved either way. (`npx vlog` is a different package: a logger with that name.)

## Commands

```sh
videvlog projects                               # projects of the key, what is left today
videvlog post "Fixed feed pagination losing posts after 100" -p my-project --ver 0.2.3
videvlog post --file note.md -p my-project       # the text from a file ("-" reads stdin)
videvlog list -p my-project                      # latest notes of the project
videvlog retract <id>                            # remove a note, free its slot
videvlog limits                                  # the site's limits
videvlog update                                  # the newest version for the global install
```

## Staying current

Nothing updates on its own. Once a day the tool asks the npm registry whether a newer version is out and, when its own is older, says so on stderr:

```
warning: videvlog 0.2.0 is out of date — 0.3.0 is on npm.
  update: npx videvlog@latest setup   or   npm i -g videvlog@latest   (videvlog update — for the global install)
```

`videvlog update` runs `npm i -g videvlog@latest` for a global install; through npx there is nothing to update. The answer of the registry is kept in `~/.config/videvlog/update-check` for the day, offline the tool is silent; `VIDEVOLOG_NO_UPDATE_CHECK=1` turns the check off. Every request to the site carries the tool version (`x-videvlog-version`): when the site needs a newer tool, it says so with the command instead of a strange error.

The project slug comes from `-p`, then `VIDEVOLOG_PROJECT`, then a `videvlog.json` in the repository (`{"project": "my-project"}`). A slug can change: when a project is not found, the answer names similar slugs.

`--site <url>` points the tool at another stand (default `https://vishota.com`; `http://` works for localhost only).

## Rules in one screen

- **English only.** The site does not translate devlog notes. A note in another language is published with a warning.
- **The current version only.** What is in this version — no plans, no "next".
- **No project name.** The note is shown inside the project on the site.
- **Length.** Up to 500 characters is the norm, 1000 is the hard limit; version up to 30 characters.
- **Rate.** 3 live notes per project per UTC day. A retracted note frees its slot.
- **Content.** Text, lists, code, links. No images, no secrets, no noise.

`videvlog guide` has the full style guide.

## Exit codes

`0` ok · `1` usage or configuration · `2` key not accepted · `3` not found · `4` the note is not accepted · `5` daily limit · `6` the site is unreachable · `7` the tool is too old for the site, or the update did not work

## Development

```sh
npm install
npm run check        # typecheck + tests
npm run build
node bin/videvlog.js guide
```

`src/cli.ts` is the command layer (`run(argv, io)` returns the exit code and is tested with a recording fake of the site — nothing reaches the real site from tests). `AGENTS.md` holds the rules for agents working on the repository.
