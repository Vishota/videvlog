#!/usr/bin/env node
// videvlog — devlog notes for vishota.com projects. The command layer is dist/cli.js (src/cli.ts).
import { run } from '../dist/cli.js'

const code = await run(process.argv.slice(2), {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
})
process.exitCode = code
