# CLAUDE.md

Read `AGENTS.md` first: this is Next.js 16 with breaking changes. Check `node_modules/next/dist/docs/` before writing Next.js code (e.g. middleware is `proxy.ts`).

## What this is

**DBS Marketing Hub**: the agency's self-hosted app for client marketing — SEO, paid ads (Meta + Google Ads), social media, leads (DBS Business Suite CRM, IndiaMART), Google Business Profile, Merchant Center, LinkedIn and client reports. It syncs data daily, raises alerts, drafts content/changes with AI, and applies them only after approval. It also exposes a Claude connector (MCP) at `/api/mcp`.

## Stack

- Next.js 16 (App Router, server actions, `proxy.ts`), React 19, TypeScript (strict), Tailwind v4, Recharts, TipTap editor
- PostgreSQL + Drizzle ORM (`drizzle-kit` for migrations), `pg`
- Auth: own sessions (JWT via `jose`, bcrypt), roles owner/admin/editor/viewer (`lib/permissions.ts`)
- MCP: `@modelcontextprotocol/sdk`, OAuth 2.1 + PKCE (`lib/oauth.ts`)
- AI: any OpenAI-compatible API (`lib/ai.ts`); email via nodemailer/SMTP
- Tests: `node:test` + `tsx`, files `scripts/test-*.mjs`
- Node 22. Deploys: Docker/VPS (`docker-compose.yml`, `deploy/`) or Vercel (`vercel.json` crons)

## Folder layout

```
app/(app)/            logged-in pages: dashboard, clients, seo, ads, social, content (graphics + videos), reports,
                      alerts, approvals, automation, channels, inbox, onpage, settings
app/(app)/actions.ts  shared server actions; feature actions live in */*-actions/ folders
app/api/              cron/[job], mcp, oauth, google + linkedin OAuth callbacks, media, reports, wp-plugin
app/.well-known/      OAuth metadata for the MCP connector
components/           React components (kebab-case .tsx)
lib/                  business logic, mostly flat files by feature (seo-*, paid-*, social-*, ctr-*)
lib/db/               schema.ts (all tables) + index.ts (lazy db proxy)
lib/integrations/     Google, Meta, Shopify, WordPress, GitHub, LinkedIn, Bing, GBP, Merchant, IndiaMART, DBS Suite
lib/jobs/             index.ts = job runner (editorial, daily, publish, weekly, monthly) + sync/alerts/reports/content/social
lib/onpage/           website change proposals, verification, code edits via GitHub PRs
lib/studio*.ts        content studio (/content): designs drawn on canvas in the browser; only the design is stored, never the video
lib/brand.ts          logo drawing and brand colours; scripts/build-brand.ts writes every icon from it
lib/mcp-tools.ts      read tools for the connector; lib/mcp-write.ts = draft/approve tools
drizzle/              generated SQL migrations + meta/ (never hand-edit meta)
scripts/              migrate.mjs, create-user, seed-demo, local trial, test-*.mjs
wordpress-plugin/     PHP plugins (SEO connector, Site Shield) + connector tests (CI lints them)
```

## Setup in a fresh cloud session

```bash
service postgresql start
su postgres -c "psql -c \"CREATE USER hub WITH PASSWORD 'hub_local_dev' CREATEDB;\""
su postgres -c "psql -c \"CREATE DATABASE marketing_hub OWNER hub;\""
cp .env.example .env
```

In `.env` set:
- `DATABASE_URL="postgresql://hub:hub_local_dev@localhost:5432/marketing_hub"`
- `AUTH_SECRET` to 40 random chars: `openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 40`
- `CRON_SECRET` (optional locally): `openssl rand -hex 24`

Then:

```bash
npm ci                 # CI uses --legacy-peer-deps; add it if peer deps fail
npm run db:migrate
npm run typecheck
npm test               # ~235 tests, ~12s, no network or DB needed
npm run build          # needs DATABASE_URL + AUTH_SECRET set, but no live DB
npm run lint           # CI also runs this
```

Optional: `npm run seed:demo` (demo client with fake data), `npm run dev` (log in with `ADMIN_EMAIL`/`ADMIN_PASSWORD`, 12+ chars).
`.env` is gitignored. Never commit it.

## Coding conventions

- TypeScript strict; import via `@/` alias. 2-space indent, LF, final newline (`.editorconfig`).
- Much of `lib/` is written compact (dense one-liners); match the surrounding file's style, don't reformat unrelated code.
- Pure logic lives in `*-math.ts` / `*-policy.ts` / `*-rules.ts` files with no server imports, so `scripts/test-*.mjs` can import them directly. Server-only modules start with `import "server-only"`.
- Every new feature or rule gets a `scripts/test-<feature>.mjs` using `node:test` + `assert/strict`.
- Schema changes: edit `lib/db/schema.ts`, run `npm run db:generate`, commit the new `drizzle/` SQL + meta. Migrations are additive; never edit an applied migration.
- `db` is a lazy proxy so `next build` never touches the database; keep it that way (no DB calls at module load).
- Server actions check access with `requireUser` / `requirePermission(...)`. Editors can draft but cannot publish, send or apply.
- Outbound fetches to client sites go through `lib/safe-fetch.ts` / `lib/ip-guard.ts` (blocks private/metadata IPs).
- Job work is wrapped in `logRun` (`lib/jobs/index.ts`); one client's failure must not stop the others — collect errors, return `partial`.
- User-facing copy is plain English, short, no jargon. Money is in the client's currency (usually INR); times are IST.
- MCP tools: read tools use the `READ` annotation; write tools register only when the connection has write scope and the agency's write mode allows it.

## Rules (non-negotiable)

1. **Every website, ad and social change is a draft until a person approves it.** New code paths create `draft` records (`seo_changes`, `ad_changes`, `social_posts`, GBP reply drafts, website drafts). Never publish, apply or send without an approval step. Existing per-client auto modes are opt-in, set by an owner/admin; never enable or widen them by default.
2. **Paid changes stay within per-client limits and always have an undo.** Enforce `lib/paid-limits.ts` (budget % cap, monthly budget, weekly caps, keep one active ad). Store what was replaced in `ad_changes.applied` so `undoAdChange` can restore it. New ads are created paused.
3. **The Hub never stores lead names, phone numbers or emails.** `crm_leads` holds campaign/stage/value data only. Don't add PII columns, log PII, or return it from MCP tools.
4. **Secrets are stored encrypted; never log or commit them.** Use `seal`/`open` from `lib/secret-box.ts` (AES-256-GCM, key from `AUTH_SECRET`). OAuth codes/tokens are stored only as SHA-256 hashes. Never put tokens in logs, errors, job messages or test fixtures.
5. **Run `npm run typecheck`, `npm test` and `npm run build` before every commit** (and `npm run lint`, which CI runs). Don't commit if any fail.
6. **`main` auto-deploys to the live Hub within ~10 minutes.** Only merge finished, tested work. Work on a branch and open a PR; never push directly to `main`.
