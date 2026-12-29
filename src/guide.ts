// Everything an author — a person or an agent — needs to write a good note. Printed by `videvlog guide`;
// the short version opens `videvlog` without arguments. The numbers come from limits.ts (or the site).

import type { Limits } from './limits.js'

export const SHORT_RULES = (limits: Limits): string => `rules in one screen
  english   write notes in English — the site does not translate devlog notes
  length    up to ${limits.body_soft_max} characters is the norm, ${limits.body_max} is the hard limit; version up to ${limits.version_max}
  rate      ${limits.per_day} live notes per project per UTC day; \`videvlog retract <id>\` frees a slot
  content   text, lists, code, links — no images, no secrets, no noise
  guide     videvlog guide — the full style guide`

export const GUIDE = (limits: Limits): string => `videvlog — style guide and rules for devlog notes on vishota.com

WHAT A NOTE IS
A devlog note is a short record of work done on a project: what changed, why it matters, what is next.
It is not a post: no likes, no comments, no feed. Readers find notes in the Devlog tab of the project
and in the Devlog tab of the owner's profile. The note moves the project's activity date — a project
with fresh notes looks alive — and nothing more.

LANGUAGE: ENGLISH
Write notes in English. The site does not translate devlog notes: readers see the text exactly as written,
and the translation capacity of the site is reserved for posts and documents. A note in another language
is accepted, but the tool warns about it, and most readers will not read it. If the project speaks another
language, the note is still in English; keep the other language for commit messages, comments and docs.

LENGTH
- text: up to ${limits.body_max} characters (hard limit, counted in characters, not bytes); ${limits.body_soft_max} is the norm — one screen
- version: optional, up to ${limits.version_max} characters — "0.2.3", "2026-12-28", "beta 4"
- one note is one piece of work. A thought that does not fit is shortened, not split into two notes

RATE
- ${limits.per_day} live notes per project per UTC calendar day from this tool. The owner writing in the site interface is not limited
- a mistake is retracted: \`videvlog retract <id>\` removes the note and frees its slot
- \`videvlog projects\` shows what is left today for every project of the key

WHAT TO WRITE
- lead with the outcome: "Fixed feed pagination losing posts after 100" beats "Worked on the feed"
- be concrete: numbers, names of modules and files, links to commits, issues and releases
- write for a reader who has not seen the work: no "as discussed", no internal ticket numbers without a link
- say what is next when it is known

WHAT NOT TO WRITE
- no images: the tool refuses \`![alt](url)\` and <img> — text, lists, code and links only
- no secrets, tokens, private addresses, personal data
- no noise: "still working", "day 3" — a note says what changed
- no marketing: a note is a record, not an announcement

MARKDOWN THAT WORKS
paragraphs · "- " lists · \`code\` · fenced code · [links](url) · **bold** · *italic*.
Headings are allowed but a note is short — they are rarely needed.

BEFORE THE FIRST NOTE
1. The owner turns on the Devlog section of the project: project settings → sections.
2. Create a tool key: settings → "Tool key for videvlog". It is shown once — keep it in a file, never in a repository.
3. Point the tool at the file: \`VIDEVOLOG_KEY_FILE=~/.config/videvlog/key\` or \`--key-file <path>\`.
4. \`videvlog projects\` lists the projects of the key. A slug can change: when a project is not found,
   the answer names similar slugs — check the list, then retry.

EXIT CODES
0 ok · 1 usage or configuration · 2 key not accepted (401) · 3 not found (404) · 4 the note is not accepted (422)
5 daily limit (429) · 6 the site is unreachable or answered unexpectedly`
