import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BilibiliQrLogin, credentialCookie, loadBilibiliCredentials, redactCredentials, saveBilibiliCredentials } from '../src/bilibili/credentials.js'

function response(value, headers = {}) {
  return { ok: true, status: 200, headers: { get: (name) => headers[name] ?? null }, async json() { return value } }
}

test('credentials are saved with a redacted inspection shape', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'codex-bili-credentials-'))
  try {
    const file = join(dir, 'credential.json')
    await saveBilibiliCredentials(file, { cookie: 'SESSDATA=secret', biliJct: 'csrf', dedeuserid: '7' })
    const loaded = await loadBilibiliCredentials(file)
    assert.equal(loaded.cookie, 'SESSDATA=secret')
    assert.equal(redactCredentials(loaded).hasCookie, true)
    assert.equal(redactCredentials(loaded).hasBiliJct, true)
    assert.match(await readFile(file, 'utf8'), /SESSDATA=secret/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('missing credentials are initialized outside the repository', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'codex-bili-missing-'))
  try {
    const file = join(dir, 'nested', 'credentials.json')
    const loaded = await loadBilibiliCredentials(file)
    assert.deepEqual(loaded, { cookie: '', sessdata: '', biliJct: '', dedeuserid: '', buvid3: '' })
    assert.match(await readFile(file, 'utf8'), /"cookie": ""/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('QR login start and poll map platform states without logging secrets', async () => {
  const calls = []
  const qr = new BilibiliQrLogin({
    baseUrl: 'https://passport.test',
    fetchImpl: async (url) => {
      calls.push(String(url))
      if (String(url).includes('generate')) return response({ code: 0, data: { url: 'https://bili.test/qr', qrcode_key: 'key-1' } })
      return response({ code: 0, data: { code: 0, url: 'https://bili.test/login?SESSDATA=s3cr3t&bili_jct=csrf&DedeUserID=7' } })
    },
  })
  const started = await qr.start()
  assert.deepEqual(started, { url: 'https://bili.test/qr', qrcodeKey: 'key-1', expiresInMs: 180_000 })
  const result = await qr.poll(started.qrcodeKey)
  assert.equal(result.status, 'confirmed')
  assert.equal(result.credentials.biliJct, 'csrf')
  assert.match(credentialCookie(result.credentials), /SESSDATA=s3cr3t/)
  assert.equal(calls.length, 2)
})

test('QR login exposes pending and expired states', async () => {
  const pending = new BilibiliQrLogin({ fetchImpl: async () => response({ code: 0, data: { code: 86101 } }) })
  assert.deepEqual(await pending.poll('key'), { status: 'pending' })
  const expired = new BilibiliQrLogin({ fetchImpl: async () => response({ code: 0, data: { code: 86038 } }) })
  assert.deepEqual(await expired.poll('key'), { status: 'expired' })
})
