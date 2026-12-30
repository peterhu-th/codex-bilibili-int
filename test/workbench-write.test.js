import test from 'node:test'
import assert from 'node:assert/strict'
import { startWorkbench } from '../src/workbench/server.js'
import { WriteGate } from '../src/core/write-gate.js'

function makeAdapter() {
  const calls = []
  return {
    calls,
    async replyComment(payload) {
      calls.push(payload)
      return { ok: true, action: 'comments.reply', target: payload.target, receiptId: 'mock-reply-1' }
    },
  }
}

async function withServer(options, callback) {
  const app = await startWorkbench({ adapter: {}, port: 0, ...options })
  try { return await callback(app.url) } finally { await new Promise((resolve) => app.server.close(resolve)) }
}

test('workbench keeps write endpoints disabled without a write gate', async () => {
  await withServer({}, async (base) => {
    const response = await fetch(`${base}/api/actions/preview`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        scope: 'comments.reply', target: 'BV1:x:1', content: 'hello',
      }),
    })
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error, 'write_actions_disabled')
  })
})

test('workbench exposes preview-confirm-execute with a receipt', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({
    adapter, dryRun: false, enabledScopes: ['comments.reply'],
    targetAllowlist: { 'comments.reply': ['BV1:x:1'] },
  })
  await withServer({ adapter, writeGate }, async (base) => {
    const previewResponse = await fetch(`${base}/api/actions/preview`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        scope: 'comments.reply', target: 'BV1:x:1', content: 'hello', idempotencyKey: 'http-1',
      }),
    })
    assert.equal(previewResponse.status, 201)
    const preview = await previewResponse.json()
    assert.equal(preview.status, 'proposed')
    assert.equal(typeof preview.confirmationToken, 'string')
    assert.equal(adapter.calls.length, 0)

    const badConfirm = await fetch(`${base}/api/actions/${encodeURIComponent(preview.previewId)}/confirm`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmationToken: 'wrong' }),
    })
    assert.equal(badConfirm.status, 400)

    const confirm = await fetch(`${base}/api/actions/${encodeURIComponent(preview.previewId)}/confirm`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmationToken: preview.confirmationToken }),
    })
    assert.equal((await confirm.json()).status, 'confirmed')

    const execute = await fetch(`${base}/api/actions/${encodeURIComponent(preview.previewId)}/execute`, { method: 'POST' })
    const result = await execute.json()
    assert.equal(execute.status, 200)
    assert.equal(result.status, 'verified')
    assert.equal(result.receipt.receiptId, 'mock-reply-1')
    assert.equal(adapter.calls.length, 1)
  })
})

test('dry-run workbench confirms but does not call the adapter', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({
    adapter, dryRun: true, enabledScopes: ['comments.reply'],
    targetAllowlist: { 'comments.reply': ['BV1:x:1'] },
  })
  await withServer({ adapter, writeGate }, async (base) => {
    const preview = await fetch(`${base}/api/actions/preview`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        scope: 'comments.reply', target: 'BV1:x:1', content: 'dry',
      }),
    }).then((response) => response.json())
    await fetch(`${base}/api/actions/${preview.previewId}/confirm`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmationToken: preview.confirmationToken }),
    })
    const result = await fetch(`${base}/api/actions/${preview.previewId}/execute`, { method: 'POST' }).then((response) => response.json())
    assert.equal(result.status, 'simulated')
    assert.equal(adapter.calls.length, 0)
  })
})
