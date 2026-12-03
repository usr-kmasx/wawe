import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
export const CLOUDFLARED_PATH = process.env.CLOUDFLARED_BIN
  || path.join(ROOT_DIR, 'bin', 'cloudflared');

const TUNNEL_URL_PATTERN = /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/;
const STARTUP_MS = 60_000;
const PUBLIC_DNS_MS = 5 * 60_000;
const RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const CHECK_MS = 15_000;

export function startTunnel({ port, onUrl, onError, onPending = () => {} }) {
  let child;
  let timer;
  let stopped = false;
  let retryDelay = RETRY_MS;

  function retry(message) {
    onError(new Error(message));
    if (stopped) return;
    timer = setTimeout(launch, retryDelay);
    retryDelay = Math.min(MAX_RETRY_MS, retryDelay * 2);
  }

  function launch() {
    if (stopped) return;
    if (!fs.existsSync(CLOUDFLARED_PATH)) {
      onError(new Error('cloudflared não encontrado. Rode ./start.sh para baixá-lo.'));
      return;
    }

    const process = spawn(
      CLOUDFLARED_PATH,
      ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    child = process;
    let deadline = Date.now() + STARTUP_MS;
    let output = '';
    let url;
    let published = false;
    let failures = 0;
    let failureReason;

    async function check() {
      if (stopped || child !== process) return;
      let reachable = false;
      if (url) {
        try {
          const response = await fetch(`${url}/api/status`, {
            redirect: 'error',
            signal: AbortSignal.timeout(4000),
          });
          const status = response.ok && await response.json();
          reachable = Boolean(status && (status.publicUrl === url || status.tunnel === 'starting'
            || status.tunnel === 'error'));
        } catch {
          // O endereço pode ter sido anunciado antes de o DNS ficar disponível.
        }
      }
      if (stopped || child !== process) return;

      if (reachable) {
        failures = 0;
        retryDelay = RETRY_MS;
        if (!published) {
          published = true;
          onUrl(url);
        }
      } else if ((!published && Date.now() >= deadline) || (published && ++failures >= 3)) {
        failureReason = 'o endereço público não respondeu. Gerando outro túnel…';
        process.kill('SIGTERM');
        return;
      }

      if (!stopped) timer = setTimeout(check, published ? CHECK_MS : 2000);
    }

    function handleOutput(buffer) {
      if (url) return;
      output = (output + buffer.toString()).slice(-4096);
      url = output.match(TUNNEL_URL_PATTERN)?.[0];
      if (url) {
        // Give the assigned hostname its own window to become reachable.
        deadline = Date.now() + PUBLIC_DNS_MS;
        onPending();
      }
    }

    process.stdout.on('data', handleOutput);
    process.stderr.on('data', handleOutput);
    process.on('error', error => finish(error.message));
    process.on('exit', (code, signal) => finish(failureReason
      || `cloudflared encerrou (${signal || `código ${code}`}). Gerando outro túnel…`));

    function finish(message) {
      if (child !== process) return;
      child = null;
      clearTimeout(timer);
      if (!stopped) retry(message);
    }

    timer = setTimeout(check, 1000);
  }

  launch();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      child?.kill('SIGTERM');
    },
  };
}
