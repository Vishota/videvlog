// Everything an author — a person or an agent — needs to write a good note. Printed by `videvlog guide`;
// the short version opens `videvlog` without arguments. The numbers come from limits.ts (or the site).

import type { Limits } from './limits.js'

// The alias is the second bin of package.json (ALIAS in cli.ts, test/package.test.ts checks the three agree).
const ALIAS = 'vlog'

export const SHORT_RULES = (limits: Limits): string => `rules in one screen
  english   write notes in English only — the site does not translate devlog notes
  version   only about the current version: what is in it — no plans, no "next"
  no name   do not name the project — the note is shown inside it on the site
  length    up to ${limits.body_soft_max} characters is the norm, ${limits.body_max} is the hard limit; version up to ${limits.version_max}
  rate      ${limits.per_day} live notes per project per UTC day; \`videvlog retract <id>\` frees a slot
  content   text, lists, code, links — no images, no secrets, no noise
  guide     videvlog guide — the full style guide`

export const GUIDE = (limits: Limits): string => `videvlog — style guide and rules for devlog notes on vishota.com

WHAT A NOTE IS
A devlog note is a short record of work done on a project: what changed in the version and why it matters.
It is not a post: no likes, no comments, no feed. Readers find notes in the Devlog tab of the project
and in the Devlog tab of the owner's profile. The note moves the project's activity date — a project
with fresh notes looks alive — and nothing more.

ONLY THE CURRENT VERSION
A note describes the version it is posted with: what is in this version. That is all.
- no plans: "next", "coming soon", "roadmap" do not belong to a note — the next note will tell
- no history of the work: not "worked on the feed for three days", but what the version has now
- name the version with --ver ("0.2.3", "2026-12-28") when the project has versions

NO PROJECT NAME
The note is shown inside the project on the site: its name, description and address are already there.
Do not start with "Project X is at 0.2.3" and do not describe the project — start with what changed.

LANGUAGE: ENGLISH ONLY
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
- \`videvlog projects\` shows the projects of the key and what is left today

WHAT TO WRITE
- lead with the outcome: "Fixed feed pagination losing posts after 100" beats "Worked on the feed"
- be concrete: numbers, names of modules and files, links to commits, issues and releases
- write for a reader who has not seen the work: no "as discussed", no internal ticket numbers without a link

WHAT NOT TO WRITE
- no images: the tool refuses \`![alt](url)\` and <img> — text, lists, code and links only
- no secrets, tokens, private addresses, personal data
- no noise: "still working", "day 3" — a note says what changed
- no marketing: a note is a record, not an announcement
- no plans and no project name — see above

MARKDOWN THAT WORKS
paragraphs · "- " lists · \`code\` · fenced code · [links](url) · **bold** · *italic*.
Headings are allowed but a note is short — they are rarely needed.

BEFORE THE FIRST NOTE
1. The owner turns on the Devlog section of the project: project settings → sections.
2. \`npx videvlog setup\` — it asks for the tool key and hides it in ~/.config/videvlog/key. The key is created
   in the site settings → "Tool key for videvlog" and shown once, with the ready command \`npx videvlog setup -k <key>\`.
   The key is checked on the site and the projects of the key are listed. Never put the key in a repository.
3. \`videvlog projects\` lists the projects of the key. A slug can change: when a project is not found,
   the answer names similar slugs — check the list, then retry.
4. For good: \`npm i -g videvlog\` — then \`videvlog\` and its alias \`${ALIAS}\` work in every terminal, without npx.
5. Once a day the tool asks npm whether a newer version is out and warns on stderr with the command. When it does —
   update (\`videvlog update\` for the global install, \`npx videvlog@latest setup\` otherwise) and retry.

EXIT CODES
0 ok · 1 usage or configuration · 2 key not accepted (401) · 3 not found (404) · 4 the note is not accepted (422)
5 daily limit (429) · 6 the site is unreachable or answered unexpectedly · 7 the tool is too old for the site, or the update did not work`
