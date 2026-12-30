import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

/**
 * Run the user's locally authenticated Codex CLI.
 *
 * This intentionally does not accept an API key. `codex exec` resolves auth
 * from the local Codex installation and therefore uses the local account's
 * quota. The child process is read-only and has no subagents by default.
 */
export async function runCodex(prompt, options = {}) {
  if (typeof prompt !== 'string' || prompt.trim() === '') {
    throw new TypeError('prompt must be a non-empty string')
  }

  const bin = options.bin ?? process.env.CODEX_BIN ?? 'codex'
  const cwd = options.cwd ?? process.env.CODEX_CWD ?? process.cwd()
  const timeoutMs = Number(options.timeoutMs ?? process.env.CODEX_TIMEOUT_MS ?? 120_000)
  const model = options.model ?? process.env.CODEX_MODEL
  const tempRoot = await mkdtemp(join(tmpdir(), 'codex-bilibili-int-'))
  const outputFile = join(tempRoot, 'last-message.txt')
  const childEnv = { ...process.env }
  // Keep this integration on the local Codex login and quota path. A caller
  // may have unrelated provider keys in its shell, so do not pass common API
  // credentials or base URLs into the Codex child process.
  for (const key of [
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'DEEPSEEK_API_KEY',
    'DEEPSEEK_BASE_URL',
    'ANTHROPIC_API_KEY',
    'CODEX_API_KEY',
  ]) delete childEnv[key]
  const args = [
    'exec',
    '--ephemeral',
    '--no-subagents',
    '--sandbox', 'read-only',
    '--skip-git-repo-check',
    '--output-last-message', outputFile,
    '-C', cwd,
  ]
  if (model) args.push('--model', model)
  args.push('-')

  let stdout = ''
  let stderr = ''
  let timedOut = false

  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
        setTimeout(() => child.kill('SIGKILL'), 2_000).unref()
      }, timeoutMs)
      child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
      child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
      child.once('error', reject)
      child.once('close', (code, signal) => {
        clearTimeout(timer)
        resolve({ code, signal })
      })
      child.stdin.end(prompt)
    })

    let text = ''
    try {
      text = await readFile(outputFile, 'utf8')
    } catch {
      text = stdout.trim()
    }

    if (timedOut) {
      throw new Error(`Codex CLI timed out after ${timeoutMs} ms`)
    }
    if (result.code !== 0) {
      const detail = stderr.trim() || stdout.trim() || `signal ${result.signal ?? 'unknown'}`
      throw new Error(`Codex CLI exited with code ${result.code}: ${detail}`)
    }
    return { text: text.trim(), stdout, stderr }
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
}

export function extractJson(text) {
  const trimmed = String(text ?? '').trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
    if (fenced) return JSON.parse(fenced[1])
    const first = trimmed.indexOf('{')
    const last = trimmed.lastIndexOf('}')
    if (first >= 0 && last > first) return JSON.parse(trimmed.slice(first, last + 1))
    throw new Error('Codex response did not contain valid JSON')
  }
}
