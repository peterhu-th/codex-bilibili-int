import test from 'node:test'
import assert from 'node:assert/strict'
import { BilibiliHttpAdapter } from '../src/bilibili/adapter.js'

function jsonResponse(value) {
  return { ok: true, status: 200, async json() { return value } }
}

test('HTTP adapter normalizes private sessions and messages without exposing cookies', async () => {
  const calls = []
  const adapter = new BilibiliHttpAdapter({
    baseUrl: 'https://api.test', messageBaseUrl: 'https://message.test', cookie: 'SESSDATA=secret-token',
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options })
      const parsed = new URL(url)
      if (parsed.pathname.endsWith('/get_sessions')) {
        return jsonResponse({ code: 0, data: { has_more: 1, session_list: [{
          talker_id: 7, session_type: 1, unread_count: 2, session_ts: 1_700_000_000_000_000,
          last_msg: { msg_key: 9, sender_uid: 7, receiver_id: 8, msg_type: 1, content: '{"content":"hello"}', timestamp: 1_700_000_000 },
        }] } })
      }
      if (parsed.pathname.endsWith('/fetch_session_msgs')) {
        return jsonResponse({ code: 0, data: { messages: [{
          msg_key: 9, msg_seqno: 10, sender_uid: 7, receiver_id: 8, msg_type: 1,
          content: '{"content":"hello"}', timestamp: 1_700_000_000, msg_status: 0,
        }] } })
      }
      throw new Error(`unexpected path ${parsed.pathname}`)
    },
  })

  const sessions = await adapter.getPrivateSessions({ sessionType: 1, size: 10 })
  assert.equal(sessions.hasMore, true)
  assert.equal(sessions.items[0].talkerId, '7')
  assert.equal(sessions.items[0].sessionType, 1)
  assert.equal(sessions.items[0].unreadCount, 2)

  const messages = await adapter.getPrivateMessages('7', { sessionType: 1, size: 10 })
  assert.equal(messages.talkerId, '7')
  assert.equal(messages.items[0].msgKey, '9')
  assert.equal(messages.items[0].seqno, '10')
  assert.equal(messages.items[0].content, 'hello')
  assert.equal(messages.items[0].status, 0)
  assert.match(calls[0].options.headers.cookie, /^SESSDATA=secret-token$/)
  assert.match(calls[1].options.headers.cookie, /^SESSDATA=secret-token$/)
  assert.doesNotMatch(JSON.stringify(sessions), /secret-token/)
  assert.doesNotMatch(JSON.stringify(messages), /secret-token/)
})
