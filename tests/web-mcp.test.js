import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { webEndpoint } from '../src/mcp/web-mcp.js';
import { createBridge } from '../mcp.js';

for (const [provider, redirect_uri] of [
  ['claude', 'https://claude.ai/api/mcp/auth_callback'],
  ['chatgpt', 'https://chatgpt.com/connector_platform_oauth_redirect'],
]) {
  test(provider + ' web MCP requires one-time approval and PKCE, isolates tools and forwards answers', async t => {
    const calls = [];
    const bridge = {
      isConnected: () => true,
      async call(action, params) {
        calls.push({ action, params });
        if (action === 'scan') return { scanId: 'demo', questions: [{ question: 'City' }] };
        return { filled: 1 };
      },
    };
    const endpoint = webEndpoint(bridge, provider);
    endpoint.server.listen(0, '127.0.0.1');
    await once(endpoint.server, 'listening');
    t.after(() => endpoint.close());
    const origin = 'http://127.0.0.1:' + endpoint.server.address().port;
    endpoint.publish(origin);
    const request = (path, options) => fetch(origin + path, { redirect: 'manual', ...options });
    const post = (path, data, headers) => request(path, { method: 'POST', headers: {
      'content-type': 'application/json', ...headers }, body: JSON.stringify(data) });
    const unauth = await post('/mcp', {});
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get('www-authenticate'), /oauth-protected-resource/);
    assert.equal((await request('/poll')).status, 404);
    assert.equal((await request('/web-status')).status, 404);
    assert.equal((await (await request('/.well-known/oauth-authorization-server')).json()).issuer, origin);
    assert.equal((await post('/register', { redirect_uris: ['https://other.test/'] })).status, 400);
    const { client_id } = await (await post('/register', { redirect_uris: [redirect_uri] })).json();
    const verifier = randomBytes(32).toString('base64url');
    const params = new URLSearchParams({ client_id, redirect_uri, state: 'unique', resource: origin + '/mcp',
      response_type: 'code', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    const signin = '/authorize?' + params;
    const pin = endpoint.status().pin;
    const authorize = code => request(signin, { method: 'POST', headers: { origin }, body: new URLSearchParams({ pin: code }) });
    assert.ok(!(await (await request(signin)).text()).includes(pin));
    assert.equal((await authorize('wrong')).status, 403);
    const redirect = await authorize(pin);
    assert.equal(redirect.status, 303);
    assert.equal((await authorize(pin)).status, 400);
    const location = new URL(redirect.headers.get('location'));
    assert.equal(location.searchParams.get('state'), 'unique');
    const exchange = code_verifier => request('/token', { method: 'POST', body: new URLSearchParams({
      client_id, redirect_uri, grant_type: 'authorization_code', code: location.searchParams.get('code'), code_verifier,
    }) });
    assert.equal((await exchange('a'.repeat(43))).status, 400);
    const token = await (await exchange(verifier)).json();
    assert.equal((await exchange(verifier)).status, 400);
    const auth = { authorization: 'Bearer ' + token.access_token };
    const rpc = async (method, params) => (await post('/mcp', { jsonrpc: '2.0', method, params, id: 1 }, auth)).json();
    assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'autoquiz');
    assert.equal((await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, auth)).status, 202);
    const list = (await rpc('tools/list')).result.tools;
    assert.deepEqual(list.map(tool => tool.name), ['autoquiz_status','autoquiz_scan','autoquiz_fill']);
    assert.equal(list[2].inputSchema.properties.model, undefined);
    const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
    assert.equal((await tool('autoquiz_scan', { target: 'cli' })).isError, true);
    assert.equal((await tool('autoquiz_fill', { model: 'test' })).isError, true);
    assert.equal((await tool('autoquiz_scan', { url: 'https://example.test/form' })).isError, true);
    assert.equal(calls.length, 0);
    const { scanId } = JSON.parse((await tool('autoquiz_scan', { url: 'https://forms.gle/demo' })).content[0].text);
    const result = await tool('autoquiz_fill', { scanId, answers: { City: 'Paris' } });
    assert.equal(JSON.parse(result.content[0].text).filled, 1);
    assert.equal(calls[1].params.answers.City, 'Paris');
    assert.ok(endpoint.status().lastCall);
  });
}

test('only the paired browser can start and inspect a tunnel or disconnect it', async t => {
  let provider;
  const tunnel = { start: id => { provider = id; }, status: () => ({ provider }), stop: () => { provider = null; } };
  const bridge = await createBridge({ port: 0, tunnel });
  t.after(() => bridge.close());
  const headers = { Authorization: 'Bearer ' + bridge.token, 'X-AutoQuiz-Session': 'web' };
  await fetch(bridge.url + '/ping', { headers });
  assert.equal((await fetch(bridge.url + '/start/claude', { method: 'POST' })).status, 401);
  assert.equal(provider, undefined);
  await fetch(bridge.url + '/start/claude', { method: 'POST', headers });
  assert.equal((await (await fetch(bridge.url + '/web-status', { headers })).json()).provider, 'claude');
  await fetch(bridge.url + '/disconnect', { method: 'POST', headers });
  assert.equal(provider, null);
});
