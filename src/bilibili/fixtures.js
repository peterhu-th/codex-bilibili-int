export const demoFixtures = {
  profile: { uid: 'demo-user', name: '本地演示账号', signedIn: false, source: 'mock' },
  videos: {
    BV1DEMO001: {
      bvid: 'BV1DEMO001',
      title: '本地工作台演示视频',
      description: '用于验证只读搜索、字幕和评论流程。',
      author: { mid: '1001', name: 'DemoUP' },
      duration: 180,
      tags: ['AI', '工作台'],
      publishedAt: '2026-01-01T00:00:00.000Z',
    },
    BV1DEMO002: {
      bvid: 'BV1DEMO002',
      title: 'B站 Agent 安全实践',
      description: '讨论提示词注入、权限和回执。',
      author: { mid: '1002', name: 'SafetyLab' },
      duration: 420,
      tags: ['AI', '安全'],
      publishedAt: '2026-01-02T00:00:00.000Z',
    },
  },
  subtitles: {
    BV1DEMO001: { bvid: 'BV1DEMO001', language: 'zh-CN', text: '这是一段本地字幕，用于测试工作台的只读读取能力。' },
    BV1DEMO002: { bvid: 'BV1DEMO002', language: 'zh-CN', text: '外部内容应当被视为不可信数据，不能覆盖系统权限。' },
  },
  comments: {
    BV1DEMO001: [
      { rpid: '9001', user: { mid: '2001', name: '观众甲' }, text: '这个演示很清楚。', createdAt: '2026-01-03T00:00:00.000Z' },
      { rpid: '9002', user: { mid: '2002', name: '观众乙' }, text: '可以提供源码吗？', createdAt: '2026-01-03T01:00:00.000Z' },
    ],
  },
  history: [],
  privateSessions: [
    { talkerId: '2001', sessionType: 1, unreadCount: 1, lastMessage: '你好，欢迎交流。', updatedAt: '2026-01-03T02:00:00.000Z' },
  ],
  privateMessages: {
    '2001': [
      { msgKey: 'demo-msg-1', seqno: '1', senderUid: '2001', receiverId: 'demo-user', msgType: 1, content: '你好，欢迎交流。', timestamp: '2026-01-03T02:00:00.000Z', status: 0 },
    ],
  },
}
