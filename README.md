# Marketing Hub

Agency automation for client marketing: **SEO, Paid Ads, Social Media and client reporting in one app.**
Add a client once, connect their accounts, and the app pulls data daily, flags problems, writes reports,
generates content tasks and publishes posts on schedule. You approve; it does the legwork.

## What it does

| Module | What you get |
|---|---|
| **Dashboard** | All clients at a glance: spend, leads, CPL, organic clicks, sessions (7d vs prior 7d), approval queue, open alerts |
| **Clients** | Per-client page with KPIs, 30-day charts, campaigns, top keywords, reports, posts. One-click **Sync now** |
| **SEO** | Search Console clicks/impressions/CTR/position, quick wins (pos 4–7), striking distance (8–20), low-CTR pages, pages losing traffic |
| **Paid Ads** | Meta + Google Ads: spend, leads, CPL, CTR, CPC, ROAS with trends; campaign table flagging spend with no results |
| **Social Planner** | Compose or **AI-generate** posts (from a topic or by repurposing any URL), approve, schedule, auto-publish to Facebook & Instagram |
| **Content & Copy** | AI-written SEO tasks (new title/meta, new articles, refresh briefs) from real GSC data + Meta/Google ad copy generator |
| **Reports** | Weekly & monthly client reports with AI summary (wins, watch-outs, next steps). Edit, approve, email — or auto-send |
| **Alerts** | Daily checks: spend stopped, zero-lead days, CPL/CPC spikes, low CTR, budget cap, organic traffic drops. Emailed digest |
| **Automation** | Scheduled jobs with run history and **Run now** buttons |

### Automation schedule

| Job | When | Does |
|---|---|---|
| `daily` | 07:00 | Sync GSC, GA4, Meta Ads, Google Ads for every active client → run alert checks → email you the digest |
| `publish` | every 15 min | Publish approved posts whose time has come |
| `weekly` | Mon 09:00 | Weekly report per client (auto-sent or queued for approval) + new SEO content tasks |
| `monthly` | 1st, 09:00 | Last month's report per client |

Per client you choose: **auto-send reports** and **auto-schedule AI posts** — otherwise everything waits in an approval queue.

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind v4 · PostgreSQL + Drizzle ORM · Recharts.
Direct API integrations (no third-party middleware): Search Console, GA4 Data API, Google Ads API (REST), Meta Marketing & Graph API.
AI via any OpenAI-compatible endpoint (OpenRouter by default — Gemini, GPT, Claude, Llama…). Email via SMTP.

## Quick start (local)

**Mac — one command** (installs Node + PostgreSQL via Homebrew if missing, creates the database, `.env`, your login and demo data, then starts the app):

```bash
git clone https://github.com/sonuprsd291/marketing-hub.git && cd marketing-hub && bash scripts/setup-local.sh
```

Next time, just run `npm run dev` in the folder.

**Manual:**

```bash
npm install --legacy-peer-deps
cp .env.example .env          # fill DATABASE_URL, AUTH_SECRET, ADMIN_EMAIL/PASSWORD at minimum
npm run db:migrate            # create tables
npm run seed:demo             # optional: demo client with 60 days of fake data
npm run dev                   # http://localhost:3000 — log in with ADMIN_EMAIL / ADMIN_PASSWORD
```

## Connecting accounts (one time, agency-level)

**Google (Search Console + GA4 + Google Ads)**
1. Google Cloud Console → create a project → enable *Google Search Console API*, *Google Analytics Data API*, *Google Ads API*.
2. OAuth consent screen (External, add yourself as test user or publish) → Credentials → *OAuth client ID* (Web).
   Authorised redirect URI: `{APP_URL}/api/google/callback`.
3. Put the client ID/secret in `.env`. For Google Ads also add `GOOGLE_ADS_DEVELOPER_TOKEN` (Google Ads → Tools → API Center)
   and `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (your MCC ID) if clients sit under a manager account.
4. In the app: **Settings → Connect Google** with the account that has access to your clients' properties.

**Meta (Ads + Pages + Instagram)**
1. Meta Business Settings → Users → **System users** → Add (Admin).
2. Assign assets: each client's ad account, Facebook Page and Instagram account.
3. Generate token (your Meta app) with: `ads_read, pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management`.
4. In the app: **Settings → paste token → Save & test**. Settings then lists every ad account, Page and Instagram ID you can copy into clients.

**AI** — set `AI_API_KEY` (OpenRouter key works out of the box). Optional `AI_MODEL` / `AI_BASE_URL`.
**Email** — set `SMTP_*`. Gmail/Workspace: `smtp.gmail.com`, port 587, an App Password.

Then: **Clients → Add client** → paste IDs → **Sync now**.

## Deploy on a VPS (Hostinger etc.)

**Option A — Docker (recommended):**
```bash
git clone https://github.com/sonuprsd291/marketing-hub.git && cd marketing-hub
cp .env.example .env && nano .env      # APP_URL=https://hub.yourdomain.com, secrets, keys; also add POSTGRES_PASSWORD=...
docker compose up -d --build           # app + Postgres + scheduler
```
Put Nginx/Caddy in front for HTTPS (proxy to `127.0.0.1:3000`). Example Caddyfile: `hub.yourdomain.com { reverse_proxy 127.0.0.1:3000 }`.

**Option B — Node + PM2:**
```bash
npm ci --legacy-peer-deps && npm run db:migrate && npm run build
pm2 start "npm start" --name marketing-hub
crontab -e    # paste the lines shown on the app's Automation page
```

**Vercel** also works (`vercel.json` defines the crons; use a hosted Postgres like Neon).

## Useful commands

| Command | |
|---|---|
| `npm run create-user -- email 'password' "Name"` | Add a teammate / reset a password |
| `npm run db:generate` | Create a migration after editing `lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations |
| `curl -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/daily` | Trigger a job manually |

## Project layout

```
app/(app)/           dashboard, clients, seo, ads, social, content, reports, alerts, automation, settings
app/(app)/actions.ts all server actions (forms)
app/api/             google OAuth, cron endpoints, printable report HTML
lib/db/              Drizzle schema + client
lib/integrations/    google.ts (GSC, GA4, Ads), meta.ts (insights, publishing)
lib/jobs/            sync, alerts, reports, content, social, job runner
lib/report-html.ts   email-safe report template
scripts/             create-user, seed-demo
```

## Notes

- Search Console data lags ~2 days; SEO comparisons are shifted accordingly.
- Meta "leads" = first match of `lead` → `onsite_conversion.lead_grouped` → pixel lead (no double counting). Google Ads "leads" = conversions.
- Instagram publishing needs a public image URL. Facebook can post text, links or images.
- API versions are configurable (`GOOGLE_ADS_API_VERSION`, `META_API_VERSION`) — bump them when platforms sunset old versions.
