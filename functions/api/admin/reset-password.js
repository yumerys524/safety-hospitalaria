import { sha256Hex, jsonResponse } from '../../_lib/auth.js';

// POST /api/admin/reset-password — body: { token, password }. Validates the
// token is real, unused, and not expired, then sets the new password and
// burns the token (and any other outstanding ones for that user, so an old
// leaked link can't be reused after a successful reset).
export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const { token, password } = body;
  if (!token || !password) return jsonResponse({ ok: false, error: 'missing_fields' }, 400);
  if (password.length < 8) return jsonResponse({ ok: false, error: 'password_too_short' }, 400);

  const record = await env.DB.prepare(
    `SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token = ?`
  ).bind(token).first();

  if (!record) return jsonResponse({ ok: false, error: 'invalid_token' }, 400);
  if (record.used_at) return jsonResponse({ ok: false, error: 'token_already_used' }, 400);
  if (new Date(record.expires_at) < new Date()) return jsonResponse({ ok: false, error: 'token_expired' }, 400);

  const passwordHash = await sha256Hex(password);

  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .bind(passwordHash, record.user_id).run();

  await env.DB.prepare(`UPDATE password_reset_tokens SET used_at = datetime('now') WHERE user_id = ?`)
    .bind(record.user_id).run();

  return jsonResponse({ ok: true });
}
