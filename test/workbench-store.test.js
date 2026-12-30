import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkbenchStore } from '../src/storage/workbench-store.js'

const tempDirs = []
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function makeStore() {
  const dir = await mkdtemp(join(tmpdir(), 'codex-bilibili-store-test-'))
  tempDirs.push(dir)
  return { dir, store: await WorkbenchStore.open(join(dir, 'workbench.jsonl')) }
}

test('memory approval, deletion, and replay', async () => {
  const { dir, store } = await makeStore()
  const memory = await store.addMemory({ content: '观众喜欢教程类视频', sourceType: 'comment', sourceId: 'rpid-1', tags: ['兴趣'] })
  assert.equal(memory.status, 'pending')
  assert.equal((await store.approveMemory(memory.id)).status, 'approved')
  assert.equal((await store.deleteMemory(memory.id)).status, 'deleted')
  await store.close()
  const reopened = await WorkbenchStore.open(join(dir, 'workbench.jsonl'))
  assert.equal(reopened.getMemory(memory.id).status, 'deleted')
  assert.deepEqual(reopened.getMemory(memory.id).tags, ['兴趣'])
})

test('draft updates preserve source references', async () => {
  const { store } = await makeStore()
  const draft = await store.createDraft({ kind: 'comment_reply', targetId: 'BV1-demo', content: '谢谢你的补充。', sourceRefs: [{ type: 'comment', id: 'rpid-2' }] })
  const updated = await store.updateDraft(draft.id, { status: 'approved', content: '谢谢你的补充，已记录。' })
  assert.equal(updated.status, 'approved')
  assert.equal(updated.content, '谢谢你的补充，已记录。')
  assert.deepEqual(updated.sourceRefs, [{ type: 'comment', id: 'rpid-2' }])
})

test('action idempotency prevents duplicate sends and records receipts', async () => {
  const { store } = await makeStore()
  const first = await store.recordAction({ kind: 'comment_reply', scope: 'comments.reply', targetId: 'rpid-3', content: '收到，谢谢。', idempotencyKey: 'reply:rpid-3:v1' })
  const second = await store.recordAction({ kind: 'comment_reply', scope: 'comments.reply', targetId: 'rpid-3', content: '不应覆盖原提案。', idempotencyKey: 'reply:rpid-3:v1' })
  assert.equal(first.deduplicated, false)
  assert.equal(second.deduplicated, true)
  assert.equal(second.id, first.id)
  assert.equal((await store.recordReceipt(first.id, { platform: 'bilibili', rpid: 'rpid-3' })).status, 'verified')
  assert.equal(store.listActions().length, 1)
})

test('source claim is atomic within the local writer queue', async () => {
  const { store } = await makeStore()
  const results = await Promise.all([
    store.claimSource({ sourceType: 'video', sourceId: 'BV1same' }),
    store.claimSource({ sourceType: 'video', sourceId: 'BV1same' }),
  ])
  assert.equal(results.filter((item) => item.claimed).length, 1)
  assert.equal(store.hasSeenSource('video', 'BV1same'), true)
})
