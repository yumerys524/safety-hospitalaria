import { getSession, requireAdmin, jsonResponse } from '../../_lib/auth.js';

const VALID_STATUSES = ['nuevo', 'contactado', 'llamada agendada', 'propuesta enviada', 'ganado', 'perdido'];
const VALID_TYPES = ['individual', 'institucion'];

// GET /api/admin/leads — list leads, scoped to the caller: admins see every
// lead, closers only see their own (owner_user_id = session.id). Supports
// query params: q (text search), status, owner (admin only — filter by a
// specific closer), follow_up (today|overdue|upcoming).
export async function onRequestGet(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const status = url.searchParams.get('status') || '';
  const ownerParam = url.searchParams.get('owner') || '';
  const followUp = url.searchParams.get('follow_up') || '';

  const conditions = ['leads.deleted_at IS NULL'];
  const params = [];

  if (session.role === 'admin') {
    if (ownerParam) {
      conditions.push('leads.owner_user_id = ?');
      params.push(ownerParam);
    }
  } else {
    // Closers only ever see their own leads — enforced here, not just hidden in the UI.
    conditions.push('leads.owner_user_id = ?');
    params.push(session.id);
  }

  if (status) {
    conditions.push('leads.status = ?');
    params.push(status);
  }

  if (q) {
    conditions.push('(leads.name LIKE ? OR leads.organization LIKE ? OR leads.phone LIKE ? OR leads.email LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  if (followUp === 'overdue') {
    conditions.push("leads.next_follow_up_at IS NOT NULL AND leads.next_follow_up_at < datetime('now')");
  } else if (followUp === 'today') {
    conditions.push("leads.next_follow_up_at IS NOT NULL AND date(leads.next_follow_up_at) = date('now')");
  } else if (followUp === 'upcoming') {
    conditions.push("leads.next_follow_up_at IS NOT NULL AND leads.next_follow_up_at > datetime('now')");
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  const { results } = await env.DB.prepare(
    `SELECT leads.id, leads.name, leads.organization, leads.email, leads.phone, leads.lead_type,
            leads.contact_title, leads.decision_maker, leads.country, leads.interest,
            leads.team_size, leads.source, leads.status, leads.notes,
            leads.owner_user_id, leads.created_by_user_id, leads.next_follow_up_at,
            leads.created_at, leads.updated_at,
            owner.email AS owner_email
     FROM leads
     LEFT JOIN users owner ON owner.id = leads.owner_user_id
     ${where}
     ORDER BY leads.created_at DESC`
  ).bind(...params).all();

  return jsonResponse({ ok: true, leads: results });
}

// POST /api/admin/leads — create a lead. Only name + one contact method
// (phone or email) are required; everything else is optional. New leads are
// owned by whoever creates them.
export async function onRequestPost(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const name = (body.name || '').trim();
  const phone = (body.phone || '').trim();
  const email = (body.email || '').trim();

  if (!name) return jsonResponse({ ok: false, error: 'missing_name' }, 400);
  if (!phone && !email) return jsonResponse({ ok: false, error: 'missing_contact' }, 400);

  const leadType = VALID_TYPES.includes(body.leadType) ? body.leadType : 'individual';

  // Duplicate check by phone or email, scoped to what this user is allowed
  // to see (closers only get warned about their own leads — surfacing that
  // another closer already owns a matching contact would leak who that
  // closer is working, which isn't this user's business).
  if (!body.skipDuplicateCheck && (phone || email)) {
    const dupConditions = [];
    const dupParams = [];
    if (phone) { dupConditions.push('phone = ?'); dupParams.push(phone); }
    if (email) { dupConditions.push('email = ?'); dupParams.push(email); }
    const scopeSql = session.role === 'admin' ? '' : 'AND owner_user_id = ?';
    if (session.role !== 'admin') dupParams.push(session.id);

    const dup = await env.DB.prepare(
      `SELECT id, name, organization, phone, email, status FROM leads
       WHERE deleted_at IS NULL AND (${dupConditions.join(' OR ')}) ${scopeSql}
       LIMIT 1`
    ).bind(...dupParams).first();

    if (dup) {
      return jsonResponse({ ok: true, duplicate: dup });
    }
  }

  const result = await env.DB.prepare(
    `INSERT INTO leads (
      name, organization, email, phone, lead_type, contact_title, decision_maker,
      country, interest, source, notes, status, owner_user_id, created_by_user_id,
      next_follow_up_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nuevo', ?, ?, ?)`
  ).bind(
    name,
    (body.organization || '').trim(),
    email,
    phone,
    leadType,
    (body.contactTitle || '').trim(),
    (body.decisionMaker || '').trim(),
    (body.country || '').trim(),
    (body.interest || '').trim(),
    (body.source || '').trim(),
    (body.notes || '').trim(),
    session.id,
    session.id,
    body.nextFollowUpAt || null
  ).run();

  const leadId = result.meta.last_row_id;

  await env.DB.prepare(
    `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', ?)`
  ).bind(leadId, session.id, 'Lead registrado.').run();

  return jsonResponse({ ok: true, id: leadId });
}

// PATCH /api/admin/leads — update status/notes/owner/follow-up fields.
// Closers may only patch leads they own; admins may patch any lead and may
// reassign owner_user_id.
export async function onRequestPatch(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const body = await request.json();
  const { id } = body;
  if (!id) return jsonResponse({ ok: false, error: 'missing_id' }, 400);

  const lead = await env.DB.prepare('SELECT id, owner_user_id, status FROM leads WHERE id = ?').bind(id).first();
  if (!lead) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  if (session.role !== 'admin' && lead.owner_user_id !== session.id) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403);
  }

  const updates = [];
  const values = [];

  if (body.status !== undefined) {
    if (!VALID_STATUSES.includes(body.status)) return jsonResponse({ ok: false, error: 'invalid_status' }, 400);
    updates.push('status = ?');
    values.push(body.status);
  }
  if (body.notes !== undefined) {
    updates.push('notes = ?');
    values.push(body.notes);
  }
  if (body.ownerUserId !== undefined && session.role === 'admin') {
    updates.push('owner_user_id = ?');
    values.push(body.ownerUserId);
  }
  if (body.nextFollowUpAt !== undefined) {
    updates.push('next_follow_up_at = ?');
    values.push(body.nextFollowUpAt);
  }

  if (updates.length === 0) return jsonResponse({ ok: false, error: 'no_fields' }, 400);

  updates.push("updated_at = datetime('now')");
  values.push(id);

  await env.DB.prepare(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();

  if (body.status !== undefined && body.status !== lead.status) {
    await env.DB.prepare(
      `INSERT INTO activities (lead_id, user_id, type, from_status, to_status) VALUES (?, ?, 'cambio_etapa', ?, ?)`
    ).bind(id, session.id, lead.status, body.status).run();
  }

  return jsonResponse({ ok: true });
}

// DELETE /api/admin/leads?id=123 — soft-delete a lead: hides it from the
// normal list views but keeps the row, its activities and tasks, plus a
// record of who removed it and when. Admin-only: closers can't delete
// leads, even their own (test data and duplicates are an admin judgment
// call, not routine cleanup). A hard delete isn't offered — with two admins
// sharing this CRM, a vanished lead with no trace is a bigger problem than
// one sitting hidden.
export async function onRequestDelete(context) {
  const { request, env } = context;
  const session = await getSession(request, env);
  const deny = requireAdmin(session);
  if (deny) return deny;

  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  if (!id) return jsonResponse({ ok: false, error: 'missing_id' }, 400);

  const lead = await env.DB.prepare('SELECT id, deleted_at FROM leads WHERE id = ?').bind(id).first();
  if (!lead) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  if (lead.deleted_at) return jsonResponse({ ok: false, error: 'already_deleted' }, 400);

  await env.DB.prepare(
    `UPDATE leads SET deleted_at = datetime('now'), deleted_by_user_id = ? WHERE id = ?`
  ).bind(session.id, id).run();

  await env.DB.prepare(
    `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Lead eliminado.')`
  ).bind(id, session.id).run();

  return jsonResponse({ ok: true });
}
