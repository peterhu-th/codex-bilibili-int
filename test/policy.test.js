import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateAction } from '../src/core/policy.js'

test('read scopes are allowed', () => {
  assert.deepEqual(evaluateAction({ scope: 'video.search' }), {
    allowed: true,
    reason: 'read_scope',
  })
})

test('write scopes stay blocked in dry-run mode', () => {
  assert.deepEqual(evaluateAction({ scope: 'comments.reply' }), {
    allowed: false,
    reason: 'dry_run',
  })
})

test('writes require confirmation and an allowlist', () => {
  assert.equal(evaluateAction({
    scope: 'comments.reply',
    dryRun: false,
    confirmed: true,
    allowlist: ['comments.reply'],
  }).allowed, true)
  assert.equal(evaluateAction({
    scope: 'comments.reply',
    dryRun: false,
    confirmed: true,
    allowlist: ['dm.send'],
  }).reason, 'scope_not_allowlisted')
})
