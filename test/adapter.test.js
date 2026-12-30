import test from 'node:test'
import assert from 'node:assert/strict'
import { MockBilibiliAdapter } from '../src/bilibili/adapter.js'
import { demoFixtures } from '../src/bilibili/fixtures.js'

test('mock adapter searches and paginates read-only video data', async () => {
  const adapter = new MockBilibiliAdapter(demoFixtures)
  const result = await adapter.searchVideos({ query: '安全', page: 1, pageSize: 1 })
  assert.equal(result.total, 1)
  assert.equal(result.items[0].bvid, 'BV1DEMO002')
})

test('mock adapter exposes subtitle, comments, profile and history', async () => {
  const adapter = new MockBilibiliAdapter(demoFixtures)
  assert.equal((await adapter.getSubtitle('BV1DEMO001')).bvid, 'BV1DEMO001')
  assert.equal((await adapter.getComments('BV1DEMO001')).items.length, 2)
  assert.equal((await adapter.getAccountProfile()).source, 'mock')
  assert.deepEqual((await adapter.getInteractionHistory()).items, [])
})
