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
  async replyComment() { throw new Error('replyComment is not implemented') }
  async sendPrivateMessage() { throw new Error('sendPrivateMessage is not implemented') }
  async sendDanmaku() { throw new Error('sendDanmaku is not implemented') }
}

export class MockBilibiliAdapter extends BilibiliAdapter {
  constructor(fixtures = {}) {
    super()
    this.fixtures = fixtures
  }

  async searchVideos(query) {
    return this.fixtures.search?.[query] ?? []
  }

  async getVideo(bvid) {
    return this.fixtures.videos?.[bvid] ?? null
  }

  async getSubtitle(bvid) {
    return this.fixtures.subtitles?.[bvid] ?? ''
  }

  async getComments(bvid) {
    return this.fixtures.comments?.[bvid] ?? []
  }
}
