import { getSession, jsonResponse } from '../../_lib/auth.js';

// GET /api/admin/tasks — pending tasks for "Mi jornada", grouped by the
// caller client-side into vencidas/hoy/próximas (we just return everything
// pending, ordered by due date, with lead info joined in). Admins can pass
// ?user=<id> to look at someone else's day; closers always get their own.
export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const userParam = url.searchParams.get('user');
  const targetUserId = session.role === 'admin' && userParam ? userParam : session.id;

  const { results } = await env.DB.prepare(
    `SELECT tasks.*, leads.name AS lead_name, leads.organization AS lead_organization,
            leads.phone AS lead_phone, leads.email AS lead_email
     FROM tasks
     JOIN leads ON leads.id = tasks.lead_id
     WHERE tasks.user_id = ? AND tasks.status = 'pendiente' AND leads.deleted_at IS NULL
     ORDER BY tasks.due_at ASC`
  ).bind(targetUserId).all();

  return jsonResponse({ ok: true, tasks: results });
}

// PATCH /api/admin/tasks — complete or reschedule a task.
// body: { id, action: 'complete' } or { id, action: 'reschedule', newDueAt, noShow? }
export async function onRequestPatch(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const body = await request.json();
  const { id, action } = body;
  if (!id || !action) return jsonResponse({ ok: false, error: 'missing_fields' }, 400);

  const task = await env.DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(id).first();
  if (!task) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  if (session.role !== 'admin' && task.user_id !== session.id) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403);
  }

  if (action === 'complete') {
    await env.DB.prepare(
      `UPDATE tasks SET status = 'completada', completed_at = datetime('now') WHERE id = ?`
    ).bind(id).run();

    // Clear the lead's next_follow_up_at cache if this was its current pending task.
    await env.DB.prepare(
      `UPDATE leads SET next_follow_up_at = NULL, updated_at = datetime('now')
       WHERE id = ? AND next_follow_up_at = ?`
    ).bind(task.lead_id, task.due_at).run();

    return jsonResponse({ ok: true });
  }

  if (action === 'reschedule') {
    const { newDueAt, noShow } = body;
    if (!newDueAt) return jsonResponse({ ok: false, error: 'missing_new_due_at' }, 400);

    // Keep the original task row intact (it's the record of the missed/moved
    // appointment) and mark it reprogramada, then create a new pending task
    // that points back at it — this is how "no perder la cita original" is
    // satisfied without deleting anything.
    await env.DB.prepare(
      `UPDATE tasks SET status = 'reprogramada' WHERE id = ?`
    ).bind(id).run();

    if (noShow) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'no_asistio', ?)`
      ).bind(task.lead_id, session.id, `No asistió a la cita del ${task.due_at}.`).run();
    }

    const result = await env.DB.prepare(
      `INSERT INTO tasks (lead_id, user_id, action_type, due_at, rescheduled_from_task_id)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(task.lead_id, task.user_id, task.action_type, newDueAt, id).run();

    await env.DB.prepare(
      `UPDATE leads SET next_follow_up_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(newDueAt, task.lead_id).run();

    return jsonResponse({ ok: true, newTaskId: result.meta.last_row_id });
  }

  return jsonResponse({ ok: false, error: 'invalid_action' }, 400);
}
