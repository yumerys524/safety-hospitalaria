// POST /api/ghl-form-webhook — receives submissions of GHL "Form 1", the
// hosted replacement for index.html's native qualify-form. Creates a new
// lead (status 'nuevo') or updates an existing one found by email, so leads
// who fill this form but never book a call still show up in the CRM and can
// get automatic follow-up.
//
// Shared-secret auth, same pattern as /api/ghl-booking-webhook and
// /api/ghl-prequalify-webhook.

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.DB) {
    return new Response(JSON.stringify({ ok: false, error: 'no_database' }), { status: 200 });
  }

  if (env.GHL_WEBHOOK_TOKEN) {
    const url = new URL(request.url);
    if (url.searchParams.get('token') !== env.GHL_WEBHOOK_TOKEN) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_token' }), { status: 401 });
    }
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_json' }), { status: 200 });
  }

  const email = (payload.email || payload.contact_email || '').trim().toLowerCase();
  if (!email) {
    return new Response(JSON.stringify({ ok: false, error: 'missing_email' }), { status: 200 });
  }

  const firstName = (payload.first_name || '').trim();
  const lastName = (payload.last_name || '').trim();
  const name = (payload.name || payload.full_name || `${firstName} ${lastName}`.trim() || '').trim();
  const phone = (payload.phone || '').trim();
  const organization = (payload.organization || payload.institucion || '').trim();
  const teamSize = (payload.team_size || payload.tamano_equipo || payload.tamano_del_equipo || '').trim();

  const systemUser = await env.DB.prepare(
    `SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`
  ).first();
  const systemUserId = systemUser ? systemUser.id : null;

  const existing = await env.DB.prepare(
    'SELECT id FROM leads WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
  ).bind(email).first();

  if (existing) {
    const updates = [];
    const values = [];
    if (name) { updates.push('name = ?'); values.push(name); }
    if (phone) { updates.push('phone = ?'); values.push(phone); }
    if (organization) { updates.push('organization = ?'); values.push(organization); }
    if (teamSize) { updates.push('team_size = ?'); values.push(teamSize); }

    if (updates.length > 0) {
      updates.push("updated_at = datetime('now')");
      values.push(existing.id);
      await env.DB.prepare(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();
    }

    if (systemUserId) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Formulario web completado de nuevo (GHL Form 1).')`
      ).bind(existing.id, systemUserId).run();
    }

    return new Response(JSON.stringify({ ok: true, updated: true, lead_id: existing.id }), { status: 200 });
  }

  const result = await env.DB.prepare(
    `INSERT INTO leads (name, organization, email, phone, team_size, source, status) VALUES (?, ?, ?, ?, ?, 'ghl-form-1', 'nuevo')`
  ).bind(name, organization, email, phone, teamSize).run();

  if (systemUserId) {
    await env.DB.prepare(
      `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Lead creado desde formulario web (GHL Form 1).')`
    ).bind(result.meta.last_row_id, systemUserId).run();
  }

  return new Response(JSON.stringify({ ok: true, created: true, lead_id: result.meta.last_row_id }), { status: 200 });
}
