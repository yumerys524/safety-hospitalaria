import { jsonResponse } from '../../_lib/auth.js';

// POST /api/admin/forgot-password — body: { email }. Always responds ok:true
// (never reveals whether that email has an account) to avoid leaking which
// emails are registered. If the email matches an active user, emails them a
// single-use reset link valid for 1 hour.
export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const email = (body.email || '').trim().toLowerCase();
  if (!email) return jsonResponse({ ok: false, error: 'missing_email' }, 400);

  const user = await env.DB.prepare(
    'SELECT id, email FROM users WHERE email = ? AND active = 1'
  ).bind(email).first();

  // Same response whether or not the user exists — don't let this endpoint
  // be used to enumerate registered emails.
  if (!user) return jsonResponse({ ok: true });

  const token = crypto.randomUUID() + crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  await env.DB.prepare(
    'INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)'
  ).bind(user.id, token, expiresAt).run();

  const resetUrl = `https://safetyhospitalaria.com/admin.html?reset_token=${token}`;

  let debugInfo = null;
  if (env.RESEND_API_KEY) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'Seguridad y Safety Hospitalaria <noreply@safetyhospitalaria.com>',
          to: user.email,
          subject: 'Restablecer tu contraseña — Panel CRM',
          html: `
            <p>Recibimos una solicitud para restablecer tu contraseña del panel de administración.</p>
            <p><a href="${resetUrl}">Haz clic aquí para elegir una nueva contraseña</a></p>
            <p>Este enlace es válido por 1 hora. Si no solicitaste esto, puedes ignorar este correo.</p>
          `,
        }),
      });
      const respText = await resp.text();
      debugInfo = { status: resp.status, body: respText };
      if (!resp.ok) console.error('forgot-password resend non-ok', resp.status, respText);
    } catch (err) {
      // Swallow email-sending failures — we still return ok:true either way
      // (same reasoning as not revealing user existence), but log server-side.
      console.error('forgot-password email send failed', err, err && err.stack);
      debugInfo = { error: String(err) };
    }
  } else {
    debugInfo = { error: 'no_resend_api_key_in_env' };
  }

  // TEMP: surface debug info in the response for troubleshooting. Remove
  // once the email send is confirmed working end-to-end.
  if (request.headers.get('X-Debug-Email') === 'true') {
    return jsonResponse({ ok: true, debugInfo });
  }

  return jsonResponse({ ok: true });
}
