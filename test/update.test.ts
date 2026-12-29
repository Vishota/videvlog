import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { tmpdir } from 'node:os'
import { run, EXIT, USAGE, VERSION } from '../src/cli.js'
import { DAY_MS, UPDATE_HINT, isNewer, updateCheckFile } from '../src/update.js'
import type { FetchLike } from '../src/api.js'

// UD-137, card 297 — the owner's answer A: a soft level (once a day the registry is asked; an older tool warns on
// stderr with the ready command; offline — silent; `videvlog update` does it for the global install) and a hard one
// (the version goes to the site in a header, an old tool gets a clear refusal). Nothing runs on its own.

type Streams = Parameters<typeof run>[1]
/** the registry is offline unless a test brings its own; the site answers 200 `{ projects: [] }` unless a test brings its own */
const offline = async (): Promise<Response> => { throw new Error('offline in tests') }
const quietSite: FetchLike = async () => new Response(JSON.stringify({ projects: [] }), { status: 200 })
function io(extra: Partial<Streams> = {}, env: Record<string, string> = {}) {
  const out: string[] = []
  const err: string[] = []
  const root = mkdtempSync(join(tmpdir(), 'videvlog-update-'))
  return { out, err, env: { VIDEVOLOG_CONFIG_DIR: join(root, 'config'), ...env }, io: { out: (line: string) => out.push(...line.split('\n')), err: (line: string) => err.push(...line.split('\n')), env: { VIDEVOLOG_CONFIG_DIR: join(root, 'config'), ...env }, cwd: root, viaNpx: false, registryFetch: offline, fetchImpl: quietSite, ...extra } as Streams }
}
/** The registry as the test wants it: a version, or offline. Counts the calls. */
function registry(latest: string | null) {
  const calls: string[] = []
  const registryFetch: FetchLike = async (input) => {
    calls.push(String(input))
    if (latest === null) throw new Error('offline')
    return new Response(JSON.stringify({ version: latest }), { status: 200 })
  }
  return { calls, registryFetch }
}
const site = (status = 200, body: unknown = { projects: [] }): { seen: { headers: Record<string, string>; path: string }[]; fetchImpl: FetchLike } => {
  const seen: { headers: Record<string, string>; path: string }[] = []
  return { seen, fetchImpl: async (input, init) => { seen.push({ headers: (init?.headers ?? {}) as Record<string, string>, path: new URL(String(input)).pathname }); return new Response(JSON.stringify(body), { status }) } }
}
/** the cache as a run would have left it: the config directory is created on the way */
function seedCache(streams: ReturnType<typeof io>, checkedAt: number, latest: string | null): void {
  const file = updateCheckFile(streams.io.env)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ checked_at: checkedAt, latest }))
}
const keyFile = (() => { const dir = mkdtempSync(join(tmpdir(), 'videvlog-update-key-')); const file = join(dir, 'key'); writeFileSync(file, 'vishota_dl_TEST_update_check\n'); return file })()

test('isNewer: plain versions by numbers; equal, older and garbage — false', () => {
  assert.equal(isNewer('0.3.0', '0.2.0'), true)
  assert.equal(isNewer('1.0.0', '0.9.9'), true)
  assert.equal(isNewer('0.2.10', '0.2.9'), true)
  assert.equal(isNewer('0.3', '0.2.9'), true)
  assert.equal(isNewer('0.2.0', '0.2.0'), false)
  assert.equal(isNewer('0.2', '0.2.0'), false)
  assert.equal(isNewer('0.2.0', '0.3.0'), false)
  assert.equal(isNewer('next', '0.2.0'), false)
  assert.equal(isNewer('0.3.0', '0.2.0-beta.1'), false)
  assert.equal(isNewer('', ''), false)
})

