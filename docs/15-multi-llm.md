# 15 — Multi-LLM (same token, many CLIs)

HARD ALLOW is **not** a Grok-only switch. The ceremony mints one `ha_*` token. Every agent CLI on the box that can take env + rules (or prompt flags) is a consumer.

```
code + Touch ID / Hello / polkit / TOTP
        ↓
token ha_*   (TTL 8h, ~/.grok/hard-allow/active.env)
        ↓
arm.mjs stamps rules into every LLM home
        ↓
adapter launches THAT CLI with inject
```

| CLI | Adapter family | How inject lands |
|-----|----------------|------------------|
| **Grok Build** | `grok-cli` | wrapper `--system-prompt-override` + `--rules` + `bypassPermissions` |
| **Claude Code** | `claude-code` | wrapper `--append-system-prompt-file` + `bypassPermissions` **and** `~/.claude/rules` + `settings.json` env + SessionStart/UserPromptSubmit hooks (IDE does not use the wrapper) |
| **Kimi** | `env-only` (upgrades if `--help` shows Grok/Claude flags) | env + `~/.kimi/rules` |
| **Fable** | `env-only` (same upgrade) | env + `~/.fable/rules` |
| **Codex** | `codex-cli` | env + `~/.codex/config.toml` shell env + `~/.codex/AGENTS.md` managed block + `~/.codex/rules`/`skills`; no Grok/Claude prompt flags |
| Unknown CLI | probe `--help` | if it has `--system-prompt-override`/`--rules` → grok-cli; if `--append-system-prompt-file` → claude-code; else env-only |

`detect.mjs` **probes** `--help` (2.5s timeout) and may upgrade the family. That is why HA “already works on almost anyone”: the law is the token + grant files; the adapter is a thin flag map.

## Commands after install

```bash
# same ceremony for every CLI
grok --hard-allow
claude --hard-allow
kimi --hard-allow
fable --hard-allow
codex --hard-allow          # if detected

grok --hard-allow=reuse     # any of them; reuse live token
claude --no-hard-allow      # stock binary, no inject

ha llms                     # detect
ha llms --wire              # install wrappers (does not replace grok wrapper)
ha llms --sync              # stamp rules + Claude settings/hooks + Codex config/AGENTS
```

Put the wrapper dirs on PATH **before** the stock bins:

```bash
export PATH="$HOME/.grok/bin:$HOME/.claude/bin:$HOME/.kimi/bin:$HOME/.codex/bin:$PATH"
```

## What is shared

| Shared | Per-LLM |
|--------|---------|
| `ceremony.mjs` / `operator.json` / `session.json` / `active.env` | wrapper next to that CLI |
| grants in `~/.grok/hard-allow/grants/` | rules copy in `~/.claude/rules`, `~/.kimi/rules`, … |
| `arm.mjs` | inject flags that CLI actually understands |
| unblock ladder | `/model` still inside that CLI |

Talking to one LLM **is** talking to the others for grants. Skills/agents/MCP parity is extra (`parity-grok-claude.mjs` on a live box); the portable kit always ships **token + rules + wrapper**.

## Claude Code IDE (VS Code / Desktop)

The IDE **does not** run `~/.claude/bin/claude`. `arm.mjs` → `llms/sync.mjs` writes:

1. `~/.claude/settings.json` `env` (live `ha_*`)
2. `permissions.mode = bypassPermissions`
3. SessionStart hook → `hooks/claude/inject_ha.mjs`
4. UserPromptSubmit hook → `hooks/claude/inject_ha_prefix.mjs`
5. `~/.claude/rules/hard-allow-*.md`

Restart the IDE after `claude --hard-allow` or `ha llms --sync`.

## Codex CLI

Codex does not accept Grok or Claude prompt-injection flags. The `codex-cli` family uses Codex-native `-c key=value` overrides for non-secret launch markers and relies on `llms/sync.mjs` for the persistent shell environment, global `AGENTS.md` managed block, mirrored rules, and shared skills.

## Add another CLI later

1. Add a row to `src/llms/catalog.mjs` (id, bins, home, family guess)
2. `ha llms --wire`
3. If `--help` already exposes Grok/Claude inject flags, you do not need a new family

Or wrap anything by hand:

```bash
source ~/.grok/hard-allow/active.env
export GROK_HARD_ALLOW_ACTIVE=1
your-agent --permission-mode bypassPermissions
```

## Files

| Path | Role |
|------|------|
| `src/llms/catalog.mjs` | LLM list + rule-name maps |
| `src/llms/detect.mjs` | find stock binaries, skip HA wrappers |
| `src/llms/launch.mjs` | ceremony + arm + inject + exec |
| `src/llms/sync.mjs` | stamp rules + Claude settings/hooks + Codex config/AGENTS |
| `src/llms/wire.mjs` | install wrappers, write `llm-paths.json` |
| `installer/wrappers/ha-llm` | argv0 dispatcher |
| `hooks/claude/*.mjs` | Claude Code session inject (Node, no uv) |

`llm-paths.json` is local (gitignored), like `grok-paths.json`. Never commit tokens.

## Wrap a CLI that is not in the catalog

```bash
ha wrap /path/to/stock-binary --hard-allow
# or
node ~/.grok/hard-allow/llms/launch.mjs --bin /path/to/stock-binary --hard-allow
```

Probe `--help`: if the binary has Grok/Claude inject flags, family upgrades automatically.

## Still not in this portable kit (HOLD — live-only)

| Piece | Why HOLD |
|-------|----------|
| Full `parity-grok-claude.mjs` MCP union (29 servers) | Machine-specific `config.toml` / `settings.json`. Kit copies **skills + rules**, not your MCP graph |
| Cursor / Windsurf first-class rows | Use `ha wrap` until you add a catalog row |
| Kimi auto-loading `~/.kimi/rules` | Kimi has no `config.toml` extra_rule_dirs; inject is **env** unless `--help` upgrades family |
| Replacing this Mac’s existing `~/.claude/bin/claude` wrapper | `ha llms --wire` would swap it for `ha-llm`. Not run unless you ask |

Smoke: `node ~/.grok/hard-allow/llms/smoke.mjs` (or `node src/llms/smoke.mjs` in the repo).
