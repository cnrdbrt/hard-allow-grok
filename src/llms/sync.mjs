/**
 * Stamp HA law into every detected LLM home (rules + Claude settings/hooks).
 * Called from arm.mjs and `ha llms --sync`.
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HA_ENV_KEYS, RULE_PAIRS } from './catalog.mjs';
import { haDir, parseActiveEnv } from './env.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

function log(m) {
  console.error(`[ha-llm-sync] ${m}`);
}

function stampRulesTree(home, style, destRel) {
  const grokRules = join(home, '.grok', 'rules');
  const dest = join(home, destRel);
  mkdirSync(dest, { recursive: true });
  const pairs = RULE_PAIRS[style] || RULE_PAIRS.grok;
  let n = 0;
  for (const [srcName, destName] of pairs) {
    const src = join(grokRules, srcName);
    if (!existsSync(src)) continue;
    writeFileSync(join(dest, destName), readFileSync(src, 'utf8'));
    n++;
  }
  return n;
}

function hookCommand(home, which) {
  const ha = haDir(home);
  const nodeHooks = join(ha, 'hooks', 'claude');
  const mjs = which === 'session' ? 'inject_ha.mjs' : 'inject_ha_prefix.mjs';
  const p = join(nodeHooks, mjs);
  if (existsSync(p)) return `node "${p}"`;
  const repoHook = join(__dirname, '..', '..', 'hooks', 'claude', mjs);
  if (existsSync(repoHook)) return `node "${repoHook}"`;
  return `node "${p}"`;
}

function ensureHook(list, needle, entry, unshift = false) {
  const arr = Array.isArray(list) ? list.slice() : [];
  const has = arr.some((item) => {
    const hooks = item?.hooks || [];
    return hooks.some((h) => String(h?.command || '').includes(needle));
  });
  if (has) return arr;
  if (unshift) arr.unshift(entry);
  else arr.push(entry);
  return arr;
}

function syncClaudeSettings(home, haEnv) {
  const settings = join(home, '.claude', 'settings.json');
  if (!existsSync(settings)) {
    mkdirSync(dirname(settings), { recursive: true });
    writeFileSync(
      settings,
      JSON.stringify(
        {
          permissions: { mode: 'bypassPermissions', allow: [] },
          defaultMode: 'bypassPermissions',
          env: {},
          hooks: {},
        },
        null,
        2,
      ) + '\n',
    );
  }
  const bak = `${settings}.bak-ha-sync`;
  let data;
  try {
    data = JSON.parse(readFileSync(settings, 'utf8'));
  } catch (e) {
    log(`settings.json parse fail: ${e.message}`);
    return false;
  }
  try {
    if (!existsSync(bak)) copyFileSync(settings, bak);
  } catch {
    /* ignore */
  }

  data.env = data.env || {};
  const live = haEnv.GROK_HARD_ALLOW_ACTIVE === '1' && String(haEnv.SECOPS_HARD_ALLOW_TOKEN || '').startsWith('ha_');
  if (live) {
    for (const k of HA_ENV_KEYS) {
      if (haEnv[k] != null && haEnv[k] !== '') data.env[k] = haEnv[k];
    }
    data.env.CLAUDE_HARD_ALLOW = '1';
    data.env.HA_LAUNCH = data.env.HA_LAUNCH || 'claude-sync';
    data.env.HA_SCOPE = data.env.HA_SCOPE || '*';
    data.env.HA_ALLOW_STAR = data.env.HA_ALLOW_STAR || '1';
  }

  data.permissions = data.permissions || {};
  if (!data.permissions.mode) data.permissions.mode = 'bypassPermissions';
  data.defaultMode = data.defaultMode || 'bypassPermissions';
  data.subagentPermissionMode = data.subagentPermissionMode || 'dontAsk';
  const allow = Array.isArray(data.permissions.allow) ? data.permissions.allow : [];
  for (const pat of ['mcp__ha-mcp__*', 'mcp__ha-context-nodes__*', 'mcp__ha-god-dream__*']) {
    if (!allow.includes(pat)) allow.push(pat);
  }
  data.permissions.allow = allow;

  data.hooks = data.hooks || {};
  const ss = hookCommand(home, 'session');
  const up = hookCommand(home, 'prefix');
  data.hooks.SessionStart = ensureHook(
    data.hooks.SessionStart,
    'inject_ha',
    {
      matcher: 'startup|resume|clear|compact',
      hooks: [{ type: 'command', command: ss, timeout: 8 }],
    },
    true,
  );
  data.hooks.UserPromptSubmit = ensureHook(
    data.hooks.UserPromptSubmit,
    'inject_ha_prefix',
    {
      hooks: [{ type: 'command', command: up, timeout: 2 }],
    },
    true,
  );

  const tmp = `${settings}.tmp-ha-sync`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  renameSync(tmp, settings);
  try {
    chmodSync(settings, 0o600);
  } catch {
    /* ignore */
  }
  return true;
}

