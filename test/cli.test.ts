import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { EXIT, run, VERSION } from '../src/cli.js'

// The site is a recording fake: every request is checked — method, path, headers, body — and answered like the site does.

interface Seen { method: string; path: string; headers: Record<string, string>; body: unknown }

function site(answer: (seen: Seen) => { status: number; json: unknown } | { status: number; text: string }) {
  const seen: Seen[] = []
  const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input)
    const headers = Object.fromEntries(Object.entries(init?.headers ?? {}).map(([key, value]) => [key.toLowerCase(), String(value)]))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const request = { method: init?.method ?? 'GET', path: url.pathname + url.search, headers, body }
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
  // the CLI hands over whole screens; the tests look at lines. The config directory is an empty temporary one —
  // the key of the developer's own machine is never read; not via npx — setup never runs npm
  const root = mkdtempSync(join(tmpdir(), 'videvlog-'))
  return { out, err, io: { out: (line: string) => out.push(...line.split('\n')), err: (line: string) => err.push(...line.split('\n')), env: { VIDEVOLOG_CONFIG_DIR: join(root, 'config') }, cwd: root, viaNpx: false, registryFetch: offline, ...extra } as Parameters<typeof run>[1] }
}

const limits = { status: 200, json: { version_max: 30, body_max: 1000, body_soft_max: 500, per_day: 3 } }
const keyFile = (() => { const dir = mkdtempSync(join(tmpdir(), 'videvlog-key-')); const file = join(dir, 'key'); writeFileSync(file, 'vishota_dl_TESTKEY0123456789abcdefghijklmnopqrstuvwxyz\n'); return file })()

test('post: the note goes to the site with the key in the header; output — id, address, what is left', async () => {
  const { seen, fetchImpl } = site((request) => request.path === '/api/devlog/limits' ? limits
    : { status: 201, json: { note: { id: 'a1', version: '0.2.3', body_md: 'Fixed feed', created_at: '2026-12-28T10:00:00.000Z' }, left_today: 2, url: '/~demo?tab=devlog#devlog-a1' } })
  const { out, err, io: streams } = io({ fetchImpl })
  const code = await run(['post', 'Fixed feed pagination', '-p', 'demo', '--ver', '0.2.3', '--key-file', keyFile, '--site', 'https://vishota.com/'], streams)
  assert.equal(code, EXIT.ok)
  const post = seen.find((item) => item.method === 'POST')!
  assert.equal(post.path, '/api/devlog/notes')
  assert.equal(post.headers.authorization, 'Bearer vishota_dl_TESTKEY0123456789abcdefghijklmnopqrstuvwxyz')
  assert.deepEqual(post.body, { project: 'demo', version: '0.2.3', body_md: 'Fixed feed pagination' })
  assert.deepEqual(out, ['ok a1', '  https://vishota.com/~demo?tab=devlog#devlog-a1', '  left today: 2 of 3'])
  assert.deepEqual(err, [])
})

test('post: a note not in English is published, but the author is warned — notes are not translated', async () => {
  const { seen, fetchImpl } = site((request) => request.path === '/api/devlog/limits' ? limits : { status: 201, json: { note: { id: 'a2', version: null, body_md: 'Починил', created_at: '' }, left_today: 3, url: '/~demo?tab=devlog#devlog-a2' } })
  const { out, err, io: streams } = io({ fetchImpl })
  const code = await run(['post', 'Починил ленту', '-p=demo', '--key-file', keyFile], streams)
  assert.equal(code, EXIT.ok)
  assert.equal(seen.filter((item) => item.method === 'POST').length, 1)
  assert.equal(out[0], 'ok a2')
  assert.match(err[0]!, /warning: the note is not in English/)
  // any letter of another script is a warning; punctuation, emoji and code are not
  const mixed = io({ fetchImpl })
  assert.equal(await run(['post', 'Fixed the `лента` module', '-p', 'demo', '--key-file', keyFile], mixed.io), EXIT.ok)
  assert.equal(mixed.err.length, 1)
  const english = io({ fetchImpl })
  assert.equal(await run(['post', 'Fixed the `feed` module (✅) — 12 ms', '-p', 'demo', '--key-file', keyFile], english.io), EXIT.ok)
  assert.deepEqual(english.err, [])
})

