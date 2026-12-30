import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function loadBilibiliCredentials(file) {
  const value = JSON.parse(await readFile(file, 'utf8'))
  return {
    cookie: String(value.cookie ?? value.Cookie ?? '').trim(),
    sessdata: String(value.sessdata ?? value.SESSDATA ?? '').trim(),
  }
}

export async function saveBilibiliCredentials(file, credentials) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify({
    cookie: String(credentials.cookie ?? ''),
    sessdata: String(credentials.sessdata ?? ''),
  }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  try { await chmod(file, 0o600) } catch { /* Windows has no POSIX mode */ }
}

export function credentialCookie(credentials = {}) {
  if (credentials.cookie) return credentials.cookie
  return credentials.sessdata ? `SESSDATA=${encodeURIComponent(credentials.sessdata)}` : ''
}

export function redactCredentials(credentials = {}) {
  return { hasCookie: Boolean(credentials.cookie), hasSessdata: Boolean(credentials.sessdata) }
}
