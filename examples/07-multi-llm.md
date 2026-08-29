# Example 7 — same token, Grok + Claude + Kimi

```bash
export PATH="$HOME/.grok/bin:$HOME/.claude/bin:$HOME/.kimi/bin:$PATH"

# once per TTL
grok --hard-allow
# …or claude --hard-allow / kimi --hard-allow — same ceremony

# later, no Touch ID spam
claude --hard-allow=reuse
kimi --hard-allow=reuse

ha llms
ha llms --sync     # refresh ~/.claude/rules + settings.json hooks
```

Claude Code **IDE**: restart the window after arm so SessionStart picks up `settings.json` env. The TUI wrapper is `~/.claude/bin/claude`.
