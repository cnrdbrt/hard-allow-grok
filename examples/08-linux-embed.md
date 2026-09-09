# Example 8 — Embed HARD ALLOW on partner Linux

On the Mac, build a token-free drop:

```bash
bash linux-embed/make-drop.sh
scp linux-embed/dist/ha-linux-embed-*.tgz khaled@PARTNER:/tmp/
```

On Ubuntu (partner user, e.g. `khaled`):

```bash
sudo apt-get install -y nodejs tar
mkdir -p ~/ha-drop && tar -xzf /tmp/ha-linux-embed-*.tgz -C ~/ha-drop
cd ~/ha-drop/ha-linux-embed
bash linux-embed/install-linux-embed.sh --persist --install-grok
```

Ceremony: your/their code + polkit/sudo. Then:

```bash
export PATH="$HOME/.grok/bin:$HOME/.local/bin:$PATH"
ha embed verify
curl -fsS http://127.0.0.1:18788/health
ha embed agent
```

See [docs/16-linux-embed.md](../docs/16-linux-embed.md) and [linux-embed/RUNBOOK.md](../linux-embed/RUNBOOK.md).
