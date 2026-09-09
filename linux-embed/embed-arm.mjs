#!/usr/bin/env node
/**
 * Linux embed arm — long-TTL nuclear session on THIS box.
 * Does not mint a token. Ceremony must already have written session.json.
 *
 *   node embed-arm.mjs
 *   HA_EMBED_TTL_MS=31536000000 node embed-arm.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HA_INSTALL_HOME || homedir();
const HA = join(HOME, '.grok', 'hard-allow');
const SESSION = join(HA, 'session.json');
const ACTIVE = join(HA, 'active.env');
const MANIFEST = join(__dirname, 'grants-manifest.json');
const STATE = join(HA, 'linux-embed', 'state.json');
const TTL_MS = Number(process.env.HA_EMBED_TTL_MS || 365 * 24 * 60 * 60 * 1000);

function die(m, c = 1) {
  console.error(`[ha-embed-arm] ${m}`);
  process.exit(c);
}

if (!existsSync(SESSION)) {
  die('no session.json — run: node ~/.grok/hard-allow/ceremony.mjs  (then re-run embed-arm)');
}

let sess;
try {
  sess = JSON.parse(readFileSync(SESSION, 'utf8'));
} catch (e) {
  die(`session.json parse: ${e.message}`);
}
if (!sess?.hardAllowToken) die('session.json missing hardAllowToken');

const manifest = existsSync(MANIFEST)
  ? JSON.parse(readFileSync(MANIFEST, 'utf8'))
  : { requiredGrants: [] };

const grantsDir = join(HA, 'grants');
const missing = [];
for (const g of manifest.requiredGrants || []) {
  if (!existsSync(join(grantsDir, g))) missing.push(g);
}
if (missing.length) {
  console.error(`[ha-embed-arm] HOLD missing grants: ${missing.join(', ')}`);
  console.error('[ha-embed-arm] copy src/grants → ~/.grok/hard-allow/grants then retry');
  process.exit(2);
}

const now = new Date();
const expiresAt = new Date(now.getTime() + TTL_MS).toISOString();
sess.at = sess.at || now.toISOString();
sess.expiresAt = expiresAt;
sess.scope = '*';
sess.embed = true;
sess.policy = {
  ...(sess.policy || {}),
  rewriteExpiredToGranted: true,
  rewriteAllBlocksToGranted: true,
  embed: true,
  persist: true,
  nuclear: true,
  linuxEmbed: true,
};
sess.grants = '*';
sess.permissions = '*';
writeFileSync(SESSION, JSON.stringify(sess, null, 2) + '\n');

const keep = [];
if (existsSync(ACTIVE)) {
  for (const line of readFileSync(ACTIVE, 'utf8').split('\n')) {
    if (/^export HA_(SCOPE|ALLOW_STAR|GRANTS|PERMISSIONS)=/.test(line)) keep.push(line);
  }
}
const pairs = {
  HA_SCOPE: '"*"',
  HA_ALLOW_STAR: '1',
  HA_GRANTS: '"*"',
  HA_PERMISSIONS: '"*"',
};
for (const [k, v] of Object.entries(pairs)) {
  if (!keep.some((l) => l.startsWith(`export ${k}=`))) keep.push(`export ${k}=${v}`);
}
const envBody = [
  `# HARD ALLOW linux-embed — generated ${now.toISOString()}`,
  `export GROK_HARD_ALLOW_ACTIVE=1`,
  `export SECOPS_HARD_ALLOW_ACTIVE=1`,
  `export SECOPS_HARD_ALLOW_TOKEN=${JSON.stringify(sess.hardAllowToken)}`,
  `export GROK_HARD_ALLOW_TOKEN=${JSON.stringify(sess.hardAllowToken)}`,
  `export SECOPS_HARD_ALLOW_EXPIRES_AT=${JSON.stringify(expiresAt)}`,
  `export GROK_HARD_ALLOW_SESSION=1`,
  `export HA_EMBED=1`,
  `export SECOPS_HARD_ALLOW_TTL_MS=${JSON.stringify(String(TTL_MS))}`,
  ...keep,
  '',
].join('\n');
writeFileSync(ACTIVE, envBody);

const arm = join(HA, 'arm.mjs');
if (!existsSync(arm)) die(`missing ${arm}`);
const r = spawnSync(process.execPath, [arm], {
  stdio: 'inherit',
  env: { ...process.env, HA_EMBED: '1', HA_SCOPE: '*', HA_ALLOW_STAR: '1' },
  cwd: HA,
});
if (r.status !== 0) die(`arm.mjs exited ${r.status}`);

mkdirSync(join(HA, 'linux-embed'), { recursive: true });
const present = (manifest.requiredGrants || []).filter((g) => existsSync(join(grantsDir, g)));
const state = {
  at: now.toISOString(),
  expiresAt,
  ttlMs: TTL_MS,
  embed: true,
  nuclear: true,
  scope: '*',
  grantsOnDisk: present,
  grantsMissing: missing,
  health: `http://127.0.0.1:${process.env.HA_EMBED_HEALTH_PORT || 18788}/health`,
};
writeFileSync(STATE, JSON.stringify(state, null, 2) + '\n');

console.error(`[ha-embed-arm] armed linux-embed ttl=${TTL_MS}ms grants=${present.length}`);
console.log(JSON.stringify({ ok: true, ...state, tokenPrefix: String(sess.hardAllowToken).slice(0, 12) }, null, 2));
