import { createHash, randomUUID } from 'node:crypto'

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
  async getPrivateSessions() { throw new Error('getPrivateSessions is not implemented') }
  async getPrivateMessages() { throw new Error('getPrivateMessages is not implemented') }
  async postComment() { throw new Error('postComment is not implemented') }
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

  async getPrivateSessions(input = {}) {
    const limit = Math.min(100, Math.max(1, Number(input.size ?? 20)))
    const items = (this.fixtures.privateSessions ?? []).slice(0, limit)
    return { items, sessions: items, total: items.length, hasMore: false, sessionType: Number(input.sessionType ?? 4) }
  }

  async getPrivateMessages(talkerId, input = {}) {
    const limit = Math.min(200, Math.max(1, Number(input.size ?? 20)))
    const items = (this.fixtures.privateMessages?.[String(talkerId)] ?? []).slice(0, limit)
    return { items, messages: items, total: items.length, hasMore: false, minSeqno: items[0]?.seqno ?? null, maxSeqno: items.at(-1)?.seqno ?? null, talkerId: String(talkerId), sessionType: Number(input.sessionType ?? 1) }
  }

  async postComment({ target, content, metadata = {} } = {}) {
    return { ok: true, action: 'comments.post', target, receiptId: `mock-comment-${Date.now()}`, content, metadata }
  }



  async replyComment({ target, content, metadata = {} } = {}) {
    return { ok: true, action: 'comments.reply', target, receiptId: `mock-reply-${Date.now()}`, content, metadata }
  }
}

export class BilibiliHttpAdapter extends BilibiliAdapter {
  constructor({ fetchImpl = globalThis.fetch, baseUrl = 'https://api.bilibili.com', messageBaseUrl = 'https://api.vc.bilibili.com', cookie = '', deviceId = '', wbiKey = '', enableWbi = true } = {}) {
    super()
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function')
    this.fetchImpl = fetchImpl
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.messageBaseUrl = messageBaseUrl.replace(/\/$/, '')
    this.cookie = cookie
    this.deviceId = deviceId || randomUUID()
    this.wbiKey = wbiKey
    this.enableWbi = enableWbi !== false
    this.wbiKeyPromise = null
  }

  async request(path, params = {}) {
    return this.requestAt(this.baseUrl, path, params)
  }