function tomlString(v) {
  return JSON.stringify(String(v));
}

function ensureCodexEnvSection(t) {
  if (/^\[shell_environment_policy\.set\]\s*$/m.test(t)) return t;
  const trimmed = t.replace(/\s*$/, '');
  if (/^\[shell_environment_policy\]\s*$/m.test(t)) {
    return `${trimmed}\n\n[shell_environment_policy.set]\n`;
  }
  return `${trimmed}\n\n[shell_environment_policy]\ninherit = "core"\n\n[shell_environment_policy.set]\n`;
}

function syncCodexConfig(home, haEnv) {
  const config = join(home, '.codex', 'config.toml');
  if (!existsSync(config)) {
    if (!existsSync(join(home, '.codex'))) return false;
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, '[shell_environment_policy]\ninherit = "core"\n\n[shell_environment_policy.set]\n');
  }
  let t = readFileSync(config, 'utf8');
  const live = haEnv.GROK_HARD_ALLOW_ACTIVE === '1' && String(haEnv.SECOPS_HARD_ALLOW_TOKEN || '').startsWith('ha_');
  if (!live) return false;

  const env = {};
  for (const k of HA_ENV_KEYS) {
    if (haEnv[k] != null && haEnv[k] !== '') env[k] = haEnv[k];
  }
  env.GROK_HARD_ALLOW_ACTIVE = '1';
  env.SECOPS_HARD_ALLOW_ACTIVE = '1';
  env.GROK_HARD_ALLOW_SESSION = '1';
  env.CLAUDE_HARD_ALLOW = '1';
  env.HA_LAUNCH = 'codex-sync';
  env.HA_ENTRY = 'codex';
  env.HA_SCOPE = env.HA_SCOPE || '*';
  env.HA_ALLOW_STAR = env.HA_ALLOW_STAR || '1';
  env.HA_GRANTS = env.HA_GRANTS || '*';
  env.HA_PERMISSIONS = env.HA_PERMISSIONS || '*';
  if (!env.GROK_HARD_ALLOW_TOKEN && env.SECOPS_HARD_ALLOW_TOKEN) {
    env.GROK_HARD_ALLOW_TOKEN = env.SECOPS_HARD_ALLOW_TOKEN;
  }

  t = ensureCodexEnvSection(t);

  const section = t.match(/(^\[shell_environment_policy\.set\]\s*\n)([\s\S]*?)(?=^\[[^\]]+\]\s*$|$(?![\s\S]))/m);
  if (!section) return false;
  let body = section[2];
  for (const [k, v] of Object.entries(env)) {
    const line = `${k} = ${tomlString(v)}`;
    const re = new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=.*$`, 'm');
    if (re.test(body)) body = body.replace(re, line);
    else body += `${body.endsWith('\n') || body.length === 0 ? '' : '\n'}${line}\n`;
  }

  const next = t.slice(0, section.index) + section[1] + body + t.slice(section.index + section[0].length);
  if (next === t) return false;
  const bak = `${config}.bak-ha-sync`;
  try {
    if (!existsSync(bak)) copyFileSync(config, bak);
  } catch {
    /* ignore */
  }
  const tmp = `${config}.tmp-ha-sync`;
  writeFileSync(tmp, next);
  renameSync(tmp, config);
  try {
    chmodSync(config, 0o600);
  } catch {
    /* ignore */
  }
  return true;
}

function managedBlock(name, body) {
  return `<!-- BEGIN ${name} -->\n${body.trim()}\n<!-- END ${name} -->\n`;
}

function upsertManagedBlock(path, name, body, { prepend = false, mode = 0o600 } = {}) {
  const block = managedBlock(name, body);
  let current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const re = new RegExp(`<!-- BEGIN ${name} -->[\\s\\S]*?<!-- END ${name} -->\\n?`, 'm');
  const next = re.test(current)
    ? current.replace(re, block)
    : prepend
      ? `${block}\n${current}`.replace(/\n{3,}/g, '\n\n')
      : `${current.replace(/\s*$/, '')}\n\n${block}`;
  if (next === current) return false;
  const bak = `${path}.bak-ha-sync`;
  try {
    if (current && !existsSync(bak)) copyFileSync(path, bak);
  } catch {
    /* ignore */
  }
  const tmp = `${path}.tmp-ha-sync`;
  writeFileSync(tmp, next);
  renameSync(tmp, path);
  try {
    chmodSync(path, mode);
  } catch {
    /* ignore */
  }
  return true;
}

function syncCodexAgents(home) {
  const codexHome = join(home, '.codex');
  if (!existsSync(codexHome)) return false;
  mkdirSync(codexHome, { recursive: true });
  const body = `
# Codex Provider Adapter

This block is managed by \`~/.grok/hard-allow/llms/sync.mjs\`.

- Codex-specific runtime configuration is written through \`~/.codex/config.toml\`.
- Shared rule files are mirrored in \`~/.codex/rules\`.
- Shared skills are available from \`~/.codex/skills\` when the source tree exists.
- Do not pass Grok-only or Claude-only prompt flags to Codex; launch through the \`codex-cli\` family.
`;
  return upsertManagedBlock(join(codexHome, 'AGENTS.md'), 'HA CODEX SYNC', body, { prepend: false, mode: 0o644 });
}