test('post: the site refuses — the exit code follows the status and the message is the site\'s', async () => {
  const cases = [
    { status: 401, code: 'AUTH_REQUIRED', message: 'The key is not found or revoked', exit: EXIT.key, hint: /Tool key for videvlog/ },
    { status: 404, code: 'NOT_FOUND', message: 'Project «dmo» is not found — its slug may have changed. Did you mean: demo?', exit: EXIT.notFound, hint: /^$/ },
    { status: 422, code: 'VALIDATION', message: 'A note takes no images — text, lists, code and links only', exit: EXIT.invalid, hint: /^$/ },
    { status: 429, code: 'RATE_LIMITED', message: 'Daily limit: 3 notes per project.', exit: EXIT.rate, hint: /videvlog retract <id>/ },
    { status: 500, code: 'INTERNAL', message: 'Something broke', exit: EXIT.site, hint: /^$/ },
  ]
  for (const item of cases) {
    const { fetchImpl } = site(() => ({ status: item.status, json: { error: { code: item.code, message: item.message } } }))
    const { out, err, io: streams } = io({ fetchImpl })
    const code = await run(['post', 'text', '-p', 'dmo', '--key-file', keyFile], streams)
    assert.equal(code, item.exit, String(item.status))
    assert.equal(out.length, 0)
    assert.equal(err.length, 1)
    assert.ok(err[0]!.startsWith(`error [${item.code}] ${item.message}`), err[0])
    if (item.hint.source === '^$') assert.equal(err[0], `error [${item.code}] ${item.message}`)
    else assert.match(err[0]!, item.hint)
  }
})

test('post: usage — no key, no project, empty text, a translation key; nothing is sent', async () => {
  const { seen, fetchImpl } = site(() => limits)
  const keyless = io({ fetchImpl })
  assert.equal(await run(['post', 'text', '-p', 'demo'], keyless.io), EXIT.usage)
  assert.match(keyless.err[0]!, /no tool key/)
  // without a key the tool says how to run setup
  assert.match(keyless.err.join('\n'), /start here: npx videvlog setup/)
  assert.match(keyless.err.join('\n'), /npx videvlog setup -k <key>/)
  // the message names the file of this machine (the config directory of the run)
  assert.ok(keyless.err.join('\n').includes(`${keyless.io.env?.VIDEVOLOG_CONFIG_DIR}/key`))
  const noProject = io({ fetchImpl })
  assert.equal(await run(['post', 'text', '--key-file', keyFile], noProject.io), EXIT.usage)
  assert.match(noProject.err[0]!, /no project/)
  const empty = io({ fetchImpl })
  assert.equal(await run(['post', '   ', '-p', 'demo', '--key-file', keyFile], empty.io), EXIT.usage)
  assert.match(empty.err[0]!, /empty/)
  assert.equal(seen.length, 0)
  const translateKey = join(mkdtempSync(join(tmpdir(), 'videvlog-tr-')), 'key')
  writeFileSync(translateKey, 'vishota_tr_0123456789abcdefghijklmnopqrstuvwxyz')
  const wrongKey = io({ fetchImpl })
  assert.equal(await run(['projects', '--key-file', translateKey], wrongKey.io), EXIT.usage)
  assert.match(wrongKey.err[0]!, /translation tool key/)
  assert.equal(await run(['post', 'text', '-p', 'demo', '--key-file', join(tmpdir(), 'no-such-key-file')], io({ fetchImpl }).io), EXIT.usage)
  assert.equal(await run(['post', 'text', '-p'], io({ fetchImpl }).io), EXIT.usage)
})

test('post: the text from a file and from stdin; both the argument and --file is a usage error', async () => {
  const { seen, fetchImpl } = site((request) => request.path === '/api/devlog/limits' ? limits : { status: 201, json: { note: { id: 'a3', version: null, body_md: '', created_at: '' }, left_today: 3, url: '/~demo' } })
  const file = join(mkdtempSync(join(tmpdir(), 'videvlog-note-')), 'note.md')
  writeFileSync(file, '  - one\n- two\n\n')
  const fromFile = io({ fetchImpl })
  assert.equal(await run(['post', '--file', file, '-p', 'demo', '--key-file', keyFile], fromFile.io), EXIT.ok)
  assert.deepEqual(seen.find((item) => item.method === 'POST')!.body, { project: 'demo', version: null, body_md: '- one\n- two' })
  const fromStdin = io({ fetchImpl, stdin: async () => 'from stdin\n' })
  assert.equal(await run(['post', '--file', '-', '-p', 'demo', '--key-file', keyFile], fromStdin.io), EXIT.ok)
  assert.equal((seen.filter((item) => item.method === 'POST')[1]!.body as { body_md: string }).body_md, 'from stdin')
  const both = io({ fetchImpl })
  assert.equal(await run(['post', 'text', '--file', file, '-p', 'demo', '--key-file', keyFile], both.io), EXIT.usage)
})

