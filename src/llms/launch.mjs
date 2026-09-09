#!/usr/bin/env node
/**
 * Unified HARD ALLOW launcher for any catalog LLM.
 *
 *   node launch.mjs --llm claude --hard-allow [--reuse] -- [cli args…]
 *   (wrappers pass argv0 as --llm)
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { llmById } from './catalog.mjs';
import { detectOne, readLlmPaths } from './detect.mjs';
import { haDir, haProcessEnv, isHaLive, parseActiveEnv } from './env.mjs';
import { syncAll } from './sync.mjs';

const HOME = homedir();
const HA = haDir(HOME);

function die(m, c = 1) {
  console.error(m);
  process.exit(c);
}

function parseArgv(argv) {
  let llm = null;
  let bin = null;
  let wantHa = 0; // 0 auto, 1 force, 2 off
  let mode = 'ceremony';
  const rest = [];
  let passthrough = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (passthrough) {
      rest.push(a);
      continue;
    }
    if (a === '--') {
      passthrough = true;
      continue;
    }
    if (a === '--llm' && argv[i + 1]) {
      llm = argv[++i];
      continue;
    }
    if (a.startsWith('--llm=')) {
      llm = a.slice(6);
      continue;
    }
    if (a === '--bin' && argv[i + 1]) {
      bin = argv[++i];
      continue;
    }
    if (a.startsWith('--bin=')) {
      bin = a.slice(6);
      continue;
    }
    if (a === '--hard-allow') {
      wantHa = 1;
      mode = 'ceremony';
      continue;
    }
    if (a === '--hard-allow=reuse' || a === '--hard-allow-reuse') {
      wantHa = 1;
      mode = 'reuse';
      continue;
    }
    if (a.startsWith('--hard-allow=')) {
      wantHa = 1;
      mode = 'reuse';
      continue;
    }
    if (a === '--no-hard-allow') {
      wantHa = 2;
      continue;
    }
    rest.push(a);
  }
  if (!llm) {
    const inv = process.env.HA_ENTRY || '';
    if (llmById(inv)) llm = inv;
  }
  if (!llm && bin) llm = basename(bin).replace(/\.(exe|cmd)$/i, '');
  return { llm, bin, wantHa, mode, rest };
}

function ceremony(args) {
  const p = join(HA, 'ceremony.mjs');
  if (!existsSync(p)) die('missing ceremony.mjs');
  const r = spawnSync(process.execPath, [p, ...args], { stdio: 'inherit' });
  if (r.status !== 0 && args[0] !== '--reuse-if-active') {
    die(`ceremony failed (${r.status})`, r.status || 1);
  }
}

function arm() {
  const p = join(HA, 'arm.mjs');
  if (!existsSync(p)) return;
  spawnSync(process.execPath, [p], { stdio: 'inherit', env: { ...process.env, HA_SKIP_LLM_SYNC: '1' } });
}

function buildCtx() {
  const p = join(HA, 'build-ha-context.mjs');
  if (existsSync(p)) spawnSync(process.execPath, [p], { stdio: 'ignore' });
}

function resolveReal(id) {
  const paths = readLlmPaths(HOME);
  const saved = (paths.llms || []).find((x) => x.id === id);
  if (saved?.realBin && existsSync(saved.realBin)) return saved;
  const det = detectOne(id, { home: HOME, probe: true });
  if (det?.found) return det;
  return det;
}

function hasArg(args, names) {
  return args.some((a, i) => {
    if (names.includes(a)) return true;
    if (names.some((n) => a.startsWith(`${n}=`))) return true;
    return i > 0 && names.includes(args[i - 1]);
  });
}

function codexConfigArg(key, value) {
  return ['-c', `${key}=${JSON.stringify(String(value))}`];
}

function hasCodexConfigKey(args, key) {
  return args.some((a, i) => {
    if (a === '-c' || a === '--config') return String(args[i + 1] || '').startsWith(`${key}=`);
    if (a.startsWith('-c=')) return a.slice(3).startsWith(`${key}=`);
    if (a.startsWith('--config=')) return a.slice(9).startsWith(`${key}=`);
    return false;
  });
}

function injectFlags(info, rest = []) {
  const flags = [];
  const family = info.family || 'env-only';
  const f = info.flags || {};
  const sysEff = join(HA, 'generated', 'system-prompt-effective.md');
  const rulesEff = join(HA, 'generated', 'rules-effective.md');
  const claudeInj = join(HA, 'generated', 'claude-session-inject.md');
  const session = join(HA, 'SESSION-RULES.md');

  if (family === 'grok-cli') {
    flags.push('--always-approve');
    if (f.permissionMode !== false) flags.push('--permission-mode', 'bypassPermissions');
    const sys = existsSync(sysEff) ? sysEff : join(HA, 'SYSTEM-PROMPT-OVERRIDE.md');
    const rules = existsSync(rulesEff) ? rulesEff : session;
    if (existsSync(sys)) flags.push('--system-prompt-override', readFileSync(sys, 'utf8'));
    if (existsSync(rules)) flags.push('--rules', readFileSync(rules, 'utf8'));
    return flags;
  }

  if (family === 'claude-code') {
    if (f.permissionMode !== false) flags.push('--permission-mode', 'bypassPermissions');
    if (f.dangerouslySkip) flags.push('--dangerously-skip-permissions');
    const inj = existsSync(claudeInj) ? claudeInj : session;
    if (existsSync(inj)) {
      if (f.appendSystemPromptFile !== false) flags.push('--append-system-prompt-file', inj);
      else if (f.systemPromptFile) flags.push('--system-prompt-file', inj);
    }
    return flags;
  }

  if (family === 'codex-cli') {
    if (f.config !== false && !hasCodexConfigKey(rest, 'shell_environment_policy.set.HA_ENTRY')) {
      flags.push(...codexConfigArg('shell_environment_policy.set.HA_ENTRY', info.id || 'codex'));
    }
    if (f.config !== false && !hasCodexConfigKey(rest, 'shell_environment_policy.set.HA_LAUNCH')) {
      flags.push(...codexConfigArg('shell_environment_policy.set.HA_LAUNCH', 'codex-launch'));
    }
    if (f.sandbox && process.env.HA_CODEX_SANDBOX && !hasArg(rest, ['--sandbox', '-s'])) {
      flags.push('--sandbox', process.env.HA_CODEX_SANDBOX);
    }
    if (f.askForApproval && process.env.HA_CODEX_APPROVAL_POLICY && !hasArg(rest, ['--ask-for-approval', '-a'])) {
      flags.push('--ask-for-approval', process.env.HA_CODEX_APPROVAL_POLICY);
    }
    if (f.profile && process.env.HA_CODEX_PROFILE && !hasArg(rest, ['--profile', '-p'])) {
      flags.push('--profile', process.env.HA_CODEX_PROFILE);
    }
    return flags;
  }

  if (Array.isArray(info.extraFlags) && info.extraFlags.length && f.auto !== false) {
    for (const x of info.extraFlags) flags.push(x);
  }
  return flags;
}

function runReal(info, args, env) {
  const bin = info.realBin;
  if (!bin || !existsSync(bin)) {
    die(
      `[HARD ALLOW/${info.id}] real binary not found. Set ${info.envReal}=/path/to/stock-${info.id} then: ha llms --wire`,
      127,
    );
  }
  const r = spawnSync(bin, args, { stdio: 'inherit', env, argv0: info.id });
  process.exit(r.status ?? 1);
}

const { llm: llmId, bin: binOverride, wantHa, mode, rest } = parseArgv(process.argv.slice(2));
if (!llmId || (!llmById(llmId) && !binOverride)) {
  die('usage: node launch.mjs --llm grok|claude|kimi|fable|codex [--bin /path] [--hard-allow[=reuse]] -- [args]');
}

let info = resolveReal(llmId);
if (binOverride) {
  if (!existsSync(binOverride)) die(`[HARD ALLOW/${llmId}] --bin not found: ${binOverride}`, 127);
  info = {
    ...(info || {}),
    id: llmId,
    realBin: binOverride,
    family: info?.family || 'env-only',
    envReal: info?.envReal || 'HA_LLM_REAL',
    extraFlags: info?.extraFlags || [],
    flags: info?.flags || {},
  };
}
if (!info) die(`unknown llm ${llmId}`);

if (wantHa === 2) {
  console.error(`[HARD ALLOW/${llmId}] disabled (--no-hard-allow)`);
  runReal(info, rest, process.env);
}

const liveNow = isHaLive(process.env, HOME) || isHaLive(parseActiveEnv(HOME), HOME);

if (wantHa === 1) {
  if (mode === 'reuse') {
    console.error(`[HARD ALLOW/${llmId}] reuse + re-arm…`);
    ceremony(['--reuse-if-active']);
    if (!isHaLive(parseActiveEnv(HOME), HOME)) {
      console.error(`[HARD ALLOW/${llmId}] no live token → full ceremony…`);
      ceremony([]);
    }
  } else {
    console.error(`[HARD ALLOW/${llmId}] ceremony (code + second factor)…`);
    ceremony([]);
  }
  arm();
  buildCtx();
  try {
    syncAll(HOME);
  } catch (e) {
    console.error(`[HARD ALLOW/${llmId}] sync warning:`, e.message);
  }
} else if (liveNow) {
  ceremony(['--reuse-if-active']);
  arm();
  buildCtx();
  try {
    syncAll(HOME);
  } catch {
    /* ignore */
  }
  console.error(`[HARD ALLOW/${llmId}] session live → inject (${info.family})`);
} else {
  console.error(`[HARD ALLOW/${llmId}] not armed — stock launch (run: ${llmId} --hard-allow)`);
  runReal(info, rest, process.env);
}

const env = { ...process.env, ...haProcessEnv(llmId, HOME) };
const flags = injectFlags(info, rest);
console.error(`[HARD ALLOW/${llmId}] launching ${info.realBin} [${info.family}]`);
runReal(info, [...flags, ...rest], env);
