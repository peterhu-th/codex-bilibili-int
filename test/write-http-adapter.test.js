import test from 'node:test'
import assert from 'node:assert/strict'
import { BilibiliHttpAdapter } from '../src/bilibili/adapter.js'

function jsonResponse(value) {
  return { ok: true, status: 200, async json() { return value } }
}

test('HTTP adapter normalizes write receipts and sends csrf form fields', async () => {
  const calls = []
  const adapter = new BilibiliHttpAdapter({
    baseUrl: 'https://api.test', cookie: 'SESSDATA=secret; bili_jct=csrf-token',
    enableWbi: false,
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options })
      const path = new URL(url).pathname
      if (path.endsWith('/reply/add')) return jsonResponse({ code: 0, data: { rpid: 123 } })
      if (path.endsWith('/send_msg')) return jsonResponse({ code: 0, data: { msg_key: 'dm-1' } })
      if (path.endsWith('/dm/post')) return jsonResponse({ code: 0, data: { dmid_str: 'danmaku-1' } })
      throw new Error(`unexpected path ${path}`)
    },
  })
  const reply = await adapter.replyComment({ target: 'rpid:123', content: '你好', metadata: { oid: 9 } })
  const dm = await adapter.sendPrivateMessage({ target: 'uid:7', content: '你好', metadata: { senderUid: '42' } })
  const danmaku = await adapter.sendDanmaku({ target: 'room:9', content: '开播啦', metadata: { cid: 88, aid: 99 } })
  assert.deepEqual(reply, { ok: true, action: 'comments.reply', target: 'rpid:123', receiptId: '123' })
  assert.deepEqual(dm, { ok: true, action: 'dm.send', target: 'uid:7', receiptId: 'dm-1' })
  assert.deepEqual(danmaku, { ok: true, action: 'danmaku.send', target: 'room:9', receiptId: 'danmaku-1' })
  const form = new URLSearchParams(calls[0].options.body)
  assert.equal(form.get('csrf'), 'csrf-token')
  assert.equal(form.get('message'), '你好')
  const privateForm = new URLSearchParams(calls[1].options.body)
  assert.equal(privateForm.get('msg[sender_uid]'), '42')
  assert.equal(privateForm.get('msg[receiver_id]'), '7')
  assert.equal(privateForm.get('msg[content]'), JSON.stringify({ content: '你好' }))
})

test('HTTP adapter refuses writes without bili_jct', async () => {
  const adapter = new BilibiliHttpAdapter({ cookie: 'SESSDATA=secret', fetchImpl: async () => jsonResponse({ code: 0, data: {} }) })
  await assert.rejects(() => adapter.replyComment({ target: 'rpid:1', content: 'hello', metadata: { oid: 1 } }), /bili_jct/)
})
