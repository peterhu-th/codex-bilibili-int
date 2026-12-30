import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { WriteGateError } from '../core/write-gate.js'

const here = dirname(fileURLToPath(import.meta.url))
const indexFile = join(here, 'index.html')

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value, null, 2))
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  let body = ''
  for await (const chunk of req) {
    body += chunk.toString()
    if (Buffer.byteLength(body) > maxBytes) {
      const error = new Error('request body too large')
      error.code = 'body_too_large'
      throw error
    }
  }
  if (!body.trim()) return {}
  try { return JSON.parse(body) } catch {
    const error = new Error('request body must be valid JSON')
    error.code = 'invalid_json'
    throw error
  }
}

function writeErrorStatus(error) {
  if (error?.code === 'preview_not_found') return 404
  if (['scope_disabled', 'target_not_allowlisted'].includes(error?.code)) return 403
  if (error?.code === 'rate_limited') return 429
  if (['confirmation_required', 'invalid_state'].includes(error?.code)) return 409
  if (error?.code === 'receipt_unverified') return 502
  if (error?.code === 'body_too_large') return 413
  if (error?.code === 'invalid_json') return 400
  return 400
}

function bvidFrom(pathname, suffix) {
  const prefix = '/api/videos/'
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) return null
  const value = pathname.slice(prefix.length, pathname.length - suffix.length)
  return value && /^[A-Za-z0-9_-]+$/.test(value) ? decodeURIComponent(value) : null
}

export function createWorkbenchServer({ adapter, writeGate = null }) {
  if (!adapter) throw new TypeError('adapter is required')
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(await readFile(indexFile, 'utf8'))
      }
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, mode: writeGate ? (writeGate.dryRun ? 'dry-run' : 'controlled-write') : 'read-only', writeActions: writeGate ? 'preview-confirm-execute' : 'disabled' })
      }
      if (req.method === 'POST' && url.pathname === '/api/actions/preview') {
        if (!writeGate) return sendJson(res, 403, { error: 'write_actions_disabled' })
        const body = await readJsonBody(req)
        return sendJson(res, 201, writeGate.createPreview(body))
      }
      const actionMatch = url.pathname.match(/^\/api\/actions\/([^/]+)(?:\/(confirm|execute))?$/)
      if (actionMatch && req.method === 'GET') {
        if (!writeGate) return sendJson(res, 403, { error: 'write_actions_disabled' })
        return sendJson(res, 200, writeGate.getPreview(decodeURIComponent(actionMatch[1])))
      }
      if (actionMatch && req.method === 'POST') {
        if (!writeGate) return sendJson(res, 403, { error: 'write_actions_disabled' })
        const previewId = decodeURIComponent(actionMatch[1])
        if (actionMatch[2] === 'confirm') {
          const body = await readJsonBody(req)
          return sendJson(res, 200, writeGate.confirm({ previewId, confirmationToken: body.confirmationToken }))
        }
        if (actionMatch[2] === 'execute') return sendJson(res, 200, await writeGate.execute({ previewId }))
        return sendJson(res, 405, { error: 'method_not_allowed' })
      }
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'method_not_allowed', message: '工作台只提供已配置的接口。' })
      }
      if (url.pathname === '/api/account/profile') return sendJson(res, 200, await adapter.getAccountProfile())
      if (url.pathname === '/api/history') return sendJson(res, 200, await adapter.getInteractionHistory({ limit: url.searchParams.get('limit') }))
      if (url.pathname === '/api/videos/search') {
        return sendJson(res, 200, await adapter.searchVideos({
          query: url.searchParams.get('q') ?? '', page: url.searchParams.get('page') ?? 1,
          pageSize: url.searchParams.get('pageSize') ?? 20,
        }))
      }
      const subtitleBvid = bvidFrom(url.pathname, '/subtitle')
      if (subtitleBvid) return sendJson(res, 200, await adapter.getSubtitle(subtitleBvid))
      const commentsBvid = bvidFrom(url.pathname, '/comments')
      if (commentsBvid) {
        return sendJson(res, 200, await adapter.getComments(commentsBvid, {
          page: url.searchParams.get('page') ?? 1, pageSize: url.searchParams.get('pageSize') ?? 20,
        }))
      }
      const prefix = '/api/videos/'
      if (url.pathname.startsWith(prefix)) {
        const bvid = url.pathname.slice(prefix.length)
        if (!/^[A-Za-z0-9_-]+$/.test(bvid)) return sendJson(res, 400, { error: 'invalid_bvid' })
        const value = await adapter.getVideo(decodeURIComponent(bvid))
        return value ? sendJson(res, 200, value) : sendJson(res, 404, { error: 'not_found' })
      }
      return sendJson(res, 404, { error: 'not_found' })
    } catch (error) {
      if (error instanceof WriteGateError || ['body_too_large', 'invalid_json'].includes(error?.code)) {
        return sendJson(res, writeErrorStatus(error), { error: error.code, message: error.message, details: error.details })
      }
      return sendJson(res, 500, { error: 'internal_error', message: error.message })
    }
  })
}

export async function startWorkbench({ adapter, writeGate = null, host = '127.0.0.1', port = 3088 }) {
  const server = createWorkbenchServer({ adapter, writeGate })
  await new Promise((resolve) => server.listen(port, host, resolve))
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  return { server, host, port: actualPort, url: `http://${host}:${actualPort}` }
}
