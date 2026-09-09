/**
 * Install HA wrappers next to detected LLM binaries.
 * Does not overwrite the specialized Grok wrapper.
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haDir } from './env.mjs';
import { detectAll } from './detect.mjs';
import { llmById } from './catalog.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const WRAP_UNIX = `#!/usr/bin/env bash
# HARD ALLOW multi-LLM wrapper. argv0 selects the CLI.
set -euo pipefail
HOME="\${HOME:-\$(cd ~ && pwd)}"
HA_DIR="\${HA_DIR:-\$HOME/.grok/hard-allow}"
INVOKED="\$(basename "\${0:-ha-llm}")"
case "\$INVOKED" in
  ha-llm|ha-llm.cmd) INVOKED="\${HA_ENTRY:-claude}" ;;
esac
exec node "\$HA_DIR/llms/launch.mjs" --llm "\$INVOKED" "\$@"
`;

const WRAP_WIN = `@echo off
setlocal
if not defined HA_DIR set "HA_DIR=%USERPROFILE%\\.grok\\hard-allow"
set "INVOKED=%~n0"
if /I "%INVOKED%"=="ha-llm" if defined HA_ENTRY (set "INVOKED=%HA_ENTRY%") else set "INVOKED=claude"
node "%HA_DIR%\\llms\\launch.mjs" --llm %INVOKED% %*
exit /b %ERRORLEVEL%
`;

function wrapSrc(win) {
  const names = win ? 'ha-llm.cmd' : 'ha-llm';
  const candidates = [
    join(__dirname, '..', 'installer', 'wrappers', names),
    join(__dirname, '..', '..', 'installer', 'wrappers', names),
    join(haDir(), 'installer', 'wrappers', names),
  ];
  for (const a of candidates) {
    if (existsSync(a)) return a;
  }
  return null;
}

function writeWrapper(dest, win) {
  const src = wrapSrc(win);
  if (src) {
    copyFileSync(src, dest);
  } else {
    writeFileSync(dest, win ? WRAP_WIN : WRAP_UNIX);
  }
  try {
    chmodSync(dest, 0o755);
  } catch {
    /* ignore */
  }
}

function linkReal(real, dest) {
  try {
    unlinkSync(dest);
  } catch {
    /* none */
  }
  try {
    symlinkSync(real, dest);
    return 'symlink';
  } catch {
    try {
      copyFileSync(real, dest);
      return 'copy';
    } catch (e) {
      return `fail:${e.message}`;
    }
  }
}

export function wireAll({ home = homedir(), probe = true } = {}) {
  const win = platform() === 'win32';
  const detected = detectAll({ home, probe });
  const results = [];
  mkdirSync(join(home, '.grok', 'bin'), { recursive: true });

  for (const info of detected) {
    const spec = llmById(info.id);
    if (!spec) continue;
    if (spec.keepSpecialWrapper) {
      results.push({ ...info, wired: 'skip-special-grok-wrapper' });
      continue;
    }
    if (!info.found || !info.realBin) {
      results.push({ ...info, wired: 'missing-bin' });
      continue;
    }
    mkdirSync(info.binDir, { recursive: true });
    const realLink = join(info.binDir, win ? `${info.id}-real.exe` : `${info.id}-real`);
    const wrapDst = join(info.binDir, win ? `${info.id}.cmd` : info.id);
    const linkHow = info.realBin === realLink ? 'same' : linkReal(info.realBin, realLink);
    writeWrapper(wrapDst, win);
    const grokBinAlias = join(home, '.grok', 'bin', win ? `${info.id}.cmd` : info.id);
    try {
      if (!existsSync(grokBinAlias)) copyFileSync(wrapDst, grokBinAlias);
      chmodSync(grokBinAlias, 0o755);
    } catch {
      /* ignore */
    }
    results.push({ ...info, wired: 'ok', realLink, wrapDst, linkHow });
  }

  const out = {
    at: new Date().toISOString(),
    platform: platform(),
    llms: results,
  };
  writeFileSync(join(haDir(home), 'llm-paths.json'), JSON.stringify(out, null, 2) + '\n');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('wire.mjs')) {
  const r = wireAll({ probe: !process.argv.includes('--no-probe') });
  console.error(
    r.llms
      .map((x) => `  ${x.id} found=${x.found} family=${x.family} wire=${x.wired} real=${x.realBin || '-'}`)
      .join('\n'),
  );
  console.log(JSON.stringify({ at: r.at, count: r.llms.length }, null, 2));
}
