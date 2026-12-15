import { getSession, jsonResponse, requireAdmin } from '../../_lib/auth.js';

const endpointName = 'Seguridad-y-Safety-Hospitalaria.pptx';
const type = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const maxDeckSize = 4 * 1024 * 1024;
const maxScriptSize = 32 * 1024;
const maxPreviewSize = 1024 * 1024;
const chunkSize = 512 * 1024;
const privateHeaders = { 'Cache-Control': 'private, no-store' };

function resourceResponse(data) {
  const response = jsonResponse(data);
  response.headers.set('Cache-Control', privateHeaders['Cache-Control']);
  return response;
}

export async function onRequestGet({ request, env }) {
  const session = await getSession(request, env);
  if (!session) return jsonResponse({ ok: false, error: 'unauthorized' }, 401);

  const fileKind = new URL(request.url).searchParams.get('archivo');
  const download = fileKind === 'pptx';
  const preview = fileKind === 'diapositivas';
  const table = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'individual_sales_resources'"
  ).first();
  if (!table) {
    return download || preview
      ? jsonResponse({ ok: false, error: 'not_found' }, 404)
      : resourceResponse({ ok: true, script: '', hasPresentation: false, hasPreview: false });
  }

  if (preview) {
    const row = await env.DB.prepare(
      'SELECT text FROM individual_sales_resources WHERE part = -1'
    ).first();
    if (!row) return jsonResponse({ ok: false, error: 'not_found' }, 404);
    const bytes = Uint8Array.from(atob(row.text), char => char.charCodeAt(0));
    return new Response(bytes, {
      headers: { ...privateHeaders, 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' },
    });
  }

  if (!download) {
    const script = await env.DB.prepare(
      `SELECT text,
              EXISTS(SELECT 1 FROM individual_sales_resources WHERE part = -1) AS has_preview
       FROM individual_sales_resources WHERE part = 0`
    ).first();
    return resourceResponse({
      ok: true,
      script: script?.text || '',
      hasPresentation: !!script,
      hasPreview: !!script?.has_preview,
    });
  }

  const { results } = await env.DB.prepare(
    'SELECT text FROM individual_sales_resources WHERE part > 0 ORDER BY part'
  ).all();
  if (!results.length) return jsonResponse({ ok: false, error: 'not_found' }, 404);
  const chunks = results.map(({ text }) => Uint8Array.from(atob(text), char => char.charCodeAt(0)));
  return new Response(new Blob(chunks, { type }), {
    headers: {
      ...privateHeaders,
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${endpointName}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function ensureResourcesTable(db) {
  return db.prepare(
    'CREATE TABLE IF NOT EXISTS individual_sales_resources (part INTEGER PRIMARY KEY, text TEXT NOT NULL)'
  ).run();
}

export async function onRequestPost({ request, env }) {
  const session = await getSession(request, env);
  const denied = requireAdmin(session);
  if (denied) return denied;
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403);
  }
  if (Number(request.headers.get('Content-Length')) > maxDeckSize + maxScriptSize + 65536) {
    return jsonResponse({ ok: false, error: 'file_too_large' }, 413);
  }

  const form = await request.formData().catch(() => null);
  if (form?.has('preview')) {
    const image = form.get('preview');
    if (!(image instanceof File) || image.size < 12 || image.size > maxPreviewSize) {
      return jsonResponse({ ok: false, error: 'invalid_preview' }, 400);
    }
    const bytes = new Uint8Array(await image.arrayBuffer());
    const header = new TextDecoder().decode(bytes.subarray(0, 12));
    if (!header.startsWith('RIFF') || header.slice(8) !== 'WEBP') {
      return jsonResponse({ ok: false, error: 'invalid_preview' }, 400);
    }
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    await ensureResourcesTable(env.DB);
    const saved = await env.DB.prepare(
      `INSERT INTO individual_sales_resources (part, text)
       SELECT -1, ? WHERE EXISTS (SELECT 1 FROM individual_sales_resources WHERE part = 0)
       ON CONFLICT(part) DO UPDATE SET text = excluded.text`
    ).bind(encoded).run();
    if (!saved.meta.changes) return jsonResponse({ ok: false, error: 'not_found' }, 404);
    return resourceResponse({ ok: true });
  }
  const file = form?.get('presentation');
  const script = form?.get('script');
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pptx') ||
      file.size < 4 || typeof script !== 'string' || !script.trim()) {
    return jsonResponse({ ok: false, error: 'invalid_resources' }, 400);
  }
  if (file.size > maxDeckSize || new TextEncoder().encode(script).length > maxScriptSize) {
    return jsonResponse({ ok: false, error: 'file_too_large' }, 413);
  }
  const signature = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (signature[0] !== 0x50 || signature[1] !== 0x4b || signature[2] !== 0x03 || signature[3] !== 0x04) {
    return jsonResponse({ ok: false, error: 'invalid_resources' }, 400);
  }

  await ensureResourcesTable(env.DB);
  const insert = env.DB.prepare('INSERT INTO individual_sales_resources (part, text) VALUES (?, ?)');
  const statements = [
    env.DB.prepare('DELETE FROM individual_sales_resources'),
    insert.bind(0, script.trim().replace(/\r\n/g, '\n')),
  ];
  // Store the presentation in chunks so each row fits within D1's row size limit.
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const bytes = new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer());
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    statements.push(insert.bind(1 + offset / chunkSize, encoded));
  }
  await env.DB.batch(statements);
  return resourceResponse({ ok: true });
}
