import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { EXIT, run } from '../src/cli.js'
import { loadConfig } from '../src/config.js'

// setup: the key goes to the file of the config directory, is checked on the site, is never printed.
// The site is a recording fake — nothing reaches vishota.com; npm is a fake too.

const KEY = 'vishota_dl_TESTKEY0123456789abcdefghijklmnopqrstuvwxyz'
const limits = { status: 200, json: { version_max: 30, body_max: 1000, body_soft_max: 500, per_day: 3 } }
const projects = { status: 200, json: { projects: [
  { slug: 'demo', name: 'Demo', used_today: 1, next_slot_at: null, devlog_enabled: true },
  { slug: 'old', name: 'Old', used_today: 0, next_slot_at: null, devlog_enabled: false },
] } }

interface Seen { method: string; path: string; headers: Record<string, string> }

function site(answer: (request: Seen) => { status: number; json: unknown } | { status: number; text: string }) {
  const seen: Seen[] = []
  const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input)
    const headers = Object.fromEntries(Object.entries(init?.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]))
    const request = { method: init?.method ?? 'GET', path: url.pathname + url.search, headers }
    seen.push(request)
    const reply = answer(request)
    return 'json' in reply
      ? new Response(JSON.stringify(reply.json), { status: reply.status, headers: { 'content-type': 'application/json' } })
      : new Response(reply.text, { status: reply.status })
  }
  return { seen, fetchImpl }
}

/** the registry is offline in tests: the once-a-day update check stays silent and never reaches the network */
const offline = async (): Promise<Response> => { throw new Error('offline in tests') }

function io(extra: Partial<Parameters<typeof run>[1]> = {}) {
  const out: string[] = []
  const err: string[] = []
  const root = mkdtempSync(join(tmpdir(), 'videvlog-setup-'))
  // not via npx by default: no install is attempted unless a test says so
  return { out, err, env: { VIDEVOLOG_CONFIG_DIR: join(root, 'config') }, io: { out: (line: string) => out.push(...line.split('\n')), err: (line: string) => err.push(...line.split('\n')), env: { VIDEVOLOG_CONFIG_DIR: join(root, 'config') }, cwd: root, viaNpx: false, registryFetch: offline, ...extra } as Parameters<typeof run>[1] }
}

test('setup -k: the key is checked on the site, saved for the owner only, never printed; the projects follow', async () => {
  const { seen, fetchImpl } = site((request) => request.path === '/api/devlog/projects' ? projects : limits)
  const { out, err, env, io: streams } = io({ fetchImpl })
  const code = await run(['setup', '-k', KEY, '--no-global'], streams)
  assert.equal(code, EXIT.ok)
  assert.deepEqual(seen.map((item) => `${item.method} ${item.path}`), ['GET /api/devlog/projects', 'GET /api/devlog/limits'])
  assert.equal(seen[0]!.headers.authorization, `Bearer ${KEY}`)
  const file = join(env.VIDEVOLOG_CONFIG_DIR!, 'key')
  assert.equal(readFileSync(file, 'utf8'), `${KEY}\n`)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(out[0], `ok — the key is saved and hidden: ${file}`)
  assert.ok(out.includes('projects of the key:'))
  assert.ok(out.includes('demo  Demo  today 1/3'))
  assert.ok(out.includes('old  Old  devlog is off'))
  assert.match(err.join('\n'), /Devlog section is off for old/)
  // the key itself is in no line — neither on the screen nor in errors
  assert.ok(![...out, ...err].join('\n').includes(KEY))
  // every later run finds it without a flag
  assert.equal(loadConfig({}, env, streams.cwd).key, KEY)
  assert.equal(loadConfig({}, env, streams.cwd).keySource, 'setup')
})

