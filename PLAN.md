# codex-bilibili-int implementation plan

## Scope

Build a local-first Bilibili account workbench inspired by community DSH projects. The model layer uses the installed Codex CLI and the user's existing Codex quota. The project does not call a model API and does not require an API key.

The first release focuses on account-workbench features. Live streaming, autonomous browsing, and automatic public interaction remain later milestones.

## Milestones

### M0 — Repository and contracts

- [x] Create repository documentation and safety rules.
- [x] Add local Codex CLI adapter with timeout, read-only sandbox, and no subagents.
- [x] Add prompt contract with explicit untrusted-content handling.
- [x] Add read/write scope policy with dry-run defaults.
- [x] Add mock Bilibili adapter and unit tests.

### M1 — Read-only account workbench

- [ ] Add a local web UI with five areas: account, creation drafts, memory, diagnostics, and settings.
- [ ] Implement Bilibili QR login through a separate credential store.
- [ ] Implement video search, video detail, subtitles, comments, and interaction history.
- [ ] Add response normalization and redacted diagnostics.
- [ ] Add fixtures and a fake Bilibili server for CI.

Acceptance criteria

- A user can search and inspect a video without a model API key.
- A Codex task receives only the selected content and non-sensitive account context.
- No public action is possible from a read-only session.

### M2 — Drafts, memory, and audit

- [ ] Add SQLite or a small append-only local store for memories and action ledger.
- [ ] Save every draft with source IDs, prompt version, model session ID, and timestamps.
- [ ] Add explicit memory approval and deletion.
- [ ] Add duplicate detection by BVID, comment ID, and idempotency key.

Acceptance criteria

- Every displayed recommendation links back to a source item.
- A user can delete an individual memory and its derived recommendation.
- The audit view distinguishes proposed, confirmed, sent, and verified states.

### M3 — Human-approved write actions

- [ ] Implement comment reply and private-message drafts.
- [ ] Add confirmation token, target allowlist, per-action quota, cooldown, and receipt verification.
- [ ] Add sensitive-content and prompt-injection checks before a preview is shown.
- [ ] Use a dedicated test account for real read/write acceptance testing.

Acceptance criteria

- The default remains dry-run.
- A public action cannot execute without a visible preview and confirmation.
- A failed or ambiguous receipt is never reported as sent.

### M4 — Creation and scheduling

- [ ] Add drafts, scheduled release candidates, and post-publish inspection.
- [ ] Keep schedulers disabled until a user explicitly enables each job.
- [ ] Add retry and circuit-breaker behavior.

### M5 — Optional live extension

- [ ] Add a separate live adapter for danmaku and gift events.
- [ ] Add event queueing, viewer deduplication, TTS, Live2D/browser source, and OBS integration.
- [ ] Keep live streaming in a separate process and permission profile.

## Proposed repository layout

```text
src/
  ai/codex-cli.js       local Codex subprocess adapter
  core/prompt.js        prompt contract and context boundaries
  core/policy.js        scopes and write-action gate
  bilibili/adapter.js   Bilibili client boundary and mock
  storage/              local memory and action ledger
  index.js              smoke-test CLI
ui/                     future local web workbench
test/                   unit and integration tests
docs/                   architecture and operational notes
```

## Decisions

- Use the local Codex CLI rather than an API client. This follows the requirement to use the machine's Codex quota.
- Start with read-only Bilibili capabilities. Public writes are materially riskier and need account-level testing.
- Keep the first repository framework-agnostic. The Bilibili adapter can later use a maintained Python client or MCP sidecar without changing the policy and agent contracts.
- Keep live streaming out of the account-workbench MVP. It introduces a different event loop, TTS, media, and streaming failure modes.
