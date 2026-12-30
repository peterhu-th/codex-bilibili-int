import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

const MEMORY_STATUSES = new Set(['pending', 'approved', 'rejected', 'deleted'])
const DRAFT_STATUSES = new Set(['draft', 'approved', 'sent', 'discarded'])
const ACTION_STATUSES = new Set(['proposed', 'confirmed', 'sent', 'verified', 'failed', 'cancelled', 'ambiguous', 'simulated'])

function now() { return new Date().toISOString() }
function copy(value) { return JSON.parse(JSON.stringify(value)) }
function assertStatus(value, allowed, name) {
  if (!allowed.has(value)) throw new TypeError(`invalid ${name}: ${value}`)
}

function applyEvent(state, event) {
  const { type, payload } = event
  if (type === 'memory.upsert') state.memories.set(payload.id, payload)
  else if (type === 'memory.delete') state.memories.set(payload.id, payload)
  else if (type === 'draft.upsert') state.drafts.set(payload.id, payload)
  else if (type === 'action.upsert') state.actions.set(payload.id, payload)
  else if (type === 'source.claim') state.sources.set(`${payload.sourceType}\u0000${payload.sourceId}`, payload)
  else throw new Error(`unknown workbench event type: ${type}`)
}

/**
 * Append-only local journal for M2. The journal contains workbench state only.
 * Bilibili credentials are deliberately outside this store.
 */
export class WorkbenchStore {
  constructor(file = null) {
    this.file = file
    this.state = {
      memories: new Map(),
      drafts: new Map(),
      actions: new Map(),
      sources: new Map(),
    }
    this.writeQueue = Promise.resolve()
  }

  static async open(file) {
    if (!file) throw new TypeError('journal file is required')
    const store = new WorkbenchStore(file)
    await mkdir(dirname(file), { recursive: true })
    let text = ''
    try {
      text = await readFile(file, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    for (const [lineNumber, line] of text.split('\n').entries()) {
      if (!line.trim()) continue
      let event
      try { event = JSON.parse(line) } catch (error) {
        throw new Error(`invalid journal JSON at line ${lineNumber + 1}: ${error.message}`)
      }
      if (!event?.type || !event?.payload) throw new Error(`invalid journal event at line ${lineNumber + 1}`)
      applyEvent(store.state, event)
    }
    return store
  }

  async close() {
    await this.writeQueue
  }

  async #append(type, payload) {
    const event = { version: 1, type, at: now(), payload: copy(payload) }
    await appendFile(this.file, `${JSON.stringify(event)}\n`, 'utf8')
    applyEvent(this.state, event)
  }

  #mutate(fn) {
    const run = this.writeQueue.then(fn)
    this.writeQueue = run.catch(() => {})
    return run
  }

