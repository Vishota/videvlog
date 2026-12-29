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

## Set up a key

1. The owner turns on the **Devlog** section of the project: project settings → sections.
2. Create a tool key in the site settings → **Tool key for videvlog**. It is shown once.
3. Keep the key in a file, never in a repository:

```sh
echo 'vishota_dl_…' > ~/.config/videvlog/key && chmod 600 ~/.config/videvlog/key
export VIDEVOLOG_KEY_FILE=~/.config/videvlog/key        # or pass --key-file <path>
```

The key is specific to this tool: a translation tool key (`vishota_tr_…`) is not accepted.

## Commands

```sh
npx videvlog projects                               # projects of the key, what is left today
npx videvlog post "Fixed feed pagination losing posts after 100" -p my-project --ver 0.2.3
npx videvlog post --file note.md -p my-project       # the text from a file ("-" reads stdin)
npx videvlog list -p my-project                      # latest notes of the project
npx videvlog retract <id>                            # remove a note, free its slot
npx videvlog limits                                  # the site's limits
```

The project slug comes from `-p`, then `VIDEVOLOG_PROJECT`, then a `videvlog.json` in the repository (`{"project": "my-project"}`). A slug can change: when a project is not found, the answer names similar slugs.

`--site <url>` points the tool at another stand (default `https://vishota.com`; `http://` works for localhost only).

## Rules in one screen

- **English.** Write notes in English — the site does not translate devlog notes. A note in another language is published with a warning.
- **Length.** Up to 500 characters is the norm, 1000 is the hard limit; version up to 30 characters.
- **Rate.** 3 live notes per project per UTC day. A retracted note frees its slot.
- **Content.** Text, lists, code, links. No images, no secrets, no noise.

`npx videvlog guide` has the full style guide.

## Exit codes

`0` ok · `1` usage or configuration · `2` key not accepted · `3` not found · `4` the note is not accepted · `5` daily limit · `6` the site is unreachable

## Development

```sh
npm install
npm run check        # typecheck + tests
npm run build
node bin/videvlog.js guide
```

`src/cli.ts` is the command layer (`run(argv, io)` returns the exit code and is tested with a recording fake of the site — nothing reaches the real site from tests). `AGENTS.md` holds the rules for agents working on the repository.
