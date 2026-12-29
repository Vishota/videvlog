import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import { ApiError, call } from '../src/api.js'

// A real HTTP server on localhost: the request line, headers and body are what the site gets.
async function stand(handler: (request: IncomingMessage, body: string, response: ServerResponse) => void): Promise<{ server: Server; site: string }> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    request.on('end', () => handler(request, Buffer.concat(chunks).toString('utf8'), response))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no address')
  return { server, site: `http://127.0.0.1:${address.port}` }
}

test('request: method, path, JSON body and the key in the header; the JSON answer comes back parsed', async () => {
  type Seen = { method?: string; url?: string; auth?: string; type?: string; body: string }
  const state: { seen: Seen | null } = { seen: null }
  const { server, site } = await stand((request, body, response) => {
    state.seen = { method: request.method, url: request.url, auth: request.headers.authorization, type: request.headers['content-type'], body }
    response.writeHead(201, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ note: { id: 'a1' }, left_today: 2 }))
  })
  try {
    const result = await call<{ note: { id: string } }>({ site, key: 'vishota_dl_test' }, 'POST', '/api/devlog/notes', { project: 'demo', version: null, body_md: 'text' })
    assert.deepEqual(result, { note: { id: 'a1' }, left_today: 2 })
    assert.deepEqual(state.seen, { method: 'POST', url: '/api/devlog/notes', auth: 'Bearer vishota_dl_test', type: 'application/json', body: '{"project":"demo","version":null,"body_md":"text"}' })
    // public endpoints carry no key
    await call({ site }, 'GET', '/api/devlog/limits')
    assert.equal(state.seen?.method, 'GET')
    assert.equal(state.seen?.auth, undefined)
    assert.equal(state.seen?.type, undefined)
  } finally { server.close() }
})

test('the site refuses: status, code and message come as ApiError', async () => {
  const { server, site } = await stand((_request, _body, response) => {
    response.writeHead(429, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Daily limit: 3 notes per project.' } }))
  })
  try {
    await assert.rejects(call({ site, key: 'vishota_dl_test' }, 'POST', '/api/devlog/notes', {}), (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 429)
      assert.equal(error.code, 'RATE_LIMITED')
      assert.equal(error.message, 'Daily limit: 3 notes per project.')
      return true
    })
  } finally { server.close() }
})

test('a non-JSON answer and an unreachable site: the status or the network error, never a crash', async () => {
  const { server, site } = await stand((_request, _body, response) => { response.writeHead(502, { 'content-type': 'text/html' }); response.end('<html>bad gateway</html>') })
  try {
    await assert.rejects(call({ site }, 'GET', '/api/devlog/limits'), (error: unknown) => error instanceof ApiError && error.status === 502 && error.code === 'HTTP' && /bad gateway/.test(error.message))
  } finally { server.close() }
  await assert.rejects(call({ site: 'http://127.0.0.1:1', timeoutMs: 2_000 }, 'GET', '/api/devlog/limits'), (error: unknown) => error instanceof ApiError && error.status === 0 && error.code === 'NETWORK')
})

test('the key never appears in an error message', async () => {
  const { server, site } = await stand((_request, _body, response) => {
    response.writeHead(500, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'failed for Bearer vishota_dl_secret' } }))
  })
  try {
    await assert.rejects(call({ site, key: 'vishota_dl_secret' }, 'GET', '/api/devlog/projects'), (error: unknown) => error instanceof ApiError && error.message === 'failed for Bearer <key>')
  } finally { server.close() }
})
