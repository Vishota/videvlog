import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ConfigError, findConfigFile, loadConfig, normalizeSite } from '../src/config.js'

const dir = (): string => mkdtempSync(join(tmpdir(), 'videvlog-cfg-'))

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
  assert.deepEqual(loadConfig({ keyFile: file }, {}, root), { site: 'https://vishota.com', key: 'vishota_dl abc', keySource: 'flag', project: null })
  assert.equal(loadConfig({}, { VIDEVOLOG_KEY_FILE: file }, root).keySource, 'env-file')
  assert.equal(loadConfig({}, { VIDEVOLOG_KEY: ' vishota_dl xyz ' }, root).key, 'vishota_dl xyz')
  assert.equal(loadConfig({}, { VIDEVOLOG_KEY_FILE: file, VIDEVOLOG_KEY: 'vishota_dl xyz' }, root).key, 'vishota_dl abc')
  assert.equal(loadConfig({}, {}, root).key, null)
  // the file wins over the flag? no — the flag wins over the environment
  const other = join(root, 'other')
  writeFileSync(other, 'vishota_dl other')
  assert.equal(loadConfig({ keyFile: other }, { VIDEVOLOG_KEY_FILE: file }, root).key, 'vishota_dl other')
})

test('key: a missing or empty file and a translation key are reported before any request', () => {
  const root = dir()
  assert.throws(() => loadConfig({ keyFile: join(root, 'nope') }, {}, root), /key file not found/)
  const empty = join(root, 'empty')
  writeFileSync(empty, '\n')
  assert.throws(() => loadConfig({ keyFile: empty }, {}, root), /key file is empty/)
  const translate = join(root, 'tr')
  writeFileSync(translate, 'vishota_tr_0123456789')
  assert.throws(() => loadConfig({ keyFile: translate }, {}, root), /translation tool key/)
  assert.throws(() => loadConfig({}, { VIDEVOLOG_KEY: 'vishota_tr_0123456789' }, root), /translation tool key/)
})

test('project: a flag, then the environment, then videvlog.json upward to the repository root', () => {
  const root = dir()
  const repo = join(root, 'repo')
  const deep = join(repo, 'apps', 'web')
  mkdirSync(deep, { recursive: true })
  mkdirSync(join(repo, '.git'))
  writeFileSync(join(repo, 'videvlog.json'), JSON.stringify({ project: 'demo' }))
  assert.equal(loadConfig({}, {}, deep).project, 'demo')
  assert.equal(loadConfig({}, {}, repo).project, 'demo')
  assert.equal(loadConfig({}, {}, root).project, null)
  assert.equal(loadConfig({}, { VIDEVOLOG_PROJECT: 'from-env' }, deep).project, 'from-env')
  assert.equal(loadConfig({ project: 'from-flag' }, { VIDEVOLOG_PROJECT: 'from-env' }, deep).project, 'from-flag')
  assert.equal(findConfigFile(deep), join(repo, 'videvlog.json'))
  // a broken file is named, not swallowed
  writeFileSync(join(repo, 'videvlog.json'), '{ not json')
  assert.throws(() => loadConfig({}, {}, deep), /not valid JSON/)
  writeFileSync(join(repo, 'videvlog.json'), JSON.stringify({ project: '  ' }))
  assert.throws(() => loadConfig({}, {}, deep), /must be a non-empty string/)
})

test('site: the flag, then the environment, then the default; a bad address is reported', () => {
  const root = dir()
  assert.equal(loadConfig({}, { VIDEVOLOG_SITE: 'https://example.org/' }, root).site, 'https://example.org')
  assert.equal(loadConfig({ site: 'http://localhost:3000' }, { VIDEVOLOG_SITE: 'https://example.org' }, root).site, 'http://localhost:3000')
  assert.throws(() => loadConfig({ site: 'http://example.org' }, {}, root), /https:\/\/ \(http:\/\/ is allowed for localhost only\)/)
})
