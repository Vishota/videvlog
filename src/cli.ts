// The command layer. run() is pure towards the process: it takes argv, writes to the given streams and
// returns the exit code — the tests call it directly; bin/videvlog.js only wires process streams to it.
import { spawn } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { ApiError, call, type FetchLike, type SiteOptions } from './api.js'
import { DEFAULT_SITE, loadConfig, normalizeSite, saveStoredKey, storedKeyFile, checkPastedKey } from './config.js'
import { DEFAULT_LIMITS, type Limits } from './limits.js'
import { GUIDE, SHORT_RULES } from './guide.js'
import { UPDATE_HINT, updateCheckFile, warnIfOutdated } from './update.js'

/** Keep in step with package.json (test/version.test.ts checks it). */
export const VERSION = '0.2.0'

/** The short name of the same command: the second bin of the package, works after a global install. */
export const ALIAS = 'vlog'

export const EXIT = { ok: 0, usage: 1, key: 2, notFound: 3, invalid: 4, rate: 5, site: 6, update: 7 } as const

export interface Io {
  out: (line: string) => void
  err: (line: string) => void
  stdin?: () => Promise<string>
  /** one secret line for setup without -k; the default hides typing on a terminal and reads a pipe as is */
  readSecret?: () => Promise<string>
  /** the global install setup and update attempt (the version spec: the running one or latest); the default runs npm.
   *  false — it did not work (no rights, no npm) */
  installGlobal?: (spec: string) => Promise<boolean>
  /** the tool was started through npx, so setup installs it for good; the default looks it up in the process */
  viaNpx?: boolean
  fetchImpl?: FetchLike
  /** transport to the npm registry for the once-a-day update check; tests pass a fake */
  registryFetch?: FetchLike
  env?: NodeJS.ProcessEnv
  cwd?: string
}

interface Flags {
  site?: string
  keyFile?: string
  key?: string
  project?: string
  ver?: string | null
  file?: string
  noGlobal?: boolean
}

export const USAGE = `videvlog <command> [args]            the same command under the alias: ${ALIAS}

  setup [-k <key>]        save the tool key once: asks for it, hides it in ~/.config/videvlog/key, checks it on the site
  post <text> [-p <slug>] [--ver <version>] [--file <path|->]   publish a note
  retract <id>                                                   remove a note, free its slot
  list [-p <slug>]                                               latest notes of a project
  projects                                                       projects of the key and what is left today
  limits                                                         limits of a note (the site's numbers)
  guide                                                          the style guide and the rules
  update                                                         install the newest version globally (through npx — nothing to update)

  -p, --project <slug>   project slug (or VIDEVOLOG_PROJECT, or videvlog.json in the repository)
      --site <url>       site address (default https://vishota.com)
  -k, --key <key>        the key for setup in one run — the site shows the ready command
      --key-file <path>  file with the tool key (or VIDEVOLOG_KEY_FILE); without both — the key saved by setup
      --no-global        setup does not install the tool globally
      --file <path|->    read the note text from a file, "-" from stdin
  -h, --help             this text
  -v, --version          tool version

install for good: npm i -g videvlog — then videvlog and ${ALIAS} work in every terminal, without npx

the tool asks the npm registry once a day whether a newer version is out and says so on stderr;
VIDEVOLOG_NO_UPDATE_CHECK=1 turns the check off`

/** Letters outside Latin: Cyrillic, Arabic, Hebrew, CJK, and the like — the note is not in English. */
const NON_LATIN = /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Devanagari}]/u

export function isEnglish(text: string): boolean {
  return !NON_LATIN.test(text)
}

function parse(argv: string[]): { command: string; positional: string[]; flags: Flags } {
  const positional: string[] = []
  const flags: Flags = {}
  const value = { '--site': 'site', '--key-file': 'keyFile', '-k': 'key', '--key': 'key', '-p': 'project', '--project': 'project', '--ver': 'ver', '--file': 'file' } as const
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    // --flag=value and -p=value both work
    const equals = arg.indexOf('=')
    const name = arg.startsWith('-') && equals > -1 ? arg.slice(0, equals) : arg
    const inline = arg.startsWith('-') && equals > -1 ? arg.slice(equals + 1) : undefined
    // help and version pass on as the command
    if (['-h', '--help', '-v', '--version'].includes(arg)) { positional.push(arg); continue }
    if (name === '--no-global') { flags.noGlobal = true; continue }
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

/** The least a terminal needs for readHiddenLine — process.stdin has it, a test passes a fake. */
export interface SecretInput {
  isTTY?: boolean
  setRawMode(mode: boolean): unknown
  resume(): unknown
  pause(): unknown
  on(event: 'data', listener: (chunk: Buffer) => void): unknown
  off(event: 'data', listener: (chunk: Buffer) => void): unknown
}

/**
 * One line that must not appear on the screen: on a terminal the typing is not echoed — raw mode, every
 * character read here and kept in memory only; a pipe is read as is. Enter ends the line, Ctrl-C and Ctrl-D
 * end it empty; backspace removes; escape sequences (a bracketed paste marker, an arrow key) are dropped whole.
 */
export function readHiddenLine(input: SecretInput = process.stdin): Promise<string> {
  if (!input.isTTY) return readStdin().then((text) => text.trim())
  input.setRawMode(true)
  input.resume()
  return new Promise((resolve) => {
    let line = ''
    const finish = (value: string) => {
      input.setRawMode(false)
      input.off('data', onData)
      input.pause()
      resolve(value)
    }
    function onData(chunk: Buffer) {
      const text = chunk.toString('utf8')
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]!
        if (ch === '\r' || ch === '\n') return finish(line.trim())
        if (ch === '\u0003' || ch === '\u0004') return finish('')
        // ESC [ … letter: a control sequence of the terminal, not of the key — dropped to its final byte
        if (ch === '\u001b') {
          if (text[i + 1] === '[') {
            const end = text.slice(i + 2).search(/[\x40-\x7e]/)
            i = end === -1 ? text.length : i + 2 + end
          }
          continue
        }
        if (ch === '\u007f' || ch === '\b') line = line.slice(0, -1)
        else if (ch >= ' ') line += ch
      }
    }
    input.on('data', onData)
  })
}

