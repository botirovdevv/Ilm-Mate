#!/usr/bin/env bash
# Redeploy Ilm-Mate on the server: pull main, install, migrate, build, restart.
# Usage: /srv/ilm-mate/deploy.sh   (symlink to deploy/deploy.sh)
set -euo pipefail
cd /srv/ilm-mate
git pull --ff-only origin main

docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d

cd backend
pnpm install --frozen-lockfile
pnpm db:push
pnpm build
cd ../frontend
pnpm install --frozen-lockfile
pnpm build
cd ..

sudo systemctl restart ilm-mate-backend ilm-mate-frontend
sleep 3
curl -fsS http://127.0.0.1:4010/api/health && echo
curl -fsS -o /dev/null -w "frontend %{http_code}\n" http://127.0.0.1:3010/login
