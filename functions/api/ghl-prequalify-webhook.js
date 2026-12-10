// POST /api/ghl-prequalify-webhook — receives the short pre-call form GHL
// emails after a booking (contact_title, decision_maker, country, and
// optionally team_size) and fills in those fields on the matching lead
// (looked up by email), instead of creating a duplicate. Fired by a GHL
// workflow on "Form Submitted" for the pre-qualify form, action "Webhook".
//
// Shared-secret auth, same pattern as /api/ghl-booking-webhook.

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

  const contactTitle = (payload.contact_title || payload.cargo || '').trim();
  const decisionMaker = (payload.decision_maker || payload.quien_decide || '').trim();
  const country = (payload.country || payload.pais || '').trim();
  const teamSize = (payload.team_size || payload.tamano_equipo || '').trim();

  const lead = await env.DB.prepare(
    'SELECT id FROM leads WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
  ).bind(email).first();

  if (!lead) {
    return new Response(JSON.stringify({ ok: false, error: 'lead_not_found' }), { status: 200 });
  }

  const updates = [];
  const values = [];
  if (contactTitle) { updates.push('contact_title = ?'); values.push(contactTitle); }
  if (decisionMaker) { updates.push('decision_maker = ?'); values.push(decisionMaker); }
  if (country) { updates.push('country = ?'); values.push(country); }
  if (teamSize) { updates.push('team_size = ?'); values.push(teamSize); }

  if (updates.length === 0) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), { status: 200 });
  }

  updates.push("updated_at = datetime('now')");
  values.push(lead.id);

  await env.DB.prepare(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();

  const systemUser = await env.DB.prepare(
    `SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`
  ).first();

  if (systemUser) {
    await env.DB.prepare(
      `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Formulario de pre-llamada completado.')`
    ).bind(lead.id, systemUser.id).run();
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}
