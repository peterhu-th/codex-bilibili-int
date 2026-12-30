/**
 * Boundary for Bilibili access.
 *
 * The first milestone uses a mock implementation and read-only contracts.
 * A later adapter may use bilibili-api-python, an MCP sidecar, or another
 * maintained client. Credentials must be injected at runtime and never stored
 * in this repository.
 */
export class BilibiliAdapter {
  async searchVideos() { throw new Error('searchVideos is not implemented') }
  async getVideo() { throw new Error('getVideo is not implemented') }
  async getSubtitle() { throw new Error('getSubtitle is not implemented') }
  async getComments() { throw new Error('getComments is not implemented') }
  async getAccountProfile() { throw new Error('getAccountProfile is not implemented') }
  async getInteractionHistory() { throw new Error('getInteractionHistory is not implemented') }
  async replyComment() { throw new Error('replyComment is not implemented') }
  async sendPrivateMessage() { throw new Error('sendPrivateMessage is not implemented') }
  async sendDanmaku() { throw new Error('sendDanmaku is not implemented') }
}

export class MockBilibiliAdapter extends BilibiliAdapter {
  constructor(fixtures = {}) {
    super()
    this.fixtures = fixtures
  }

  async searchVideos(input = {}) {
    const options = typeof input === 'string' ? { query: input } : input
    const query = String(options.query ?? '').trim()
    const page = Math.max(1, Number(options.page ?? 1))
    const pageSize = Math.min(50, Math.max(1, Number(options.pageSize ?? 20)))
    const exact = this.fixtures.search?.[query]
    const all = exact ?? Object.values(this.fixtures.videos ?? {}).filter((video) => {
      if (!query) return true
      const haystack = [video.title, video.description, ...(video.tags ?? [])]
        .filter(Boolean).join(' ').toLowerCase()
      return haystack.includes(query.toLowerCase())
    })
    const start = (page - 1) * pageSize
    return { items: all.slice(start, start + pageSize), total: all.length, page, pageSize, query }
  }

  async getVideo(bvid) {
    return this.fixtures.videos?.[bvid] ?? null
  }

  async getSubtitle(bvid) {
    return this.fixtures.subtitles?.[bvid] ?? { bvid, text: '', language: 'zh-CN' }
  }

  async getComments(bvid, input = {}) {
    const page = Math.max(1, Number(input.page ?? 1))
    const pageSize = Math.min(100, Math.max(1, Number(input.pageSize ?? 20)))
    const all = this.fixtures.comments?.[bvid] ?? []
    const start = (page - 1) * pageSize
    return { items: all.slice(start, start + pageSize), total: all.length, page, pageSize, bvid }
  }

  async getAccountProfile() {
    return this.fixtures.profile ?? null
  }

  async getInteractionHistory(input = {}) {
    const limit = Math.min(100, Math.max(1, Number(input.limit ?? 20)))
    return { items: (this.fixtures.history ?? []).slice(0, limit), limit }
  }
}

export class BilibiliHttpAdapter extends BilibiliAdapter {
  constructor({ fetchImpl = globalThis.fetch, baseUrl = 'https://api.bilibili.com', cookie = '' } = {}) {
    super()
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function')
    this.fetchImpl = fetchImpl
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.cookie = cookie
  }

