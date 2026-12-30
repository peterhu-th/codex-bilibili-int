import test from 'node:test'
import assert from 'node:assert/strict'
import { BilibiliHttpAdapter } from '../src/bilibili/adapter.js'

function jsonResponse(value) {
  return { ok: true, status: 200, async json() { return value } }
}

test('HTTP adapter posts a top-level comment with a verified receipt', async () => {
  const calls = []
  const adapter = new BilibiliHttpAdapter({
    baseUrl: 'https://api.test', cookie: 'SESSDATA=session; bili_jct=csrf-token',
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options })
      assert.equal(new URL(url).pathname, '/x/v2/reply/add')
      return jsonResponse({ code: 0, data: { rpid: 123 } })
    },
  })
  const receipt = await adapter.postComment({ target: 'bvid:BV1test', content: '顶层评论', metadata: { oid: 99 } })
  assert.deepEqual(receipt, { ok: true, action: 'comments.post', target: 'bvid:BV1test', receiptId: '123' })
  const form = new URLSearchParams(calls[0].options.body)
  assert.equal(form.get('oid'), '99')
  assert.equal(form.get('root'), '0')
  assert.equal(form.get('parent'), '0')
  assert.equal(form.get('csrf'), 'csrf-token')
})