  async addMemory({ content, sourceType = 'unknown', sourceId = '', tags = [], status = 'pending', id = randomUUID() } = {}) {
    if (!content?.trim()) throw new TypeError('memory content is required')
    assertStatus(status, MEMORY_STATUSES, 'memory status')
    return this.#mutate(async () => {
      const createdAt = now()
      const memory = { id, content, sourceType, sourceId, tags: copy(tags), status, createdAt, approvedAt: status === 'approved' ? createdAt : null, deletedAt: null }
      await this.#append('memory.upsert', memory)
      return copy(memory)
    })
  }

  getMemory(id) { return copy(this.state.memories.get(id) ?? null) }

  listMemories({ status, query, limit = 100 } = {}) {
    if (status) assertStatus(status, MEMORY_STATUSES, 'memory status')
    const needle = query?.toLowerCase()
    return [...this.state.memories.values()]
      .filter((item) => !status || item.status === status)
      .filter((item) => !needle || item.content.toLowerCase().includes(needle) || item.sourceId.toLowerCase().includes(needle))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.max(1, Math.min(Number(limit) || 100, 500)))
      .map(copy)
  }

  async updateMemory(id, { status, content, tags } = {}) {
    return this.#mutate(async () => {
      const current = this.state.memories.get(id)
      if (!current) throw new Error(`memory not found: ${id}`)
      if (status) assertStatus(status, MEMORY_STATUSES, 'memory status')
      const next = { ...current, status: status ?? current.status, content: content ?? current.content, tags: tags ?? current.tags }
      if (next.status === 'approved' && !next.approvedAt) next.approvedAt = now()
      if (next.status === 'deleted') next.deletedAt = next.deletedAt ?? now()
      await this.#append('memory.upsert', next)
      return copy(next)
    })
  }

  approveMemory(id) { return this.updateMemory(id, { status: 'approved' }) }
  rejectMemory(id) { return this.updateMemory(id, { status: 'rejected' }) }
  deleteMemory(id) { return this.updateMemory(id, { status: 'deleted' }) }

  async createDraft({ kind, targetId = '', content, sourceRefs = [], metadata = {}, status = 'draft', id = randomUUID() } = {}) {
    if (!kind?.trim()) throw new TypeError('draft kind is required')
    if (content == null) throw new TypeError('draft content is required')
    assertStatus(status, DRAFT_STATUSES, 'draft status')
    return this.#mutate(async () => {
      const timestamp = now()
      const draft = { id, kind, targetId, content, sourceRefs: copy(sourceRefs), metadata: copy(metadata), status, createdAt: timestamp, updatedAt: timestamp }
      await this.#append('draft.upsert', draft)
      return copy(draft)
    })
  }

  getDraft(id) { return copy(this.state.drafts.get(id) ?? null) }

  listDrafts({ status, kind, limit = 100 } = {}) {
    if (status) assertStatus(status, DRAFT_STATUSES, 'draft status')
    return [...this.state.drafts.values()]
      .filter((item) => !status || item.status === status)
      .filter((item) => !kind || item.kind === kind)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, Math.max(1, Math.min(Number(limit) || 100, 500)))
      .map(copy)
  }

  async updateDraft(id, { status, content, metadata } = {}) {
    return this.#mutate(async () => {
      const current = this.state.drafts.get(id)
      if (!current) throw new Error(`draft not found: ${id}`)
      if (status) assertStatus(status, DRAFT_STATUSES, 'draft status')
      const next = { ...current, status: status ?? current.status, content: content ?? current.content, metadata: metadata ?? current.metadata, updatedAt: now() }
      await this.#append('draft.upsert', next)
      return copy(next)
    })
  }

  async recordAction({ kind, scope, targetId = '', content = '', reason = '', sourceRefs = [], idempotencyKey = null, status = 'proposed', id = randomUUID() } = {}) {
    if (!kind?.trim() || !scope?.trim()) throw new TypeError('action kind and scope are required')
    assertStatus(status, ACTION_STATUSES, 'action status')
    return this.#mutate(async () => {
      if (idempotencyKey) {
        const existing = [...this.state.actions.values()].find((item) => item.idempotencyKey === idempotencyKey)
        if (existing) return { ...copy(existing), deduplicated: true }
      }
      const timestamp = now()
      const action = { id, kind, scope, targetId, content, reason, sourceRefs: copy(sourceRefs), idempotencyKey, status, receipt: null, error: null, createdAt: timestamp, updatedAt: timestamp }
      await this.#append('action.upsert', action)
      return { ...copy(action), deduplicated: false }
    })
  }

  getAction(id) { return copy(this.state.actions.get(id) ?? null) }

  listActions({ status, scope, limit = 100 } = {}) {
    if (status) assertStatus(status, ACTION_STATUSES, 'action status')
    return [...this.state.actions.values()]
      .filter((item) => !status || item.status === status)
      .filter((item) => !scope || item.scope === scope)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, Math.max(1, Math.min(Number(limit) || 100, 500)))
      .map(copy)
  }

  async updateAction(id, { status, receipt, error } = {}) {
    return this.#mutate(async () => {
      const current = this.state.actions.get(id)
      if (!current) throw new Error(`action not found: ${id}`)
      if (status) assertStatus(status, ACTION_STATUSES, 'action status')
      const next = { ...current, status: status ?? current.status, receipt: receipt === undefined ? current.receipt : copy(receipt), error: error ?? null, updatedAt: now() }
      await this.#append('action.upsert', next)
      return copy(next)
    })
  }

  recordReceipt(id, receipt, { verified = true } = {}) {
    return this.updateAction(id, { receipt, status: verified ? 'verified' : 'sent', error: null })
  }

  async claimSource({ sourceType, sourceId, kind = '' } = {}) {
    if (!sourceType || !sourceId) throw new TypeError('sourceType and sourceId are required')
    return this.#mutate(async () => {
      const key = `${sourceType}\u0000${sourceId}`
      if (this.state.sources.has(key)) return { claimed: false, sourceType, sourceId }
      const source = { sourceType, sourceId, kind, firstSeenAt: now() }
      await this.#append('source.claim', source)
      return { claimed: true, sourceType, sourceId }
    })
  }

  hasSeenSource(sourceType, sourceId) {
    return this.state.sources.has(`${sourceType}\u0000${sourceId}`)
  }

  exportState() {
    return {
      memories: [...this.state.memories.values()].map(copy),
      drafts: [...this.state.drafts.values()].map(copy),
      actions: [...this.state.actions.values()].map(copy),
      sources: [...this.state.sources.values()].map(copy),
    }
  }
}

export { ACTION_STATUSES, DRAFT_STATUSES, MEMORY_STATUSES }
