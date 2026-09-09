#!/usr/bin/env node
/**
 * Lusha REST v3 client (HA). MCP is https://mcp.lusha.com with x-api-key.
 * REST uses api_key header (OpenAPI). Key from LUSHA_API_KEY or secrets/lusha.env.
 *
 *   node lusha.mjs usage
 *   node lusha.mjs company --domain lusha.com
 *   node lusha.mjs contact --email someone@lusha.com
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SECRET = join(homedir(), '.grok', 'hard-allow', 'secrets', 'lusha.env');
const BASE = process.env.LUSHA_API_URL || 'https://api.lusha.com';

function loadKey() {
  if (process.env.LUSHA_API_KEY) return process.env.LUSHA_API_KEY;
  if (existsSync(SECRET)) {
    const m = readFileSync(SECRET, 'utf8').match(/LUSHA_API_KEY="([^"]+)"/);
    if (m) return m[1];
  }
  throw new Error('missing LUSHA_API_KEY (secrets/lusha.env)');
}

async function lusha(method, path, body) {
  const key = loadKey();
  const r = await fetch(BASE + path, {
    method,
    headers: {
      api_key: key,
      'x-api-key': key,
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 2000) };
  }
  return { status: r.status, json };
}

function flag(name) {
  const i = process.argv.indexOf(name);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('-')) return true;
  return v;
}

function compactResults(json) {
  const rows = (json?.results || []).map((r) => ({
    id: r.id,
    name: [r.firstName, r.lastName].filter(Boolean).join(' '),
    title: r.jobTitle?.title || r.jobTitle,
    seniority: r.jobTitle?.seniority,
    company: r.company?.name,
    domain: r.company?.domain,
    linkedin: r.socialLinks?.linkedin,
    location: [r.location?.city, r.location?.country].filter(Boolean).join(', '),
    has: r.has,
    canReveal: r.canReveal,
  }));
  return {
    billing: json?.billing,
    pagination: json?.pagination,
    count: rows.length,
    contacts: rows,
  };
}

const cmd = process.argv[2] || 'usage';

if (cmd === 'usage') {
  const paths = ['/v3/account/usage', '/account/usage', '/v2/account'];
  for (const p of paths) {
    const r = await lusha('GET', p);
    if (r.status !== 404) {
      console.log(JSON.stringify({ path: p, ...r }, null, 2));
      process.exit(r.status >= 400 ? 2 : 0);
    }
  }
  console.log(JSON.stringify({ ok: false, error: 'no usage path matched' }));
  process.exit(2);
}

if (cmd === 'company') {
  const i = process.argv.indexOf('--domain');
  const domain = i >= 0 ? process.argv[i + 1] : process.argv[3];
  if (!domain) {
    console.error('usage: lusha.mjs company --domain example.com');
    process.exit(1);
  }
  const r = await lusha('POST', '/v3/companies/search', { companies: [{ domain }] });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

if (cmd === 'contact') {
  const emailI = process.argv.indexOf('--email');
  const email = emailI >= 0 ? process.argv[emailI + 1] : null;
  if (!email) {
    console.error('usage: lusha.mjs contact --email a@b.com');
    process.exit(1);
  }
  const r = await lusha('POST', '/v3/contacts/search', { contacts: [{ email }] });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

if (cmd === 'filters') {
  const kind = process.argv[3] || 'seniority';
  const r = await lusha('GET', `/v3/contacts/prospecting/filters/${encodeURIComponent(kind)}`);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

if (cmd === 'parse' || cmd === 'nlp') {
  const { parseNlp, toProspectBody } = await import('./lusha-nlp.mjs');
  const q = flag('--q') || process.argv.slice(3).filter((a) => !a.startsWith('--')).join(' ');
  if (!q) {
    console.error('usage: lusha.mjs nlp "CISOs de bancos en Argentina" [--size 10] [--domains a.com,b.com] [--enrich]');
    process.exit(1);
  }
  const brief = parseNlp(q);
  const size = Number(flag('--size') || 10);
  const domains = String(flag('--domains') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const names = String(flag('--companies') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const body = toProspectBody(brief, { size, domains, companyNames: names });
  if (cmd === 'parse') {
    console.log(JSON.stringify({ brief, body }, null, 2));
    process.exit(0);
  }
  if (!brief.lushaHint && !domains.length && !names.length) {
    console.log(JSON.stringify({ ok: false, error: 'could not extract titles/sector — add --titles or --domains', brief }, null, 2));
    process.exit(1);
  }
  const r = await lusha('POST', '/v3/contacts/prospecting', body);
  const out = { brief, http: r.status, ...compactResults(r.json), error: r.status >= 400 ? r.json : undefined };
  console.log(JSON.stringify(out, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

if (cmd === 'prospect') {
  const titles = String(flag('--titles') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const countries = String(flag('--countries') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const domains = String(flag('--domains') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const size = Number(flag('--size') || 10);
  const body = {
    pagination: { page: 0, size },
    filters: {
      contacts: { include: { ...(titles.length ? { jobTitles: titles } : {}), ...(countries.length ? { countries } : {}) } },
      ...(domains.length ? { companies: { include: { domains } } } : {}),
    },
    options: { maxContactsPerCompany: 2 },
  };
  const r = await lusha('POST', '/v3/contacts/prospecting', body);
  console.log(JSON.stringify({ http: r.status, ...compactResults(r.json), error: r.status >= 400 ? r.json : undefined }, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

if (cmd === 'enrich') {
  const ids = String(flag('--ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const reveal = String(flag('--reveal') || 'emails')
    .split(',')
    .map((s) => s.trim());
  if (!ids.length) {
    console.error('usage: lusha.mjs enrich --ids id1,id2 [--reveal emails|phones]');
    process.exit(1);
  }
  const r = await lusha('POST', '/v3/contacts/enrich', { contactIds: ids, reveal });
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.status >= 400 ? 2 : 0);
}

console.error('usage: lusha.mjs usage|filters|parse|nlp|prospect|company|contact|enrich');
process.exit(1);
