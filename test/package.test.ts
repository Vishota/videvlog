import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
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
