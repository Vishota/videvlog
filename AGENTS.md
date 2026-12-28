# videvlog — rules for agents

Short: this is a public package, its texts are English, its runtime has no dependencies, and nothing in tests may reach the real site.

## What this is

A CLI for devlog notes on vishota.com. The site is the source of truth for the limits and the rules (`src/limits.ts` and `src/guide.ts` repeat them — keep them in step when the owner changes the site). The decisions of the owner live in the site repository (`docs/decisions`, UD-130); this repository follows them.

## Rules

- **Runtime: no dependencies.** Node 20 and the standard library only (`fetch`, `node:fs`, `node:url`). Dev dependencies are the compiler and types.
- **Language: English everywhere** — code, comments, README, guide, messages. The tool itself asks authors to write notes in English.
- **The key is a secret.** It is read from a file; it never appears in output, errors or logs. Tests use fake keys and a recording fake of the site (`fetchImpl`): a test that reaches `vishota.com` is a bug.
- **The command layer is testable.** `run(argv, io)` writes to the streams it is given and returns the exit code; `bin/videvlog.js` only wires `process` to it.
- **Messages say what to do.** An error carries the message of the site plus one line of hint when there is a next step (create a key, retract a note, check the slug).
- **Exit codes are a contract** (`EXIT` in `src/cli.ts`, documented in README and `guide`): change them only with a note in CHANGELOG.
- **Version** is in `package.json` and `VERSION` in `src/cli.ts`; a test checks they match.

## Workflow

1. `npm run check` — typecheck and tests — must be green before a commit.
2. One step — one commit; the message says what changed and why.
3. A change goes to `main` through a pull request; the owner reviews and publishes to npm (`npm publish --access public` is the owner's).

## Style of the code

- Comments explain *why* and name the decision; the code says *what*.
- No abstractions ahead of need: three commands do not need a framework. `src/cli.ts` parses arguments by hand on purpose.
- Long values, empty input, a missing file, a broken JSON: each is a named error with a next step, never a stack trace.
