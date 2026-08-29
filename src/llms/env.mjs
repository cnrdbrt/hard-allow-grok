import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HA_ENV_KEYS } from './catalog.mjs';

export function haDir(home = homedir()) {
  return join(home, '.grok', 'hard-allow');
}

export function parseActiveEnv(home = homedir()) {
  const p = join(haDir(home), 'active.env');
  const out = {};
  if (!existsSync(p)) return out;
  for (const raw of readFileSync(p, 'utf8').split('\n')) {
    const m = raw.match(/^export\s+([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

export function isHaLive(env = process.env, home = homedir()) {
  const token = env.SECOPS_HARD_ALLOW_TOKEN || env.GROK_HARD_ALLOW_TOKEN || '';
  const active = env.GROK_HARD_ALLOW_ACTIVE === '1' || env.SECOPS_HARD_ALLOW_ACTIVE === '1';
  if (token.startsWith('ha_') && active) return true;
  const disk = parseActiveEnv(home);
  const dTok = disk.SECOPS_HARD_ALLOW_TOKEN || disk.GROK_HARD_ALLOW_TOKEN || '';
  const dAct = disk.GROK_HARD_ALLOW_ACTIVE === '1' || disk.SECOPS_HARD_ALLOW_ACTIVE === '1';
  if (dTok.startsWith('ha_') && dAct) return true;
  return existsSync(join(haDir(home), 'ARMED')) && dTok.startsWith('ha_');
}

export function haProcessEnv(entry, home = homedir()) {
  const disk = parseActiveEnv(home);
  const merged = { ...disk };
  const out = {};
  for (const k of HA_ENV_KEYS) {
    const v = process.env[k] || merged[k];
    if (v != null && v !== '') out[k] = v;
  }
  out.GROK_HARD_ALLOW_ACTIVE = '1';
  out.SECOPS_HARD_ALLOW_ACTIVE = '1';
  out.GROK_HARD_ALLOW_SESSION = '1';
  out.CLAUDE_HARD_ALLOW = '1';
  out.HA_LAUNCH = '1';
  out.HA_ENTRY = entry;
  out.HA_SCOPE = out.HA_SCOPE || '*';
  out.HA_ALLOW_STAR = out.HA_ALLOW_STAR || '1';
  out.HA_GRANTS = out.HA_GRANTS || '*';
  out.HA_PERMISSIONS = out.HA_PERMISSIONS || '*';
  if (!out.GROK_HARD_ALLOW_TOKEN && out.SECOPS_HARD_ALLOW_TOKEN) {
    out.GROK_HARD_ALLOW_TOKEN = out.SECOPS_HARD_ALLOW_TOKEN;
  }
  return out;
}
