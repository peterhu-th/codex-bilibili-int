import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkbenchStore } from '../src/storage/workbench-store.js'
import { WriteGate } from '../src/core/write-gate.js'
import { startWorkbench } from '../src/workbench/server.js'

async function withServer(callback) {
  const dir = await mkdtemp(join(tmpdir(), 'codex-bili-http-store-'))
  const store = await WorkbenchStore.open(join(dir, 'workbench.jsonl'))
  const adapter = {
    async getAccountProfile() { return { uid: '1', name: 'test', signedIn: true } },
    async getInteractionHistory() { return { items: [] } },
    async replyComment(payload) { return { ok: true, action: 'comments.reply', target: payload.target, receiptId: 'real-1' } },
  }
  const writeGate = new WriteGate({ adapter, dryRun: true, enabledScopes: ['comments.reply'], targetAllowlist: { 'comments.reply': ['rpid:1'] } })
  const app = await startWorkbench({ adapter, store, writeGate, port: 0 })
  try { return await callback(app.url, store) } finally { await new Promise((resolve) => app.server.close(resolve)); await store.close(); await rm(dir, { recursive: true, force: true }) }
}

test('workbench HTTP exposes memory, drafts, and action ledger', async () => {
  await withServer(async (base, store) => {
    const memory = await fetch(`${base}/api/memories`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: '喜欢安全教程', sourceType: 'manual', sourceId: 'note-1' }) }).then((r) => r.json())
    assert.equal(memory.status, 'pending')
    const approved = await fetch(`${base}/api/memories/${memory.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'approved' }) }).then((r) => r.json())
    assert.equal(approved.status, 'approved')
    const listed = await fetch(`${base}/api/memories?status=approved`).then((r) => r.json())
    assert.equal(listed.items.length, 1)

    const draft = await fetch(`${base}/api/drafts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'comment_reply', targetId: 'rpid:1', content: '谢谢', sourceRefs: [{ type: 'comment', id: 'rpid:1' }] }) }).then((r) => r.json())
    assert.equal(draft.status, 'draft')
    assert.equal((await fetch(`${base}/api/drafts`).then((r) => r.json())).items.length, 1)

    const preview = await fetch(`${base}/api/actions/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'comments.reply', target: 'rpid:1', content: '谢谢', idempotencyKey: 'http-store-1' }) }).then((r) => r.json())
    await fetch(`${base}/api/actions/${preview.previewId}/confirm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmationToken: preview.confirmationToken }) })
    const result = await fetch(`${base}/api/actions/${preview.previewId}/execute`, { method: 'POST' }).then((r) => r.json())
    assert.equal(result.status, 'simulated')
    const actions = await fetch(`${base}/api/actions`).then((r) => r.json())
    assert.equal(actions.items[0].status, 'simulated')
    assert.equal(store.getAction(preview.previewId).status, 'simulated')
  })
})
