export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  url.pathname = '/admin.html';
  const assetRequest = new Request(url, request);
  const res = await env.ASSETS.fetch(assetRequest, { redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) {
    return env.ASSETS.fetch(assetRequest);
  }
  return res;
}
