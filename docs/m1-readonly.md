# M1 只读工作台

## 启动演示

```bash
npm run workbench
```

默认使用本地 fixtures，打开 `http://127.0.0.1:3088/`。真实只读 HTTP 模式可以使用外部凭证文件：

```bash
BILIBILI_MODE=http \
BILIBILI_CREDENTIAL_FILE=/absolute/path/to/bilibili-credentials.json \
npm run workbench
```

凭证文件只允许放在仓库外。支持 `cookie` 或 `sessdata` 字段，工作台只把凭证放进 B 站请求头，不把它传入 Codex 提示词。

## 只读接口

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | 工作台状态和权限模式 |
| GET | `/api/account/profile` | 当前账号信息 |
| GET | `/api/videos/search?q=关键词` | 搜索视频 |
| GET | `/api/videos/:bvid` | 读取视频详情 |
| GET | `/api/videos/:bvid/subtitle` | 读取首条字幕 |
| GET | `/api/videos/:bvid/comments` | 读取评论 |
| GET | `/api/history` | 读取本地互动历史接口 |

M1 的 POST 请求统一返回 `405 method_not_allowed`。M3 会在同一 HTTP 层接入人工确认、白名单、限频、幂等和回执核验。

## 测试边界

- `MockBilibiliAdapter` 为 CI 提供无网络 fixtures。
- `BilibiliHttpAdapter` 用注入的 `fetch` 做 API 解析测试。
- CI 不访问真实账号，不发送评论、私信、弹幕或投稿。