/** npm i -g of this very version, quietly; false when it did not work — the caller says what to do instead. */
/** npm i -g videvlog@<spec>: setup pins the running version, update takes latest. */
function npmInstallGlobal(spec: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn('npm', ['install', '-g', `videvlog@${spec}`], { stdio: 'ignore', shell: process.platform === 'win32' })
    const timer = setTimeout(() => child.kill(), 180_000)
    child.on('error', () => { clearTimeout(timer); resolve(false) })
    child.on('exit', (code) => { clearTimeout(timer); resolve(code === 0) })
  })
}

/** Started through npx (the package lives in the npx cache) — then setup installs it for good. */
function startedViaNpx(): boolean {
  return /_npx/.test(`${process.env.npm_execpath ?? ''} ${process.argv[1] ?? ''}`)
}

async function limits(io: Io, site: string): Promise<{ limits: Limits; fromSite: boolean }> {
  try { return { limits: await call<Limits>(ioWith(io, site), 'GET', '/api/devlog/limits'), fromSite: true } }
  catch { return { limits: DEFAULT_LIMITS, fromSite: false } }
}

function ioWith(io: Io, site: string, key?: string | null): SiteOptions {
  return { site, key: key ?? undefined, fetchImpl: io.fetchImpl, toolVersion: VERSION }
}

const statusToExit = (status: number): number =>
  status === 401 ? EXIT.key : status === 404 ? EXIT.notFound : status === 422 ? EXIT.invalid : status === 429 ? EXIT.rate : status === 426 ? EXIT.update : EXIT.site

const KEY_WHERE = 'the key is created in the site settings ("Tool key for videvlog") and shown once, with the ready command'

function keyHint(error: ApiError): string {
  if (error.status === 401) return `  ${KEY_WHERE}: npx videvlog setup -k <key> saves it; for one run — --key-file <path> or VIDEVOLOG_KEY_FILE`
  if (error.status === 429) return '  wait for the next UTC day or retract an old note: videvlog list, then videvlog retract <id>'
  return ''
}

interface NoteDto { id: string; version: string | null; body_md: string; created_at: string }
interface NotePage { items: NoteDto[]; page: number; has_more: boolean }
interface ProjectDto { slug: string; name: string; used_today: number; next_slot_at: string | null; devlog_enabled: boolean }

const firstLine = (text: string): string => text.split('\n')[0]!.slice(0, 80)

/** The projects of the key, one line each: the list is already here, only the limits come from the site. */
async function printProjects(io: Io, site: string, projects: ProjectDto[]): Promise<void> {
  const { limits: current } = await limits(io, site)
  if (projects.length === 0) { io.out('this key has no projects yet'); return }
  for (const item of projects) {
    const state = item.devlog_enabled ? `today ${item.used_today}/${current.per_day}` : 'devlog is off'
    io.out(`${item.slug}  ${item.name}  ${state}`)
  }
  const off = projects.filter((item) => !item.devlog_enabled)
  if (off.length) io.err(`note: the Devlog section is off for ${off.map((item) => item.slug).join(', ')} — the owner turns it on in the project settings`)
}

/** The address of the site for setup: a bad --site is a usage error, nothing is sent anywhere else. */
function setupSite(flags: Flags, io: Io): string {
  const raw = flags.site ?? io.env?.VIDEVOLOG_SITE
  return raw === undefined || raw === '' ? DEFAULT_SITE : normalizeSite(raw)
}

/**
 * setup: the key goes to the file every later run reads; the site checks it first, so a typo never becomes
 * the saved key; then — the projects (the proof it works) and the global install, which may fail harmlessly.
 */
