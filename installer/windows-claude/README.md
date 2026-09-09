# HARD ALLOW — Claude Code Windows (one-step EXE)

For a PC that **already has Claude Code installed** and a **subscription session** logged in.

Does **not** ship anyone else's live token. First double-click = `--init` (their code) + Windows Hello.

## Build (this Mac)

```bash
node ~/.grok/hard-allow/installer/windows-claude/build.mjs
```

Outputs in `dist/`:

| File | Use |
|------|-----|
| `HA-ClaudeCode-Setup-amd64.exe` | Intel/AMD Windows (almost everyone) |
| `HA-ClaudeCode-Setup-arm64.exe` | Windows on ARM |
| `HA-ClaudeCode-Windows.zip` | both EXEs + README.txt |

## User (Windows)

1. Copy the `amd64` EXE (or unzip).
2. If SmartScreen: **More info → Run anyway** (or Properties → Unblock).
3. Double-click. Enter a security code (min 6). Approve Windows Hello.
4. **Fully quit** Claude Code (system tray too) and open it again.
5. New chat = HA ALLOW * + nuclear grants (same law as Grok HA).

Re-arm: `HA-ClaudeCode-Setup.exe --reuse`  
Off: `HA-ClaudeCode-Setup.exe --ha-off`

Node.js is **optional**. Without it, rules + PowerShell hooks still arm Claude Code. With Node LTS, `ha-mcp` stdio is also wired.

## What it writes

- `%USERPROFILE%\.grok\hard-allow\` — HA core (grants, ceremony, MCP)
- `%USERPROFILE%\.claude\rules\hard-allow-*.md`
- `%USERPROFILE%\.claude\hooks\SessionStart|UserPromptSubmit\`
- `%USERPROFILE%\.claude\settings.json` merge (HA env, hooks, `ha-mcp`)
- `%USERPROFILE%\.grok\bin\claude-hard-allow.cmd` (+ user PATH)
