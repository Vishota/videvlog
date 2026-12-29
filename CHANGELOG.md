# Changelog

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
