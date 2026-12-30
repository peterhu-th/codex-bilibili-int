import test from 'node:test'
import assert from 'node:assert/strict'
import { MockBilibiliAdapter } from '../src/bilibili/adapter.js'
import { demoFixtures } from '../src/bilibili/fixtures.js'
import { startWorkbench } from '../src/workbench/server.js'

async function withServer(callback) {
  const app = await startWorkbench({ adapter: new MockBilibiliAdapter(demoFixtures), port: 0 })
  try { return await callback(app.url) } finally { await new Promise((resolve) => app.server.close(resolve)) }
}

test('workbench serves health and read-only search/detail endpoints', async () => {
  await withServer(async (base) => {
    const health = await fetch(`${base}/api/health`).then((res) => res.json())
    assert.equal(health.ok, true)
    assert.equal(health.mode, 'read-only')
    assert.equal(health.writeActions, 'disabled')
    assert.equal(health.store, false)
    const search = await fetch(`${base}/api/videos/search?q=安全`).then((res) => res.json())
    assert.equal(search.items[0].bvid, 'BV1DEMO002')
    const detail = await fetch(`${base}/api/videos/BV1DEMO001`).then((res) => res.json())
    assert.equal(detail.title, '本地工作台演示视频')
  })
})

test('workbench serves subtitle and comments and rejects writes in M1', async () => {
  await withServer(async (base) => {
    const subtitle = await fetch(`${base}/api/videos/BV1DEMO001/subtitle`).then((res) => res.json())
    assert.match(subtitle.text, /本地字幕/)
    const comments = await fetch(`${base}/api/videos/BV1DEMO001/comments`).then((res) => res.json())
    assert.equal(comments.items.length, 2)
    const write = await fetch(`${base}/api/videos/BV1DEMO001/comments`, { method: 'POST' })
    assert.equal(write.status, 405)
    assert.equal((await write.json()).error, 'method_not_allowed')
  })
})
