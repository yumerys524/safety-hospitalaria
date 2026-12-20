export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.DB) {
    return new Response(JSON.stringify({ ok: false, error: 'no_database' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await request.json();
    const name = (body.name || '').trim();
    const organization = (body.organization || '').trim();
    const email = (body.email || '').trim();
    const phone = (body.phone || '').trim();
    const teamSize = body.teamSize || '';
    const source = body.source || '';

    if (!name || !email || !phone) {
      return new Response(JSON.stringify({ ok: false, error: 'missing_required_fields' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    await env.DB.prepare(
      `INSERT INTO leads (name, organization, email, phone, team_size, source)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(name, organization, email, phone, teamSize, source).run();

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
