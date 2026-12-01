#!/usr/bin/env bash
# Runs a local LiveKit server for development with the key pair from backend/.env.
# Usage: deploy/livekit/dev.sh [path/to/backend/.env]   (WEBHOOK_PORT=4061 by default)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
envfile="${1:-$here/../../backend/.env}"
key="$(grep '^LIVEKIT_API_KEY=' "$envfile" | cut -d= -f2)"
secret="$(grep '^LIVEKIT_API_SECRET=' "$envfile" | cut -d= -f2)"
[ -n "$key" ] && [ -n "$secret" ] || { echo "LIVEKIT_API_KEY / LIVEKIT_API_SECRET missing in $envfile" >&2; exit 1; }
body="$(sed -e "s/__LIVEKIT_API_KEY__/$key/" -e "s/__WEBHOOK_PORT__/${WEBHOOK_PORT:-4061}/" "$here/dev.yaml")"
LIVEKIT_KEYS="$key: $secret" exec livekit-server --config-body "$body"
