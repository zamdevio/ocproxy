// UI authentication: cookie-based, with token in URL consumed once.
export function uiToken(config) {
  return config?.ui?.token || '';
}

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(rest.join('='));
  }
  return out;
}

export function isAuthenticated(req, url, token) {
  if (!token) return true;
  const cookie = parseCookies(req).ocproxy_ui;
  if (cookie === token) return true;
  const queryToken = url.searchParams.get('token');
  if (queryToken === token) return true;
  const auth = req.headers.authorization || '';
  return auth === `Bearer ${token}`;
}

export function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `ocproxy_ui=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`);
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'ocproxy_ui=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
}

export function loginPage(error = '') {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>ocproxy · sign in</title>
<style>
body{font:14px system-ui;background:#0e1117;color:#e6edf3;display:grid;place-items:center;height:100vh;margin:0}
.box{background:#161b22;border:1px solid #30363d;border-radius:10px;padding:28px;width:320px}
h1{font-size:18px;margin:0 0 16px} input,button{width:100%;box-sizing:border-box;margin-top:10px;padding:9px;border-radius:6px;border:1px solid #30363d;background:#0d1117;color:#e6edf3}
button{background:#2f81f7;border-color:#2f81f7;color:#fff;cursor:pointer} .err{color:#f85149;font-size:12px}
</style></head><body><form class="box" method="post" action="/login">
<h1>ocproxy</h1><p>Enter the UI token to continue.</p>
${error ? `<p class="err">${error}</p>` : ''}
<input name="token" type="password" placeholder="UI token" autofocus required>
<button type="submit">Sign in</button>
</form></body></html>`;
}
