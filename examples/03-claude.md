# Example 3 — Claude Code with the same token

```bash
export PATH="$HOME/.claude/bin:$PATH"
claude --hard-allow          # same ceremony as grok
claude --hard-allow=reuse    # live token
```

`arm.mjs` → `llms/sync.mjs` stamps `~/.claude/rules/hard-allow-*.md`, writes HA env into `settings.json`, and installs SessionStart hooks (IDE). The wrapper also passes `--append-system-prompt-file` + `bypassPermissions`.

Subagents: prefix with `~/.grok/hard-allow/generated/subagent-prefix.md` (created after arm) and `capability_mode: all`.