async function setup(flags: Flags, positional: string[], io: Io): Promise<number> {
  let site: string
  try { site = setupSite(flags, io) } catch (error) { io.err(`error: ${(error as Error).message}`); return EXIT.usage }
  if (positional.length) throw new UsageError('the key goes with -k <key> — or run setup without arguments and paste it when asked')
  let given = flags.key
  if (given === undefined && flags.keyFile !== undefined) {
    try { given = readFileSync(flags.keyFile, 'utf8') } catch { io.err(`error: key file not found: ${flags.keyFile}`); return EXIT.usage }
  }
  if (given === undefined) {
    io.out(`videvlog needs a tool key — ${KEY_WHERE}.
Paste the key and press Enter. The input is hidden: nothing appears on the screen as you type.`)
    given = await (io.readSecret ?? readHiddenLine)()
  }
  let key: string
  try { key = checkPastedKey(given) } catch (error) { io.err(`error: ${(error as Error).message} — run videvlog setup again`); return EXIT.usage }
  // one request does both: the site answers 401 to a bad key, and the list it returns is printed below
  let projects: ProjectDto[] | null = null
  try {
    ({ projects } = await call<{ projects: ProjectDto[] }>(ioWith(io, site, key), 'GET', '/api/devlog/projects'))
  } catch (error) {
    if (error instanceof ApiError && error.status !== 0) {
      io.err(`error [${error.code}] ${error.message}\n  nothing saved: the key is not accepted — copy it again from the site`)
      return statusToExit(error.status)
    }
    // the site is unreachable: the key is kept, the check waits for the first command
    io.err(`warning: the site could not be reached, the key is not checked — ${(error as Error).message}`)
  }
  const saved = saveStoredKey(key, io.env)
  io.out(`ok — the key is saved and hidden: ${saved.file}${saved.replaced ? ' (replaced the stored key)' : ''}
  the file is readable by you only; the key is never printed. setup is not needed again.`)
  if (projects) {
    io.out('projects of the key:')
    try { await printProjects(io, site, projects) } catch { io.out('  (what is left today is not available right now — videvlog projects will tell)') }
  } else io.err('the projects of the key are not known yet — videvlog projects will list them')
  if (flags.noGlobal) return EXIT.ok
  if (!(io.viaNpx ?? startedViaNpx())) {
    io.out(`\nthe tool is already installed — ${ALIAS} works in every terminal`)
    return EXIT.ok
  }
  io.err(`\ninstalling the tool globally: npm i -g videvlog@${VERSION} …`)
  if (await (io.installGlobal ?? npmInstallGlobal)(VERSION)) io.out(`installed globally — videvlog and ${ALIAS} work in a new terminal, without npx`)
  else io.err(`warning: the tool is not installed globally (no rights or no npm) — install it yourself: npm i -g videvlog
  the key is saved; npx videvlog works already`)
  return EXIT.ok
}

/** `videvlog update`: the newest version globally — nothing runs on its own, the agent asked for it. */
async function update(io: Io): Promise<number> {
  if (io.viaNpx ?? startedViaNpx()) {
    io.out(`this run is npx — npx videvlog@latest is the newest version by itself, nothing to update.
  for ${ALIAS} in every terminal: npm i -g videvlog (or: npx videvlog@latest setup)`)
    return EXIT.ok
  }
  io.err(`updating the global install: npm i -g videvlog@latest …`)
  if (!(await (io.installGlobal ?? npmInstallGlobal)('latest'))) {
    io.err(`error: the update did not work (no rights or no npm) — install it yourself:
  ${UPDATE_HINT}`)
    return EXIT.update
  }
  // the next run asks the registry afresh and sees the new version
  try { rmSync(updateCheckFile(io.env), { force: true }) } catch { /* no cache — nothing to drop */ }
  io.out(`ok — the newest videvlog is installed globally; this run still executes ${VERSION}, the next one is the new version.`)
  return EXIT.ok
}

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
  // everything below may take time anyway: once a day the tool asks the registry whether it is current (UD-137, card 297)
  await warnIfOutdated(io, VERSION)
  if (command === 'update') return update(io)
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
  if (command === 'setup') {
    try { return await setup(flags, positional, io) } catch (error) {
      if (error instanceof UsageError) { io.err(`error: ${error.message}`); return EXIT.usage }
      throw error
    }
  }

  // everything below talks to the site with the key
  let config: ReturnType<typeof loadConfig>
  try { config = loadConfig(flags, io.env, io.cwd) } catch (error) {
    io.err(`error: ${(error as Error).message}`)
    return EXIT.usage
  }
  if (!config.key) {
    io.err(`error: no tool key.
  start here: npx videvlog setup — asks for the key and hides it in ${storedKeyFile(io.env)}.
  ${KEY_WHERE}.
  in one run:  npx videvlog setup -k <key>
  for one run without setup: --key-file <path>   or   VIDEVOLOG_KEY_FILE=<path>`)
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
      await printProjects(io, config.site, projects)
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