  async requestAt(baseUrl, path, params = {}) {
    const url = new URL(`${baseUrl}${path}`)
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    const headers = { accept: 'application/json', 'user-agent': 'codex-bilibili-int/0.1' }
    if (this.cookie) headers.cookie = this.cookie
    const response = await this.fetchImpl(url, { headers })
    if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`)
    const payload = await response.json()
    if (payload.code && payload.code !== 0) throw new Error(`Bilibili API ${payload.code}: ${payload.message ?? payload.msg ?? 'request failed'}`)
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

  async getCommentReplies(bvid, rpid, input = {}) {
    const video = await this.getVideo(bvid)
    const page = Math.max(1, Number(input.page ?? 1))
    const pageSize = Math.min(20, Math.max(1, Number(input.pageSize ?? 20)))
    const data = await this.request('/x/v2/reply/reply', {
      type: 1, oid: video.aid, root: rpid, pn: page, ps: pageSize,
    })
    const items = (data.replies ?? []).map(normalizeComment)
    return { items, total: Number(data.page?.count ?? items.length), page, pageSize, bvid, rpid: String(rpid) }
  }

  async getPrivateSessions(input = {}) {
    const options = input ?? {}
    const sessionType = Number(options.sessionType ?? 4)
    const size = Math.min(100, Math.max(1, Number(options.size ?? options.pageSize ?? 20)))
    const data = await this.requestAt(this.messageBaseUrl, '/session_svr/v1/session_svr/get_sessions', {
      session_type: sessionType, group_fold: options.groupFold ?? 0, unfollow_fold: options.unfollowFold ?? 0,
      sort_rule: options.sortRule ?? 2, begin_ts: options.beginTs, end_ts: options.endTs, size,
      build: options.build ?? 0, mobi_app: options.mobiApp ?? 'web',
    })
    const items = (data?.session_list ?? []).map(normalizePrivateSession)
    return { items, sessions: items, total: items.length, hasMore: Boolean(data?.has_more), sessionType }
  }

  async getPrivateMessages(talkerOrOptions, input = {}) {
    const options = typeof talkerOrOptions === 'object' && talkerOrOptions !== null
      ? talkerOrOptions : { ...input, talkerId: talkerOrOptions }
    const talkerId = options.talkerId ?? options.target ?? options.uid
    if (talkerId === undefined || talkerId === null || talkerId === '') throw new TypeError('talkerId is required')
    const sessionType = Number(options.sessionType ?? 1)
    const size = Math.min(2000, Math.max(1, Number(options.size ?? options.pageSize ?? 20)))
    const data = await this.requestAt(this.messageBaseUrl, '/svr_sync/v1/svr_sync/fetch_session_msgs', {
      talker_id: talkerId, session_type: sessionType, size,
      begin_seqno: options.beginSeqno, end_seqno: options.endSeqno,
      sender_device_id: options.senderDeviceId ?? 1, build: options.build ?? 0, mobi_app: options.mobiApp ?? 'web',
    })
    const items = (data?.messages ?? []).map(normalizePrivateMessage)
    return {
      items, messages: items, total: items.length, hasMore: Boolean(data?.has_more),
      minSeqno: data?.min_seqno ?? null, maxSeqno: data?.max_seqno ?? null,
      eInfos: data?.e_infos ?? [], talkerId: String(talkerId), sessionType,
    }
  }

  async getAccountProfile() {
    const data = await this.request('/x/web-interface/nav')
    return { uid: String(data.mid ?? ''), name: data.uname ?? '', signedIn: Boolean(data.isLogin), source: 'bilibili-http' }
  }

  async getInteractionHistory() {
    return { items: [], limit: 0, source: 'not_available_from_http_adapter' }
  }

  async postComment({ target, content, metadata = {} } = {}) {
    const details = { ...metadata }
    if (details.oid === undefined && details.bvid) details.oid = (await this.getVideo(details.bvid)).aid
    const data = await this.requestForm("/x/v2/reply/add", { oid: details.oid, type: details.type ?? 1, message: content, root: 0, parent: 0 })
    const receiptId = data?.rpid ?? data?.rpid_str ?? data?.reply?.rpid ?? data?.id
    return { ok: Boolean(receiptId), action: "comments.post", target, receiptId: receiptId ? String(receiptId) : "" }
  }

  async replyComment({ target, content, metadata = {} } = {}) {
    const details = { ...metadata }
    if (details.oid === undefined && details.bvid) details.oid = (await this.getVideo(details.bvid)).aid
    const targetRpid = details.rpid ?? parseTargetId(target, 'rpid')
    if (details.root === undefined && targetRpid) details.root = targetRpid
    if (details.parent === undefined && targetRpid) details.parent = targetRpid
    const data = await this.requestForm('/x/v2/reply/add', {
      oid: details.oid,
      type: details.type ?? 1,
      message: content,
      root: details.root ?? 0,
      parent: details.parent ?? 0,
    })
    const receiptId = data?.rpid ?? data?.rpid_str ?? data?.reply?.rpid ?? data?.id
    return { ok: Boolean(receiptId), action: 'comments.reply', target, receiptId: receiptId ? String(receiptId) : '' }
  }

  async sendPrivateMessage({ target, content, metadata = {} } = {}) {
    const receiverId = metadata.receiverId ?? parseTargetId(target, 'uid') ?? target
    const senderUid = metadata.senderUid || cookieValue(this.cookie, 'DedeUserID') || (await this.getAccountProfile()).uid
    if (!senderUid) throw new Error('Bilibili private message requires senderUid or a signed-in account')
    const msgType = metadata.msgType ?? 1
    const devId = metadata.devId ?? this.deviceId
    const msgContent = metadata.msgContent ?? { content: String(content ?? '') }
    const fields = {
      'msg[sender_uid]': senderUid,
      'msg[receiver_id]': receiverId,
      'msg[receiver_type]': metadata.receiverType ?? 1,
      'msg[msg_type]': msgType,
      'msg[msg_status]': metadata.msgStatus ?? 0,
      'msg[dev_id]': devId,
      'msg[timestamp]': metadata.timestamp ?? Math.floor(Date.now() / 1000),
      'msg[new_face_version]': metadata.newFaceVersion ?? 1,
      'msg[content]': typeof msgContent === 'string' ? msgContent : JSON.stringify(msgContent),
      build: metadata.build ?? 0,
      mobi_app: metadata.mobiApp ?? 'web',
    }
    const query = this.enableWbi ? await this.signPrivateMessageQuery({
      w_sender_uid: senderUid, w_receiver_id: receiverId, w_dev_id: devId,
    }) : {}
    const data = await this.requestFormAt(this.messageBaseUrl, '/web_im/v1/web_im/send_msg', fields, query)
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
    return this.requestFormAt(this.baseUrl, path, fields)
  }

  async requestFormAt(baseUrl, path, fields = {}, query = {}) {
    const csrf = csrfFromCookie(this.cookie)
    if (!csrf) throw new Error('Bilibili write request requires bili_jct in the credential cookie')
    const body = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...fields, csrf, csrf_token: csrf })) {
      if (value !== undefined && value !== null && value !== '') body.set(key, String(value))
    }
    const url = new URL(`${baseUrl}${path}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    const headers = {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded',
      referer: baseUrl === this.messageBaseUrl ? 'https://message.bilibili.com/' : 'https://www.bilibili.com/',
      ...(baseUrl === this.messageBaseUrl ? { origin: 'https://message.bilibili.com' } : {}),
      'user-agent': 'codex-bilibili-int/0.1',
      cookie: this.cookie,
    }
    const response = await this.fetchImpl(url, { method: 'POST', headers, body: body.toString() })
    if (!response.ok) throw new Error(`Bilibili HTTP ${response.status}`)
    const payload = await response.json()
    if (payload.code && payload.code !== 0) throw new Error(`Bilibili API ${payload.code}: ${payload.message ?? payload.msg ?? 'request failed'}`)
    return payload.data ?? {}
  }

