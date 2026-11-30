import { getSession, jsonResponse } from '../../_lib/auth.js';

// GET /api/admin/lead-detail?id=123 — one lead, its activity history, and
// its open/past tasks. Closers can only fetch leads they own.
export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  if (!id) return jsonResponse({ ok: false, error: 'missing_id' }, 400);

  const lead = await env.DB.prepare(
    `SELECT leads.*, owner.email AS owner_email
     FROM leads LEFT JOIN users owner ON owner.id = leads.owner_user_id
     WHERE leads.id = ?`
  ).bind(id).first();

  if (!lead) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  if (session.role !== 'admin' && lead.owner_user_id !== session.id) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403);
  }

  const { results: activities } = await env.DB.prepare(
    `SELECT activities.*, users.email AS user_email
     FROM activities LEFT JOIN users ON users.id = activities.user_id
     WHERE lead_id = ? ORDER BY created_at DESC`
  ).bind(id).all();

  const { results: tasks } = await env.DB.prepare(
    `SELECT tasks.*, users.email AS user_email
     FROM tasks LEFT JOIN users ON users.id = tasks.user_id
     WHERE lead_id = ? ORDER BY due_at DESC`
  ).bind(id).all();

  return jsonResponse({ ok: true, lead, activities, tasks });
}
