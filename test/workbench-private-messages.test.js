import test from 'node:test'
import assert from 'node:assert/strict'
import { startWorkbench } from '../src/workbench/server.js'

async function withServer(adapter, callback, options = {}) {
  const app = await startWorkbench({ adapter, privateMessagesEnabled: true, port: 0, ...options })
  try { return await callback(app.url) } finally { await new Promise((resolve) => app.server.close(resolve)) }
}

test('private-message reads use configured adapter credentials and never echo request cookies', async () => {
  const calls = []
  const adapter = {
    async getPrivateSessions(options) {
      calls.push({ method: 'sessions', options })
      return { items: [{ talkerId: '7', sessionType: 1, unreadCount: 0 }], size: Number(options.size) }
    },
    async getPrivateMessages(talkerId, options) {
      calls.push({ method: 'messages', talkerId, options })
      return { talkerId, items: [{ msgKey: 'm1', content: 'hello' }], size: Number(options.size) }
    },
  }

  await withServer(adapter, async (base) => {
    const sessions = await fetch(`${base}/api/messages/sessions?sessionType=1&size=10`, {
      headers: { cookie: 'SESSDATA=attacker-secret' },
    })
    assert.equal(sessions.status, 200)
    const sessionsBody = await sessions.text()
    assert.doesNotMatch(sessionsBody, /attacker-secret/)
    assert.deepEqual(calls[0], { method: 'sessions', options: { sessionType: '1', size: 10 } })

    const messages = await fetch(`${base}/api/messages/7?sessionType=1&size=10&beginSeqno=3`, {
      headers: { cookie: 'SESSDATA=attacker-secret' },
    })
    assert.equal(messages.status, 200)
    const messagesBody = await messages.text()
    assert.doesNotMatch(messagesBody, /attacker-secret/)
    assert.deepEqual(calls[1], {
      method: 'messages',
      talkerId: '7',
      options: { sessionType: '1', size: 10, beginSeqno: '3', endSeqno: undefined },
    })
  })
})

test('private-message routes stay disabled by default', async () => {
  await withServer({}, async (base) => {
    const sessions = await fetch(`${base}/api/messages/sessions`)
    assert.equal(sessions.status, 403)
    assert.equal((await sessions.json()).error, 'private_messages_disabled')
  }, { privateMessagesEnabled: false })
})

test('private-message routes fail closed when enabled adapter does not implement them', async () => {
  await withServer({}, async (base) => {
    const sessions = await fetch(`${base}/api/messages/sessions`)
    assert.equal(sessions.status, 501)
    assert.equal((await sessions.json()).error, 'private_messages_unavailable')

    const messages = await fetch(`${base}/api/messages/7`)
    assert.equal(messages.status, 501)
    assert.equal((await messages.json()).error, 'private_messages_unavailable')
  })
})