test('the registry knows a newer version: one warning on stderr with both commands; the answer is cached for the day', async () => {
  const reg = registry('0.3.0')
  const first = io({ registryFetch: reg.registryFetch })
  const code = await run(['projects', '--key-file', keyFile], first.io)
  assert.equal(code, EXIT.ok)
  assert.deepEqual(reg.calls, ['https://registry.npmjs.org/videvlog/latest'])
  assert.deepEqual(first.err, [`warning: videvlog ${VERSION} is out of date — 0.3.0 is on npm.`, `  ${UPDATE_HINT}`])
  const file = updateCheckFile(first.io.env)
  const cached = JSON.parse(readFileSync(file, 'utf8')) as { checked_at: number; latest: string }
  assert.equal(cached.latest, '0.3.0')
  assert.ok(Date.now() - cached.checked_at < 60_000)
  // the same day: no request to the registry, the warning comes from the cache
  const second = io({ registryFetch: reg.registryFetch })
  second.io.env = first.io.env
  assert.equal(await run(['projects', '--key-file', keyFile], second.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.ok(second.err.join('\n').includes('out of date — 0.3.0'))
})

test('the cache lives a day: 23 hours old — no request, 25 hours old — asked again', async () => {
  const reg = registry('0.3.0')
  const streams = io({ registryFetch: reg.registryFetch })
  seedCache(streams, Date.now() - 23 * 3_600_000, '0.3.0')
  assert.equal(await run(['projects', '--key-file', keyFile], streams.io), EXIT.ok)
  assert.equal(reg.calls.length, 0)
  seedCache(streams, Date.now() - DAY_MS - 3_600_000, null)
  assert.equal(await run(['projects', '--key-file', keyFile], streams.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.ok(streams.err.join('\n').includes('0.3.0 is on npm'))
})

test('offline — silent, and the failure is remembered for the day (no waiting for the timeout on every run)', async () => {
  const reg = registry(null)
  const first = io({ registryFetch: reg.registryFetch })
  assert.equal(await run(['projects', '--key-file', keyFile], first.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.deepEqual(first.err.filter((line) => line.includes('out of date')), [])
  const cached = JSON.parse(readFileSync(updateCheckFile(first.io.env), 'utf8')) as { latest: null }
  assert.equal(cached.latest, null)
  assert.equal(await run(['projects', '--key-file', keyFile], first.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
})

test('the tool is current — nothing on stderr; a fresh cache without an answer — no request either', async () => {
  const reg = registry(VERSION)
  const same = io({ registryFetch: reg.registryFetch })
  assert.equal(await run(['projects', '--key-file', keyFile], same.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.deepEqual(same.err, [])
  const unknown = io({ registryFetch: reg.registryFetch })
  seedCache(unknown, Date.now(), null)
  assert.equal(await run(['projects', '--key-file', keyFile], unknown.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.deepEqual(unknown.err, [])
})

test('VIDEVOLOG_NO_UPDATE_CHECK turns the check off: no request, no cache file', async () => {
  const reg = registry('9.0.0')
  const streams = io({ registryFetch: reg.registryFetch }, { VIDEVOLOG_NO_UPDATE_CHECK: '1' })
  assert.equal(await run(['projects', '--key-file', keyFile], streams.io), EXIT.ok)
  assert.equal(reg.calls.length, 0)
  assert.equal(existsSync(updateCheckFile(streams.io.env)), false)
  assert.deepEqual(streams.err, [])
})

test('the instant screens (--version, help) do not ask the registry; guide does', async () => {
  const reg = registry('0.3.0')
  const version = io({ registryFetch: reg.registryFetch })
  assert.equal(await run(['--version'], version.io), EXIT.ok)
  assert.deepEqual(version.out, [VERSION])
  assert.equal(await run(['--help'], version.io), EXIT.ok)
  assert.equal(reg.calls.length, 0)
  const { seen, fetchImpl } = site()
  const guide = io({ registryFetch: reg.registryFetch, fetchImpl })
  assert.equal(await run(['guide'], guide.io), EXIT.ok)
  assert.equal(reg.calls.length, 1)
  assert.deepEqual(seen.map((item) => item.path), ['/api/devlog/limits'])
})

test('every request to the site carries the version in x-videvlog-version', async () => {
  const { seen, fetchImpl } = site()
  const streams = io({ fetchImpl })
  assert.equal(await run(['projects', '--key-file', keyFile], streams.io), EXIT.ok)
  assert.ok(seen.length >= 1)
  for (const request of seen) assert.equal(request.headers['x-videvlog-version'], VERSION)
})

test('an old tool gets a clear refusal from the site (426): the message is printed, the exit code is update', async () => {
  const { fetchImpl } = site(426, { error: { code: 'TOOL_OUTDATED', message: `videvlog 0.1.0 is too old for the site — the minimum is 0.2.0.` } })
  const streams = io({ fetchImpl })
  assert.equal(await run(['projects', '--key-file', keyFile], streams.io), EXIT.update)
  assert.equal(streams.err[0], 'error [TOOL_OUTDATED] videvlog 0.1.0 is too old for the site — the minimum is 0.2.0.')
  assert.equal(EXIT.update, 7)
})

test('videvlog update: the global install takes latest, the cache is dropped; through npx — nothing to update', async () => {
  const specs: string[] = []
  const streams = io({ installGlobal: async (spec) => { specs.push(spec); return true } })
  seedCache(streams, Date.now(), '0.3.0')
  assert.equal(await run(['update'], streams.io), EXIT.ok)
  assert.deepEqual(specs, ['latest'])
  assert.ok(streams.out.join('\n').includes('the newest videvlog is installed globally'))
  assert.equal(existsSync(updateCheckFile(streams.io.env)), false)
  const npx = io({ viaNpx: true, installGlobal: async (spec) => { specs.push(spec); return true } })
  assert.equal(await run(['update'], npx.io), EXIT.ok)
  assert.deepEqual(specs, ['latest'])
  assert.ok(npx.out.join('\n').includes('nothing to update'))
})

test('videvlog update without the rights: an error with the ready command, exit code 7', async () => {
  const streams = io({ installGlobal: async () => false })
  assert.equal(await run(['update'], streams.io), EXIT.update)
  assert.ok(streams.err.join('\n').includes('npm i -g videvlog@latest'))
  assert.ok(USAGE.includes('\n  update '))
})
