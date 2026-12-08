// POST /api/calendly-webhook — receives Calendly's invitee.created event and
// moves the matching lead to "llamada agendada", recording the booked call
// time as next_follow_up_at. Falls back to creating the lead if nobody
// filled the qualify form first (e.g. direct Calendly link).
//
// Calendly signs each delivery with a webhook signing secret (HMAC-SHA256
// over "<timestamp>.<raw body>", sent as the Calendly-Webhook-Signature
// header: "t=<ts>,v1=<hex>"). We verify it when CALENDLY_SIGNING_KEY is set.

async function verifySignature(rawBody, header, signingKey) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=')));
  if (!parts.t || !parts.v1) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(signingKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts.t}.${rawBody}`));
  const expectedHex = [...new Uint8Array(signed)].map((b) => b.toString(16).padStart(2, '0')).join('');

  if (expectedHex.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) diff |= expectedHex.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.DB) {
    return new Response(JSON.stringify({ ok: false, error: 'no_database' }), { status: 200 });
  }

  const rawBody = await request.text();

  if (env.CALENDLY_SIGNING_KEY) {
    const header = request.headers.get('Calendly-Webhook-Signature');
    const valid = await verifySignature(rawBody, header, env.CALENDLY_SIGNING_KEY);
    if (!valid) {
      return new Response(JSON.stringify({ ok: false, error: 'invalid_signature' }), { status: 401 });
    }
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'invalid_json' }), { status: 200 });
  }

  if (payload.event !== 'invitee.created') {
    return new Response(JSON.stringify({ ok: true, skipped: true }), { status: 200 });
  }

  const invitee = payload.payload || {};
  const email = (invitee.email || '').trim().toLowerCase();
  const name = (invitee.name || '').trim();
  const startTime = invitee.scheduled_event && invitee.scheduled_event.start_time;

  if (!email) {
    return new Response(JSON.stringify({ ok: false, error: 'missing_email' }), { status: 200 });
  }

  // activities.user_id is a NOT NULL FK to users(id); there's no human actor
  // for a webhook event, so attribute it to the oldest admin account.
  const systemUser = await env.DB.prepare(
    `SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`
  ).first();
  const systemUserId = systemUser ? systemUser.id : null;

  const existing = await env.DB.prepare(
    'SELECT id, status FROM leads WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1'
  ).bind(email).first();

  if (existing) {
    await env.DB.prepare(
      `UPDATE leads SET status = 'llamada agendada', next_follow_up_at = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(startTime || null, existing.id).run();

    if (systemUserId) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content, from_status, to_status)
         VALUES (?, ?, 'cambio_etapa', 'Llamada agendada vía Calendly', ?, 'llamada agendada')`
      ).bind(existing.id, systemUserId, existing.status).run();
    }
  } else {
    const result = await env.DB.prepare(
      `INSERT INTO leads (name, email, source, status, next_follow_up_at)
       VALUES (?, ?, 'calendly-direct', 'llamada agendada', ?)`
    ).bind(name, email, startTime || null).run();

    if (systemUserId) {
      await env.DB.prepare(
        `INSERT INTO activities (lead_id, user_id, type, content) VALUES (?, ?, 'nota', 'Lead creado desde reserva directa de Calendly.')`
      ).bind(result.meta.last_row_id, systemUserId).run();
    }
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200 });
}
