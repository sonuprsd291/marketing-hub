#!/usr/bin/env bash
# Auto-update: pulls origin/main and rebuilds only when there is something new.
# Cron (as root):  */10 * * * * /opt/marketing-hub/deploy/update.sh >> /var/log/mh-update.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
exec 9>/tmp/mh-update.lock; flock -n 9 || exit 0
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && exit 0
echo "$(date -Is) updating $(git rev-parse --short HEAD) -> $(git rev-parse --short origin/main)"
git merge --ff-only origin/main
C="docker compose -f docker-compose.yml -f docker-compose.vps.yml"
[ -f docker-compose.traefik.yml ] && C="$C -f docker-compose.traefik.yml"
$C up -d --build app cron
docker image prune -f >/dev/null
echo "$(date -Is) done"
