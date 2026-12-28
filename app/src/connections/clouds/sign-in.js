// Signing in to Google or Microsoft happens in the person's own browser, so DevDrop never sees a password.
// The browser then comes back to an address that only exists on this computer, and only until the sign-in is over.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { Problem } from '../../shared/problem.js';
import { tokens } from './web.js';

const LIFETIME = 10 * 60_000;
const random = () => randomBytes(32).toString('base64url');
const digest = (text) => createHash('sha256').update(text).digest();
const safe = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>DevDrop</title><style>body{font:18px/1.5 system-ui,sans-serif;background:#12151b;color:#f1f2f4;display:grid;place-content:center;min-height:90vh;margin:0;padding:1rem;text-align:center}p{color:#b4b9c4}</style><main><h1>${safe(title)}</h1><p>${safe(text)}</p></main></html>`;

/**
 * Starts a sign-in. `url` is for the browser, and `done` waits for the tokens and gives them to `finish`,
 * whose answer it returns. Only then does the browser say that it worked.
 * Another program on this computer may see the code that comes back. Without the `verifier`, which never leaves this process, it's useless (PKCE).
 */
export async function signIn(service, { finish, signal, lifetime = LIFETIME }) {
  const [state, verifier] = [random(), random()];
  const server = http.createServer();
  await new Promise((ok, no) => { server.once('error', no).listen(0, '127.0.0.1', ok); });
  const back = `http://${service.loopback}:${server.address().port}`;
  const url = new URL(service.signInUrl);
  url.search = new URLSearchParams({ client_id: service.client().id, redirect_uri: back, response_type: 'code', scope: service.scope, state, code_challenge: digest(verifier).toString('base64url'), code_challenge_method: 'S256', ...service.asking });

  const limit = AbortSignal.timeout(lifetime);
  const stop = AbortSignal.any([signal, limit]);
  const done = new Promise((ok, no) => {
    const give = () => no(limit.aborted ? new Problem('The sign-in took too long', 'Nothing was connected.', 'Try again.') : new Problem('The sign-in was cancelled'));
    stop.addEventListener('abort', give, { once: true });
    if (stop.aborted) give();
    let used = false;
    server.on('request', async (req, res) => {
      const say = (status, title, text) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' }); res.end(page(title, text)); };
      const asked = new URL(req.url, back);
      const mine = asked.searchParams.get('state');
      // Anything else that asks here is not the answer, and doesn't end the sign-in either.
      if (req.method !== 'GET' || asked.pathname !== '/' || req.headers.host !== new URL(back).host || !mine || !timingSafeEqual(digest(mine), digest(state)) || used) return say(404, 'Nothing here', 'Go back to DevDrop.');
      used = true;
      try {
        const [code, error] = ['code', 'error'].map((k) => asked.searchParams.get(k));
        if (error === 'access_denied') throw new Problem(`${service.name} wasn't connected`, 'Access wasn\'t allowed.', 'Try again, and choose to allow it.');
        if (error || !code) throw new Problem(`${service.name} couldn't finish the sign-in`, /^\w{1,60}$/.test(error) ? `It said ${error}.` : '', 'Try again.');
        const got = await tokens(service, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: back }, { signal: stop });
        const answer = await finish(got);
        say(200, 'You\'re connected', 'You can close this tab and go back to DevDrop.');
        return ok(answer);
      } catch (err) {
        const { title = 'Something went wrong', detail = '' } = err instanceof Problem ? err : {};
        say(400, title, `${detail} Go back to DevDrop.`.trim());
        return no(err);
      }
    });
  }).finally(() => { server.close(); setTimeout(() => server.closeAllConnections(), 1000).unref(); });
  done.catch(() => {}); // Whoever waits for it hears it too.
  return { url: url.href, done };
}
