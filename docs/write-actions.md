# 受控写操作

M3 把评论回复、私信和弹幕统一为受控写边界。默认实例处于 `dryRun`，不会调用任何 B 站写接口。`BilibiliHttpAdapter` 只在 gate 通过后调用对应的 B 站表单接口，并要求 Cookie 中存在 `bili_jct`。

## 执行顺序

```text
启用 scope
  → target 通过白名单
  → 生成精确 payload 的预览和摘要
  → 返回一次性 confirmation token
  → 人工查看并确认
  → 检查 token、过期时间、幂等键和限频
  → 调用 B 站适配器
  → 校验规范化回执
```

## 默认拒绝项

- 未启用的 scope
- 未在目标白名单中的账号、评论或直播间
- 没有确认令牌或令牌过期
- 预览状态不是 `proposed` 或 `confirmed`
- 超过 scope 和 target 的限频
- 适配器没有返回 `ok`、匹配的 `action`、匹配的 `target` 和非空 `receiptId`

## 适配器回执契约

写适配器需要返回如下结构。真实 B 站客户端的原始响应应先在适配器内部转换成这个结构。

```json
{
  "ok": true,
  "action": "comments.reply",
  "target": "BV1:test:42",
  "receiptId": "bilibili-response-id"
}
```

调用成功但回执缺失或目标不匹配时，工作台标记为 `ambiguous`，不会展示为已发送。

## 安全边界

B 站评论、弹幕、字幕和外链都属于不可信输入。模型可以提出草稿，不能自行绕过确认流程。确认令牌只在创建预览的响应中返回，内存中只保存令牌哈希。凭证、Cookie 和原始授权响应不得写入仓库或普通日志。
