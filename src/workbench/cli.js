#!/usr/bin/env node
import { BilibiliHttpAdapter, MockBilibiliAdapter } from '../bilibili/adapter.js'
import { demoFixtures } from '../bilibili/fixtures.js'
import { credentialCookie, loadBilibiliCredentials } from '../bilibili/credentials.js'
import { startWorkbench } from './server.js'

const mode = process.env.BILIBILI_MODE ?? 'mock'
let adapter
if (mode === 'http') {
  const file = process.env.BILIBILI_CREDENTIAL_FILE
  const credentials = file ? await loadBilibiliCredentials(file) : {}
  adapter = new BilibiliHttpAdapter({ cookie: credentialCookie(credentials) })
} else if (mode === 'mock') {
  adapter = new MockBilibiliAdapter(demoFixtures)
} else {
  throw new Error(`Unknown BILIBILI_MODE ${mode}. Use mock or http.`)
}

const app = await startWorkbench({
  adapter,
  host: process.env.WORKBENCH_HOST ?? '127.0.0.1',
  port: Number(process.env.WORKBENCH_PORT ?? 3088),
})
console.log(`Codex Bilibili Workbench listening at ${app.url} (${mode} mode)`)
const stop = () => app.server.close(() => process.exit(0))
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
