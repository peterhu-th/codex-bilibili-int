import test from 'node:test'
import assert from 'node:assert/strict'
import { BilibiliHttpAdapter } from '../src/bilibili/adapter.js'

function fakeFetch(url) {
  const path = new URL(url).pathname
  if (path.endsWith('/search/type')) return Promise.resolve(jsonResponse({ code: 0, data: { numResults: 1, result: [{ bvid: 'BV1', title: '<em>测试</em>', author: 'UP', mid: 1 }] } }))
  if (path.endsWith('/view')) return Promise.resolve(jsonResponse({ code: 0, data: { bvid: 'BV1', aid: 7, title: '视频', owner: { mid: 1, name: 'UP' }, subtitle: { list: [{ subtitle_url: 'https://subtitle.test/1.json', lan: 'zh-CN' }] } } }))
  if (path.endsWith('/reply')) return Promise.resolve(jsonResponse({ code: 0, data: { page: { count: 1 }, replies: [{ rpid: 9, mid: 2, member: { uname: '观众' }, content: { message: '评论' } }] } }))
  if (path.endsWith('/nav')) return Promise.resolve(jsonResponse({ code: 0, data: { mid: 1, uname: '账号', isLogin: true } }))
  if (path.startsWith('/1.json')) return Promise.resolve(jsonResponse({ body: [{ content: '字幕一' }, { content: '字幕二' }] }))
  throw new Error(`unexpected URL ${url}`)
}

function jsonResponse(value) {
  return { ok: true, status: 200, async json() { return value } }
}

test('HTTP adapter normalizes Bilibili read endpoints', async () => {
  const adapter = new BilibiliHttpAdapter({ fetchImpl: fakeFetch, baseUrl: 'https://api.test' })
  assert.equal((await adapter.searchVideos({ query: '测试' })).items[0].title, '测试')
  assert.equal((await adapter.getVideo('BV1')).aid, 7)
  assert.equal((await adapter.getSubtitle('BV1')).text, '字幕一\n字幕二')
  assert.equal((await adapter.getComments('BV1')).items[0].text, '评论')
  assert.equal((await adapter.getAccountProfile()).signedIn, true)
})
