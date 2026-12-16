// Stateless Streamable HTTP (JSON responses). This server never handles local pairing routes.
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRpcHandler, readJsonBody, sendJson } from './server.js';

const secret = () => randomBytes(32).toString('base64url');
const same = (a, b) => Boolean(a && b && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a), Buffer.from(b)));

async function formData(req) {
  if (!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) throw Error();
  let data = '';
  for await (const part of req) {
    data += part;
    if (data.length > 16384) throw Error();
  }
  return new URLSearchParams(data);
}

// One authorization per temporary hostname. Only the selected host's callback is accepted.
export function webEndpoint(bridge, provider) {
  const claude = provider === 'claude';
  const name = claude ? 'Claude' : 'ChatGPT';
  const callback = claude ? /^https:\/\/claude\.ai\/api\/mcp\/auth_callback$/
    : /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[\w.-]+)$/;
  const clients = new Map();
  let origin, grant, accessToken, expires, lastCall;
  let pin = randomBytes(16).toString('hex');
  const server = createServer({ requestTimeout: 30000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const fail = (status, error) => sendJson(res, status, { error });
    try {
      if (!origin || req.headers.host !== new URL(origin).host || !req.url.startsWith('/')) return fail(403, 'invalid_host');
      const { pathname, searchParams } = new URL(req.url, origin);
      const resource = origin + '/mcp';
      const post = req.method === 'POST';
      const get = req.method === 'GET';
      if (get && ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'].includes(pathname)) {
        return sendJson(res, 200, { resource, authorization_servers: [origin], scopes_supported: ['forms'] });
      }
      if (get && pathname === '/.well-known/oauth-authorization-server') {
        return sendJson(res, 200, {
          issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token',
          registration_endpoint: origin + '/register', response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'], grant_types_supported: ['authorization_code'],
          token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['forms'],
          authorization_response_iss_parameter_supported: true,
        });
      }
      if (post && pathname === '/register') {
        const { redirect_uris } = await readJsonBody(req);
        if (!Array.isArray(redirect_uris) || !redirect_uris.length || redirect_uris.length > 8
            || !redirect_uris.every(uri => typeof uri === 'string' && callback.test(uri))) return fail(400, 'invalid_redirect_uri');
        if (clients.size >= 64) return fail(429, 'registration_limit');
        const client_id = secret();
        clients.set(client_id, redirect_uris);
        return sendJson(res, 201, { client_id, redirect_uris, token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code'], response_types: ['code'] });
      }
      if ((get || post) && pathname === '/authorize') {
        const client = searchParams.get('client_id');
        const redirect = searchParams.get('redirect_uri');
        const challenge = searchParams.get('code_challenge');
        if (!pin || !clients.get(client)?.includes(redirect) || searchParams.get('response_type') !== 'code'
            || searchParams.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge)
            || (searchParams.has('resource') && searchParams.get('resource') !== resource)) return fail(400, 'invalid_request');
        if (get) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" });
          return res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Connect AutoQuiz</title>
            <style>body{font:16px/1.5 system-ui;max-width:27rem;margin:10vh auto;padding:1em}input,button{box-sizing:border-box;padding:.75em;width:100%;font:inherit}button{margin-top:1em;background:black;color:white}</style>
            <h1>Connect ${name} to AutoQuiz</h1><p>Only continue if you started this connection. Check this hostname against the extension.</p>
            <p>${name} can open, read and fill Google Forms in your browser for up to one hour. Submission stays manual. Your tunnel provider relays the form data.</p>
            <form method="post"><label>One-time code from AutoQuiz<input required type="password" name="pin" autocomplete="off"></label>
            <button>Allow access</button></form>`);
        }
        const submitted = await formData(req);
        if (req.headers.origin !== origin || !same(pin, submitted.get('pin')?.trim())) return fail(403, 'access_denied');
        pin = null;
        grant = { code: secret(), expires: Date.now() + 90000, client, redirect, challenge };
        const dest = new URL(redirect);
        dest.searchParams.set('iss', origin);
        dest.searchParams.set('code', grant.code);
        if (searchParams.has('state')) dest.searchParams.set('state', searchParams.get('state'));
        res.writeHead(303, { Location: dest.href });
        return res.end();
      }
      if (post && pathname === '/token') {
        const data = await formData(req);
        const verifier = data.get('code_verifier') || '';
        if (!grant || Date.now() > grant.expires || !same(grant.code, data.get('code'))
            || data.get('client_id') !== grant.client || data.get('redirect_uri') !== grant.redirect
            || data.get('grant_type') !== 'authorization_code' || !/^[\w.~-]{43,128}$/.test(verifier)
            || (data.has('resource') && data.get('resource') !== resource)
            || createHash('sha256').update(verifier).digest('base64url') !== grant.challenge) return fail(400, 'invalid_grant');
        grant = null;
        accessToken = secret();
        expires = Date.now() + 3600000;
        return sendJson(res, 200, { access_token: accessToken, token_type: 'Bearer', expires_in: 3600, scope: 'forms' });
      }
      if (pathname !== '/mcp') return fail(404, 'not_found');
      if (req.headers.origin && ![origin, claude ? 'https://claude.ai' : 'https://chatgpt.com'].includes(req.headers.origin)) {
        return fail(403, 'invalid_origin');
      }
      if (!accessToken || Date.now() >= expires || !same(req.headers.authorization, 'Bearer ' + accessToken)) {
        res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="forms"`);
        return fail(401, 'unauthorized');
      }
      if (!post) {
        res.setHeader('Allow', 'POST');
        return fail(405, 'method_not_allowed');
      }
      if (!req.headers['content-type']?.startsWith('application/json')) return fail(415, 'expected_json');
      const message = await readJsonBody(req);
      if (message?.id === undefined && !message?.method?.startsWith('notifications/')) return fail(400, 'invalid_request');
      if (!accessToken || Date.now() >= expires) return fail(401, 'expired');
      lastCall = Date.now();
      const handle = createRpcHandler({ bridge, firefoxOnly: true, web: true, writeMessage: obj => sendJson(res, 200, obj) });
      await handle(message);
      if (!res.headersSent) res.writeHead(202).end();
    } catch (error) {
      if (!res.headersSent) fail(error.statusCode || 400, 'invalid_request');
    }
  });
  return {
    server,
    publish(url) { origin = new URL(url).origin; },
    status() { return { pin, authorized: Boolean(accessToken && Date.now() < expires), expires, lastCall }; },
    close() {
      origin = pin = grant = accessToken = null;
      server.close();
      server.closeAllConnections();
    },
  };
}
