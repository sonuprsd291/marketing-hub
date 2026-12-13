#!/usr/bin/env bash
# Run ON the VPS as root/sudo:  bash deploy/vps-setup.sh app.example.com
# Idempotent. Never prints secrets. Does not touch other containers.
set -euo pipefail
DOMAIN="${1:?usage: vps-setup.sh <domain>}"
APP_DIR="${APP_DIR:-/opt/marketing-hub}"
PORT=3010

command -v docker >/dev/null || { echo "docker missing"; exit 1; }
docker compose version >/dev/null || { echo "docker compose plugin missing"; exit 1; }
if ss -ltn | grep -q "127.0.0.1:${PORT} "; then
  docker ps --format '{{.Names}}' | grep -q '^marketing-hub-app' || { echo "Port ${PORT} is in use by something else. Set PORT in docker-compose.vps.yml."; exit 1; }
fi

if [ -f "$APP_DIR/docker-compose.yml" ] && [ ! -d "$APP_DIR/.git" ]; then
  echo "Using uploaded files in $APP_DIR"
elif [ ! -d "$APP_DIR/.git" ]; then
  git clone https://github.com/sonuprsd291/marketing-hub.git "$APP_DIR"
else
  git -C "$APP_DIR" pull --ff-only
fi
cd "$APP_DIR"
[ -f docker-compose.vps.yml ] || { echo "docker-compose.vps.yml missing from repo (copy it to $APP_DIR first)"; exit 1; }

if [ ! -f .env ]; then
  rnd(){ openssl rand -hex "$1"; }
  read -r -p "Admin email: " ADMIN_EMAIL
  read -r -s -p "Admin password (min 12 chars): " ADMIN_PASSWORD; echo
  PGPASS="$(rnd 16)"
  cat > .env <<ENV
APP_URL=https://${DOMAIN}
AUTH_SECRET=${AUTH_SECRET:-$(rnd 32)}
CRON_SECRET=$(rnd 24)
CREDENTIALS_KEY=$(openssl rand -base64 48)
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$(openssl rand -base64 32)
POSTGRES_PASSWORD=${PGPASS}
DATABASE_URL=postgresql://hub:${PGPASS}@db:5432/marketing_hub
TZ=Asia/Kolkata
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}
AI_BASE_URL=
AI_API_KEY=
AI_MODEL=
ENV
  chmod 600 .env
  echo ".env created (chmod 600). Add AI/Google/Meta/SMTP keys later in the app's Settings."
fi

docker compose -f docker-compose.yml -f docker-compose.vps.yml up -d --build
echo "Waiting for app..."; for i in $(seq 1 40); do curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/login" && break; sleep 3; done
curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/login" && echo "App is up on 127.0.0.1:${PORT}" || { docker compose logs --tail=50 app; exit 1; }

echo; echo "== Reverse proxy detection =="
LISTENER="$(docker ps --format '{{.Names}} {{.Ports}}' | grep -E '0\.0\.0\.0:(80|443)->' | head -3 || true)"
echo "${LISTENER:-no container on :80/:443}"
if systemctl is-active --quiet nginx 2>/dev/null; then
  cat > /etc/nginx/sites-available/marketing-hub <<NGX
server {
  listen 80; server_name ${DOMAIN};
  client_max_body_size 25m; proxy_read_timeout 300s;
  location / { proxy_pass http://127.0.0.1:${PORT}; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; }
}
NGX
  ln -sf /etc/nginx/sites-available/marketing-hub /etc/nginx/sites-enabled/marketing-hub
  nginx -t && systemctl reload nginx
  command -v certbot >/dev/null && certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$(grep ^ADMIN_EMAIL .env | cut -d= -f2)" --redirect || echo "Install certbot, then: certbot --nginx -d ${DOMAIN}"
else
  echo "Not host nginx. Proxy must forward ${DOMAIN} -> http://host.docker.internal:${PORT} (or the host IP:${PORT})."
  echo "Caddy example:  ${DOMAIN} { reverse_proxy 172.17.0.1:${PORT} }   (Traefik: add a file-provider router to the same URL)"
  echo "Tell me which proxy the listing above shows and I'll give the exact change."
fi
