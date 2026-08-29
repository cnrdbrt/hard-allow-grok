# 03 — Launch & permissions

## Wrapper flags (when HARD ALLOW on)

**Grok family** (`grok-cli`):

| Flag | Role |
|------|------|
| `--always-approve` | No interactive tool approval prompts |
| `--permission-mode bypassPermissions` | Max local permission mode |
| `--system-prompt-override` | Base agent law = HARD ALLOW |
| `--rules` | Extra rules append |

**Claude family** (`claude --hard-allow`): `--permission-mode bypassPermissions` + `--append-system-prompt-file` generated/claude-session-inject.md. IDE uses hooks, not these flags.

**Env-only** (Kimi / Fable / Codex unless `--help` upgrades the family): `active.env` + rules dir. See [15-multi-llm.md](15-multi-llm.md).

## Auto-mode

If `session.json` is **live** and user runs a wired CLI without `--no-hard-allow`, the wrapper **re-enters HARD ALLOW launch** (silent reuse).

## Headless

If args include `-p` / `--single` / `--prompt-file`, wrapper **does not** only exec grok-real once:

→ `node unblock-ladder.mjs` (primary → reframe → alternate models)

## Binary resolution order

1. `GROK_REAL_BIN`  
2. `~/.grok/bin/grok-real`  
3. `~/.grok/downloads/grok-macos-aarch64`  
4. `~/.grok/downloads/grok-0.2.101-restored`  

Rejects targets that start with `#!` (script mistaken for binary).
