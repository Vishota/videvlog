// The command layer. run() is pure towards the process: it takes argv, writes to the given streams and
// returns the exit code — the tests call it directly; bin/videvlog.js only wires process streams to it.
import { readFileSync } from 'node:fs'
import { ApiError, call, type FetchLike, type SiteOptions } from './api.js'
import { DEFAULT_SITE, loadConfig } from './config.js'
import { DEFAULT_LIMITS, type Limits } from './limits.js'
import { GUIDE, SHORT_RULES } from './guide.js'

/** Keep in step with package.json (test/version.test.ts checks it). */
export const VERSION = '0.1.0'

export const EXIT = { ok: 0, usage: 1, key: 2, notFound: 3, invalid: 4, rate: 5, site: 6 } as const

export interface Io {
  out: (line: string) => void
  err: (line: string) => void
  stdin?: () => Promise<string>
  fetchImpl?: FetchLike
  env?: NodeJS.ProcessEnv
  cwd?: string
}

interface Flags {
  site?: string
  keyFile?: string
  project?: string
  ver?: string | null
  file?: string
}

export const USAGE = `videvlog <command> [args]

  post <text> [-p <slug>] [--ver <version>] [--file <path|->]   publish a note
  retract <id>                                                   remove a note, free its slot
  list [-p <slug>]                                               latest notes of a project
  projects                                                       projects of the key and what is left today
  limits                                                         limits of a note (the site's numbers)
  guide                                                          the style guide and the rules

  -p, --project <slug>   project slug (or VIDEVOLOG_PROJECT, or videvlog.json in the repository)
      --site <url>       site address (default https://vishota.com)
      --key-file <path>  file with the tool key (or VIDEVOLOG_KEY_FILE)
      --file <path|->    read the note text from a file, "-" from stdin
  -h, --help             this text
  -v, --version          tool version`

/** Letters outside Latin: Cyrillic, Arabic, Hebrew, CJK, and the like — the note is not in English. */
const NON_LATIN = /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Devanagari}]/u

export function isEnglish(text: string): boolean {
  return !NON_LATIN.test(text)
}

function parse(argv: string[]): { command: string; positional: string[]; flags: Flags } {
  const positional: string[] = []
  const flags: Flags = {}
  const value = { '--site': 'site', '--key-file': 'keyFile', '-p': 'project', '--project': 'project', '--ver': 'ver', '--file': 'file' } as const
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    // --flag=value and -p=value both work
    const equals = arg.indexOf('=')
    const name = arg.startsWith('-') && equals > -1 ? arg.slice(0, equals) : arg
    const inline = arg.startsWith('-') && equals > -1 ? arg.slice(equals + 1) : undefined
    // help and version pass on as the command
    if (['-h', '--help', '-v', '--version'].includes(arg)) { positional.push(arg); continue }
    if (name in value) {
      const taken = inline ?? argv[++i]
      if (taken === undefined) throw new UsageError(`${name} needs a value`)
      flags[value[name as keyof typeof value]] = taken
    } else if (arg.startsWith('-') && arg !== '-') throw new UsageError(`unknown option ${arg}`)
    else positional.push(arg)
  }
  return { command: positional[0] ?? '', positional: positional.slice(1), flags }
}

export class UsageError extends Error {}

