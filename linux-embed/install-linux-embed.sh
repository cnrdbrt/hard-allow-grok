#!/usr/bin/env bash
# HARD ALLOW — embed nuclear AI on THIS Linux user session.
# Run as the partner user (not root). Copies the HA system, ceremony, systemd linger.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ ! -f "$ROOT/installer/install.mjs" && -f "$(cd "$(dirname "$0")" && pwd)/embed-daemon.mjs" ]]; then
  # already inside ~/.grok/hard-allow/linux-embed
  if [[ -f "$HOME/.grok/hard-allow/ceremony.mjs" ]]; then
    ROOT="$HOME/.grok/hard-allow"
  fi
fi

SKIP_INIT=0
SKIP_CEREMONY=0
INSTALL_GROK=0
NO_INSTALL_GROK=0
PERSIST=1
ENABLE_AGENT=0
TTL_MS="${HA_EMBED_TTL_MS:-31536000000}"
HA_CONFIRM_METHOD="${HA_CONFIRM:-auto}"

usage() {
  cat <<'EOF'
HARD ALLOW linux-embed installer

  bash linux-embed/install-linux-embed.sh [flags]

  --persist            systemd user unit + linger + shell profile (default)
  --no-persist         files only
  --skip-init          do not run ceremony --init
  --skip-ceremony      do not run ceremony (session already live)
  --install-grok       fetch official xAI CLI if missing
  --no-install-grok    never fetch Grok
  --agent              also enable ha-embed-agent.service
  --ttl-ms N           session TTL (default 365d)
  --confirm METHOD     auto|polkit|sudo|totp|passphrase
  --help

After install:
  node ~/.grok/hard-allow/ceremony.mjs --init     # if skipped
  node ~/.grok/hard-allow/ceremony.mjs
  node ~/.grok/hard-allow/linux-embed/embed-arm.mjs
  ha embed status
  ha embed agent
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --persist) PERSIST=1; shift ;;
    --no-persist) PERSIST=0; shift ;;
    --skip-init) SKIP_INIT=1; shift ;;
    --skip-ceremony) SKIP_CEREMONY=1; SKIP_INIT=1; shift ;;
    --install-grok) INSTALL_GROK=1; shift ;;
    --no-install-grok) NO_INSTALL_GROK=1; shift ;;
    --agent) ENABLE_AGENT=1; shift ;;
    --ttl-ms) TTL_MS="$2"; shift 2 ;;
    --confirm) HA_CONFIRM_METHOD="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown flag: $1" >&2; usage; exit 2 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Need Node.js 18+ on PATH." >&2
  if command -v apt-get >/dev/null 2>&1; then
    echo "  sudo apt-get update && sudo apt-get install -y nodejs" >&2
  fi
  exit 1
fi

NODE_MAJ="$(node -p 'process.versions.node.split(".")[0]')"
if [[ "$NODE_MAJ" -lt 18 ]]; then
  echo "Need Node 18+, have $(node -v)" >&2
  exit 1
fi

INSTALL_ARGS=(--skip-init)
if [[ "$INSTALL_GROK" -eq 1 ]]; then INSTALL_ARGS+=(--install-grok); fi
if [[ "$NO_INSTALL_GROK" -eq 1 ]]; then INSTALL_ARGS+=(--no-install-grok); fi

if [[ -f "$ROOT/installer/install.mjs" ]]; then
  node "$ROOT/installer/install.mjs" "${INSTALL_ARGS[@]}"
elif [[ -f "$HOME/.grok/hard-allow/installer/install.mjs" ]]; then
  node "$HOME/.grok/hard-allow/installer/install.mjs" "${INSTALL_ARGS[@]}"
else
  echo "Cannot find installer/install.mjs (run from the repo or after a normal HA install)" >&2
  exit 1
fi

HA="$HOME/.grok/hard-allow"
DEST="$HA/linux-embed"
mkdir -p "$DEST"

PACK_SRC="$(cd "$(dirname "$0")" && pwd)"
if [[ -f "$PACK_SRC/embed-daemon.mjs" ]]; then
  # copy pack files (do not clobber logs)
  for f in embed-arm.mjs embed-daemon.mjs embed-agent.mjs verify-embed.mjs \
           grants-manifest.json install-linux-embed.sh RUNBOOK.md README.md; do
    if [[ -f "$PACK_SRC/$f" ]]; then
      cp "$PACK_SRC/$f" "$DEST/$f"
    fi
  done
  mkdir -p "$DEST/systemd" "$DEST/xdg" "$DEST/shell"
  [[ -f "$PACK_SRC/systemd/ha-embed.service" ]] && cp "$PACK_SRC/systemd/ha-embed.service" "$DEST/systemd/"
  [[ -f "$PACK_SRC/systemd/ha-embed-agent.service" ]] && cp "$PACK_SRC/systemd/ha-embed-agent.service" "$DEST/systemd/"
  [[ -f "$PACK_SRC/xdg/ha-embed.desktop" ]] && cp "$PACK_SRC/xdg/ha-embed.desktop" "$DEST/xdg/"
  [[ -f "$PACK_SRC/shell/profile.sh" ]] && cp "$PACK_SRC/shell/profile.sh" "$DEST/shell/"
