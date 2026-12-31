import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function loadBilibiliCredentials(file) {
  let value
  try {
    value = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await saveBilibiliCredentials(file, {})
    value = {}
  }
  return {
    cookie: String(value.cookie ?? value.Cookie ?? '').trim(),
    sessdata: String(value.sessdata ?? value.SESSDATA ?? '').trim(),
    biliJct: String(value.biliJct ?? value.bili_jct ?? '').trim(),
    dedeuserid: String(value.dedeuserid ?? value.DedeUserID ?? '').trim(),
    buvid3: String(value.buvid3 ?? value.BUVID3 ?? '').trim(),
  }
}

export async function saveBilibiliCredentials(file, credentials) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify({
    cookie: String(credentials.cookie ?? ''),
    sessdata: String(credentials.sessdata ?? credentials.SESSDATA ?? ''),
    biliJct: String(credentials.biliJct ?? credentials.bili_jct ?? ''),
    dedeuserid: String(credentials.dedeuserid ?? credentials.DedeUserID ?? ''),
    buvid3: String(credentials.buvid3 ?? credentials.BUVID3 ?? ''),
  }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  try { await chmod(file, 0o600) } catch { /* Windows has no POSIX mode */ }
}

export function credentialCookie(credentials = {}) {
  if (credentials.cookie) return credentials.cookie
  const parts = [
    ['SESSDATA', credentials.sessdata ?? credentials.SESSDATA],
    ['bili_jct', credentials.biliJct ?? credentials.bili_jct],
    ['DedeUserID', credentials.dedeuserid ?? credentials.DedeUserID],
    ['buvid3', credentials.buvid3 ?? credentials.BUVID3],
  ].filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
  return parts.join('; ')
}

export function redactCredentials(credentials = {}) {
  return {
    hasCookie: Boolean(credentials.cookie),
    hasSessdata: Boolean(credentials.sessdata ?? credentials.SESSDATA),
    hasBiliJct: Boolean(credentials.biliJct ?? credentials.bili_jct),
    hasDedeuserid: Boolean(credentials.dedeuserid ?? credentials.DedeUserID),
  }
}

function jsonResponseError(payload) {
  if (!payload || typeof payload.code !== 'number' || payload.code === 0) return null
  return new Error(`Bilibili QR API ${payload.code}: ${payload.message ?? 'request failed'}`)
}

function parseCredentialUrl(value) {
  const url = new URL(value)
  const params = url.searchParams
  const sessdata = params.get('SESSDATA') ?? ''
  const biliJct = params.get('bili_jct') ?? ''
  const dedeuserid = params.get('DedeUserID') ?? ''
  const buvid3 = params.get('buvid3') ?? ''
  const cookieParts = [
    ['SESSDATA', sessdata], ['bili_jct', biliJct], ['DedeUserID', dedeuserid], ['buvid3', buvid3],
  ].filter(([, part]) => part).map(([name, part]) => `${name}=${part}`)
  return { cookie: cookieParts.join('; '), sessdata, biliJct, dedeuserid, buvid3 }
}

/** Minimal Bilibili web QR login client for a local UI to call. */
export class BilibiliQrLogin {
  constructor({ fetchImpl = globalThis.fetch, baseUrl = 'https://passport.bilibili.com' } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function')
    this.fetchImpl = fetchImpl
    this.baseUrl = baseUrl.replace(/\/$/, '')
  }

  async start() {
    const response = await this.fetchImpl(`${this.baseUrl}/x/passport-login/web/qrcode/generate`, {
      headers: { accept: 'application/json', 'user-agent': 'codex-bilibili-int/0.1' },
    })
    if (!response.ok) throw new Error(`Bilibili QR HTTP ${response.status}`)
    const payload = await response.json()
    const error = jsonResponseError(payload)
    if (error) throw error
    const data = payload.data ?? {}
    if (!data.url || !data.qrcode_key) throw new Error('Bilibili QR response is missing url or qrcode_key')
    return { url: data.url, qrcodeKey: data.qrcode_key, expiresInMs: 180_000 }
  }

  async poll(qrcodeKey) {
    if (!qrcodeKey) throw new TypeError('qrcodeKey is required')
    const url = new URL(`${this.baseUrl}/x/passport-login/web/qrcode/poll`)
    url.searchParams.set('qrcode_key', qrcodeKey)
    const response = await this.fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': 'codex-bilibili-int/0.1' },
    })
    if (!response.ok) throw new Error(`Bilibili QR HTTP ${response.status}`)
    const payload = await response.json()
    const code = payload?.data?.code ?? payload.code
    if (code === 0) {
      const loginUrl = payload?.data?.url ?? ''
      const credentials = loginUrl ? parseCredentialUrl(loginUrl) : parseSetCookie(response.headers?.get?.('set-cookie') ?? '')
      if (!credentials?.cookie) throw new Error('Bilibili QR login succeeded without credentials')
      return { status: 'confirmed', credentials }
    }
    if (code === 86101) return { status: 'pending' }
    if (code === 86090) return { status: 'scanned' }
    if (code === 86038) return { status: 'expired' }
    const error = jsonResponseError({ code, message: payload?.data?.message ?? payload.message })
    throw error ?? new Error(`Unknown Bilibili QR status ${code}`)
  }
}

function parseSetCookie(value) {
  const fields = {}
  for (const entry of String(value).split(/,\s*(?=[A-Za-z0-9_]+=)/)) {
    const part = entry.split(';')[0]
    const index = part.indexOf('=')
    if (index > 0) fields[part.slice(0, index).trim()] = part.slice(index + 1).trim()
  }
  return {
    cookie: Object.entries(fields).map(([key, val]) => `${key}=${val}`).join('; '),
    sessdata: fields.SESSDATA ?? '',
    biliJct: fields.bili_jct ?? '',
    dedeuserid: fields.DedeUserID ?? '',
    buvid3: fields.buvid3 ?? '',
  }
}
