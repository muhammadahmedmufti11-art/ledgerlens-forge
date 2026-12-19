// Outside MCP client test for LedgerLens. Never prints tokens or secrets.
// Usage: node scripts/mcp-client.mjs start   -> discovers OAuth, registers a client, writes state, prints consent URL
//        node scripts/mcp-client.mjs finish <code> -> swaps the code, then calls the four LedgerLens tools
import crypto from 'node:crypto';
import fs from 'node:fs';

const APP = '04990cc6-b514-45be-8392-57186ff12562';
const ENDPOINT = `https://mcp.atlassian.com/forge/${APP}`;
const REDIRECT = 'https://oauth.pstmn.io/v1/callback'; // Postman's public OAuth test callback, on Atlassian's default MCP allowlist; PKCE keeps the code useless without our verifier
const STATE_FILE = 'mcp-state/state.json';

const b64u = (b) => Buffer.from(b).toString('base64url');
async function getJson(url) {
  const r = await fetch(url);
  const t = await r.text();
  console.log(`GET ${url} -> ${r.status}`);
  try { return { status: r.status, json: JSON.parse(t) }; } catch { return { status: r.status, text: t.slice(0, 400) }; }
}

async function discover() {
  const probe = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } } }) });
  const wa = probe.headers.get('www-authenticate') || '';
  console.log('unauthenticated initialize ->', probe.status, '| www-authenticate:', wa.slice(0, 300));
  const m = wa.match(/resource_metadata="([^"]+)"/);
  const prmUrls = [m?.[1], `https://mcp.atlassian.com/.well-known/oauth-protected-resource/forge/${APP}`, 'https://mcp.atlassian.com/.well-known/oauth-protected-resource'].filter(Boolean);
  let issuer;
  for (const u of prmUrls) { const r = await getJson(u); if (r.json?.authorization_servers?.length) { issuer = r.json.authorization_servers[0]; console.log('resource metadata:', JSON.stringify(r.json).slice(0, 500)); break; } }
  const asUrls = issuer ? [`${issuer.replace(/\/$/, '')}/.well-known/oauth-authorization-server`, `${new URL(issuer).origin}/.well-known/oauth-authorization-server${new URL(issuer).pathname.replace(/\/$/, '')}`] : [];
  asUrls.push('https://mcp.atlassian.com/.well-known/oauth-authorization-server');
  for (const u of asUrls) { const r = await getJson(u); if (r.json?.authorization_endpoint) { console.log('auth server:', JSON.stringify({ issuer: r.json.issuer, authorization_endpoint: r.json.authorization_endpoint, token_endpoint: r.json.token_endpoint, registration_endpoint: r.json.registration_endpoint, scopes: r.json.scopes_supported })); return r.json; } }
  throw new Error('No OAuth authorization server metadata found');
}

async function start() {
  const as = await discover();
  if (!as.registration_endpoint) throw new Error('Server offers no dynamic client registration');
  const reg = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'LedgerLens MCP test client', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) });
  const regJson = await reg.json();
  console.log('registration ->', reg.status, regJson.client_id ? 'client registered' : JSON.stringify(regJson).slice(0, 300));
  if (!regJson.client_id) process.exit(1);
  const verifier = b64u(crypto.randomBytes(48));
  const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());
  const state = b64u(crypto.randomBytes(12));
  const u = new URL(as.authorization_endpoint);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', regJson.client_id);
  u.searchParams.set('redirect_uri', REDIRECT);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('state', state);
  u.searchParams.set('resource', ENDPOINT);
  fs.mkdirSync('mcp-state', { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ as, client_id: regJson.client_id, client_secret: regJson.client_secret, verifier, state }));
  console.log('CONSENT_URL=' + u.toString());
}

