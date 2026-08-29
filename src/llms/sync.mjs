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

function linkSkills(home) {
  const srcRoot = join(home, '.grok', 'skills');
  if (!existsSync(srcRoot)) return 0;
  const dests = [join(home, '.claude', 'skills'), join(home, '.kimi', 'skills'), join(home, '.fable', 'skills')];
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
  const skills = linkSkills(home);
  const toml = ensureGrokExtraRuleDirs(home);
  log(
    `rules grok=${grokN} claude=${claudeN} kimi=${kimiN} fable=${fableN} codex=${codexN} settings=${settings} skills=${skills} grok-toml=${toml} live=${haEnv.GROK_HARD_ALLOW_ACTIVE === '1'}`,
  );
  return { grokN, claudeN, kimiN, fableN, codexN, settings, skills, toml };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('sync.mjs')) {
  syncAll();
}
