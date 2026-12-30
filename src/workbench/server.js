import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { WriteGateError } from '../core/write-gate.js'
import { credentialCookie, saveBilibiliCredentials } from '../bilibili/credentials.js'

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
  if (['scope_disabled', 'target_not_allowlisted', 'write_actions_disabled'].includes(error?.code)) return 403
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

function commentReplyPath(pathname) {
  const match = pathname.match(/^\/api\/videos\/([A-Za-z0-9_-]+)\/comments\/([0-9]+)\/replies$/)
  return match ? { bvid: decodeURIComponent(match[1]), rpid: match[2] } : null
}

function idFrom(pathname, prefix) {
  if (!pathname.startsWith(prefix)) return null
  const value = pathname.slice(prefix.length).split('/')[0]
  return value && /^[A-Za-z0-9_-]+$/.test(value) ? decodeURIComponent(value) : null
}

function requireStore(store) {
  if (!store) {
    const error = new Error('workbench store is not configured')
    error.code = 'store_not_configured'
    throw error
  }
  return store
}

async function updateLedger(store, id, values) {
  if (store && id) await store.updateAction(id, values)
}

async function tryUpdateLedger(store, id, values) {
  try { await updateLedger(store, id, values) } catch { /* preserve the primary action error */ }
}

export function createWorkbenchServer({ adapter, writeGate = null, store = null, qrLogin = null, credentialFile = '', privateMessagesEnabled = false }) {
  if (!adapter) throw new TypeError('adapter is required')
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(await readFile(indexFile, 'utf8'))
      }
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          mode: writeGate ? (writeGate.dryRun ? 'dry-run' : 'controlled-write') : 'read-only',
          writeActions: writeGate ? 'preview-confirm-execute' : 'disabled',
          store: Boolean(store),
          qrLogin: Boolean(qrLogin),
          privateMessages: Boolean(privateMessagesEnabled),
        })
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/qr/start') {
        if (!qrLogin) return sendJson(res, 501, { error: 'qr_login_unavailable' })
        return sendJson(res, 200, await qrLogin.start())
      }
      if (req.method === 'POST' && url.pathname === '/api/auth/qr/poll') {
        if (!qrLogin) return sendJson(res, 501, { error: 'qr_login_unavailable' })
        const body = await readJsonBody(req)
        const result = await qrLogin.poll(body.qrcodeKey)
        if (result.status === 'confirmed') {
          if (credentialFile) await saveBilibiliCredentials(credentialFile, result.credentials)
          if ('cookie' in adapter) adapter.cookie = credentialCookie(result.credentials)
        }
        return sendJson(res, 200, { status: result.status, saved: result.status === 'confirmed' && Boolean(credentialFile) })
      }

      if (req.method === 'POST' && url.pathname === '/api/actions/preview') {
        if (!writeGate) return sendJson(res, 403, { error: 'write_actions_disabled' })
        const body = await readJsonBody(req)
        const preview = writeGate.createPreview(body)
        if (store) await store.recordAction({
          id: preview.previewId, kind: preview.scope, scope: preview.scope, targetId: preview.target,
          content: preview.content, sourceRefs: body.sourceRefs ?? [], idempotencyKey: preview.idempotencyKey,
          status: 'proposed',
        })
        return sendJson(res, 201, preview)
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
          const result = writeGate.confirm({ previewId, confirmationToken: body.confirmationToken })
          await updateLedger(store, previewId, { status: 'confirmed' })
          return sendJson(res, 200, result)
        }
        if (actionMatch[2] === 'execute') {
          try {
            const result = await writeGate.execute({ previewId })
            await tryUpdateLedger(store, previewId, { status: result.status === 'simulated' ? 'simulated' : 'verified', receipt: result.receipt })
            return sendJson(res, 200, result)
          } catch (error) {
            await tryUpdateLedger(store, previewId, { status: error.code === 'receipt_unverified' ? 'ambiguous' : 'failed', error: error.message, receipt: error.details?.receipt })
            throw error
          }
        }
        return sendJson(res, 405, { error: 'method_not_allowed' })
      }

      if (url.pathname === '/api/memories') {
        const workbenchStore = requireStore(store)
        if (req.method === 'GET') return sendJson(res, 200, { items: workbenchStore.listMemories({ status: url.searchParams.get('status') ?? undefined, query: url.searchParams.get('q') ?? undefined }) })
        if (req.method === 'POST') return sendJson(res, 201, await workbenchStore.addMemory(await readJsonBody(req)))
      }
      const memoryId = idFrom(url.pathname, '/api/memories/')
      if (memoryId && /^\/api\/memories\/[^/]+$/.test(url.pathname)) {
        const workbenchStore = requireStore(store)
        if (req.method === 'GET') return sendJson(res, 200, workbenchStore.getMemory(memoryId) ?? { error: 'not_found' })
        if (req.method === 'PATCH') return sendJson(res, 200, await workbenchStore.updateMemory(memoryId, await readJsonBody(req)))
        if (req.method === 'DELETE') return sendJson(res, 200, await workbenchStore.deleteMemory(memoryId))
      }
      if (url.pathname === '/api/drafts') {
        const workbenchStore = requireStore(store)
        if (req.method === 'GET') return sendJson(res, 200, { items: workbenchStore.listDrafts({ status: url.searchParams.get('status') ?? undefined, kind: url.searchParams.get('kind') ?? undefined }) })
        if (req.method === 'POST') return sendJson(res, 201, await workbenchStore.createDraft(await readJsonBody(req)))
      }
      const draftId = idFrom(url.pathname, '/api/drafts/')
      if (draftId && /^\/api\/drafts\/[^/]+$/.test(url.pathname)) {
        const workbenchStore = requireStore(store)
        if (req.method === 'GET') return sendJson(res, 200, workbenchStore.getDraft(draftId) ?? { error: 'not_found' })
        if (req.method === 'PATCH') return sendJson(res, 200, await workbenchStore.updateDraft(draftId, await readJsonBody(req)))
      }
      if (url.pathname === '/api/actions' && req.method === 'GET') {
        return sendJson(res, 200, { items: requireStore(store).listActions({ status: url.searchParams.get('status') ?? undefined, scope: url.searchParams.get('scope') ?? undefined }) })
      }

      if (req.method !== 'GET') {
        return sendJson(res, 405, { error: 'method_not_allowed', message: '工作台只提供已配置的接口。' })
      }
      if (url.pathname === '/api/account/profile') return sendJson(res, 200, await adapter.getAccountProfile())
      if (url.pathname === '/api/history') return sendJson(res, 200, await adapter.getInteractionHistory({ limit: url.searchParams.get('limit') }))
      if (url.pathname === '/api/messages/sessions') {
        if (!privateMessagesEnabled) return sendJson(res, 403, { error: 'private_messages_disabled' })
        if (typeof adapter.getPrivateSessions !== 'function') return sendJson(res, 501, { error: 'private_messages_unavailable' })
        return sendJson(res, 200, await adapter.getPrivateSessions({
          sessionType: url.searchParams.get('sessionType') ?? 4,
          size: Math.min(100, Math.max(1, Number(url.searchParams.get('size') ?? 50))),
        }))
      }
      const messagesMatch = url.pathname.match(/^\/api\/messages\/([^/]+)$/)
      if (messagesMatch) {
        if (!privateMessagesEnabled) return sendJson(res, 403, { error: 'private_messages_disabled' })
        if (typeof adapter.getPrivateMessages !== 'function') return sendJson(res, 501, { error: 'private_messages_unavailable' })
        const talkerId = decodeURIComponent(messagesMatch[1])
        if (!/^\d+$/.test(talkerId)) return sendJson(res, 400, { error: 'invalid_talker_id' })
        return sendJson(res, 200, await adapter.getPrivateMessages(talkerId, {
          sessionType: url.searchParams.get('sessionType') ?? 1,
          size: Math.min(200, Math.max(1, Number(url.searchParams.get('size') ?? 50))),
          beginSeqno: url.searchParams.get('beginSeqno') ?? undefined,
          endSeqno: url.searchParams.get('endSeqno') ?? undefined,
        }))
      }
      if (url.pathname === '/api/videos/search') {
        return sendJson(res, 200, await adapter.searchVideos({
          query: url.searchParams.get('q') ?? '', page: url.searchParams.get('page') ?? 1,
          pageSize: url.searchParams.get('pageSize') ?? 20,
        }))
      }
      const subtitleBvid = bvidFrom(url.pathname, '/subtitle')
      if (subtitleBvid) return sendJson(res, 200, await adapter.getSubtitle(subtitleBvid))
      const commentReply = commentReplyPath(url.pathname)
      if (commentReply) {
        if (typeof adapter.getCommentReplies !== "function") return sendJson(res, 501, { error: "comment_replies_unavailable" })
        return sendJson(res, 200, await adapter.getCommentReplies(commentReply.bvid, commentReply.rpid, { page: url.searchParams.get("page") ?? 1, pageSize: url.searchParams.get("pageSize") ?? 20 }))
      }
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
      if (error instanceof WriteGateError || ['body_too_large', 'invalid_json', 'store_not_configured'].includes(error?.code)) {
        return sendJson(res, writeErrorStatus(error), { error: error.code, message: error.message, details: error.details })
      }
      return sendJson(res, 500, { error: 'internal_error', message: error.message })
    }
  })
}

export async function startWorkbench(options) {
  const { host = '127.0.0.1', port = 3088 } = options
  const server = createWorkbenchServer(options)
  await new Promise((resolve) => server.listen(port, host, resolve))
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  return { server, host, port: actualPort, url: `http://${host}:${actualPort}` }
}
