import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ConfigError, checkPastedKey, configDir, findConfigFile, loadConfig, normalizeSite, saveStoredKey } from '../src/config.js'

const dir = (): string => mkdtempSync(join(tmpdir(), 'videvlog-cfg-'))
// the config directory of every call is a fresh empty one: the key saved on the developer's machine is never read
const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({ VIDEVOLOG_CONFIG_DIR: join(dir(), 'config'), ...extra })

test('site: https everywhere, http only for localhost; path and trailing slash are dropped', () => {
  assert.equal(normalizeSite('https://vishota.com'), 'https://vishota.com')
  assert.equal(normalizeSite('https://vishota.com/'), 'https://vishota.com')
  assert.equal(normalizeSite('https://vishota.com/some/path?x=1'), 'https://vishota.com')
  assert.equal(normalizeSite('http://127.0.0.1:3000'), 'http://127.0.0.1:3000')
  assert.equal(normalizeSite('http://localhost:3000/'), 'http://localhost:3000')
  assert.equal(normalizeSite('http://[::1]:3000'), 'http://[::1]:3000')
  assert.throws(() => normalizeSite('http://vishota.com'), ConfigError)
  assert.throws(() => normalizeSite('ftp://vishota.com'), ConfigError)
  assert.throws(() => normalizeSite('vishota.com'), ConfigError)
  assert.throws(() => normalizeSite(''), ConfigError)
})

test('key: a file by preference; the environment variable works too; no key is null', () => {
  const root = dir()
  const file = join(root, 'key')
  writeFileSync(file, 'vishota_dl abc\n')
  assert.deepEqual(loadConfig({ keyFile: file }, env(), root), { site: 'https://vishota.com', key: 'vishota_dl abc', keySource: 'flag', project: null })
  assert.equal(loadConfig({}, env({ VIDEVOLOG_KEY_FILE: file }), root).keySource, 'env-file')
  assert.equal(loadConfig({}, env({ VIDEVOLOG_KEY: ' vishota_dl xyz ' }), root).key, 'vishota_dl xyz')
  assert.equal(loadConfig({}, env({ VIDEVOLOG_KEY_FILE: file, VIDEVOLOG_KEY: 'vishota_dl xyz' }), root).key, 'vishota_dl abc')
  assert.equal(loadConfig({}, env(), root).key, null)
  // the file wins over the flag? no — the flag wins over the environment
  const other = join(root, 'other')
  writeFileSync(other, 'vishota_dl other')
  assert.equal(loadConfig({ keyFile: other }, env({ VIDEVOLOG_KEY_FILE: file }), root).key, 'vishota_dl other')
})

test('key: a missing or empty file and a translation key are reported before any request', () => {
  const root = dir()
  assert.throws(() => loadConfig({ keyFile: join(root, 'nope') }, env(), root), /key file not found/)
  const empty = join(root, 'empty')
  writeFileSync(empty, '\n')
  assert.throws(() => loadConfig({ keyFile: empty }, env(), root), /key file is empty/)
  const translate = join(root, 'tr')
  writeFileSync(translate, 'vishota_tr_0123456789')
  assert.throws(() => loadConfig({ keyFile: translate }, env(), root), /translation tool key/)
  assert.throws(() => loadConfig({}, env({ VIDEVOLOG_KEY: 'vishota_tr_0123456789' }), root), /translation tool key/)
})

test('project: a flag, then the environment, then videvlog.json upward to the repository root', () => {
  const root = dir()
  const repo = join(root, 'repo')
  const deep = join(repo, 'apps', 'web')
  mkdirSync(deep, { recursive: true })
  mkdirSync(join(repo, '.git'))
  writeFileSync(join(repo, 'videvlog.json'), JSON.stringify({ project: 'demo' }))
  assert.equal(loadConfig({}, env(), deep).project, 'demo')
  assert.equal(loadConfig({}, env(), repo).project, 'demo')
  assert.equal(loadConfig({}, env(), root).project, null)
  assert.equal(loadConfig({}, env({ VIDEVOLOG_PROJECT: 'from-env' }), deep).project, 'from-env')
  assert.equal(loadConfig({ project: 'from-flag' }, env({ VIDEVOLOG_PROJECT: 'from-env' }), deep).project, 'from-flag')
  assert.equal(findConfigFile(deep), join(repo, 'videvlog.json'))
  // a broken file is named, not swallowed
  writeFileSync(join(repo, 'videvlog.json'), '{ not json')
  assert.throws(() => loadConfig({}, env(), deep), /not valid JSON/)
  writeFileSync(join(repo, 'videvlog.json'), JSON.stringify({ project: '  ' }))
  assert.throws(() => loadConfig({}, env(), deep), /must be a non-empty string/)
})

