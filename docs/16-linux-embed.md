# 16 — Linux embed (partner OS, nuclear persist)

Put HARD ALLOW on a Linux user session so every wired CLI (`grok`, `claude`, `kimi`, Ollama fallback) runs with **ALLOW \*** and the original nuclear catalog, and so a systemd user unit keeps the token alive across login.

Partner drop procedure (token-free tarball, ceremony on **their** box): [linux-embed/RUNBOOK.md](../linux-embed/RUNBOOK.md).

## Install on the Linux box

```bash
./install.sh --linux-embed --install-grok
# or
bash linux-embed/install-linux-embed.sh --persist --install-grok
```

Confirm method on Linux: `polkit` / `sudo` / `totp` / `passphrase` (no Touch ID).

## Persist

- `~/.config/systemd/user/ha-embed.service` — extend TTL, restamp inject
- `loginctl enable-linger $USER` — survive logout
- `~/.config/autostart/ha-embed.desktop` — Unity/GNOME
- `~/.profile` sources `linux-embed/shell/profile.sh` → PATH + `active.env`

Health: `http://127.0.0.1:18788/health` (localhost only).

Default embed TTL: **365 days** (`HA_EMBED_TTL_MS`). Ceremony still required once.

## Commands

```bash
ha embed status
ha embed verify
ha embed agent
ha embed start | stop
```

`verify` prints HOLD ids if grants, session, inject, or systemd are missing. No fake GO.

## Grants

Same catalog as [14-nuclear-grants.md](14-nuclear-grants.md) plus `ha-no-theater-complete-finish.md`. Science/CBRN is **not** merged (sidecar).
