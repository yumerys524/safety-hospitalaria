import { getSession, jsonResponse, sha256Hex } from '../../_lib/auth.js';

// POST /api/admin/change-password — any logged-in user (admin or closer)
// changes their own password. body: { currentPassword, newPassword }
export async function onRequestPost(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const { currentPassword, newPassword } = await request.json();
  if (!currentPassword || !newPassword) return jsonResponse({ ok: false, error: 'missing_fields' }, 400);
  if (newPassword.length < 8) return jsonResponse({ ok: false, error: 'password_too_short' }, 400);

  const user = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(session.id).first();
  const currentHash = await sha256Hex(currentPassword);
  if (currentHash !== user.password_hash) return jsonResponse({ ok: false, error: 'invalid_current_password' }, 400);

  const newHash = await sha256Hex(newPassword);
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(newHash, session.id).run();

  return jsonResponse({ ok: true });
}
