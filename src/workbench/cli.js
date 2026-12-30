#!/usr/bin/env node
import { BilibiliHttpAdapter, MockBilibiliAdapter } from '../bilibili/adapter.js'
import { demoFixtures } from '../bilibili/fixtures.js'
import { BilibiliQrLogin, credentialCookie, loadBilibiliCredentials } from '../bilibili/credentials.js'
import { WriteGate } from '../core/write-gate.js'
import { WorkbenchStore } from '../storage/workbench-store.js'
import { startWorkbench } from './server.js'
import { homedir } from 'node:os'
import { join } from 'node:path'

const mode = process.env.BILIBILI_MODE ?? 'mock'
const credentialFile = process.env.BILIBILI_CREDENTIAL_FILE ?? join(homedir(), '.codex-bilibili-int', 'bilibili-credentials.json')
let adapter
if (mode === 'http') {
  const credentials = await loadBilibiliCredentials(credentialFile)
  adapter = new BilibiliHttpAdapter({ cookie: credentialCookie(credentials) })
} else if (mode === 'mock') {
  adapter = new MockBilibiliAdapter(demoFixtures)
} else {
  throw new Error(`Unknown BILIBILI_MODE ${mode}. Use mock or http.`)
}

function parseScopes(value) {
  return String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean)
}

function parseAllowlist(value) {
  if (!value) return {}
  try { return JSON.parse(value) } catch (error) { throw new Error(`BILIBILI_TARGET_ALLOWLIST must be JSON: ${error.message}`) }
}

const storeFile = process.env.WORKBENCH_STORE_FILE ?? join(homedir(), '.codex-bilibili-int', 'workbench.jsonl')
const store = await WorkbenchStore.open(storeFile)
const enabledScopes = parseScopes(process.env.BILIBILI_WRITE_SCOPES)
const writeGate = enabledScopes.length > 0 ? new WriteGate({
  adapter,
  dryRun: process.env.BILIBILI_WRITE_DRY_RUN !== 'false',
  enabledScopes,
  targetAllowlist: parseAllowlist(process.env.BILIBILI_TARGET_ALLOWLIST),
}) : null
const qrLogin = new BilibiliQrLogin()

const app = await startWorkbench({
  adapter,
  store,
  writeGate,
  qrLogin,
  credentialFile,
  privateMessagesEnabled: process.env.BILIBILI_PRIVATE_READ_ENABLED === 'true',
  host: process.env.WORKBENCH_HOST ?? '127.0.0.1',
  port: Number(process.env.WORKBENCH_PORT ?? 3088),
})
console.log(`Codex Bilibili Workbench listening at ${app.url} (${mode} mode, store ${storeFile})`)
const stop = () => app.server.close(async () => { await store.close(); process.exit(0) })
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
