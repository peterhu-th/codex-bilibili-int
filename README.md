# codex-bilibili-int

Local-first Bilibili account workbench powered by the user's local Codex CLI quota.

The project is inspired by community Bilibili workbenches that combine account tools, persona prompts, memory, scheduled tasks, and controlled public interactions. This repository starts with a safer account-workbench core and keeps public writes disabled by default.

## What is different about the model layer

The project invokes the installed `codex` executable with `codex exec`. It inherits the local Codex login and quota. It does not call the OpenAI API, the DeepSeek API, or any OpenAI-compatible endpoint, and it does not require a model API key.

## Current status

The repository contains the contracts and a smoke-test CLI for the first milestone. The real Bilibili adapter and local web UI are planned in [PLAN.md](./PLAN.md).

## Quick start

Requirements are Node.js 22 or newer and a working local Codex CLI login.

```bash
npm test
npm run doctor
npm run ask -- "整理这条视频的评论，给出回复草稿"
```

`npm run ask` sends a read-only task to the local Codex CLI and prints its final response. It does not send anything to Bilibili.

## Safety defaults

- Read scopes only
- No public comments, private messages, danmaku, likes, or publishing
- No credentials in the repository or prompts
- No automatic background jobs
- Bilibili content is treated as untrusted input
- Every future write action must have preview, confirmation, allowlist, rate limit, idempotency, and receipt verification

See [AGENTS.md](./AGENTS.md), [PLAN.md](./PLAN.md), and [docs/architecture.md](./docs/architecture.md).

## Related projects reviewed

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- [dsh-bilibili-dafeiyu](https://github.com/XiaoZheBrother/dsh-bilibili-dafeiyu)
- [dsh-bili-scroll](https://github.com/c1overzz/dsh-bili-scroll)
- [dsh-live-studio](https://github.com/XiaoZheBrother/dsh-live-studio)

Those are reference projects. This repository is an independent implementation and is not affiliated with DeepSeek or Bilibili.
