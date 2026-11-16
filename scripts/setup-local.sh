#!/usr/bin/env bash
# One-command local setup for macOS (also works on Linux with Postgres installed).
#   bash scripts/setup-local.sh            # set up and start the app
#   bash scripts/setup-local.sh --no-start # set up only
# Optional env: ADMIN_EMAIL, ADMIN_PASSWORD, SEED_DEMO=yes|no
set -euo pipefail
cd "$(dirname "$0")/.."

START=1
[[ "${1:-}" == "--no-start" ]] && START=0

step() { printf "\n\033[1;34m▶ %s\033[0m\n" "$1"; }
ok()   { printf "  \033[32m✔ %s\033[0m\n" "$1"; }
die()  { printf "\n\033[1;31m✖ %s\033[0m\n" "$1"; exit 1; }

# Homebrew may be installed but not on PATH (Apple Silicon default location)
if ! command -v brew >/dev/null 2>&1; then
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    [[ -x "$b" ]] && eval "$("$b" shellenv)" && break
  done
fi
has_brew() { command -v brew >/dev/null 2>&1; }

# ── 1. Node.js ────────────────────────────────────────
step "Checking Node.js (20+)"
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if ! command -v node >/dev/null 2>&1 || (( $(node_major) < 20 )); then
  has_brew || die "Node.js 20+ is required. Install it from https://nodejs.org (or install Homebrew from https://brew.sh) and run this again."
  echo "  Installing Node.js with Homebrew…"
  brew install node
fi
ok "Node $(node -v)"

# ── 2. PostgreSQL ─────────────────────────────────────
step "Checking PostgreSQL"
for d in /Applications/Postgres.app/Contents/Versions/latest/bin; do
  [[ -d "$d" ]] && export PATH="$d:$PATH"
done
if has_brew; then
  for f in postgresql@17 postgresql@16; do
    if brew list "$f" >/dev/null 2>&1; then export PATH="$(brew --prefix "$f")/bin:$PATH"; PG_FORMULA="$f"; break; fi
  done
fi
if ! command -v psql >/dev/null 2>&1; then
  has_brew || die "PostgreSQL is required. Install Postgres.app (https://postgresapp.com) or Homebrew (https://brew.sh) and run this again."
  echo "  Installing PostgreSQL 16 with Homebrew…"
  brew install postgresql@16
  PG_FORMULA=postgresql@16
  export PATH="$(brew --prefix postgresql@16)/bin:$PATH"
fi
if ! pg_isready -q -h localhost 2>/dev/null; then
  if [[ -n "${PG_FORMULA:-}" ]]; then
    echo "  Starting ${PG_FORMULA}…"
    brew services start "$PG_FORMULA" >/dev/null
  fi
  for _ in $(seq 1 20); do pg_isready -q -h localhost && break; sleep 1; done
fi
pg_isready -q -h localhost || die "PostgreSQL isn't running. Start it (Postgres.app → Start, or: brew services start postgresql@16) and run this again."
ok "PostgreSQL is running"

DB_USER="${PGUSER:-$(whoami)}"
DB_NAME="marketing_hub"
if ! psql -h localhost -U "$DB_USER" -d postgres -tAc "select 1" >/dev/null 2>&1; then
  die "Can't connect to Postgres as '$DB_USER'. If you use a password, set DATABASE_URL in .env yourself and run: npm run db:migrate"
fi
if [[ "$(psql -h localhost -U "$DB_USER" -d postgres -tAc "select 1 from pg_database where datname='$DB_NAME'")" != "1" ]]; then
  createdb -h localhost -U "$DB_USER" "$DB_NAME"
  ok "Created database $DB_NAME"
else
  ok "Database $DB_NAME already exists"
fi

# ── 3. .env ───────────────────────────────────────────
step "Preparing .env"
if [[ ! -f .env ]]; then
  cp .env.example .env
  DATABASE_URL="postgresql://${DB_USER}@localhost:5432/${DB_NAME}" \
  AUTH_SECRET="$(openssl rand -hex 32)" \
  CRON_SECRET="$(openssl rand -hex 24)" \
  node -e '
    const fs = require("fs");
    let s = fs.readFileSync(".env", "utf8");
    for (const k of ["DATABASE_URL", "AUTH_SECRET", "CRON_SECRET"]) {
      s = s.replace(new RegExp("^" + k + "=.*$", "m"), `${k}="${process.env[k]}"`);
    }
    s = s.replace(/^ADMIN_PASSWORD=.*$/m, "ADMIN_PASSWORD=\"\"");
    fs.writeFileSync(".env", s);
  '
  ok "Created .env with a fresh database URL and secrets"
else
  ok ".env already exists — leaving it as is"
fi

# ── 4. Dependencies + database tables ─────────────────
step "Installing dependencies (takes a minute the first time)"
npm install --legacy-peer-deps --no-audit --no-fund --loglevel=error
ok "Dependencies installed"

step "Creating database tables"
npm run -s db:migrate
ok "Tables ready"

# ── 5. Login ──────────────────────────────────────────
step "Creating your login"
EMAIL="${ADMIN_EMAIL:-}"
PASS="${ADMIN_PASSWORD:-}"
if [[ -z "$EMAIL" ]]; then
  if [[ -t 0 ]]; then read -r -p "  Login email: " EMAIL; fi
fi
if [[ -z "$PASS" && -t 0 ]]; then
  read -r -s -p "  Choose a password: " PASS; echo
fi
if [[ -n "$EMAIL" && -n "$PASS" ]]; then
  npm run -s create-user -- "$EMAIL" "$PASS" "Admin" >/dev/null
  ok "Login ready: $EMAIL"
else
  echo "  Skipped (no email/password given). Create one later: npm run create-user -- you@email.com 'password'"
fi

# ── 6. Demo data ──────────────────────────────────────
SEED="${SEED_DEMO:-}"
if [[ -z "$SEED" && -t 0 ]]; then
  read -r -p "  Add a demo client with 60 days of sample data? [Y/n] " SEED
fi
if [[ ! "${SEED:-y}" =~ ^[Nn] ]]; then
  if [[ "$(psql -h localhost -U "$DB_USER" -d "$DB_NAME" -tAc "select count(*) from clients where name like 'Demo —%'")" == "0" ]]; then
    npm run -s seed:demo >/dev/null
    ok "Demo client added (delete it anytime from Clients → Edit)"
  else
    ok "Demo client already exists"
  fi
fi

printf "\n\033[1;32m✔ Setup complete.\033[0m\n"
echo "  Next: add your Google / Meta / AI / SMTP keys to .env when you're ready (see README)."
if (( START )); then
  echo "  Starting the app at http://localhost:3000  (Ctrl+C to stop; restart later with: npm run dev)"
  ( sleep 6; command -v open >/dev/null && open "http://localhost:3000" ) >/dev/null 2>&1 &
  exec npm run dev
else
  echo "  Start it with: npm run dev  →  http://localhost:3000"
fi
