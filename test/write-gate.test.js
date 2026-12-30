import test from 'node:test'
import assert from 'node:assert/strict'
import { WriteGate, WriteGateError } from '../src/core/write-gate.js'

function makeAdapter({ valid = true } = {}) {
  const calls = []
  const adapter = {
    calls,
    async replyComment(payload) {
      calls.push({ method: 'replyComment', payload })
      if (!valid) return { ok: true, action: 'comments.reply', target: 'wrong', receiptId: 'r-1' }
      return { ok: true, action: 'comments.reply', target: payload.target, receiptId: 'r-1' }
    },
    async sendPrivateMessage(payload) {
      calls.push({ method: 'sendPrivateMessage', payload })
      return { ok: true, action: 'dm.send', target: payload.target, receiptId: 'r-2' }
    },
    async sendDanmaku(payload) {
      calls.push({ method: 'sendDanmaku', payload })
      return { ok: true, action: 'danmaku.send', target: payload.target, receiptId: 'r-3' }
    },
  }
  return adapter
}

function gate(options = {}) {
  return new WriteGate({
    adapter: makeAdapter(),
    dryRun: false,
    enabledScopes: ['comments.reply', 'dm.send', 'danmaku.send'],
    targetAllowlist: {
      'comments.reply': ['BV1:test:42'],
      'dm.send': ['uid:7'],
      'danmaku.send': ['room:9'],
    },
    ...options,
  })
}

test('preview requires enabled scope and an allowlisted target', () => {
  const writeGate = new WriteGate({ adapter: makeAdapter() })
  assert.throws(
    () => writeGate.createPreview({ scope: 'comments.reply', target: 'BV1:x:1', content: 'hi' }),
    (error) => error instanceof WriteGateError && error.code === 'scope_disabled',
  )
  const enabled = gate()
  assert.throws(
    () => enabled.createPreview({ scope: 'comments.reply', target: 'BV1:x:1', content: 'hi' }),
    (error) => error instanceof WriteGateError && error.code === 'target_not_allowlisted',
  )
})

test('preview and confirmation token are required before a write', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({
    adapter, dryRun: false, enabledScopes: ['comments.reply'],
    targetAllowlist: { 'comments.reply': ['BV1:test:42'] },
  })
  const preview = writeGate.createPreview({ scope: 'comments.reply', target: 'BV1:test:42', content: '谢谢你的评论', idempotencyKey: 'idem-1' })
  assert.equal(preview.status, 'proposed')
  assert.equal(adapter.calls.length, 0)
  assert.throws(
    () => writeGate.confirm({ previewId: preview.previewId, confirmationToken: 'wrong-token' }),
    (error) => error instanceof WriteGateError && error.code === 'invalid_confirmation_token',
  )
  writeGate.confirm({ previewId: preview.previewId, confirmationToken: preview.confirmationToken })
  await writeGate.execute({ previewId: preview.previewId })
  assert.equal(adapter.calls.length, 1)
  assert.equal(writeGate.getPreview(preview.previewId).status, 'verified')
  assert.throws(
    () => writeGate.confirm({ previewId: preview.previewId, confirmationToken: preview.confirmationToken }),
    (error) => error instanceof WriteGateError && error.code === 'invalid_state',
  )
})

test('dry run never calls the adapter and records a simulated receipt', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({ adapter, dryRun: true, enabledScopes: ['dm.send'], targetAllowlist: { 'dm.send': ['uid:7'] } })
  const preview = writeGate.createPreview({ scope: 'dm.send', target: 'uid:7', content: 'draft' })
  writeGate.confirm({ previewId: preview.previewId, confirmationToken: preview.confirmationToken })
  const result = await writeGate.execute({ previewId: preview.previewId })
  assert.equal(result.status, 'simulated')
  assert.equal(result.receipt.simulated, true)
  assert.equal(adapter.calls.length, 0)
})

test('idempotency returns the same preview and does not send twice', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({ adapter, dryRun: false, enabledScopes: ['danmaku.send'], targetAllowlist: { 'danmaku.send': ['room:9'] } })
  const first = writeGate.createPreview({ scope: 'danmaku.send', target: 'room:9', content: 'hello', idempotencyKey: 'same' })
  const duplicate = writeGate.createPreview({ scope: 'danmaku.send', target: 'room:9', content: 'hello', idempotencyKey: 'same' })
  assert.equal(duplicate.previewId, first.previewId)
  assert.equal(duplicate.reused, true)
  writeGate.confirm({ previewId: first.previewId, confirmationToken: first.confirmationToken })
  await writeGate.execute({ previewId: first.previewId })
  const second = await writeGate.execute({ previewId: first.previewId })
  assert.equal(second.status, 'verified')
  assert.equal(adapter.calls.length, 1)
})

test('rate limits are enforced before the adapter call', async () => {
  const adapter = makeAdapter()
  const writeGate = new WriteGate({
    adapter, dryRun: false, enabledScopes: ['comments.reply'],
    targetAllowlist: { 'comments.reply': ['BV1:test:42'] },
    rateLimits: { 'comments.reply': { max: 1, windowMs: 60_000 } },
  })
  const first = writeGate.createPreview({ scope: 'comments.reply', target: 'BV1:test:42', content: 'one', idempotencyKey: 'one' })
  writeGate.confirm({ previewId: first.previewId, confirmationToken: first.confirmationToken })
  await writeGate.execute({ previewId: first.previewId })
  const second = writeGate.createPreview({ scope: 'comments.reply', target: 'BV1:test:42', content: 'two', idempotencyKey: 'two' })
  writeGate.confirm({ previewId: second.previewId, confirmationToken: second.confirmationToken })
  await assert.rejects(
    () => writeGate.execute({ previewId: second.previewId }),
    (error) => error instanceof WriteGateError && error.code === 'rate_limited',
  )
  assert.equal(adapter.calls.length, 1)
})

test('receipt mismatch is surfaced as ambiguous and never marked verified', async () => {
  const adapter = makeAdapter({ valid: false })
  const writeGate = new WriteGate({ adapter, dryRun: false, enabledScopes: ['comments.reply'], targetAllowlist: { 'comments.reply': ['BV1:test:42'] } })
  const preview = writeGate.createPreview({ scope: 'comments.reply', target: 'BV1:test:42', content: 'hello' })
  writeGate.confirm({ previewId: preview.previewId, confirmationToken: preview.confirmationToken })
  await assert.rejects(
    () => writeGate.execute({ previewId: preview.previewId }),
    (error) => error instanceof WriteGateError && error.code === 'receipt_unverified',
  )
  assert.equal(writeGate.getPreview(preview.previewId).status, 'ambiguous')
})
