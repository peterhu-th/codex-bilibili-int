import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

const WRITE_METHODS = Object.freeze({
  'comments.post': 'postComment',
  'comments.reply': 'replyComment',
  'dm.send': 'sendPrivateMessage',
  'danmaku.send': 'sendDanmaku',
})

const DEFAULT_RATE_LIMITS = Object.freeze({
  'comments.post': { max: 3, windowMs: 60_000 },
  'comments.reply': { max: 3, windowMs: 60_000 },
  'dm.send': { max: 2, windowMs: 60_000 },
  'danmaku.send': { max: 1, windowMs: 10_000 },
})

export class WriteGateError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'WriteGateError'
    this.code = code
    this.details = details
  }
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]))
  }
  return value
}

function digestPayload(payload) {
  return createHash('sha256').update(JSON.stringify(canonicalize(payload))).digest('hex')
}

function hashToken(token) {
  return createHash('sha256').update(token).digest()
}

function safeTokenEquals(expectedHash, suppliedToken) {
  if (typeof suppliedToken !== 'string' || suppliedToken.length < 16) return false
  const suppliedHash = hashToken(suppliedToken)
  return expectedHash.length === suppliedHash.length && timingSafeEqual(expectedHash, suppliedHash)
}

function nowMs(clock) {
  return typeof clock === 'function' ? Number(clock()) : Date.now()
}

function ensureContent(content, maxLength) {
  if (typeof content !== 'string' || content.trim() === '') {
    throw new WriteGateError('invalid_content', 'Write content must be non-empty text')
  }
  if (content.length > maxLength) {
    throw new WriteGateError('content_too_long', `Write content exceeds ${maxLength} characters`)
  }
}

export class WriteGate {
  constructor({
    adapter,
    dryRun = true,
    enabledScopes = [],
    targetAllowlist = {},
    rateLimits = DEFAULT_RATE_LIMITS,
    confirmationTtlMs = 10 * 60_000,
    maxContentLength = 1_000,
    clock = Date.now,
    idFactory = randomUUID,
    tokenFactory = () => randomBytes(24).toString('base64url'),
  } = {}) {
    if (!adapter) throw new TypeError('WriteGate requires a Bilibili adapter')
    this.adapter = adapter
    this.dryRun = Boolean(dryRun)
    this.enabledScopes = new Set(enabledScopes)
    this.targetAllowlist = targetAllowlist
    this.rateLimits = rateLimits
    this.confirmationTtlMs = confirmationTtlMs
    this.maxContentLength = maxContentLength
    this.clock = clock
    this.idFactory = idFactory
    this.tokenFactory = tokenFactory
    this.previews = new Map()
    this.idempotency = new Map()
    this.rateEvents = new Map()
  }

  createPreview({ scope, target, content, metadata = {}, idempotencyKey } = {}) {
    const method = WRITE_METHODS[scope]
    if (!method) throw new WriteGateError('unsupported_scope', `Unsupported write scope: ${scope}`)
    if (!this.enabledScopes.has(scope)) throw new WriteGateError('scope_disabled', `Write scope is disabled: ${scope}`)
    if (typeof target !== 'string' || target.trim() === '') throw new WriteGateError('invalid_target', 'Write target must be non-empty text')
    if (!this.isTargetAllowed(scope, target)) throw new WriteGateError('target_not_allowlisted', 'Target is not in the configured allowlist')
    ensureContent(content, this.maxContentLength)

    const payload = { scope, target, content, metadata }
    const stableIdempotencyKey = idempotencyKey || digestPayload(payload)
    const existingId = this.idempotency.get(stableIdempotencyKey)
    if (existingId) return { ...this.publicPreview(this.previews.get(existingId)), reused: true }

    const createdAt = nowMs(this.clock)
    const token = this.tokenFactory()
    const preview = {
      previewId: this.idFactory(), scope, target, content, metadata, method,
      digest: digestPayload(payload), idempotencyKey: stableIdempotencyKey,
      tokenHash: hashToken(token), confirmationToken: null,
      createdAt, expiresAt: createdAt + this.confirmationTtlMs,
      status: 'proposed', receipt: null, error: null,
    }
    this.previews.set(preview.previewId, preview)
    this.idempotency.set(stableIdempotencyKey, preview.previewId)
    return { ...this.publicPreview(preview), confirmationToken: token }
  }

  confirm({ previewId, confirmationToken } = {}) {
    const preview = this.requirePreview(previewId)
    this.expireIfNeeded(preview)
    if (preview.status !== 'proposed') throw new WriteGateError('invalid_state', `Preview cannot be confirmed from ${preview.status}`)
    if (!safeTokenEquals(preview.tokenHash, confirmationToken)) throw new WriteGateError('invalid_confirmation_token', 'Confirmation token is invalid')
    if (!this.isTargetAllowed(preview.scope, preview.target)) throw new WriteGateError('target_not_allowlisted', 'Target is no longer in the configured allowlist')
    preview.status = 'confirmed'
    preview.confirmedAt = nowMs(this.clock)
    preview.tokenHash = hashToken(randomBytes(32).toString('hex'))
    return this.publicPreview(preview)
  }

