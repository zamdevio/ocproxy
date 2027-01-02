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
type ExposureGate = 'master' | 'tailscale' | 'cloudflared';

const GATE_SETTING: Record<ExposureGate, string> = {
  master: '“Allow dashboard on remote surfaces” (ui.expose)',
  tailscale: '“Dashboard on tailscale” (ui.expose_tailscale)',
  cloudflared: '“Dashboard on cloudflared” (ui.expose_cloudflared)',
};

function gateCommand(gate: ExposureGate): string {
  if (gate === 'master') return 'ocproxy config set ui.expose true';
  return gate === 'tailscale'
    ? 'ocproxy config set ui.expose_tailscale true'
    : 'ocproxy config set ui.expose_cloudflared true';
}

function blockedCopy(gates?: string[] | null): { title: string; steps: string[] } {
  const host = window.location.hostname;
  const isTunnel = host.endsWith('trycloudflare.com');
  const isTailnet = host.endsWith('.ts.net') || /^100\./.test(host);
  const surface = isTunnel ? 'cloudflared' : isTailnet ? 'tailscale' : 'outside';
  const title =
    surface === 'cloudflared'
      ? 'The dashboard is not exposed on this tunnel'
      : surface === 'tailscale'
        ? 'The dashboard is not exposed on the tailnet'
        : 'The dashboard is not exposed on this surface';
  const supplied = (gates ?? []).filter(
    (gate): gate is ExposureGate => gate === 'master' || gate === 'tailscale' || gate === 'cloudflared',
  );
  const effective: ExposureGate[] =
    supplied.length > 0 ? supplied : surface === 'outside' ? ['tailscale', 'cloudflared'] : [surface];
  const commands = [...new Set(effective.map(gateCommand))];
  const steps = ['From this machine, open http://127.0.0.1:7410 and sign in.'];
  if (surface === 'outside') {
    const needed = effective.filter((gate): gate is 'tailscale' | 'cloudflared' => gate !== 'master');
    if (needed.length > 0) {
      steps.push(
        `This address is neither a tailnet nor a tunnel host, so the outside rule requires both surface switches on. Turn on ${needed.map((gate) => GATE_SETTING[gate]).join(' and ')}.`,
      );
    }
    if (effective.includes('master')) steps.push(`Also turn on the master switch ${GATE_SETTING.master}.`);
  } else if (effective.includes('master') && effective.some((gate) => gate !== 'master')) {
    steps.push(
      `Two switches are off: the master switch and the surface switch. Turn on ${effective.map((gate) => GATE_SETTING[gate]).join(' and ')} (turning a surface on also enables the master).`,
    );
  } else {
    steps.push(`Turn on ${effective.map((gate) => GATE_SETTING[gate]).join(' and ')} in Settings.`);
  }
  steps.push(`Or run: ${commands.join(' && ')}.`);
  steps.push(
    `The data plane (/v1/…) still answers${surface === 'tailscale' ? ' on the tailnet' : surface === 'cloudflared' ? ' on this tunnel' : ''}.`,
  );
  return { title, steps };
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
  const [blockedGates, setBlockedGates] = useState<string[] | null>(null);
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
        setBlockedGates(null);
        setDetail('');
        return;
      }
      if (res.status === 401) {
        setOffline(false);
        setBlocked(false);
        setBlockedGates(null);
        setDetail('The server is up, but this session needs a new sign-in.');
        window.location.href = '/login?expired=1';
        return;
      }
      if (res.status === 403) {
        const body = (await res.json().catch(() => ({}))) as { code?: string; gates?: unknown };
        if (body.code === 'dashboard_not_exposed') {
          setOffline(false);
          setBlocked(true);
          setBlockedGates(Array.isArray(body.gates) ? body.gates.map(String) : null);
          setDetail('');
          return;
        }
      }
      setBlocked(false);
      setBlockedGates(null);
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
      setBlockedGates(null);
      setOffline(true);
    };
    const onOnline = () => setOffline(false);
    const onBlocked = (e: Event) => {
      const gates = (e as CustomEvent).detail?.gates;
      setBlockedGates(Array.isArray(gates) ? gates.map(String) : null);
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
    const copy = blockedCopy(blockedGates);
    return recoveryCard(copy.title, copy.steps, detail, checking, () => void check());
  }
  const copy = surfaceCopy();
  return recoveryCard(copy.title, copy.steps, detail, checking, () => void check());
}
