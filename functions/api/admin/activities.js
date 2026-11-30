import { getSession, jsonResponse } from '../../_lib/auth.js';

// POST /api/admin/activities — log one activity (call, message, meeting,
// proposal, note, no-show) on a lead, and optionally schedule the next
// follow-up task in the same request. Keeps leads.next_follow_up_at in
// sync so list/board views don't need a join to show it.
export async function onRequestPost(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const body = await request.json();
  const { leadId, type, content, nextActionType, nextDueAt } = body;

  if (!leadId || !type) return jsonResponse({ ok: false, error: 'missing_fields' }, 400);

  const lead = await env.DB.prepare('SELECT id, owner_user_id FROM leads WHERE id = ?').bind(leadId).first();
  if (!lead) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  if (session.role !== 'admin' && lead.owner_user_id !== session.id) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403);
  }

  await env.DB.prepare(
    `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, ?, ?)`
  ).bind(leadId, session.id, type, content || '').run();

  let taskId = null;
  if (nextActionType && nextDueAt) {
    const result = await env.DB.prepare(
      `INSERT INTO tasks (lead_id, user_id, action_type, due_at) VALUES (?, ?, ?, ?)`
    ).bind(leadId, lead.owner_user_id || session.id, nextActionType, nextDueAt).run();
    taskId = result.meta.last_row_id;

    await env.DB.prepare(
      `UPDATE leads SET next_follow_up_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(nextDueAt, leadId).run();
  }

  return jsonResponse({ ok: true, taskId });
}
