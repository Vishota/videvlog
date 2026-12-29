// HTTP to the site: one function for every endpoint. Errors come back as ApiError with the status and the
// code of the site ({ error: { code, message } }) — the CLI prints the message and picks the exit code.

export interface SiteOptions {
  /** base address, without a trailing slash: https://vishota.com */
  site: string
  /** tool key (Authorization: Bearer); endpoints of the tool need it, public ones do not */
  key?: string
  /** the running version — goes to the site in x-videvlog-version: the site knows its minimum and refuses an old tool */
  toolVersion?: string
  /** transport — tests pass a recording fake, so nothing reaches the real site */
  fetchImpl?: FetchLike
  /** request timeout, ms */
  timeoutMs?: number
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The key never gets into messages, logs or errors: only the prefix of its hash-like body is shown. */
const redact = (text: string, key?: string): string => (key ? text.split(key).join('<key>') : text)

export interface FetchLike {
  (input: string | URL, init?: RequestInit): Promise<Response>
}

export async function call<T>(
  options: SiteOptions,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
  let response: Response
  try {
    response = await fetchImpl(`${options.site}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(options.key ? { authorization: `Bearer ${options.key}` } : {}),
        ...(options.toolVersion ? { 'x-videvlog-version': options.toolVersion } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
  } catch (error) {
    throw new ApiError(0, 'NETWORK', `Cannot reach ${options.site}: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    clearTimeout(timer)
  }
  const text = await response.text()
  let payload: unknown = null
  try { payload = text ? JSON.parse(text) : null } catch { /* not JSON: the status says it all */ }
  if (response.ok) return payload as T
  const error = (payload as { error?: { code?: string; message?: string } } | null)?.error
  const fallback = `HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`
  throw new ApiError(response.status, error?.code ?? 'HTTP', redact(error?.message ?? fallback, options.key))
}
