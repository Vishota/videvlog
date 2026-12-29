// Settings of a run: where the site is, where the key is, which project. Precedence: a flag, then an
// environment variable, then a file next to the work. The key is read from a file by preference — a key in an
// environment variable or a command line ends up in logs and shell history.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export interface Flags {
  site?: string
  keyFile?: string
  project?: string
}

export interface Config {
  site: string
  key: string | null
  keySource: 'flag' | 'env-file' | 'env' | 'none'
  /** project slug — from a flag, the environment or videvlog.json above the working directory */
  project: string | null
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export const DEFAULT_SITE = 'https://vishota.com'
export const CONFIG_FILE = 'videvlog.json'

/** https:// everywhere; http:// only for a local stand (127.0.0.1, localhost, ::1). Path and query are dropped. */
export function normalizeSite(raw: string): string {
  let url: URL
  try { url = new URL(raw) } catch { throw new ConfigError(`--site must be an address, got "${raw}"`) }
  const local = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new ConfigError(`--site must be https:// (http:// is allowed for localhost only), got "${url.protocol}//${url.host}"`)
  }
  return url.origin
}

/** videvlog.json upward from start to the repository root (a directory with .git) or the filesystem root. */
export function findConfigFile(start: string = process.cwd()): string | null {
  let dir = resolve(start)
  for (;;) {
    const candidate = resolve(dir, CONFIG_FILE)
    if (existsSync(candidate)) return candidate
    if (existsSync(resolve(dir, '.git')) || dirname(dir) === dir) return null
    dir = dirname(dir)
  }
}

function readProjectFile(start: string): string | null {
  const file = findConfigFile(start)
  if (!file) return null
  let parsed: unknown
  try { parsed = JSON.parse(readFileSync(file, 'utf8')) } catch (error) {
    throw new ConfigError(`${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  const project = (parsed as { project?: unknown } | null)?.project
  if (project === undefined) return null
  if (typeof project !== 'string' || project.trim() === '') throw new ConfigError(`${file}: "project" must be a non-empty string`)
  return project.trim()
}

function readKeyFile(path: string): string {
  if (!existsSync(path)) throw new ConfigError(`key file not found: ${path}`)
  const key = readFileSync(path, 'utf8').trim()
  if (key === '') throw new ConfigError(`key file is empty: ${path}`)
  if (key.startsWith('vishota_tr_')) throw new ConfigError('this is a translation tool key — videvlog needs its own key (settings → "Tool key for videvlog")')
  return key
}

export function loadConfig(flags: Flags, env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): Config {
  const siteRaw = flags.site ?? env.VIDEVOLOG_SITE
  const site = siteRaw === undefined || siteRaw === '' ? DEFAULT_SITE : normalizeSite(siteRaw)
  const keyFile = flags.keyFile ?? env.VIDEVOLOG_KEY_FILE
  let key: string | null = null
  let keySource: Config['keySource'] = 'none'
  if (keyFile !== undefined && keyFile !== '') {
    key = readKeyFile(keyFile)
    keySource = flags.keyFile !== undefined ? 'flag' : 'env-file'
  } else if (env.VIDEVOLOG_KEY) {
    key = readKeyFileValue(env.VIDEVOLOG_KEY)
    keySource = 'env'
  }
  const project = firstNonEmpty(flags.project, env.VIDEVOLOG_PROJECT, () => readProjectFile(cwd))
  return { site, key, keySource, project }
}

function readKeyFileValue(value: string): string {
  const key = value.trim()
  if (key === '') throw new ConfigError('VIDEVOLOG_KEY is empty')
  if (key.startsWith('vishota_tr_')) throw new ConfigError('this is a translation tool key — videvlog needs its own key (settings → "Tool key for videvlog")')
  return key
}

function firstNonEmpty(...values: (string | undefined | (() => string | null))[]): string | null {
  for (const value of values) {
    const resolved = typeof value === 'function' ? value() : value
    if (resolved !== undefined && resolved !== null && resolved.trim() !== '') return resolved.trim()
  }
  return null
}