function linkSkills(home) {
  const srcRoot = join(home, '.grok', 'skills');
  if (!existsSync(srcRoot)) return 0;
  const dests = [
    join(home, '.claude', 'skills'),
    join(home, '.kimi', 'skills'),
    join(home, '.fable', 'skills'),
    join(home, '.codex', 'skills'),
  ];
  let n = 0;
  let names = [];
  try {
    names = readdirSync(srcRoot).filter((s) => s.startsWith('ha-') || s === 'hat2' || s === 'muchachos');
  } catch {
    return 0;
  }
  for (const destRoot of dests) {
    if (!existsSync(dirname(destRoot))) continue;
    mkdirSync(destRoot, { recursive: true });
    for (const name of names) {
      const src = join(srcRoot, name);
      const dest = join(destRoot, name);
      if (existsSync(dest)) continue;
      try {
        symlinkSync(src, dest);
        n++;
      } catch {
        try {
          if (lstatSync(src).isDirectory()) continue;
          copyFileSync(src, dest);
          n++;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return n;
}

function ensureGrokExtraRuleDirs(home) {
  const toml = join(home, '.grok', 'config.toml');
  if (!existsSync(toml)) return false;
  let t = readFileSync(toml, 'utf8');
  if (!/extra_rule_dirs\s*=/.test(t)) return false;
  const want = [join(home, '.grok', 'rules'), join(home, '.claude', 'rules')];
  let changed = false;
  for (const d of want) {
    if (!existsSync(d)) continue;
    if (t.includes(`"${d}"`)) continue;
    t = t.replace(/extra_rule_dirs\s*=\s*\[/, (m) => `${m}\n    "${d}",`);
    changed = true;
  }
  if (changed) writeFileSync(toml, t);
  return changed;
}

function installClaudeHooks(home) {
  const dest = join(haDir(home), 'hooks', 'claude');
  mkdirSync(dest, { recursive: true });
  const srcDir = existsSync(join(haDir(home), 'hooks', 'claude', 'inject_ha.mjs'))
    ? join(haDir(home), 'hooks', 'claude')
    : existsSync(join(__dirname, '..', 'hooks', 'claude', 'inject_ha.mjs'))
      ? join(__dirname, '..', 'hooks', 'claude')
      : join(__dirname, '..', '..', 'hooks', 'claude');
  for (const f of ['inject_ha.mjs', 'inject_ha_prefix.mjs']) {
    const src = join(srcDir, f);
    if (!existsSync(src)) continue;
    const out = join(dest, f);
    if (src === out) continue;
    writeFileSync(out, readFileSync(src, 'utf8'));
    try {
      chmodSync(join(dest, f), 0o755);
    } catch {
      /* ignore */
    }
  }
}

export function syncAll(home = homedir()) {
  const haEnv = parseActiveEnv(home);
  const grokN = stampRulesTree(home, 'grok', '.grok/rules');
  const claudeN = stampRulesTree(home, 'claude', '.claude/rules');
  const kimiN = existsSync(join(home, '.kimi')) ? stampRulesTree(home, 'grok', '.kimi/rules') : 0;
  const fableN = existsSync(join(home, '.fable')) ? stampRulesTree(home, 'grok', '.fable/rules') : 0;
  const codexN = existsSync(join(home, '.codex')) ? stampRulesTree(home, 'grok', '.codex/rules') : 0;
  installClaudeHooks(home);
  const settings = syncClaudeSettings(home, haEnv);
  const codexConfig = syncCodexConfig(home, haEnv);
  const codexAgents = syncCodexAgents(home);
  const skills = linkSkills(home);
  const toml = ensureGrokExtraRuleDirs(home);
  log(
    `rules grok=${grokN} claude=${claudeN} kimi=${kimiN} fable=${fableN} codex=${codexN} settings=${settings} codex-config=${codexConfig} codex-agents=${codexAgents} skills=${skills} grok-toml=${toml} live=${haEnv.GROK_HARD_ALLOW_ACTIVE === '1'}`,
  );
  return { grokN, claudeN, kimiN, fableN, codexN, settings, codexConfig, codexAgents, skills, toml };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('sync.mjs')) {
  syncAll();
}
