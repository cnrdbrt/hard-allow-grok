#!/usr/bin/env bash
# Token-free tarball of this repo for a partner Linux box.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
DIST="$ROOT/linux-embed/dist"
mkdir -p "$DIST"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/ha-linux-embed.XXXXXX")"
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT

rsync -a \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude 'installer/dist' \
  --exclude 'linux-embed/dist' \
  --exclude 'visualizer/debug-screenshot*.png' \
  --exclude 'session.json' \
  --exclude 'active.env' \
  --exclude 'ARMED' \
  --exclude 'operator.json' \
  --exclude '*.jsonl' \
  --exclude '*.log' \
  "$ROOT/" "$STAGE/ha-linux-embed/"

# refuse if a live token leaked in
if [[ -f "$HOME/.grok/hard-allow/session.json" ]]; then
  TOK="$(node -e "try{const s=require(process.env.HOME+'/.grok/hard-allow/session.json');process.stdout.write(s.hardAllowToken||'')}catch{}" 2>/dev/null || true)"
  if [[ ${#TOK} -ge 20 ]]; then
    if grep -R -l -F -- "$TOK" "$STAGE" >/dev/null 2>&1; then
      echo "REFUSE: live token found in drop stage" >&2
      exit 2
    fi
  fi
fi

OUT="$DIST/ha-linux-embed-${STAMP}.tgz"
tar -czf "$OUT" -C "$STAGE" ha-linux-embed
printf '%s\n' "$STAMP" "tgz $OUT" "bytes $(wc -c < "$OUT")" > "$DIST/LATEST.txt"
echo "$OUT"