async function rpc(auth, sid, id, method, params) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: auth };
  if (sid) headers['mcp-session-id'] = sid;
  const r = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify(id == null ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params }) });
  const t = await r.text();
  let body = t;
  if ((r.headers.get('content-type') || '').includes('text/event-stream')) {
    const lines = t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
    body = lines[lines.length - 1] || '';
  }
  let json; try { json = JSON.parse(body); } catch { json = { raw: t.slice(0, 600) }; }
  return { status: r.status, sid: r.headers.get('mcp-session-id') || sid, json };
}

async function finish(code) {
  const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: s.client_id, code_verifier: s.verifier, resource: ENDPOINT });
  if (s.client_secret) form.set('client_secret', s.client_secret);
  const tr = await fetch(s.as.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  const tj = await tr.json();
  console.log('token exchange ->', tr.status, tj.access_token ? `ok, scopes: ${tj.scope || '(none listed)'}` : JSON.stringify(tj).slice(0, 300));
  if (!tj.access_token) process.exit(1);
  await session(`Bearer ${tj.access_token}`);
}

const transcript = [];
async function session(T) {
  let r = await rpc(T, null, 1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'LedgerLens MCP test client', version: '1.0' } });
  console.log('\n== initialize', r.status, JSON.stringify(r.json?.result?.serverInfo || r.json).slice(0, 300));
  const sid = r.sid;
  await rpc(T, sid, null, 'notifications/initialized', {});
  r = await rpc(T, sid, 2, 'tools/list', {});
  const tools = r.json?.result?.tools || [];
  console.log('\n== tools/list', r.status, tools.map((t) => t.name).join(', ') || JSON.stringify(r.json).slice(0, 400));
  const find = (frag) => tools.find((t) => t.name.includes(frag))?.name;
  const calls = [
    [find('check-expense'), { issueKey: 'SPEND-10' }],
    [find('search-finance'), { question: 'What is the approval limit for training?' }],
    [find('duplicate'), { issueKey: 'SPEND-8' }],
    [find('triage'), { projectKey: 'SPEND' }],
  ];
  let id = 3;
  for (const [name, args] of calls) {
    if (!name) continue;
    const schema = tools.find((t) => t.name === name)?.inputSchema;
    r = await rpc(T, sid, id++, 'tools/call', { name, arguments: args });
    const content = r.json?.result?.content?.map((c) => c.text || '').join('\n') || JSON.stringify(r.json).slice(0, 600);
    transcript.push({ tool: name, args, status: r.status, isError: !!r.json?.result?.isError, content });
    console.log(`\n== tools/call ${name} ${JSON.stringify(args)} -> ${r.status}${r.json?.result?.isError ? ' (isError)' : ''}\n   schema: ${JSON.stringify(schema?.properties || {}).slice(0, 200)}\n${content.slice(0, 1500)}`);
  }
}

async function withToken() {
  // Atlassian's documented API-token login for MCP: Basic base64(email:token). Values come from repo secrets and are never printed.
  const { FORGE_EMAIL: e, FORGE_API_TOKEN: k } = process.env;
  if (!e || !k) throw new Error('missing secrets');
  const probe = await rpc(`Basic ${Buffer.from(`${e}:${k}`).toString('base64')}`, null, 1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } });
  console.log('token initialize ->', probe.status, JSON.stringify(probe.json?.result?.serverInfo || probe.json?.error || probe.json).slice(0, 300));
  if (probe.status !== 200) process.exit(1);
  await session(`Basic ${Buffer.from(`${e}:${k}`).toString('base64')}`);
  fs.mkdirSync('mcp-state', { recursive: true });
  fs.writeFileSync('mcp-state/transcript.json', JSON.stringify({ endpoint: ENDPOINT, at: new Date().toISOString(), transcript }, null, 2));
}

const [cmd, arg] = process.argv.slice(2);
(cmd === 'meta' ? discover().then((as) => console.log('FULL_AS_METADATA=' + JSON.stringify(as))) : cmd === 'start' ? start() : cmd === 'token' ? withToken() : finish(arg)).catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
