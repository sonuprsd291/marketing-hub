#!/usr/bin/env bash
# VPS updater. Run every minute from cron (as root):
#   * * * * * /opt/marketing-hub/deploy/update.sh >> /var/log/mh-update.log 2>&1
# - Always refreshes .update/status.json (shown in Settings > Updates).
# - Updates immediately when the "Update now" button created .update/request.
# - Otherwise auto-updates every 10 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
exec 9>/tmp/mh-update.lock; flock -n 9 || exit 0
U=.update; mkdir -p "$U"
status(){ # state message [stage]  (stage: starting|building|restarting while updating)
  local cur lat behind subj started target
  started=$(cat "$U/started" 2>/dev/null || true); target=$(git rev-parse --short origin/main 2>/dev/null || true)
  cur=$(git rev-parse --short HEAD); lat=$(git rev-parse --short origin/main 2>/dev/null || echo "$cur")
  behind=$(git rev-list --count HEAD..origin/main 2>/dev/null || echo 0)
  subj=$(git log -1 --format=%s origin/main 2>/dev/null | tr -d '"\\' | cut -c1-120)
  [ "$1" = updating ] || started=
  printf '{"state":"%s","message":"%s","current":"%s","latest":"%s","behind":%s,"latestTitle":"%s","checkedAt":"%s","stage":"%s","startedAt":"%s","target":"%s"}\n' \
    "$1" "${2:-}" "$cur" "$lat" "$behind" "$subj" "$(date -u +%FT%TZ)" "${3:-}" "$started" "$target" > "$U/status.json.tmp"
  chmod 644 "$U/status.json.tmp"; mv "$U/status.json.tmp" "$U/status.json"
}
trap 'rc=$?; if [ "$rc" -ne 0 ] && [ -f "$U/started" ]; then rm -f "$U/started"; status error "Update stopped unexpectedly – see /var/log/mh-update.log"; fi' EXIT
git fetch -q origin main || { status error "Could not reach GitHub"; exit 0; }
REQ=0; [ -f "$U/request" ] && REQ=1
if [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ]; then rm -f "$U/request"; status current "Up to date"; exit 0; fi
if [ "$REQ" = 0 ] && [ $((10#$(date +%M) % 10)) -ne 0 ]; then status available "Update available"; exit 0; fi
# the progress card counts from the moment the button was pressed (request file), else from now
if [ -f "$U/request" ] && date -d "$(cat "$U/request")" >/dev/null 2>&1; then cat "$U/request" > "$U/started"; else date -u +%FT%TZ > "$U/started"; fi
rm -f "$U/request"
status updating "Starting" starting
echo "$(date -Is) updating $(git rev-parse --short HEAD) -> $(git rev-parse --short origin/main)"
TARGET=$(git rev-parse origin/main); PREV=$(git rev-parse HEAD)
if [ "$REQ" = 0 ] && [ "$(cat "$U/failed" 2>/dev/null || true)" = "$TARGET" ]; then status error "Update $(git rev-parse --short "$TARGET") failed earlier – click Update now to retry"; exit 0; fi
rm -f "$U/failed"
status updating "Backing up and building" building
[ -x deploy/backup.sh ] && ./deploy/backup.sh || echo "backup skipped/failed"
git merge --ff-only origin/main
# One fixed key for server actions, so pages left open during an update keep working (created once, never logged)
grep -q '^NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=.' .env 2>/dev/null || { printf '\nNEXT_SERVER_ACTIONS_ENCRYPTION_KEY=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '\n')" >> .env; chmod 600 .env; }
C="docker compose -f docker-compose.yml -f docker-compose.vps.yml"
[ -f docker-compose.traefik.yml ] && C="$C -f docker-compose.traefik.yml"
if $C build app cron && { status updating "Restarting" restarting; $C up -d app cron; }; then docker image prune -f >/dev/null; rm -f "$U/started"; status current "Updated"; echo "$(date -Is) done"
else
  echo "$TARGET" > "$U/failed"
  echo "$(date -Is) build failed – rolling back to $PREV"
  git reset --hard "$PREV"
  if $C up -d --build app cron; then rm -f "$U/started"; status error "Update failed – rolled back to $(git rev-parse --short HEAD)"; else rm -f "$U/started"; status error "Update failed and rollback build failed – see /var/log/mh-update.log"; fi
fi
