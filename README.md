# codex-bilibili-int

Local-first Bilibili account workbench powered by the user's local Codex CLI quota.

The project is inspired by community Bilibili workbenches that combine account tools, persona prompts, memory, scheduled tasks, and controlled public interactions. This repository starts with a safer account-workbench core and keeps public writes disabled by default.

## What is different about the model layer

The project invokes the installed `codex` executable with `codex exec`. It inherits the local Codex login and quota. It does not call the OpenAI API, the DeepSeek API, or any OpenAI-compatible endpoint, and it does not require a model API key.

## Current status

M0 through M3 are implemented. The repository includes a local read-only web workbench, a Bilibili HTTP adapter, QR-login boundary, append-only memory and action journal, draft management, and controlled comment, private-message, and danmaku actions. Live streaming and autonomous scheduling remain future work.

## Quick start

Requirements are Node.js 22 or newer and a working local Codex CLI login.

```bash
npm test
npm run doctor
npm run workbench
npm run ask -- "整理这条视频的评论，给出回复草稿"
```

`npm run workbench` starts a mock-backed UI at `http://127.0.0.1:3088`. `npm run ask` sends a read-only task to the local Codex CLI and prints its final response. It does not send anything to Bilibili.

For a real read-only account, put a credential file outside the repository and run:

```bash
BILIBILI_MODE=http BILIBILI_CREDENTIAL_FILE="$HOME/.codex-bilibili-int/bilibili-credentials.json" npm run workbench
```

M3 writes stay disabled unless `BILIBILI_WRITE_SCOPES` and a narrow JSON `BILIBILI_TARGET_ALLOWLIST` are configured. `BILIBILI_WRITE_DRY_RUN=true` is the default.

## Safety defaults

- Read scopes only by default
- Public comments, private messages, and danmaku use preview, confirmation, and receipt verification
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
