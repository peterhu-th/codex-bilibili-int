#!/usr/bin/env node
import { runCodex } from './ai/codex-cli.js'
import { buildWorkbenchPrompt } from './core/prompt.js'

const [command, ...args] = process.argv.slice(2)

if (command === 'doctor') {
  console.log(JSON.stringify({
    codexBin: process.env.CODEX_BIN ?? 'codex',
    model: process.env.CODEX_MODEL || '(Codex CLI default)',
    apiKeyRequired: false,
    writeScopesDefault: 'disabled',
  }, null, 2))
  process.exit(0)
}

if (command === 'ask') {
  const task = args.join(' ').trim()
  if (!task) {
    console.error('Usage: npm run ask -- "整理这条视频的评论，给出回复草稿"')
    process.exit(2)
  }
  const prompt = buildWorkbenchPrompt({
    task,
    context: { source: 'local-cli-demo' },
    scopes: ['video.search', 'video.detail', 'video.subtitle', 'video.comments.read'],
  })
  const result = await runCodex(prompt)
  console.log(result.text)
  process.exit(0)
}

console.log('codex-bilibili-int')
console.log('  npm run doctor')
console.log('  npm run ask -- "你的工作台任务"')
