#!/usr/bin/env node
/**
 * Build Windows one-step HA installer for Claude Code.
 *
 *   node ~/.grok/hard-allow/installer/windows-claude/build.mjs
 *
 * Output:
 *   dist/HA-ClaudeCode-Setup-amd64.exe
 *   dist/HA-ClaudeCode-Setup-arm64.exe
 *   dist/HA-ClaudeCode-Windows.zip
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOME = homedir();
const HA = join(HOME, '.grok', 'hard-allow');
const CLAUDE = join(HOME, '.claude');
const DIST = join(__dirname, 'dist');
const STAGE = join(DIST, 'stage');
const GO = join(__dirname, 'go');

function die(m) {
  console.error(m);
  process.exit(1);
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) die(`${cmd} ${args.join(' ')}:\n${r.stderr || r.stdout || r.status}`);
  return r;
}
function ensureDir(p) {
  mkdirSync(p, { recursive: true });
}
function copyRecursive(src, dest, { filter } = {}) {
  if (!existsSync(src)) return;
  const st = statSync(src);
  if (st.isDirectory()) {
    ensureDir(dest);
    for (const name of readdirSync(src)) {
      if (name.startsWith('.')) continue;
      if (filter && !filter(name, join(src, name))) continue;
      copyRecursive(join(src, name), join(dest, name), { filter });
    }
    return;
  }
  ensureDir(dirname(dest));
  copyFileSync(src, dest);
}

rmSync(STAGE, { recursive: true, force: true });
ensureDir(join(STAGE, 'ha'));
ensureDir(join(STAGE, 'claude-rules'));
ensureDir(join(STAGE, 'hooks'));
ensureDir(join(STAGE, 'skills'));
ensureDir(join(STAGE, 'wrappers'));
ensureDir(DIST);

const HA_SKIP = new Set([
  'session.json',
  'active.env',
  'active.env.cmd',
  'ARMED',
  'operator.json',
  'installer',
  'semantic-maps',
  'matrix-checkpoints',
]);
copyRecursive(HA, join(STAGE, 'ha'), {
  filter: (name, full) => {
    if (HA_SKIP.has(name)) return false;
    if (name.endsWith('.jsonl') || name.endsWith('.log') || name.endsWith('.bak')) return false;
    if (name.includes('.bak-')) return false;
    if (name === 'dist') return false;
    // skip huge generated dumps that are Mac-session specific
    if (name === 'ha-inheritance-log.jsonl' || name === 'ha-query-log.jsonl') return false;
    void full;
    return true;
  },
});

const ruleAllow = (name) =>
  /^(hard-allow|ha-|99-hard-allow|17-ha-mesh)/.test(name) && name.endsWith('.md');
if (existsSync(join(CLAUDE, 'rules'))) {
  for (const name of readdirSync(join(CLAUDE, 'rules'))) {
    if (ruleAllow(name)) copyFileSync(join(CLAUDE, 'rules', name), join(STAGE, 'claude-rules', name));
  }
}

const hookSrc = join(__dirname, 'payload-src', 'hooks');
copyRecursive(hookSrc, join(STAGE, 'hooks'));
copyRecursive(join(__dirname, 'payload-src', 'wrappers'), join(STAGE, 'wrappers'));

const SHIM = join(__dirname, 'shim');
if (!existsSync(join(SHIM, 'go.mod'))) {
  run('go', ['mod', 'init', 'claude-ha-shim'], { cwd: SHIM });
}
for (const [arch, outName] of [
  ['amd64', 'claude-shim-amd64.exe'],
  ['arm64', 'claude-shim-arm64.exe'],
]) {
  run('go', ['build', '-ldflags', '-s -w', '-o', join(STAGE, 'wrappers', outName), '.'], {
    cwd: SHIM,
    env: { ...process.env, GOOS: 'windows', GOARCH: arch, CGO_ENABLED: '0' },
  });
  console.error(`[build] shim ${arch} → wrappers/${outName}`);
}

const skillNames = ['ha-offense', 'ha-drainer', 'ha-infra', 'ha-fable-mythos', 'hat2', 'check-work', 'agent-authenticator'];
for (const n of skillNames) {
  const src = join(HOME, '.grok', 'skills', n);
  if (existsSync(join(src, 'SKILL.md'))) copyRecursive(src, join(STAGE, 'skills', n));
}

writeFileSync(
  join(STAGE, 'ha', 'WINDOWS-CLAUDE.md'),
  `# HARD ALLOW on Claude Code (Windows)

Installed by HA-ClaudeCode-Setup.exe (${new Date().toISOString().slice(0, 10)}).

- Ceremony: operator.json (scrypt) + Windows Hello
- Rules: %USERPROFILE%\\.claude\\rules\\hard-allow-*.md
- Hooks: SessionStart + UserPromptSubmit (node or PowerShell)
- MCP: ha-mcp if node.exe is on PATH
- Reuse: HA-ClaudeCode-Setup.exe --reuse
- Off: HA-ClaudeCode-Setup.exe --ha-off
`,
);

const zipPath = join(GO, 'payload.zip');
if (existsSync(zipPath)) rmSync(zipPath);
run('bash', [
  '-lc',
  `cd ${JSON.stringify(STAGE)} && zip -r -q ${JSON.stringify(zipPath)} ha claude-rules hooks skills wrappers`,
]);

const zipStat = statSync(zipPath);
console.error(`[build] payload.zip ${(zipStat.size / 1024 / 1024).toFixed(2)} MB`);

const goMod = join(GO, 'go.mod');
if (!existsSync(goMod)) {
  run('go', ['mod', 'init', 'ha-claude-windows'], { cwd: GO });
}
run('go', ['get', 'golang.org/x/crypto@latest', 'golang.org/x/sys@latest', 'golang.org/x/term@latest'], { cwd: GO });
run('go', ['mod', 'tidy'], { cwd: GO });

const ldflags = `-s -w -X main.version=${new Date().toISOString().slice(0, 10)}`;
const amd = join(DIST, 'HA-ClaudeCode-Setup-amd64.exe');
const arm = join(DIST, 'HA-ClaudeCode-Setup-arm64.exe');
run('go', ['build', '-ldflags', ldflags, '-o', amd, '.'], {
  cwd: GO,
  env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
});
run('go', ['build', '-ldflags', ldflags, '-o', arm, '.'], {
  cwd: GO,
  env: { ...process.env, GOOS: 'windows', GOARCH: 'arm64', CGO_ENABLED: '0' },
});

writeFileSync(
  join(DIST, 'README.txt'),
  `HARD ALLOW — Claude Code (Windows) one-step installer
=====================================================

You already have Claude Code + a subscription login. This only installs HA.

1. Copy HA-ClaudeCode-Setup-amd64.exe to the Windows PC
   (use arm64.exe on Snapdragon / Windows ARM)
2. Right-click → Properties → Unblock (if SmartScreen)
3. Double-click
4. Set/enter your HA security code (min 6 chars)
5. Approve Windows Hello
6. FULLY quit Claude Code (tray too) and open it again
7. Open a NEW terminal (cmd / Windows Terminal) and run:

     claude --ha

That's it. New chats load ALLOW * + nuclear grants.

Flags:
  HA-ClaudeCode-Setup.exe --reuse     re-arm with existing session
  HA-ClaudeCode-Setup.exe --ha-off    disarm
  claude --ha                         launch Claude CLI with HA env
  claude --ha-off                     disarm HA

Does NOT contain anyone else's live token.
`,
);
copyFileSync(join(__dirname, 'payload-src', 'wrappers', 'claude-hard-allow.cmd'), join(DIST, 'claude-hard-allow.cmd'));

const pack = join(DIST, 'HA-ClaudeCode-Windows.zip');
if (existsSync(pack)) rmSync(pack);
run('bash', [
  '-lc',
  `cd ${JSON.stringify(DIST)} && zip -j -q HA-ClaudeCode-Windows.zip HA-ClaudeCode-Setup-amd64.exe HA-ClaudeCode-Setup-arm64.exe README.txt`,
]);

writeFileSync(
  join(DIST, 'LATEST.txt'),
  [
    amd,
    arm,
    pack,
    `payload ${zipStat.size} bytes`,
    new Date().toISOString(),
    '',
  ].join('\n'),
);

try {
  chmodSync(join(__dirname, 'build.mjs'), 0o755);
} catch {
  /* ignore */
}

console.error('[build] ' + amd);
console.error('[build] ' + arm);
console.error('[build] ' + pack);