test('setup without -k: says what it needs, waits for the key, does not show it; an empty paste saves nothing', async () => {
  const { fetchImpl } = site((request) => request.path === '/api/devlog/projects' ? projects : limits)
  const typed = io({ fetchImpl, readSecret: async () => `  ${KEY}\n` })
  assert.equal(await run(['setup'], typed.io), EXIT.ok)
  assert.match(typed.out[0]!, /videvlog needs a tool key — the key is created in the site settings \("Tool key for videvlog"\)/)
  assert.equal(typed.out[1], 'Paste the key and press Enter. The input is hidden: nothing appears on the screen as you type.')
  assert.ok(![...typed.out, ...typed.err].join('\n').includes(KEY))
  assert.ok(existsSync(join(typed.env.VIDEVOLOG_CONFIG_DIR!, 'key')))
  // the tool was not started through npx: no install is attempted, the alias is said to work
  assert.ok(typed.out.includes('the tool is already installed — vlog works in every terminal'))

  const { seen: noneSeen, fetchImpl: noneFetch } = site(() => limits)
  for (const paste of ['', '   ', '']) {
    const empty = io({ fetchImpl: noneFetch, readSecret: async () => paste })
    assert.equal(await run(['setup'], empty.io), EXIT.usage)
    assert.match(empty.err[0]!, /error: no key: nothing was pasted — run videvlog setup again/)
    assert.ok(!existsSync(join(empty.env.VIDEVOLOG_CONFIG_DIR!, 'key')))
  }
  assert.equal(noneSeen.length, 0)
})

test('setup: a wrong paste is named, nothing is sent and nothing is saved', async () => {
  const { seen, fetchImpl } = site(() => limits)
  const command = io({ fetchImpl })
  assert.equal(await run(['setup', '-k', `npx videvlog setup -k ${KEY}`, '--no-global'], command.io), EXIT.usage)
  assert.match(command.err[0]!, /error: this is not a key alone: paste only the key, without the command around it/)
  const translate = io({ fetchImpl })
  assert.equal(await run(['setup', '-k', 'vishota_tr_0123456789', '--no-global'], translate.io), EXIT.usage)
  assert.match(translate.err[0]!, /translation tool key/)
  const both = io({ fetchImpl })
  assert.equal(await run(['setup', 'text', '-k', KEY], both.io), EXIT.usage)
  assert.match(both.err[0]!, /the key goes with -k <key>/)
  assert.equal(seen.length, 0)
  assert.ok(!existsSync(join(command.env.VIDEVOLOG_CONFIG_DIR!, 'key')))
})

test('setup: a key the site does not accept is not saved; an unreachable site — saved with a warning', async () => {
  const refused = site(() => ({ status: 401, json: { error: { code: 'AUTH_REQUIRED', message: 'The key is not found or revoked' } } }))
  const bad = io({ fetchImpl: refused.fetchImpl })
  assert.equal(await run(['setup', '-k', KEY, '--no-global'], bad.io), EXIT.key)
  assert.equal(bad.err[0], 'error [AUTH_REQUIRED] The key is not found or revoked')
  assert.match(bad.err[1]!, /nothing saved: the key is not accepted — copy it again from the site/)
  assert.ok(!existsSync(join(bad.env.VIDEVOLOG_CONFIG_DIR!, 'key')))
  assert.equal(bad.out.length, 0)

  const offline = io({ fetchImpl: async () => { throw new TypeError('fetch failed') } })
  assert.equal(await run(['setup', '-k', KEY, '--no-global'], offline.io), EXIT.ok)
  assert.match(offline.err.join('\n'), /warning: the site could not be reached, the key is not checked — Cannot reach https:\/\/vishota\.com/)
  assert.ok(offline.err.includes('the projects of the key are not known yet — videvlog projects will list them'))
  assert.ok(!offline.out.includes('projects of the key:'))
  assert.equal(readFileSync(join(offline.env.VIDEVOLOG_CONFIG_DIR!, 'key'), 'utf8'), `${KEY}\n`)
})

test('setup through npx: installs the tool globally; without the rights — a warning and the key stays saved', async () => {
  const { fetchImpl } = site((request) => request.path === '/api/devlog/projects' ? projects : limits)
  let installs = 0
  const ok = io({ fetchImpl, viaNpx: true, installGlobal: async () => { installs += 1; return true } })
  assert.equal(await run(['setup', '-k', KEY], ok.io), EXIT.ok)
  assert.equal(installs, 1)
  assert.match(ok.err.join('\n'), /installing the tool globally: npm i -g videvlog@0\.2\.0 …/)
  assert.ok(ok.out.includes('installed globally — videvlog and vlog work in a new terminal, without npx'))

  const denied = io({ fetchImpl, viaNpx: true, installGlobal: async () => { installs += 1; return false } })
  assert.equal(await run(['setup', '-k', KEY], denied.io), EXIT.ok)
  assert.equal(installs, 2)
  assert.match(denied.err.join('\n'), /warning: the tool is not installed globally \(no rights or no npm\) — install it yourself: npm i -g videvlog/)
  assert.match(denied.err.join('\n'), /the key is saved; npx videvlog works already/)
  assert.equal(readFileSync(join(denied.env.VIDEVOLOG_CONFIG_DIR!, 'key'), 'utf8'), `${KEY}\n`)

  const skipped = io({ fetchImpl, viaNpx: true, installGlobal: async () => { installs += 1; return true } })
  assert.equal(await run(['setup', '-k', KEY, '--no-global'], skipped.io), EXIT.ok)
  assert.equal(installs, 2)
})

