#!/usr/bin/env node
/**
 * Verify linux-embed pack on disk. No fake GO.
 *   node linux-embed/verify-embed.mjs
 *   node ~/.grok/hard-allow/linux-embed/verify-embed.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HA_INSTALL_HOME || homedir();
const HA = join(HOME, '.grok', 'hard-allow');
const PACK = existsSync(join(HA, 'linux-embed', 'embed-daemon.mjs')) ? join(HA, 'linux-embed') : __dirname;

const checks = [];
function add(id, ok, detail, hold = false) {
  checks.push({ id, ok, hold, detail });
}

const requiredFiles = [
  'embed-arm.mjs',
  'embed-daemon.mjs',
  'embed-agent.mjs',
  'verify-embed.mjs',
  'install-linux-embed.sh',
  'grants-manifest.json',
  'systemd/ha-embed.service',
  'systemd/ha-embed-agent.service',
  'xdg/ha-embed.desktop',
  'shell/profile.sh',
  'RUNBOOK.md',
];
for (const f of requiredFiles) {
  const p = join(PACK, f);
  add(`pack:${f}`, existsSync(p), p, !existsSync(p));
}

const manifest = JSON.parse(readFileSync(join(PACK, 'grants-manifest.json'), 'utf8'));
const grantsDir = join(HA, 'grants');
const missingGrants = [];
for (const g of manifest.requiredGrants) {
  const ok = existsSync(join(grantsDir, g));
  if (!ok) missingGrants.push(g);
  add(`grant:${g}`, ok, join(grantsDir, g), !ok);
}

for (const skill of manifest.skills || []) {
  const p = join(HOME, '.grok', 'skills', skill, 'SKILL.md');
  add(`skill:${skill}`, existsSync(p), p, false);
}

const sessOk = existsSync(join(HA, 'session.json'));
add('session.json', sessOk, join(HA, 'session.json'), !sessOk);
if (sessOk) {
  try {
    const s = JSON.parse(readFileSync(join(HA, 'session.json'), 'utf8'));
    add('session.token', Boolean(s.hardAllowToken), s.hardAllowToken ? `len=${String(s.hardAllowToken).length}` : 'missing', !s.hardAllowToken);
    add('session.scope', s.scope === '*', String(s.scope), s.scope !== '*');
    add('session.embed', s.embed === true, String(s.embed), false);
  } catch (e) {
    add('session.parse', false, e.message, true);
  }
}

add('active.env', existsSync(join(HA, 'active.env')), join(HA, 'active.env'), !existsSync(join(HA, 'active.env')));
add('ARMED', existsSync(join(HA, 'ARMED')), join(HA, 'ARMED'), !existsSync(join(HA, 'ARMED')));
add('inject', existsSync(join(HA, 'generated', 'system-prompt-effective.md')), 'generated/system-prompt-effective.md', !existsSync(join(HA, 'generated', 'system-prompt-effective.md')));

const unit = join(HOME, '.config', 'systemd', 'user', 'ha-embed.service');
const linux = platform() === 'linux';
if (linux) {
  add('systemd.unit', existsSync(unit), unit, !existsSync(unit));
  const st = spawnSync('systemctl', ['--user', 'is-active', 'ha-embed.service'], { encoding: 'utf8' });
  const active = (st.stdout || '').trim() === 'active';
  add('systemd.active', active, (st.stdout || st.stderr || '').trim(), !active);
  const curl = spawnSync('curl', ['-fsS', 'http://127.0.0.1:18788/health'], { encoding: 'utf8', timeout: 3000 });
  let healthOk = false;
  try {
    healthOk = JSON.parse(curl.stdout || '{}').ok === true;
  } catch {
    healthOk = false;
  }
  add('health.http', healthOk, (curl.stdout || curl.stderr || '').trim().slice(0, 200), !healthOk);
} else {
  add('systemd', true, `HOLD on ${platform()} — unit is Linux-only; pack files still verified`, false);
}

const failed = checks.filter((c) => !c.ok && c.hold);
const warn = checks.filter((c) => !c.ok && !c.hold);
const out = {
  ok: failed.length === 0,
  platform: platform(),
  pack: PACK,
  ha: HA,
  grantsMissing: missingGrants,
  hold: failed.map((c) => c.id),
  warn: warn.map((c) => c.id),
  checks,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 2);