async function readText(io: Io, file: string | undefined, positional: string[]): Promise<string> {
  if (file === undefined) return positional.join(' ').trim()
  if (file !== '-' && positional.length) throw new UsageError('the text is either an argument or --file, not both')
  const text = file === '-' ? await (io.stdin ?? readStdin)() : readFileSync(file, 'utf8')
  if (file === '-' && text.trim() === '' && positional.length) return positional.join(' ').trim()
  return text.trim()
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function limits(io: Io, site: string): Promise<{ limits: Limits; fromSite: boolean }> {
  try { return { limits: await call<Limits>(ioWith(io, site), 'GET', '/api/devlog/limits'), fromSite: true } }
  catch { return { limits: DEFAULT_LIMITS, fromSite: false } }
}

function ioWith(io: Io, site: string, key?: string | null): SiteOptions {
  return { site, key: key ?? undefined, fetchImpl: io.fetchImpl }
}

const statusToExit = (status: number): number =>
  status === 401 ? EXIT.key : status === 404 ? EXIT.notFound : status === 422 ? EXIT.invalid : status === 429 ? EXIT.rate : EXIT.site

function keyHint(error: ApiError): string {
  if (error.status === 401) return '  the key is created in the site settings ("Tool key for videvlog") and passed with --key-file or VIDEVOLOG_KEY_FILE'
  if (error.status === 429) return '  wait for the next UTC day or retract an old note: videvlog list, then videvlog retract <id>'
  return ''
}

interface NoteDto { id: string; version: string | null; body_md: string; created_at: string }
interface NotePage { items: NoteDto[]; page: number; has_more: boolean }
interface ProjectDto { slug: string; name: string; used_today: number; next_slot_at: string | null; devlog_enabled: boolean }

const firstLine = (text: string): string => text.split('\n')[0]!.slice(0, 80)

export async function run(argv: string[], io: Io): Promise<number> {
  let parsed: ReturnType<typeof parse>
  try { parsed = parse(argv) } catch (error) {
    io.err(`${(error as Error).message}\n\n${USAGE}`)
    return EXIT.usage
  }
  const { command, positional, flags } = parsed
  // the usage screen is instant: built-in numbers, no request to the site
  if (command === '' || command === 'help' || command === '-h' || command === '--help') {
    io.out(`${USAGE}\n\n${SHORT_RULES(DEFAULT_LIMITS)}${command === '' ? '\n\nstart here: videvlog guide' : ''}`)
    return EXIT.ok
  }
  if (command === '-v' || command === '--version' || command === 'version') { io.out(VERSION); return EXIT.ok }
  if (command === 'guide') { io.out(GUIDE((await limits(io, safeSite(flags.site, io))).limits)); return EXIT.ok }
  if (command === 'limits') {
    const site = safeSite(flags.site, io)
    const { limits: current, fromSite } = await limits(io, site)
    io.out(`limits of a devlog note${fromSite ? ` (${site})` : ' (the site is unreachable — built-in numbers)'}
  version        up to ${current.version_max} characters, optional
  text           up to ${current.body_max} characters, ${current.body_soft_max} is the norm
  rate           ${current.per_day} live notes per project per UTC day from the tool
  images         none — text, lists, code, links`)
    return EXIT.ok
  }

  // everything below talks to the site with the key
  let config: ReturnType<typeof loadConfig>
  try { config = loadConfig(flags, io.env, io.cwd) } catch (error) {
    io.err(`error: ${(error as Error).message}`)
    return EXIT.usage
  }
  if (!config.key) {
    io.err('error: no tool key. Create one in the site settings ("Tool key for videvlog") and pass the file:\n  --key-file <path>   or   VIDEVOLOG_KEY_FILE=<path>')
    return EXIT.usage
  }
  const api = ioWith(io, config.site, config.key)
  try {
    if (command === 'post') {
      const project = flags.project ?? config.project
      if (!project) throw new UsageError('no project: pass -p <slug> (or VIDEVOLOG_PROJECT, or videvlog.json with {"project": "<slug>"})')
      const body_md = await readText(io, flags.file, positional)
      if (body_md === '') throw new UsageError('the note text is empty: videvlog post "<text>" or --file <path|->')
      const version = flags.ver === undefined || flags.ver === null ? null : flags.ver
      // the site does not translate notes: a note not in English is published, but the author is told
      if (!isEnglish(`${body_md} ${version ?? ''}`)) io.err(`warning: the note is not in English. Devlog notes are not translated — readers see them as written. Write notes in English (videvlog guide).`)
      const result = await call<{ note: NoteDto; left_today: number; url: string }>(api, 'POST', '/api/devlog/notes', { project, version, body_md })
      const { limits: current } = await limits(io, config.site)
      io.out(`ok ${result.note.id}\n  ${absolute(config.site, result.url)}\n  left today: ${result.left_today} of ${current.per_day}`)
      return EXIT.ok
    }
    if (command === 'retract') {
      const id = positional[0]
      if (!id) throw new UsageError('videvlog retract <id> — the id is printed by videvlog post and videvlog list')
      await call(api, 'DELETE', `/api/devlog/notes/${encodeURIComponent(id)}`)
      io.out(`ok ${id} retracted — the slot is free`)
      return EXIT.ok
    }
    if (command === 'list') {
      const project = flags.project ?? config.project
      if (!project) throw new UsageError('no project: pass -p <slug> (or VIDEVOLOG_PROJECT, or videvlog.json with {"project": "<slug>"})')
      const page = await call<NotePage>(api, 'GET', `/api/devlog/notes?project=${encodeURIComponent(project)}`)
      if (page.items.length === 0) io.out(`no notes in ${project} yet`)
      for (const note of page.items) io.out(`${note.created_at.slice(0, 10)}  ${(note.version ?? '-').padEnd(10)}  ${note.id}  ${firstLine(note.body_md)}`)
      if (page.has_more) io.out('  … more notes on the site')
      return EXIT.ok
    }
    if (command === 'projects') {
      const { projects } = await call<{ projects: ProjectDto[] }>(api, 'GET', '/api/devlog/projects')
      const { limits: current } = await limits(io, config.site)
      if (projects.length === 0) io.out('this key has no projects yet')
      for (const item of projects) {
        const state = item.devlog_enabled ? `today ${item.used_today}/${current.per_day}` : 'devlog is off'
        io.out(`${item.slug}  ${item.name}  ${state}`)
      }
      const off = projects.filter((item) => !item.devlog_enabled)
      if (off.length) io.err(`note: the Devlog section is off for ${off.map((item) => item.slug).join(', ')} — the owner turns it on in the project settings`)
      return EXIT.ok
    }
  } catch (error) {
    if (error instanceof UsageError) { io.err(`error: ${error.message}`); return EXIT.usage }
    if (error instanceof ApiError) {
      io.err(`error [${error.code}] ${error.message}${keyHint(error)}`)
      return statusToExit(error.status)
    }
    throw error
  }
  io.err(`unknown command "${command}"\n\n${USAGE}`)
  return EXIT.usage
}

/** Address for the public commands (guide, limits): a bad --site falls back to the default, keyed commands report it. */
function safeSite(flag: string | undefined, io: Io): string {
  try { return new URL(flag ?? io.env?.VIDEVOLOG_SITE ?? DEFAULT_SITE).origin } catch { return DEFAULT_SITE }
}

/** The site returns a relative address; the tool adds the site — it knows which stand it talked to. */
export function absolute(site: string, path: string): string {
  return new URL(path, `${site}/`).href
}

