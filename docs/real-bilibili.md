# Real Bilibili integration

This document describes how to verify the real-account path without putting a
Bilibili credential in the repository or in Codex prompts.

## Credential lifecycle

1. Start the workbench on loopback with the default mock mode.
2. Open the account tab and start QR login.
3. Complete the login in the Bilibili client.
4. Let the workbench save the credential file outside the repository.
5. Stop the mock workbench and restart it in `BILIBILI_MODE=http` with that
   credential file.

The QR endpoint returns only the QR URL, status, and a boolean `saved` flag. It
does not return `SESSDATA`, `bili_jct`, `DedeUserID`, or a raw Cookie header.
The adapter keeps the credential in memory for requests and the file is written
with owner-only permissions where the platform supports them.

Example startup

```bash
export BILIBILI_CREDENTIAL_FILE="$HOME/.codex-bilibili-int/bilibili-credentials.json"
BILIBILI_MODE=http \
  BILIBILI_CREDENTIAL_FILE="$BILIBILI_CREDENTIAL_FILE" \
  WORKBENCH_HOST=127.0.0.1 \
  npm run workbench
```

Keep the service on `127.0.0.1`. Do not expose this HTTP server to a LAN or the
public internet without adding authentication and TLS.

## Read-only smoke test

Use a video BVID that is visible to the logged-in account. These calls do not
write to Bilibili.

```bash
curl -sS http://127.0.0.1:3088/api/health
curl -sS http://127.0.0.1:3088/api/account/profile
curl -G -sS http://127.0.0.1:3088/api/videos/search \
  --data-urlencode 'q=人工智能'
curl -sS http://127.0.0.1:3088/api/videos/BVxxxxxxxxxxx
curl -sS http://127.0.0.1:3088/api/videos/BVxxxxxxxxxxx/comments
curl -sS http://127.0.0.1:3088/api/videos/BVxxxxxxxxxxx/subtitle
```

A successful profile response should contain an account UID and `signedIn: true`.
A successful comment response should contain normalized `rpid`, user, text, and
created-time fields. A subtitle response can be empty when the video has no
available subtitle track.

## Private messages

Private-message reads should be treated as account data. Keep them behind an
explicit read scope and expose only the normalized fields needed by the UI.
Do not put full message bodies into Codex prompts by default. Prefer a selected
conversation, a bounded page size, and a redacted sender profile.

The local workbench keeps private-message reads disabled by default. Enable the
explicit read flag only for a bounded smoke test, and turn it off again after the
check.

```bash
BILIBILI_PRIVATE_READ_ENABLED=true \
BILIBILI_MODE=http \
BILIBILI_CREDENTIAL_FILE="$HOME/.codex-bilibili-int/bilibili-credentials.json" \
npm run workbench
```

The local workbench exposes bounded read routes when the HTTP adapter provides
the private-message methods. Use a direct-user session explicitly during a smoke
test.

```bash
curl -G -sS http://127.0.0.1:3088/api/messages/sessions \
  --data-urlencode 'sessionType=1' --data-urlencode 'size=20'
curl -G -sS http://127.0.0.1:3088/api/messages/123456 \
  --data-urlencode 'sessionType=1' --data-urlencode 'size=20'
```

The adapter maps the second call to Bilibili's session-message read API with
`talker_id=123456`, `session_type=1`, and a bounded `size`. A session-list
response can be used to choose a `talker_id`; it must not be copied into a
write target automatically.

Before enabling this capability, verify all of the following.

- The endpoint uses the logged-in account Cookie and does not accept a Cookie
  supplied by the browser request.
- Pagination and message limits are enforced server-side.
- The response never contains Cookie headers, QR payloads, or raw platform
  response objects.
- If read auditing is enabled, the local journal records that a message was read
  without storing the credential. The smoke routes do not call Bilibili's
  `update_ack` endpoint or mark the conversation as read.

## Comment and reply writes

Every public write must use the three-step API.

```text
POST /api/actions/preview
POST /api/actions/:id/confirm
POST /api/actions/:id/execute
```

The preview payload should include a stable target, the exact text, and the
video or comment identifiers required by the Bilibili adapter. For a top-level
comment, the adapter needs the video `aid` or `oid`. For a reply, it also needs
the root and parent comment IDs. The server must reject a target that is not in
the configured allowlist.

Start with dry-run mode.

```bash
BILIBILI_WRITE_SCOPES=comments.reply \
BILIBILI_TARGET_ALLOWLIST='{"comments.reply":["rpid:123"]}' \
BILIBILI_WRITE_DRY_RUN=true \
BILIBILI_MODE=http \
BILIBILI_CREDENTIAL_FILE="$HOME/.codex-bilibili-int/bilibili-credentials.json" \
npm run workbench
```

Confirm the UI preview and inspect the stored action receipt. Only after the
payload, target, account, and rate limit are verified should an operator set
`BILIBILI_WRITE_DRY_RUN=false`. The credential must contain `bili_jct` as well
as a valid session Cookie for a write request.

A successful write is not inferred from HTTP 200 alone. The adapter must return
an action name, the exact target, and a non-empty platform receipt ID. A missing
or mismatched receipt is recorded as `ambiguous` and must not be reported as
sent.

## Operator checklist

- Use a separate test account.
- Keep the service bound to loopback.
- Back up the credential file securely and never commit it.
- Test profile, video, comments, and private-message reads before writes.
- Keep the target allowlist narrow and temporary.
- Start with one comment or reply and inspect the platform result manually.
- Stop the workbench after validation.
- Rotate or revoke the Bilibili session if the credential file was exposed.

The automated test suite uses fake HTTP responses and Mock adapters. It does
not send comments, replies, or private messages to a real account.
