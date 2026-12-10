// POST /api/ghl-booking-webhook — receives the "Appointment Booked" event
// from a GoHighLevel workflow (Automation > Workflows > trigger "Appointment
// Booked" on the "Llamada Seguridad Hospitalaria" calendar, action "Inbound
// Webhook" pointing here) and moves the matching lead to "llamada agendada"
// in our own CRM, recording the booked call time as next_follow_up_at.
//
// Shared-secret auth: GHL workflows can't sign requests like Calendly, so we
// require a token in the URL (?token=...) matching GHL_WEBHOOK_TOKEN —
// set that same value as a query param on the webhook URL configured in GHL.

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

  // GHL workflow webhooks let you shape the JSON body yourself; accept a
  // few common field name variants so the workflow setup is forgiving.
  const email = (payload.email || payload.contact_email || '').trim().toLowerCase();
  const name = (payload.name || payload.full_name || payload.contact_name || '').trim();
  const startTime = payload.start_time || payload.appointment_time || payload.calendar_start_time || null;

  if (!email) {
    return new Response(JSON.stringify({ ok: false, error: 'missing_email' }), { status: 200 });
  }

  const systemUser = await env.DB.prepare(
    `SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`
  ).first();
  const systemUserId = systemUser ? systemUser.id : null;

  const existing = await env.DB.prepare(
    'SELECT id, status FROM leads WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
  ).bind(email).first();

  if (existing) {
    await env.DB.prepare(
      `UPDATE leads SET status = 'llamada agendada', next_follow_up_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(startTime, existing.id).run();

    if (systemUserId) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content, from_status, to_status)
         VALUES (?, ?, 'cambio_etapa', 'Llamada agendada vía calendario de GoHighLevel', ?, 'llamada agendada')`
      ).bind(existing.id, systemUserId, existing.status).run();
    }
  } else {
    const result = await env.DB.prepare(
      `INSERT INTO leads (name, email, source, status, next_follow_up_at)
       VALUES (?, ?, 'ghl-calendar-direct', 'llamada agendada', ?)`
    ).bind(name, email, startTime).run();

    if (systemUserId) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Lead creado desde reserva directa del calendario de GoHighLevel.')`
      ).bind(result.meta.last_row_id, systemUserId).run();
    }
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}
