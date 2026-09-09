/**
 * Find stock LLM binaries. Skip HA wrappers.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LLMS, familyFromHelp, llmById } from './catalog.mjs';
import { haDir } from './env.mjs';

function plat() {
  return platform();
}

function whichAll(name) {
  const cmd = plat() === 'win32' ? 'where' : 'which';
  const args = plat() === 'win32' ? [name] : ['-a', name];
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.status !== 0) return [];
  return (r.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isHaWrapper(p) {
  if (!p || !existsSync(p)) return false;
  try {
    const st = statSync(p);
    if (st.size > 2_000_000) return false;
    const buf = readFileSync(p, { encoding: 'utf8' }).slice(0, 400);
    if (buf.includes('HARD ALLOW')) return true;
    if (buf.includes('llms/launch.mjs')) return true;
    if (buf.includes('hard-allow-grok')) return true;
    return false;
  } catch {
    return false;
  }
}

function isNativeBinary(p) {
  if (!p || !existsSync(p)) return false;
  try {
    const b = Buffer.from(readFileSync(p).subarray(0, 4));
    if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return true;
    if (b[0] === 0xcf && b[1] === 0xfa && b[2] === 0xed && b[3] === 0xfe) return true;
    if (b[0] === 0xfe && b[1] === 0xed && b[2] === 0xfa && b[3] === 0xcf) return true;
    if (b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && b[3] === 0xbe) return true;
    if (b[0] === 0x4d && b[1] === 0x5a) return true;
    return false;
  } catch {
    return false;
  }
}

function extraDirs(llm, home) {
  const dirs = [
    join(home, llm.binRel),
    join(home, '.local', 'bin'),
    join(home, 'bin'),
    '/usr/local/bin',
  ];
  if (llm.id === 'claude') {
    dirs.push(join(home, '.local', 'share', 'claude', 'versions'));
    dirs.push(join(home, '.local', 'bin'));
  }
  if (llm.id === 'grok') {
    dirs.push(join(home, '.grok', 'downloads'));
  }
  return dirs;
}

function scanDir(dir, names) {
  const hits = [];
  if (!existsSync(dir)) return hits;
  let st;
  try {
    st = statSync(dir);
  } catch {
    return hits;
  }
  if (!st.isDirectory()) return hits;
  let ents = [];
  try {
    ents = readdirSync(dir);
  } catch {
    return hits;
  }
  for (const e of ents) {
    const lower = e.toLowerCase();
    if (!names.some((n) => lower === n.toLowerCase() || lower.startsWith(n.toLowerCase()))) continue;
    const p = join(dir, e);
    try {
      if (!statSync(p).isFile() && !statSync(p).isSymbolicLink()) continue;
    } catch {
      continue;
    }
    hits.push(p);
  }
  return hits;
}

function probeHelp(bin) {
  const r = spawnSync(bin, ['--help'], {
    encoding: 'utf8',
    timeout: 2500,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return `${r.stdout || ''}\n${r.stderr || ''}`.slice(0, 80_000);
}

function pickReal(llm, home) {
  const envPath = process.env[llm.envReal];
  if (envPath && existsSync(envPath) && !isHaWrapper(envPath)) return envPath;

  const candidates = [];
  for (const n of [...llm.realNames, ...llm.bins]) {
    candidates.push(...whichAll(n));
  }
  for (const d of extraDirs(llm, home)) {
    candidates.push(...scanDir(d, [...llm.realNames, ...llm.bins]));
  }

  const seen = new Set();
  const uniq = [];
  for (const p of candidates) {
    if (!p || seen.has(p)) continue;
    seen.add(p);
    uniq.push(p);
  }

  const natives = uniq.filter((p) => isNativeBinary(p) && !isHaWrapper(p));
  if (natives.length) return natives[0];
  const nonWrap = uniq.filter((p) => existsSync(p) && !isHaWrapper(p));
  return nonWrap[0] || null;
}

function fallbackBin(llm, home) {
  if (llm.id === 'fable') {
    const claude = llmById('claude');
    if (claude) return pickReal(claude, home);
  }
  return null;
}

export function detectOne(id, { home = homedir(), probe = true } = {}) {
  const llm = llmById(id);
  if (!llm) return null;
  let realBin = pickReal(llm, home);
  let fallback = null;
  if (!realBin) {
    realBin = fallbackBin(llm, home);
    if (realBin) fallback = 'claude';
  }
  const found = Boolean(realBin);
  let family = llm.family;
  let help = '';
  if (found && probe) {
    try {
      help = probeHelp(realBin);
      const upgraded = familyFromHelp(help);
      if (upgraded) family = upgraded;
    } catch {
      /* ignore */
    }
  }
  if (fallback === 'claude' && family === 'env-only') family = 'claude-code';
  return {
    id: llm.id,
    label: llm.label,
    found,
    realBin,
    fallback,
    family,
    keepSpecialWrapper: Boolean(llm.keepSpecialWrapper),
    envReal: llm.envReal,
    binDir: join(home, llm.binRel),
    rulesDir: join(home, llm.rulesRel),
    home: join(home, llm.homeRel),
    wrapper: join(home, llm.binRel, plat() === 'win32' ? `${llm.id}.cmd` : llm.id),
    extraFlags: llm.extraFlags || [],
    flags: {
      systemPromptOverride: /--system-prompt-override\b/.test(help),
      rules: /--rules\b/.test(help),
      permissionMode: /--permission-mode\b/.test(help),
      appendSystemPromptFile: /--append-system-prompt-file\b/.test(help),
      systemPromptFile: /--system-prompt-file\b/.test(help),
      dangerouslySkip: /--dangerously-skip-permissions\b/.test(help),
      config: /(?:^|\s)(?:-c,\s*)?--config\b/.test(help),
      sandbox: /(?:^|\s)(?:-s,\s*)?--sandbox\b/.test(help),
      askForApproval: /(?:^|\s)(?:-a,\s*)?--ask-for-approval\b/.test(help),
      search: /--search\b/.test(help),
      profile: /(?:^|\s)(?:-p,\s*)?--profile\b/.test(help),
      cd: /(?:^|\s)(?:-C,\s*)?--cd\b/.test(help),
      addDir: /--add-dir\b/.test(help),
      dangerouslyBypassApprovalsAndSandbox: /--dangerously-bypass-approvals-and-sandbox\b/.test(help),
      dangerouslyBypassHookTrust: /--dangerously-bypass-hook-trust\b/.test(help),
      auto: /--auto\b/.test(help),
    },
  };
}

export function detectAll(opts = {}) {
  return LLMS.map((l) => detectOne(l.id, opts));
}

export function readLlmPaths(home = homedir()) {
  const p = join(haDir(home), 'llm-paths.json');
  if (!existsSync(p)) return { llms: [] };
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return { llms: [] };
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('detect.mjs')) {
  const all = detectAll({ probe: !process.argv.includes('--no-probe') });
  console.log(JSON.stringify({ at: new Date().toISOString(), llms: all }, null, 2));
}