  async request(path, params = {}) {
    const url = new URL(`${this.baseUrl}${path}`)
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    const headers = { accept: 'application/json', 'user-agent': 'codex-bilibili-int/0.1' }
    if (this.cookie) headers.cookie = this.cookie
    const response = await this.fetchImpl(url, { headers })
    if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`)
    const payload = await response.json()
    if (payload.code && payload.code !== 0) throw new Error(`Bilibili API ${payload.code}: ${payload.message ?? 'request failed'}`)
    return payload.data
  }

  async searchVideos(input = {}) {
    const options = typeof input === 'string' ? { query: input } : input
    const page = Math.max(1, Number(options.page ?? 1))
    const pageSize = Math.min(50, Math.max(1, Number(options.pageSize ?? 20)))
    const data = await this.request('/x/web-interface/search/type', {
      search_type: 'video', keyword: options.query ?? '', page, pagesize: pageSize,
    })
    const items = (data.result ?? []).map((item) => ({
      bvid: item.bvid,
      title: stripHtml(item.title ?? ''),
      description: stripHtml(item.description ?? ''),
      author: { mid: String(item.mid ?? ''), name: item.author ?? '' },
      duration: item.duration,
      play: item.play,
      publishedAt: item.pubdate ? new Date(item.pubdate * 1000).toISOString() : null,
    }))
    return { items, total: Number(data.numResults ?? items.length), page, pageSize, query: options.query ?? '' }
  }

  async getVideo(bvid) {
    const data = await this.request('/x/web-interface/view', { bvid })
    return {
      bvid: data.bvid, aid: data.aid, title: stripHtml(data.title ?? ''),
      description: data.desc ?? '', author: { mid: String(data.owner?.mid ?? ''), name: data.owner?.name ?? '' },
      duration: data.duration, tags: (data.tag ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
      subtitle: data.subtitle ?? null, publishedAt: data.pubdate ? new Date(data.pubdate * 1000).toISOString() : null,
    }
  }

  async getSubtitle(bvid) {
    const video = await this.getVideo(bvid)
    const first = video.subtitle?.list?.[0]
    if (!first?.subtitle_url) return { bvid, language: null, text: '' }
    const subtitleUrl = first.subtitle_url.startsWith('//') ? `https:${first.subtitle_url}` : first.subtitle_url
    const subtitleResponse = await this.fetchImpl(new URL(subtitleUrl), { headers: { accept: 'application/json' } })
    if (!subtitleResponse.ok) throw new Error(`Bilibili subtitle HTTP ${subtitleResponse.status}`)
    const payload = await subtitleResponse.json()
    return { bvid, language: first.lan_doc ?? first.lan ?? null, text: (payload.body ?? []).map((item) => item.content).join('\n') }
  }

  async getComments(bvid, input = {}) {
    const video = await this.getVideo(bvid)
    const page = Math.max(1, Number(input.page ?? 1))
    const pageSize = Math.min(20, Math.max(1, Number(input.pageSize ?? 20)))
    const data = await this.request('/x/v2/reply', { type: 1, oid: video.aid, sort: 2, pn: page, ps: pageSize })
    const items = (data.replies ?? []).map((comment) => ({
      rpid: String(comment.rpid), user: { mid: String(comment.mid), name: comment.member?.uname ?? '' },
      text: comment.content?.message ?? '', createdAt: comment.ctime ? new Date(comment.ctime * 1000).toISOString() : null,
    }))
    return { items, total: Number(data.page?.count ?? items.length), page, pageSize, bvid }
  }

  async getAccountProfile() {
    const data = await this.request('/x/web-interface/nav')
    return { uid: String(data.mid ?? ''), name: data.uname ?? '', signedIn: Boolean(data.isLogin), source: 'bilibili-http' }
  }

  async getInteractionHistory() {
    return { items: [], limit: 0, source: 'not_available_from_http_adapter' }
  }

  async replyComment({ target, content, metadata = {} } = {}) {
    const data = await this.requestForm('/x/v2/reply/add', {
      oid: metadata.oid,
      type: metadata.type ?? 1,
      message: content,
      root: metadata.root ?? 0,
      parent: metadata.parent ?? 0,
    })
    const receiptId = data?.rpid ?? data?.reply?.rpid ?? data?.id
    return { ok: Boolean(receiptId), action: 'comments.reply', target, receiptId: receiptId ? String(receiptId) : '' }
  }

  async sendPrivateMessage({ target, content, metadata = {} } = {}) {
    const data = await this.requestForm('/x/msg/send', {
      msg_type: metadata.msgType ?? 1,
      receiver_id: metadata.receiverId ?? target,
      content,
    })
    const receiptId = data?.msg_key ?? data?.msg_id ?? data?.id
    return { ok: Boolean(receiptId), action: 'dm.send', target, receiptId: receiptId ? String(receiptId) : '' }
  }

  async sendDanmaku({ target, content, metadata = {} } = {}) {
    const data = await this.requestForm('/x/v2/dm/post', {
      aid: metadata.aid,
      bvid: metadata.bvid,
      cid: metadata.cid,
      msg: content,
      oid: metadata.oid ?? metadata.cid,
      type: metadata.type ?? 1,
      pool: metadata.pool ?? 1,
      mode: metadata.mode ?? 1,
      fontsize: metadata.fontsize ?? 25,
      color: metadata.color ?? 16_777_215,
      progress: metadata.progress ?? 0,
      rnd: metadata.rnd ?? Math.floor(Date.now() / 1000),
    })
    const receiptId = data?.dmid_str ?? data?.dmid ?? data?.id
    return { ok: Boolean(receiptId), action: 'danmaku.send', target, receiptId: receiptId ? String(receiptId) : '' }
  }

  async requestForm(path, fields = {}) {
    const csrf = csrfFromCookie(this.cookie)
    if (!csrf) throw new Error('Bilibili write request requires bili_jct in the credential cookie')
    const body = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...fields, csrf, csrf_token: csrf })) {
      if (value !== undefined && value !== null && value !== '') body.set(key, String(value))
    }
    const url = new URL(`${this.baseUrl}${path}`)
    const headers = {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      referer: 'https://www.bilibili.com/',
      'user-agent': 'codex-bilibili-int/0.1',
      cookie: this.cookie,
    }
    const response = await this.fetchImpl(url, { method: 'POST', headers, body: body.toString() })
    if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`)
    const payload = await response.json()
    if (payload.code && payload.code !== 0) throw new Error(`Bilibili API ${payload.code}: ${payload.message ?? 'request failed'}`)
    return payload.data ?? {}
  }
}

function stripHtml(value) {
  return String(value).replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
}

function csrfFromCookie(cookie) {
  const match = String(cookie).match(/(?:^|;\s*)bili_jct=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}
