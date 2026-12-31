import { useEffect, useState } from 'react';

function surfaceCopy(): { title: string; steps: string[] } {
  const host = window.location.hostname;
  if (host.endsWith('trycloudflare.com')) {
    return {
      title: 'The Cloudflare tunnel is not answering',
      steps: [
        'Start the proxy with `ocproxy service start`.',
        'Start the tunnel with `ocproxy tunnel start`.',
        'If the public URL changed, open the new URL from `ocproxy tunnel url`.',
      ],
    };
  }
  if (host.endsWith('.ts.net')) {
    return {
      title: 'Tailscale serve is not answering',
      steps: [
        'Start the proxy with `ocproxy service start`.',
        'Start serve with `ocproxy tailscale serve`.',
        'Check that Tailscale is up with `ocproxy tailscale status`.',
      ],
    };
  }
  if (/^100\./.test(host)) {
    return {
      title: 'The tailnet address is not answering',
      steps: ['Start the proxy with `ocproxy service start`.', 'Turn Tailscale on with `ocproxy tailscale on`.'],
    };
  }
  return {
    title: 'The local dashboard cannot reach ocproxy',
    steps: ['Start the proxy with `ocproxy service start`.', 'Then check the connection to continue this session.'],
  };
}

/** Surface-aware copy for "dashboard is not exposed on this surface" (403 + code). */
function blockedCopy(): { title: string; steps: string[] } {
  const host = window.location.hostname;
  if (host.endsWith('trycloudflare.com')) {
    return {
      title: 'The dashboard is not exposed on this tunnel',
      steps: [
        'From this machine, open http://127.0.0.1:7410 and sign in.',
        'Go to Settings and turn on “Dashboard on public tunnels” and “Dashboard on cloudflared”.',
        'Or run: `ocproxy config set ui.expose_cloudflared true`.',
        'The data plane (/v1/…) still answers on this tunnel.',
      ],
    };
  }
  if (host.endsWith('.ts.net') || /^100\./.test(host)) {
    return {
      title: 'The dashboard is not exposed on the tailnet',
      steps: [
        'From this machine, open http://127.0.0.1:7410 and sign in.',
        'Go to Settings and turn on “Dashboard on tailscale”.',
        'Or run: `ocproxy config set ui.expose_tailscale true`.',
        'The data plane (/v1/…) still answers on the tailnet.',
      ],
    };
  }
  return {
    title: 'The dashboard is not exposed on this surface',
    steps: [
      'From this machine, open http://127.0.0.1:7410 and sign in.',
      'Go to Settings and enable the dashboard on this surface.',
      'Or run: `ocproxy config set ui.expose true`.',
      'The data plane (/v1/…) still answers.',
    ],
  };
}

function recoveryCard(title: string, steps: string[], detail: string, checking: boolean, onCheck: () => void) {
  return (
    <div className="fixed inset-0 z-[80] bg-[var(--bg)]/95 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          This page stays open, so the current session can continue after the service is back.
        </p>
        <ol className="list-decimal pl-5 space-y-2 text-xs text-[var(--ink)]">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {detail ? <p className="text-xs text-[var(--muted)]">{detail}</p> : null}
        <button type="button" className="btn-primary text-xs" disabled={checking} onClick={onCheck}>
          {checking ? 'Checking…' : 'Check connection'}
        </button>
      </div>
    </div>
  );
}

export function ConnectionBanner() {
  const [offline, setOffline] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [detail, setDetail] = useState('');

  const check = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/status', { credentials: 'same-origin' });
      if (res.ok) {
        // Connection is back: reload current page data so nothing stays stale
        // behind the recovery card (soft refresh keeps unsaved form edits intact).
        window.dispatchEvent(new CustomEvent('ocp:refresh', { detail: { soft: true } }));
        setOffline(false);
        setBlocked(false);
        setDetail('');
        return;
      }
      if (res.status === 401) {
        setOffline(false);
        setBlocked(false);
        setDetail('The server is up, but this session needs a new sign-in.');
        window.location.href = '/login?expired=1';
        return;
      }
      if (res.status === 403) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        if (body.code === 'dashboard_not_exposed') {
          setOffline(false);
          setBlocked(true);
          setDetail('');
          return;
        }
      }
      setBlocked(false);
      setOffline(true);
      setDetail(`The server answered with HTTP ${res.status}.`);
    } catch {
      setBlocked(false);
      setOffline(true);
      setDetail('Still unreachable.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const onOffline = () => {
      setBlocked(false);
      setOffline(true);
    };
    const onOnline = () => setOffline(false);
    const onBlocked = () => {
      setOffline(false);
      setBlocked(true);
    };
    window.addEventListener('ocp:offline', onOffline);
    window.addEventListener('ocp:online', onOnline);
    window.addEventListener('ocp:blocked', onBlocked);
    return () => {
      window.removeEventListener('ocp:offline', onOffline);
      window.removeEventListener('ocp:online', onOnline);
      window.removeEventListener('ocp:blocked', onBlocked);
    };
  }, []);

  useEffect(() => {
    if (!offline && !blocked) return;
    const id = window.setInterval(() => {
      void check();
    }, 4000);
    return () => window.clearInterval(id);
  }, [offline, blocked]);

  if (!offline && !blocked) return null;

  if (blocked) {
    const copy = blockedCopy();
    return recoveryCard(copy.title, copy.steps, detail, checking, () => void check());
  }
  const copy = surfaceCopy();
  return recoveryCard(copy.title, copy.steps, detail, checking, () => void check());
}
