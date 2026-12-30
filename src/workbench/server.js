import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const indexFile = join(here, 'index.html')

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value, null, 2))
}

function bvidFrom(pathname, suffix) {
  const prefix = '/api/videos/'
  if (!pathname.startsWith(prefix) || !pathname.endsWith(suffix)) return null
  const value = pathname.slice(prefix.length, pathname.length - suffix.length)
  return value && /^[A-Za-z0-9_-]+$/.test(value) ? decodeURIComponent(value) : null
}

export function createWorkbenchServer({ adapter }) {
  if (!adapter) throw new TypeError('adapter is required')
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(await readFile(indexFile, 'utf8'))
      }
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, mode: 'read-only', writeActions: 'disabled' })
      }
      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'method_not_allowed', message: 'M1 工作台只提供只读接口。' })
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
      return sendJson(res, 500, { error: 'internal_error', message: error.message })
    }
  })
}

export async function startWorkbench({ adapter, host = '127.0.0.1', port = 3088 }) {
  const server = createWorkbenchServer({ adapter })
  await new Promise((resolve) => server.listen(port, host, resolve))
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  return { server, host, port: actualPort, url: `http://${host}:${actualPort}` }
}