test('site: the flag, then the environment, then the default; a bad address is reported', () => {
  const root = dir()
  assert.equal(loadConfig({}, env({ VIDEVOLOG_SITE: 'https://example.org/' }), root).site, 'https://example.org')
  assert.equal(loadConfig({ site: 'http://localhost:3000' }, env({ VIDEVOLOG_SITE: 'https://example.org' }), root).site, 'http://localhost:3000')
  assert.throws(() => loadConfig({ site: 'http://example.org' }, env(), root), /https:\/\/ \(http:\/\/ is allowed for localhost only\)/)
})

test('the key saved by setup: the last place to look; the flag and the environment still win', () => {
  const root = dir()
  const environ = env()
  assert.equal(loadConfig({}, environ, root).keySource, 'none')
  const first = saveStoredKey('vishota_dl_saved', environ)
  assert.equal(first.replaced, false)
  assert.equal(first.file, join(environ.VIDEVOLOG_CONFIG_DIR!, 'key'))
  assert.equal(readFileSync(first.file, 'utf8'), 'vishota_dl_saved\n')
  // the owner alone can read it — the directory and the file
  if (process.platform !== 'win32') {
    assert.equal(statSync(first.file).mode & 0o777, 0o600)
    assert.equal(statSync(environ.VIDEVOLOG_CONFIG_DIR!).mode & 0o777, 0o700)
  }
  assert.deepEqual(loadConfig({}, environ, root), { site: 'https://vishota.com', key: 'vishota_dl_saved', keySource: 'setup', project: null })
  const other = join(root, 'other')
  writeFileSync(other, 'vishota_dl_other')
  assert.equal(loadConfig({ keyFile: other }, environ, root).keySource, 'flag')
  assert.equal(loadConfig({}, { ...environ, VIDEVOLOG_KEY_FILE: other }, root).keySource, 'env-file')
  assert.equal(loadConfig({}, { ...environ, VIDEVOLOG_KEY: 'vishota_dl_xyz' }, root).keySource, 'env')
  // setup again with another key: the file is replaced, its rights stay
  const second = saveStoredKey('vishota_dl_second', environ)
  assert.equal(second.replaced, true)
  assert.equal(readFileSync(second.file, 'utf8'), 'vishota_dl_second\n')
  chmodSync(second.file, 0o644)
  saveStoredKey('vishota_dl_third', environ)
  if (process.platform !== 'win32') assert.equal(statSync(second.file).mode & 0o777, 0o600)
})

test('config directory: VIDEVOLOG_CONFIG_DIR, then XDG_CONFIG_HOME, then ~/.config', () => {
  assert.equal(configDir({ VIDEVOLOG_CONFIG_DIR: '/tmp/own' }), '/tmp/own')
  assert.equal(configDir({ XDG_CONFIG_HOME: '/tmp/xdg' }), join('/tmp/xdg', 'videvlog'))
  assert.equal(configDir({ VIDEVOLOG_CONFIG_DIR: '  ', XDG_CONFIG_HOME: '/tmp/xdg' }), join('/tmp/xdg', 'videvlog'))
  assert.equal(configDir({ HOME: '/tmp/home' }), join('/tmp/home', '.config', 'videvlog'))
})

test('a pasted key: empty, the whole command, a translation key are named; any other single word passes', () => {
  assert.equal(checkPastedKey(`  vishota_dl_x\n`), 'vishota_dl_x')
  assert.throws(() => checkPastedKey('  \n'), /no key: nothing was pasted/)
  assert.throws(() => checkPastedKey('npx videvlog setup -k vishota_dl_x'), /not a key alone/)
  assert.throws(() => checkPastedKey('vishota_tr_0123456789'), /translation tool key/)
})
