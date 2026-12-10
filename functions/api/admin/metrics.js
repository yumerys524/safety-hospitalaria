import { getSession, jsonResponse } from '../../_lib/auth.js';

// GET /api/admin/metrics?days=30 — counts for the "Mi jornada" summary:
// new leads with no contact yet, proposals sent, and deals won, within the
// requested period. Scoped the same way leads.js is (admin = everyone,
// closer = only their own).
export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const days = parseInt(url.searchParams.get('days') || '30', 10) || 30;
  const since = `-${days} days`;

  const scopeSql = session.role === 'admin' ? '' : 'AND owner_user_id = ?';
  const scopeParams = session.role === 'admin' ? [] : [session.id];

  const newUncontacted = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM leads
     WHERE deleted_at IS NULL AND status = 'nuevo' AND created_at >= datetime('now', ?) ${scopeSql}`
  ).bind(since, ...scopeParams).first();

  const proposalsSent = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM leads
     WHERE deleted_at IS NULL AND status = 'propuesta enviada' AND updated_at >= datetime('now', ?) ${scopeSql}`
  ).bind(since, ...scopeParams).first();

  const won = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM leads
     WHERE deleted_at IS NULL AND status = 'ganado' AND updated_at >= datetime('now', ?) ${scopeSql}`
  ).bind(since, ...scopeParams).first();

  return jsonResponse({
    ok: true,
    days,
    newUncontacted: newUncontacted.n,
    proposalsSent: proposalsSent.n,
    won: won.n,
  });
}
