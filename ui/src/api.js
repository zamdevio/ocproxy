export async function api(path, options = {}) {
  const res = await fetch(path, options);
  if (res.status === 401) {
    window.location.reload();
    throw new Error('Unauthorized');
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { output: text, ok: res.ok }; }
}

export const jsonOpts = (method, body) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
