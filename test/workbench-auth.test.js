import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startWorkbench } from '../src/workbench/server.js'

function fakeQrLogin() {
  return {
    async start() { return { url: 'https://bili.test/qr', qrcodeKey: 'key-1', expiresInMs: 180000 } },
    async poll() { return { status: 'confirmed', credentials: { cookie: 'SESSDATA=secret; bili_jct=csrf', sessdata: 'secret', biliJct: 'csrf' } } },
  }
}

test('workbench QR endpoints save credentials without returning them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'codex-bili-auth-http-'))
  const file = join(dir, 'credentials.json')
  const adapter = { cookie: '' }
  const app = await startWorkbench({ adapter, qrLogin: fakeQrLogin(), credentialFile: file, port: 0 })
  try {
    const start = await fetch(`${app.url}/api/auth/qr/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json())
    assert.equal(start.qrcodeKey, 'key-1')
    const poll = await fetch(`${app.url}/api/auth/qr/poll`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ qrcodeKey: 'key-1' }) }).then((r) => r.json())
    assert.deepEqual(poll, { status: 'confirmed', saved: true })
    assert.equal(adapter.cookie, 'SESSDATA=secret; bili_jct=csrf')
    const saved = await readFile(file, 'utf8')
    assert.match(saved, /biliJct/)
  } finally {
    await new Promise((resolve) => app.server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
