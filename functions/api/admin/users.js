import { getSession, requireAdmin, jsonResponse, registerUser } from '../../_lib/auth.js';

// GET /api/admin/users — list team members (admin only).
export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  const denied = requireAdmin(session);
  if (denied) return denied;

  const { results } = await env.DB.prepare(
    'SELECT id, email, role, active, created_at, last_login_at FROM users ORDER BY created_at ASC'
  ).all();

  return jsonResponse({ ok: true, users: results });
}

// POST /api/admin/users — invite a new user directly (admin only; separate
// from the self-serve invite-code registration flow at /api/admin/register,
// which stays as-is for people joining on their own).
export async function onRequestPost(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  const denied = requireAdmin(session);
  if (denied) return denied;

  const { email, password, role } = await request.json();
  if (!email || !password || !role) return jsonResponse({ ok: false, error: 'missing_fields' }, 400);
  if (!['admin', 'closer'].includes(role)) return jsonResponse({ ok: false, error: 'invalid_role' }, 400);
  if (password.length < 8) return jsonResponse({ ok: false, error: 'password_too_short' }, 400);

  const inviteCode = role === 'admin' ? env.ADMIN_INVITE_CODE : env.CLOSER_INVITE_CODE;
  const result = await registerUser(email, password, inviteCode, env);
  if (result.error) return jsonResponse({ ok: false, error: result.error }, 400);

  return jsonResponse({ ok: true, email: result.email, role: result.role });
}

// PATCH /api/admin/users — change role, activate/deactivate, or reassign
// a deactivated (or any) user's leads+tasks to someone else.
// body: { id, role? , active?, reassignTo? }
export async function onRequestPatch(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  const denied = requireAdmin(session);
  if (denied) return denied;

  const body = await request.json();
  const { id } = body;
  if (!id) return jsonResponse({ ok: false, error: 'missing_id' }, 400);

  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
  if (!target) return jsonResponse({ ok: false, error: 'not_found' }, 404);

  if (body.role !== undefined) {
    if (!['admin', 'closer'].includes(body.role)) return jsonResponse({ ok: false, error: 'invalid_role' }, 400);
    await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id).run();
  }

  if (body.active !== undefined) {
    // Deactivating never deletes the row: history keeps pointing at this
    // user's id/email as author, it just can't log in anymore (checked in
    // getSession/verifyLogin).
    await env.DB.prepare('UPDATE users SET active = ? WHERE id = ?').bind(body.active ? 1 : 0, id).run();
  }

  if (body.reassignTo !== undefined) {
    const newOwner = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(body.reassignTo).first();
    if (!newOwner) return jsonResponse({ ok: false, error: 'reassign_target_not_found' }, 400);

    await env.DB.prepare('UPDATE leads SET owner_user_id = ? WHERE owner_user_id = ?')
      .bind(body.reassignTo, id).run();
    await env.DB.prepare("UPDATE tasks SET user_id = ? WHERE user_id = ? AND status = 'pendiente'")
      .bind(body.reassignTo, id).run();
  }

  return jsonResponse({ ok: true });
}
