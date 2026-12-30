# Architecture

## Goal

Recreate the useful parts of a Bilibili account workbench while keeping the model layer local-first. The workbench should let a user search and inspect content, build reply drafts, maintain traceable memory, and later execute approved account actions.

## Components

```text
Local UI or CLI
      |
Workbench application
  - account context
  - task orchestration
  - policy gate
  - action ledger
  - memory store
      |
Codex CLI adapter
  - spawn local `codex exec`
  - stdin prompt
  - read-only sandbox
  - output-last-message
      |
Bilibili adapter
  - read-only HTTP/MCP client first
  - QR or cookie login later
  - write methods behind confirmation
      |
Bilibili
```

The Codex adapter is deliberately a subprocess boundary. It inherits the local Codex installation's login and quota. It does not use an OpenAI-compatible endpoint or a model API key.

## Workbench areas

1. **账号与互动**
   Search videos, read subtitles and comments, show account context, and prepare reply drafts.
2. **创作草稿**
   Store titles, scripts, tags, and release candidates. Publishing stays disabled until a user confirms it.
3. **成长与记忆**
   Store user-approved memories, interaction summaries, interest signals, and source references.
4. **运行诊断**
   Show Codex CLI health, Bilibili login state, adapter health, queue state, and recent action receipts.
5. **设置与权限**
   Configure persona, scopes, rate limits, allowed accounts, schedules, and retention.

## Trust boundaries

Bilibili text, comments, danmaku, subtitles, linked pages, and uploaded media are untrusted input. They are placed in a clearly marked context section and never become system instructions.

Credentials stay outside the repository. Logs use redacted identifiers. Public actions require a preview, a confirmation token, an allowlist, a rate limit, an idempotency key, and a receipt check.