  async execute({ previewId } = {}) {
    const preview = this.requirePreview(previewId)
    this.expireIfNeeded(preview)
    if (['sent', 'verified', 'simulated'].includes(preview.status)) return this.publicPreview(preview)
    if (preview.status !== 'confirmed') throw new WriteGateError('confirmation_required', 'Preview must be confirmed before execution')
    if (this.dryRun) {
      preview.status = 'simulated'
      preview.receipt = { ok: false, simulated: true, action: preview.scope, target: preview.target, receiptId: `dryrun-${preview.previewId}`, at: nowMs(this.clock) }
      return this.publicPreview(preview)
    }

    const rate = this.checkRateLimit(preview.scope, preview.target)
    if (!rate.allowed) throw new WriteGateError('rate_limited', 'Write rate limit exceeded', rate)
    this.consumeRateLimit(preview.scope, preview.target)
    const fn = this.adapter[preview.method]
    if (typeof fn !== 'function') throw new WriteGateError('adapter_method_missing', `Adapter method is missing: ${preview.method}`)
    try {
      const rawReceipt = await fn.call(this.adapter, { target: preview.target, content: preview.content, metadata: preview.metadata, idempotencyKey: preview.idempotencyKey })
      const verification = verifyReceipt(rawReceipt, preview)
      preview.receipt = rawReceipt
      if (!verification.verified) {
        preview.status = 'ambiguous'
        preview.error = verification.reason
        throw new WriteGateError('receipt_unverified', verification.reason, { receipt: rawReceipt })
      }
      preview.status = 'verified'
      preview.verifiedAt = nowMs(this.clock)
      return this.publicPreview(preview)
    } catch (error) {
      if (error instanceof WriteGateError) throw error
      preview.status = 'failed'
      preview.error = error.message
      throw error
    }
  }

  getPreview(previewId) {
    const preview = this.requirePreview(previewId)
    this.expireIfNeeded(preview)
    return this.publicPreview(preview)
  }

  listPreviews() { return [...this.previews.values()].map((preview) => this.publicPreview(preview)) }

  isTargetAllowed(scope, target) {
    const entries = this.targetAllowlist?.[scope]
    return Array.isArray(entries) && entries.length > 0 && (entries.includes('*') || entries.includes(target))
  }

  requirePreview(previewId) {
    const preview = this.previews.get(previewId)
    if (!preview) throw new WriteGateError('preview_not_found', 'Preview was not found')
    return preview
  }

  expireIfNeeded(preview) {
    if (['proposed', 'confirmed'].includes(preview.status) && nowMs(this.clock) > preview.expiresAt) preview.status = 'expired'
  }

  checkRateLimit(scope, target) {
    const config = this.rateLimits?.[scope]
    if (!config) return { allowed: true, remaining: Infinity, retryAfterMs: 0 }
    const now = nowMs(this.clock)
    const key = `${scope}:${target}`
    const events = (this.rateEvents.get(key) ?? []).filter((at) => at > now - config.windowMs)
    this.rateEvents.set(key, events)
    return { allowed: events.length < config.max, remaining: Math.max(0, config.max - events.length), retryAfterMs: events.length ? Math.max(0, events[0] + config.windowMs - now) : 0 }
  }

  consumeRateLimit(scope, target) {
    const key = `${scope}:${target}`
    const events = this.rateEvents.get(key) ?? []
    events.push(nowMs(this.clock))
    this.rateEvents.set(key, events)
  }

  publicPreview(preview) {
    return {
      previewId: preview.previewId, scope: preview.scope, target: preview.target,
      content: preview.content, metadata: preview.metadata, digest: preview.digest,
      idempotencyKey: preview.idempotencyKey, createdAt: preview.createdAt,
      expiresAt: preview.expiresAt, status: preview.status,
      confirmedAt: preview.confirmedAt, verifiedAt: preview.verifiedAt,
      receipt: preview.receipt, error: preview.error, dryRun: this.dryRun,
    }
  }
}

export function verifyReceipt(receipt, preview) {
  if (!receipt || receipt.ok !== true) return { verified: false, reason: 'adapter_receipt_not_ok' }
  if (receipt.action !== preview.scope) return { verified: false, reason: 'receipt_action_mismatch' }
  if (receipt.target !== preview.target) return { verified: false, reason: 'receipt_target_mismatch' }
  if (typeof receipt.receiptId !== 'string' || receipt.receiptId.trim() === '') return { verified: false, reason: 'receipt_id_missing' }
  return { verified: true }
}

export { DEFAULT_RATE_LIMITS, WRITE_METHODS }
