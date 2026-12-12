#!/usr/bin/env bash
# Backs up the Postgres DB and .env (holds CREDENTIALS_KEY and AUTH_SECRET, needed to decrypt stored provider secrets).
# Runs automatically before each update; also schedule daily:
#   30 2 * * * /opt/marketing-hub/deploy/backup.sh >> /var/log/mh-backup.log 2>&1
# Backups go to /opt/mh-backups (kept 14 days). Copy that folder off-server for real safety.
set -euo pipefail
cd "$(dirname "$0")/.."
D=${BACKUP_DIR:-/opt/mh-backups}; mkdir -p "$D"; chmod 700 "$D"
TS=$(date +%Y%m%d-%H%M%S)
C="docker compose -f docker-compose.yml"
[ -f docker-compose.vps.yml ] && C="$C -f docker-compose.vps.yml"
$C exec -T db pg_dump -U hub -d marketing_hub | gzip > "$D/db-$TS.sql.gz"
[ -f .env ] && { cp .env "$D/env-$TS"; chmod 600 "$D/env-$TS"; }
find "$D" -type f -mtime +14 -delete
echo "$(date -Is) backup ok: $D/db-$TS.sql.gz"
