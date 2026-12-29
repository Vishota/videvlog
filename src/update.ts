// Keeping the tool current (UD-137, card 297 — the owner's answer A): nothing on the agent's machine runs by
// itself. Once a day the tool asks the npm registry for the latest version and, if its own is older, says so on
// stderr with the ready command — agents read stderr and update. Offline — silent. Every request to the site carries
// the tool version in a header: the site knows its minimum and refuses an old tool with a clear message instead of
// a strange error (the hard level, on the site's side).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { configDir } from './config.js'
import type { FetchLike } from './api.js'

export const REGISTRY_URL = 'https://registry.npmjs.org/videvlog/latest'
export const DAY_MS = 24 * 60 * 60 * 1000
export const UPDATE_HINT = 'update: npx videvlog@latest setup   or   npm i -g videvlog@latest   (videvlog update — for the global install)'

/** `x.y.z` and nothing else: the registry publishes plain versions only. */
const parts = (version: string): number[] | null => (/^\d+(\.\d+){0,2}$/.test(version) ? version.split('.').map(Number) : null)

/** true — `latest` is strictly newer than `current`; anything unparsable — false (no warning on garbage). */
export function isNewer(latest: string, current: string): boolean {
  const a = parts(latest)
  const b = parts(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

export const updateCheckFile = (env: NodeJS.ProcessEnv = process.env): string => join(configDir(env), 'update-check')

interface Cache { checked_at: number; latest: string | null }

function readCache(file: string): Cache | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Cache>
    return typeof parsed.checked_at === 'number' ? { checked_at: parsed.checked_at, latest: typeof parsed.latest === 'string' ? parsed.latest : null } : null
  } catch { return null }
}

function writeCache(file: string, cache: Cache): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, JSON.stringify(cache))
  } catch { /* no rights — the next run asks the registry again */ }
}

export interface UpdateOptions {
  current: string
  env: NodeJS.ProcessEnv
  /** transport to the registry; tests pass a fake, nothing reaches the network */
  registryFetch?: FetchLike
  now?: () => number
  /** request timeout, ms */
  timeoutMs?: number
}

async function latestFromRegistry(options: UpdateOptions): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 3000)
  try {
    const response = await (options.registryFetch ?? fetch)(REGISTRY_URL, { signal: controller.signal, headers: { accept: 'application/json' } })
    if (!response.ok) return null
    const body = (await response.json()) as { version?: unknown }
    return typeof body.version === 'string' ? body.version : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** The latest published version — from the cache when it is under a day old, else from the registry. Null — unknown. */
export async function latestVersion(options: UpdateOptions): Promise<string | null> {
  const file = updateCheckFile(options.env)
  const now = (options.now ?? Date.now)()
  const cached = existsSync(file) ? readCache(file) : null
  if (cached && now - cached.checked_at < DAY_MS) return cached.latest
  // a failure is remembered for the day too: an offline machine must not wait for the timeout on every run
  const latest = await latestFromRegistry(options)
  writeCache(file, { checked_at: now, latest })
  return latest
}

/** stderr warning when the tool is behind; never throws — a check must not break the command. */
export async function warnIfOutdated(io: { err: (line: string) => void; env?: NodeJS.ProcessEnv; registryFetch?: FetchLike }, current: string): Promise<void> {
  if (io.env?.VIDEVOLOG_NO_UPDATE_CHECK) return
  try {
    const latest = await latestVersion({ current, env: io.env ?? process.env, registryFetch: io.registryFetch })
    if (latest && isNewer(latest, current)) io.err(`warning: videvlog ${current} is out of date — ${latest} is on npm.\n  ${UPDATE_HINT}`)
  } catch { /* the check is a courtesy: nothing to say when it fails */ }
}