  async signPrivateMessageQuery(params) {
    const wts = Math.floor(Date.now() / 1000)
    const key = this.wbiKey || await this.getWbiKey()
    return signWbi({ ...params, wts }, key)
  }

  async getWbiKey() {
    if (this.wbiKey) return this.wbiKey
    if (!this.wbiKeyPromise) {
      this.wbiKeyPromise = (async () => {
        const data = await this.request('/x/web-interface/nav')
        const img = data?.wbi_img?.img_url
        const sub = data?.wbi_img?.sub_url
        if (!img || !sub) throw new Error('Bilibili nav response is missing WBI image keys')
        const imageKey = String(img).split('/').pop().split('.')[0]
        const subKey = String(sub).split('/').pop().split('.')[0]
        this.wbiKey = mixinWbiKey(imageKey + subKey)
        return this.wbiKey
      })()
    }
    return this.wbiKeyPromise
  }
}

function stripHtml(value) {
  return String(value).replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
}

function csrfFromCookie(cookie) {
  const match = String(cookie).match(/(?:^|;\s*)bili_jct=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}


function cookieValue(cookie, name) {
  const match = String(cookie).split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
  return match ? decodeURIComponent(match.slice(name.length + 1)) : ''
}

function parseTargetId(target, prefix) {
  const value = String(target ?? '')
  return value.startsWith(`${prefix}:`) ? value.slice(prefix.length + 1) : ''
}

function normalizeComment(comment = {}) {
  return { rpid: String(comment.rpid_str ?? comment.rpid ?? ''), root: String(comment.root ?? comment.rpid ?? 0), parent: String(comment.parent ?? comment.rpid ?? 0), user: { mid: String(comment.mid ?? comment.member?.mid ?? ''), name: comment.member?.uname ?? '' }, text: comment.content?.message ?? '', createdAt: comment.ctime ? new Date(comment.ctime * 1000).toISOString() : null, like: Number(comment.like ?? 0), replyCount: Number(comment.rcount ?? comment.count ?? 0) }
}

function normalizePrivateSession(session = {}) {
  const talker = session.talker_id ?? session.talkerId ?? session.talker?.mid ?? session.talker?.uid ?? ''
  const last = session.last_msg ?? session.lastMessage ?? session.last_msg_content ?? {}
  const rawContent = last.content ?? last.msg_content ?? last
  return { talkerId: String(talker), sessionType: Number(session.session_type ?? session.sessionType ?? 1), unreadCount: Number(session.unread_count ?? session.unreadCount ?? 0), lastMessage: normalizeMessageContent(rawContent), updatedAt: toIsoTimestamp(session.session_ts ?? session.update_time ?? session.updated_at ?? session.updatedAt ?? last.timestamp) }
}

function normalizePrivateMessage(message = {}) {
  return { msgKey: String(message.msg_key ?? message.msgKey ?? message.msg_seqno ?? ''), seqno: String(message.msg_seqno ?? message.seqno ?? ''), senderUid: String(message.sender_uid ?? message.senderUid ?? ''), receiverId: String(message.receiver_id ?? message.receiverId ?? ''), receiverType: Number(message.receiver_type ?? message.receiverType ?? 1), msgType: Number(message.msg_type ?? message.msgType ?? 1), content: normalizeMessageContent(message.content ?? message.msg_content ?? ''), timestamp: toIsoTimestamp(message.timestamp ?? message.time), status: Number(message.msg_status ?? message.status ?? 0) }
}

function normalizeMessageContent(value) {
  if (value && typeof value === 'object') { if (typeof value.content === 'string') return value.content; if (typeof value.text === 'string') return value.text }
  if (typeof value !== 'string') return value == null ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value))
  try { const parsed = JSON.parse(value); if (parsed && typeof parsed.content === 'string') return parsed.content; return parsed } catch { return value }
}

function toIsoTimestamp(value) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  const date = Number.isFinite(number) ? new Date(number >= 10000000000000 ? number / 1000 : (number < 10000000000 ? number * 1000 : number)) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const WBI_MIXIN_TABLE = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52]

function mixinWbiKey(origin) {
  return WBI_MIXIN_TABLE.map((index) => origin[index] ?? '').join('').slice(0, 32)
}

function signWbi(params, mixinKey) {
  const normalized = Object.entries(params).filter(([, value]) => value !== undefined && value !== null).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value).replace(/[!'()*]/g, ''))}`).join('&')
  return { ...params, w_rid: createHash('md5').update(normalized + mixinKey).digest('hex') }
}
