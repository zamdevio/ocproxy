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

export function ConnectionBanner() {
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);
  const [detail, setDetail] = useState('');

  const check = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/status', { credentials: 'same-origin' });
      if (res.ok || res.status === 401) {
        setOffline(false);
        setDetail(res.status === 401 ? 'The server is up, but this session needs a new sign-in.' : '');
        if (res.status === 401) window.location.href = '/login?expired=1';
        return;
      }
      setDetail(`The server answered with HTTP ${res.status}.`);
    } catch {
      setDetail('Still unreachable.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('ocp:offline', onOffline);
    window.addEventListener('ocp:online', onOnline);
    return () => {
      window.removeEventListener('ocp:offline', onOffline);
      window.removeEventListener('ocp:online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(() => {
      void check();
    }, 4000);
    return () => window.clearInterval(id);
  }, [offline]);

  if (!offline) return null;
  const copy = surfaceCopy();

  return (
    <div className="fixed inset-0 z-[80] bg-[var(--bg)]/95 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4">
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          This page stays open, so the current session can continue after the service is back.
        </p>
        <ol className="list-decimal pl-5 space-y-2 text-xs text-[var(--ink)]">
          {copy.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {detail ? <p className="text-xs text-[var(--muted)]">{detail}</p> : null}
        <button type="button" className="btn-primary text-xs" disabled={checking} onClick={() => void check()}>
          {checking ? 'Checking…' : 'Check connection'}
        </button>
      </div>
    </div>
  );
}