fi
chmod +x "$DEST/install-linux-embed.sh" "$DEST/embed-arm.mjs" "$DEST/embed-daemon.mjs" "$DEST/embed-agent.mjs" "$DEST/verify-embed.mjs" 2>/dev/null || true

# ensure grants from repo src/grants if payload missed any
if [[ -d "$ROOT/src/grants" ]]; then
  mkdir -p "$HA/grants"
  cp -R "$ROOT/src/grants/." "$HA/grants/"
elif [[ -d "$ROOT/grants" ]]; then
  mkdir -p "$HA/grants"
  cp -R "$ROOT/grants/." "$HA/grants/"
fi

# PATH wrapper dirs
mkdir -p "$HOME/.local/bin" "$HOME/.grok/bin"
if [[ ! -x "$HOME/.local/bin/ha" ]]; then
  printf '#!/usr/bin/env bash\nexec node "$HOME/.grok/hard-allow/bin/ha.mjs" "$@"\n' > "$HOME/.local/bin/ha"
  chmod +x "$HOME/.local/bin/ha"
fi

MARKER='# HARD ALLOW linux-embed'
inject_profile() {
  local rc="$1"
  [[ -f "$rc" ]] || touch "$rc"
  if grep -qF "$MARKER" "$rc" 2>/dev/null; then return 0; fi
  {
    echo ""
    echo "$MARKER"
    echo "[[ -f \"\$HOME/.grok/hard-allow/linux-embed/shell/profile.sh\" ]] && . \"\$HOME/.grok/hard-allow/linux-embed/shell/profile.sh\""
  } >> "$rc"
}
inject_profile "$HOME/.profile"
inject_profile "$HOME/.bashrc"
[[ -f "$HOME/.zshrc" ]] && inject_profile "$HOME/.zshrc"

if [[ "$PERSIST" -eq 1 ]]; then
  mkdir -p "$HOME/.config/systemd/user" "$HOME/.config/autostart"
  if [[ -f "$DEST/systemd/ha-embed.service" ]]; then
    # expand %h is systemd-native; copy as-is
    cp "$DEST/systemd/ha-embed.service" "$HOME/.config/systemd/user/ha-embed.service"
  fi
  if [[ "$ENABLE_AGENT" -eq 1 && -f "$DEST/systemd/ha-embed-agent.service" ]]; then
    cp "$DEST/systemd/ha-embed-agent.service" "$HOME/.config/systemd/user/ha-embed-agent.service"
  fi
  if [[ -f "$DEST/xdg/ha-embed.desktop" ]]; then
    sed "s|%h|$HOME|g" "$DEST/xdg/ha-embed.desktop" > "$HOME/.config/autostart/ha-embed.desktop"
  fi
  if command -v loginctl >/dev/null 2>&1; then
    loginctl enable-linger "$USER" 2>/dev/null || echo "[ha-embed] linger not granted (need systemd logind); unit still installed" >&2
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user daemon-reload || true
  fi
fi

export HA_CONFIRM="${HA_CONFIRM_METHOD}"
export HA_EMBED_TTL_MS="$TTL_MS"

if [[ "$SKIP_INIT" -eq 0 && -t 0 ]]; then
  node "$HA/ceremony.mjs" --init
elif [[ "$SKIP_INIT" -eq 1 ]]; then
  echo "[ha-embed] skipped --init"
fi

if [[ "$SKIP_CEREMONY" -eq 0 && -t 0 ]]; then
  node "$HA/ceremony.mjs"
elif [[ "$SKIP_CEREMONY" -eq 1 ]]; then
  echo "[ha-embed] skipped ceremony"
fi

if [[ -f "$HA/session.json" ]]; then
  node "$DEST/embed-arm.mjs"
else
  echo "[ha-embed] HOLD: no session.json — run ceremony then: node $DEST/embed-arm.mjs" >&2
fi

if [[ "$PERSIST" -eq 1 ]] && command -v systemctl >/dev/null 2>&1; then
  if [[ -f "$HOME/.config/systemd/user/ha-embed.service" ]]; then
    systemctl --user enable --now ha-embed.service || echo "[ha-embed] HOLD: systemctl enable failed" >&2
  fi
  if [[ "$ENABLE_AGENT" -eq 1 && -f "$HOME/.config/systemd/user/ha-embed-agent.service" ]]; then
    systemctl --user enable --now ha-embed-agent.service || true
  fi
fi

node "$DEST/verify-embed.mjs" || true
echo ""
echo "  Linux embed installed under $DEST"
echo "  Next:  export PATH=\"\$HOME/.grok/bin:\$HOME/.local/bin:\$PATH\""
echo "         ha embed status"
echo "         ha embed agent"
echo ""