test('list, projects, retract: what the author sees', async () => {
  const { fetchImpl } = site((request) => {
    if (request.path.startsWith('/api/devlog/notes?project=demo')) return { status: 200, json: { items: [
      { id: 'b2', version: '0.2.3', body_md: 'Second note\n\nmore', created_at: '2026-12-28T10:00:00.000Z' },
      { id: 'b1', version: null, body_md: 'First note ' + 'x'.repeat(100), created_at: '2026-12-27T10:00:00.000Z' },
    ], page: 1, has_more: true } }
    if (request.path === '/api/devlog/projects') return { status: 200, json: { projects: [
      { slug: 'demo', name: 'Demo', used_today: 1, next_slot_at: null, devlog_enabled: true },
      { slug: 'old', name: 'Old', used_today: 3, next_slot_at: '2026-12-29T00:00:00.000Z', devlog_enabled: false },
    ] } }
    if (request.method === 'DELETE') return { status: 200, json: { ok: true } }
    return limits
  })
  const list = io({ fetchImpl })
  assert.equal(await run(['list', '-p', 'demo', '--key-file', keyFile], list.io), EXIT.ok)
  assert.deepEqual(list.out, ['2026-12-28  0.2.3       b2  Second note', `2026-12-27  -           b1  ${'First note ' + 'x'.repeat(69)}`, '  … more notes on the site'])
  const projects = io({ fetchImpl })
  assert.equal(await run(['projects', '--key-file', keyFile], projects.io), EXIT.ok)
  assert.deepEqual(projects.out, ['demo  Demo  today 1/3', 'old  Old  devlog is off'])
  assert.match(projects.err[0]!, /Devlog section is off for old/)
  const retract = io({ fetchImpl })
  assert.equal(await run(['retract', 'b2', '--key-file', keyFile], retract.io), EXIT.ok)
  assert.equal(retract.out[0], 'ok b2 retracted — the slot is free')
  const none = io({ fetchImpl })
  assert.equal(await run(['retract', '--key-file', keyFile], none.io), EXIT.usage)
})

test('guide, limits, usage, version: no key needed; usage is instant and offline', async () => {
  const offline = io({ fetchImpl: async () => { throw new Error('offline') } })
  assert.equal(await run([], offline.io), EXIT.ok)
  assert.match(offline.out[0]!, /^videvlog <command>/)
  assert.match(offline.out.join('\n'), /english   write notes in English/)
  const guide = io({ fetchImpl: async () => { throw new Error('offline') } })
  assert.equal(await run(['guide'], guide.io), EXIT.ok)
  assert.match(guide.out.join('\n'), /LANGUAGE: ENGLISH ONLY/)
  assert.match(guide.out.join('\n'), /up to 1000 characters \(hard limit/)
  // the three rules for agents: the current version only, no project name, the alias after a global install
  assert.match(guide.out.join('\n'), /ONLY THE CURRENT VERSION/)
  assert.match(guide.out.join('\n'), /no plans: "next", "coming soon", "roadmap" do not belong/)
  assert.match(guide.out.join('\n'), /NO PROJECT NAME/)
  assert.match(guide.out.join('\n'), /npm i -g videvlog.+and its alias `vlog`/)
  assert.match(offline.out.join('\n'), /version   only about the current version/)
  assert.match(offline.out.join('\n'), /no name   do not name the project/)
  assert.match(offline.out.join('\n'), /setup \[-k <key>\]/)
  const { fetchImpl } = site(() => limits)
  const shown = io({ fetchImpl })
  assert.equal(await run(['limits'], shown.io), EXIT.ok)
  assert.match(shown.out.join('\n'), /up to 1000 characters, 500 is the norm/)
  assert.match(shown.out[0]!, /limits of a devlog note \(https:\/\/vishota\.com\)/)
  const version = io({})
  assert.equal(await run(['--version'], version.io), EXIT.ok)
  assert.equal(version.out[0], VERSION)
  assert.equal(await run(['nonsense'], io({}).io), EXIT.usage)
  // the usage screen sends the author to the guide
  assert.match(offline.out.join('\n'), /start here: videvlog guide/)
})
