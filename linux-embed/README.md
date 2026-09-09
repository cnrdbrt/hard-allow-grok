# Linux embed

Always-on HARD ALLOW (nuclear grants, ALLOW *) on a Linux user session.

```bash
# from this repo, on the Linux box
chmod +x linux-embed/install-linux-embed.sh
bash linux-embed/install-linux-embed.sh --persist --install-grok
```

Full procedure: **[RUNBOOK.md](RUNBOOK.md)**

| Command | Meaning |
|---------|---------|
| `ha embed status` | redacted session + health |
| `ha embed verify` | GO/HOLD from disk + systemd |
| `ha embed agent` | launch wired Grok/Claude/Ollama with inject |
| `ha embed start` | enable systemd user unit |
| `ha embed stop` | disable unit (does not `--clear` token) |

Build a token-free drop tarball on macOS:

```bash
bash linux-embed/make-drop.sh
```
