const READ_SCOPES = new Set([
  'video.search',
  'video.detail',
  'video.subtitle',
  'video.comments.read',
  'account.profile.read',
  'interaction.history.read',
])

const WRITE_SCOPES = new Set([
  'comments.reply',
  'dm.send',
  'danmaku.send',
  'video.like',
  'video.favorite',
  'video.publish',
])

export function evaluateAction({ scope, dryRun = true, confirmed = false, allowlist = [] } = {}) {
  if (!scope || (!READ_SCOPES.has(scope) && !WRITE_SCOPES.has(scope))) {
    return { allowed: false, reason: 'unknown_scope' }
  }
  if (READ_SCOPES.has(scope)) return { allowed: true, reason: 'read_scope' }
  if (dryRun) return { allowed: false, reason: 'dry_run' }
  if (!confirmed) return { allowed: false, reason: 'human_confirmation_required' }
  if (allowlist.length > 0 && !allowlist.includes(scope)) {
    return { allowed: false, reason: 'scope_not_allowlisted' }
  }
  return { allowed: true, reason: 'confirmed_write_scope' }
}

export { READ_SCOPES, WRITE_SCOPES }