test('setup again: the stored key is replaced and it is said', async () => {
  const { fetchImpl } = site((request) => request.path === '/api/devlog/projects' ? projects : limits)
  const streams = io({ fetchImpl })
  await run(['setup', '-k', KEY, '--no-global'], streams.io)
  const before = streams.out.length
  const second = 'vishota_dl_SECONDKEY0123456789abcdefghijklmnopq'
  assert.equal(await run(['setup', '-k', second, '--no-global'], streams.io), EXIT.ok)
  assert.match(streams.out.slice(before).join('\n'), /\(replaced the stored key\)/)
  assert.equal(readFileSync(join(streams.env.VIDEVOLOG_CONFIG_DIR!, 'key'), 'utf8'), `${second}\n`)
})

test('setup: the key from a file; a missing file is named; a bad --site is a usage error and nothing is sent', async () => {
  const { seen, fetchImpl } = site((request) => request.path === '/api/devlog/projects' ? projects : limits)
  const fromFile = io({ fetchImpl })
  const file = join(fromFile.io.cwd!, 'pasted-key')
  writeFileSync(file, `${KEY}\n`)
  assert.equal(await run(['setup', '--key-file', file, '--no-global'], fromFile.io), EXIT.ok)
  assert.equal(readFileSync(join(fromFile.env.VIDEVOLOG_CONFIG_DIR!, 'key'), 'utf8').trim(), KEY)
  const missing = io({ fetchImpl })
  assert.equal(await run(['setup', '--key-file', join(missing.io.cwd!, 'nope'), '--no-global'], missing.io), EXIT.usage)
  assert.match(missing.err[0]!, /key file not found/)
  const badSite = io({ fetchImpl })
  assert.equal(await run(['setup', '-k', KEY, '--site', 'http://example.org', '--no-global'], badSite.io), EXIT.usage)
  assert.match(badSite.err[0]!, /--site must be https:\/\//)
  assert.equal(seen.length, 2)
  assert.ok(!existsSync(join(badSite.env.VIDEVOLOG_CONFIG_DIR!, 'key')))
})

// readHiddenLine works with process.stdin directly: a fake terminal stands in for it
import { EventEmitter } from 'node:events'
import { readHiddenLine, type SecretInput } from '../src/cli.js'

function terminal() {
  const state = { raw: false, paused: true, listeners: 0 }
  const input = Object.assign(new EventEmitter(), {
    isTTY: true,
    setRawMode(mode: boolean) { state.raw = mode },
    resume() { state.paused = false },
    pause() { state.paused = true },
  })
  Object.defineProperty(input, 'listenerCount', { value: () => { state.listeners = EventEmitter.prototype.listenerCount.call(input, 'data'); return state.listeners } })
  return { input: input as unknown as SecretInput, state, emitter: input }
}

test('hidden input: the key is never echoed, Enter ends the line, backspace removes, Ctrl-C is empty, escape sequences are dropped', async () => {
  const { input, state, emitter } = terminal()
  const line = readHiddenLine(input)
  assert.equal(state.raw, true)
  assert.equal(state.paused, false)
  // a bracketed paste marker around a typo, backspace, the key, a marker again, then Enter
  emitter.emit('data', Buffer.from(`\u001b[200~oops\u007f\u007f\u007f\u007f\u001b[201~`))
  emitter.emit('data', Buffer.from(KEY))
  emitter.emit('data', Buffer.from('\u001b[200~\r'))
  assert.equal(await line, KEY)
  assert.equal(state.raw, false)
  assert.equal(state.paused, true)
  assert.equal(emitter.listenerCount('data'), 0)

  const cancelled = terminal()
  const empty = readHiddenLine(cancelled.input)
  cancelled.emitter.emit('data', Buffer.from(`${KEY}\n\u0003`))
  assert.equal(await empty, KEY)
  const ctrlC = terminal()
  const nothing = readHiddenLine(ctrlC.input)
  ctrlC.emitter.emit('data', Buffer.from('\u0003'))
  assert.equal(await nothing, '')
})
