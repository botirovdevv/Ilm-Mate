#!/usr/bin/env bash
# Renders livekit.yaml from livekit.yaml.template with the API key from .env.
# First-time setup (generates .env):  ./render.sh --init
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "--init" ] && [ ! -f .env ]; then
  umask 077
  k="API$(openssl rand -hex 6)"
  s="$(openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-48)"
  printf 'LIVEKIT_API_KEY=%s\nLIVEKIT_API_SECRET=%s\nLIVEKIT_KEYS=%s: %s\n' "$k" "$s" "$k" "$s" > .env
  echo "generated .env"
fi
key="$(grep '^LIVEKIT_API_KEY=' .env | cut -d= -f2)"
[ -n "$key" ] || { echo "LIVEKIT_API_KEY missing in .env" >&2; exit 1; }
sed "s/__LIVEKIT_API_KEY__/$key/" livekit.yaml.template > livekit.yaml
chmod 644 livekit.yaml
echo "rendered livekit.yaml"
