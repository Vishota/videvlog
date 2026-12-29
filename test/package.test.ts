import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ALIAS, VERSION } from '../src/cli.js'

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { name: string; version: string; license: string; bin: { videvlog: string; vlog: string }; engines: { node: string } }

test('the tool version is the package version', () => {
  assert.equal(VERSION, pkg.version)
  assert.equal(pkg.name, 'videvlog')
})

test('the package is GPL-3.0, like the site and the other tools of the owner; the executable is in the package', () => {
  assert.equal(pkg.license, 'GPL-3.0-only')
  assert.match(readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8').slice(0, 200), /GNU GENERAL PUBLIC LICENSE\s+Version 3/)
  assert.equal(pkg.bin.videvlog, 'bin/videvlog.js')
  // the alias is the same executable under a second name: both appear after npm i -g
  assert.equal(ALIAS, 'vlog')
  assert.equal(pkg.bin.vlog, 'bin/videvlog.js')
  // bin/videvlog.js imports the command layer; both must be in the tarball
  assert.equal(existsSync(new URL('../../dist/cli.js', import.meta.url)), true)
  const entry = readFileSync(new URL('../../bin/videvlog.js', import.meta.url), 'utf8')
  assert.match(entry, /^#!\/usr\/bin\/env node/)
})

// ревью карточки 297: в настоящем бинарнике VIDEVOLOG_NO_UPDATE_CHECK игнорировался — точка входа не передавала окружение.
// Запуск собранного bin/videvlog.js дочерним процессом: с флагом реестр не спрашивается и кеша нет; VIDEVOLOG_SITE действует.
test('the built binary passes the environment to the command layer: VIDEVOLOG_NO_UPDATE_CHECK and VIDEVOLOG_SITE work', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'videvlog-bin-'))
  const env = { ...process.env, VIDEVOLOG_CONFIG_DIR: join(dir, 'config'), VIDEVOLOG_NO_UPDATE_CHECK: '1', VIDEVOLOG_SITE: 'http://localhost:1' }
  const result = await new Promise<{ code: number | string; out: string; err: string }>((resolve) => {
    execFile(process.execPath, [fileURLToPath(new URL('../../bin/videvlog.js', import.meta.url)), 'limits'], { env, timeout: 20_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (error as NodeJS.ErrnoException & { code: number | string }).code : 0, out: stdout, err: stderr })
    })
  })
  assert.equal(result.code, 0, result.err)
  assert.ok(result.out.includes('the site is unreachable'), result.out)
  assert.equal(existsSync(join(dir, 'config', 'update-check')), false)
  assert.equal(result.err, '')
})
