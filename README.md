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
| **Reports** | Weekly & monthly client reports with AI summary (wins, watch-outs, next steps). Edit, approve, email. Nothing is sent without a person |
| **Alerts** | Daily checks: spend stopped, zero-lead days, CPL/CPC spikes, low CTR, budget cap, organic traffic drops. Emailed digest |
| **Automation** | Scheduled jobs with run history and **Run now** buttons |

### Automation schedule

| Job | When | Does |
|---|---|---|
| `daily` | 07:00 | Sync GSC, GA4, Meta Ads, Google Ads for every active client → run alert checks → email you the digest |
| `social` | every 5 min | Post approved social posts whose time has come; try a temporary error again up to 3 times |
| `publish` | every 15 min | Post anything the `social` job missed, pull IndiaMART enquiries, then send push notifications (Settings → Notifications) |
| `editorial` | every 15 min | Generate planned articles, deliver scheduled website drafts, weekly CTR suggestions (never publishes live) |
| `weekly` | Mon 09:00 | Weekly report per client (waits for a person to review and send) + new SEO content tasks |
| `monthly` | 1st, 09:00 | Last month's report per client |

Per client you choose **auto-schedule AI posts**; otherwise everything waits in an approval queue. Reports always wait for a person to review and send them.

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
3. In **Settings → Google**, save your Web application OAuth client ID and secret. For Google Ads, add the optional MCC ID if clients are accessed through a manager account. Google sunset developer tokens on 9 September 2026; access is now controlled by the Cloud project that owns your OAuth client. Open that project’s Google Ads API Overview page and verify Explorer, Basic or Standard access for production accounts. If the project has Test access, expand Upgrade access level and apply for Explorer.
4. Enable the **Google Analytics Admin API** too; it lists the GA4 properties available to your account.
5. Enter your agency Google email in Settings (or set `GOOGLE_ACCOUNT_EMAIL`), then click **Connect**. Google handles sign-in; no Google password is stored in Marketing Hub. Grant all requested permissions.
6. Settings lists Search Console properties, GA4 properties and Google Ads accounts, including MCC descendants. In **Clients → Add/Edit → Connections**, choose the matching property/account for that client, save, then click **Sync now**.

Google settings saved in the UI are encrypted with AES-256-GCM (see **Saved credentials** below). Blank password fields keep the existing values. Changing the OAuth client ID or agency Google email requires reconnecting. Existing `.env` Google values remain supported as defaults. To replace the OAuth client secret, enter the replacement and save. Disconnect removes Google OAuth tokens; it keeps the app credentials for reconnecting.

For an OAuth consent screen in Testing, add the agency email as a test user. Testing authorisations with these scopes may expire after seven days. Publish/verify the OAuth app as Google requires for ongoing production use. The authorised redirect URI shown in Settings must match exactly, including protocol and port.

**Meta (Ads + Pages + Instagram)**
1. Meta Business Settings → Users → **System users** → Add (Admin).
2. Assign assets: each client's ad account, Facebook Page and Instagram account.
3. Generate token (your Meta app) with: `ads_read, pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management`.
   Creator search and messages need a separate login, because Meta does not offer those permissions on System User tokens: make a user token with your own Facebook login, extend it (about 60 days) and paste it in Settings → Connections → Creator login, which lists the permissions and steps. Meta returns test creators until the app passes review for advanced access, and each brand must be eligible for Instagram's creator marketplace and have accepted its terms.
4. In the app: **Settings → paste token → Save & test**. Settings then lists every ad account, Page and Instagram ID you can copy into clients.

**AI** — in **Settings → AI**, enter the API key, OpenAI-compatible API base URL and model, then save. The connection test makes a small request using those saved values. Environment variables `AI_API_KEY`, `AI_MODEL` and `AI_BASE_URL` remain supported as defaults.
**Email** — in **Settings → Email delivery**, enter the SMTP host, port, username, password and From address, then save. Gmail/Workspace: `smtp.gmail.com`, port 587 and an app password. Use **Test SMTP connection** to check login without sending, or **Send test email** to send to the specified recipient. Environment variables `SMTP_*` remain supported as defaults.

AI and email credentials are encrypted in the database (see **Saved credentials** below). Password fields are never pre-filled; blank fields retain existing secrets. Each service can be disabled without deleting its saved configuration. Changes take effect on the next request, including scheduled jobs, without restarting the app.

Then: **Clients → Add client** → paste IDs → **Sync now**.

### Saved credentials

Website logins, API keys and tokens saved in the Hub (including the agency's Google and Meta sign-in tokens) are encrypted with AES-256-GCM using `CREDENTIALS_KEY`, a secret used for nothing else (one sub-key per purpose, derived with HKDF). Values saved before it was set used a key derived from `AUTH_SECRET`; they still open, and `npm run credentials:reseal` moves them to the new key. Google and Meta tokens saved before they were encrypted are still read as they are until they are saved again (Google refreshes its access token hourly) or re-sealed.

1. Add `CREDENTIALS_KEY` to `.env` (`openssl rand -base64 48`) and keep a copy off the server. Values sealed with it can't be opened without it. Restart the app.
2. Back up the database and `.env` (`deploy/backup.sh`), then run `npm run credentials:reseal` (a dry run that prints counts) and `npm run credentials:reseal -- --apply`. With Docker: `docker compose exec app npm run credentials:reseal -- --apply`.
3. To rotate it: put the current key in `CREDENTIALS_KEY_PREVIOUS`, set a new `CREDENTIALS_KEY`, restart, run the re-seal with `--apply`, then remove `CREDENTIALS_KEY_PREVIOUS`.

The daily job signs in to every saved WordPress and Shopify login. A failed sign-in marks the connection as Error and raises a critical alert. The client's Website card shows each key's age; replace a key every 180 days, when someone with access leaves, or after a hack (create the new key, save it in the Hub, then revoke the old one on the site).

### Client logins (vault)

**Client logins** (owners only, in the sidebar) keeps the logins clients hand over: hosting, domains, email, Google, Meta, website and other tools, in one folder per client. It is separate from the automation keys above:

- Logins are encrypted and decrypted only in the browser, with a vault passphrase that never leaves it (Argon2id, then AES-256-GCM with a fresh key per login). The server stores only encrypted data. A copy of the database plus `.env` (including `AUTH_SECRET` and `CREDENTIALS_KEY`) is not enough to read the vault.
- At setup the Hub shows a one-time recovery key to print and keep offline. Without the passphrase or the recovery key nobody can open the vault, including the Hub.
- Passwords are hidden until shown (they hide again after 20 seconds). Copied secrets are cleared from the clipboard after 30 seconds where the browser allows it. The vault locks after 15 minutes without use.
- Every setup, unlock, failed unlock, reveal, copy and change is in the vault's activity log, with the person, time and IP address.
- No Claude/MCP tool, job, API route or AI feature can reach the vault (`scripts/test-vault-isolation.mjs` fails the build if one can).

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

**Vercel** also works (`vercel.json` defines the crons; use a hosted Postgres like Neon). Vercel schedules are in **UTC**: `30 1 * * *` is 07:00 IST. The bundled Docker cron uses the server `TZ` instead, so check which one your deployment uses.

## Claude connector (MCP)

Every self-hosted Hub has its own connector at `{APP_URL}/api/mcp`, so Claude can use that Hub's data in any chat.

- **Requirements:** a public HTTPS domain, and `APP_URL` in `.env` set to it (the VPS setup script does this). If a firewall or IP allow-list sits in front, allow Anthropic's range `160.79.104.0/21` for `/api/mcp`, `/api/oauth/*` and `/.well-known/*`. Without `APP_URL` the Hub falls back to the `Host` / `X-Forwarded-Proto` headers from the reverse proxy.
- **Connect:** Claude → Settings → Connectors → Add custom connector → paste the URL → Connect, then sign in with a Hub account and allow. Claude Code: `claude mcp add --transport http marketing-hub {APP_URL}/api/mcp`, then `/mcp`.
- **Access:** read only by default. An owner/admin chooses in Settings → Connections → Claude connector whether connections may also create drafts, or create drafts and approve changes. Each person opts in when connecting, and their Hub role still applies.
- **Local SEO:** the `local_` tools read the Google profile, reviews (without reviewer names), “near me” searches, competitors, branch and city pages and listings, and draft profile edits, posts, review replies and pages. Google profile drafts are approved in the Hub only, never through Claude.
- **Security:** OAuth 2.1 with PKCE; only Claude's callback addresses are accepted; codes and tokens are stored hashed; access tokens last 1 hour and refresh tokens rotate (30 days). Disconnect any connection in Settings.

### Posts from Content Hub

Content Hub signs in to the connector with write access and hands over finished posts. They wait in the calendar and the approvals inbox like any other draft; the `social` job posts them after approval.

- **Tools:** `create_media_upload` (one JPEG up to 8 MB or MP4 up to 300 MB, link valid for 30 minutes), `create_social_post` (`kind`, `media`, `external_ref`), `social_post_status`.
- **Both ways:** Social → Content Hub shows what is being made there and takes requests for new content; Social ideas has “Make in Content Hub”. Content Hub runs on a person's own computer, so it calls `content_hub_sync` every few minutes while it is open: its list replaces the last one, and open requests go back. Only titles, days and states are stored here.
- **File storage:** set the `STORAGE_*` values in `.env` (Cloudflare R2, AWS S3 or MinIO) and restart. Use a private bucket and a key limited to it. Until then `create_media_upload` and `media` are not offered, so Content Hub sends words only. Files no post uses are deleted after 7 days.
- **Meta permissions:** Facebook `pages_show_list, pages_read_engagement, pages_manage_posts`; Instagram `instagram_basic, instagram_content_publish, pages_read_engagement`. Optional: `pages_manage_engagement`, to set the cover picture of a Facebook Reel.
- **Safety:** each post is locked before it is sent, each platform keeps its own result, and after a lost answer Meta is asked whether the post is live before anything is sent again.
- **Check:** `npm run test:content-hub` runs the whole path against the local database with a made-up storage and Meta.

## Useful commands

| Command | |
|---|---|
| `npm run create-user -- email 'password' "Name"` | Add a teammate / reset a password from the server (use this if email isn't set up) |
| `npm test` | Run all `scripts/test-*.mjs` checks (also run by CI) |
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


## 30-day local trial (macOS)

Run `node scripts/import-existing-clients.mjs` to add the clients listed in `data/existing-clients.json` (copy `data/existing-clients.example.json`; the real file is gitignored) without duplicating existing clients. Existing records are preserved. Demo clients are made inactive. New real clients require approval for reports and social posts; no recipients are assumed.

Run `node scripts/install-local-trial.mjs` to install a per-user macOS LaunchAgent. It checks every 15 minutes while the Mac is awake and signed in, starts the local app if needed, and stops running jobs after 30 days. It waits for a Google or Meta integration before syncing. Finish Google, Meta, AI and email setup in Settings to test the corresponding channels. The Automation page displays the trial window and latest status.

The trial runs daily sync at/after 07:00 IST, publishing checks every 15 minutes, weekly draft reports on Mondays at/after 09:00 and monthly reports from the 4th at/after 09:00 (to allow Search Console data to settle). First eligible runs happen on the next check. Missed sleep periods are not replayed individually. At least one active client must have recent metrics before report jobs run; inspect each source's coverage in the app before approving reports. Service tests and client sends are explicit buttons in the app.

State and logs are in `.local-trial/` and are excluded from Git. Inspect status with `node scripts/local-trial.mjs status`. Stop scheduling with `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.dbs.marketing-hub.local-trial.plist`. Stopping the scheduler does not stop the app or PostgreSQL. Back up the local database and `.env` before ending the trial.

## Client onboarding and ecommerce reporting

New clients use a four-step onboarding flow: business model, reporting modules and cadence, channel connections, and review. Existing clients can change these under Edit client. Weekly/monthly jobs respect each client’s report cadence; manual report generation remains available. Automatic delivery and social scheduling stay off for new clients.

For existing databases, apply the additive migration with `node scripts/migrate-client-reporting.mjs` before deploying this version. Fresh databases can use the normal Drizzle migrations. Resync clients after migration to populate purchase fields.

Ecommerce dashboards use GA4 ecommerce purchase events and purchase revenue. Marketing efficiency is GA4 purchase revenue divided by spend in connected ad accounts. Meta and Google purchase attribution is displayed separately; it is not deduplicated store sales. Google purchase metrics include only conversion actions categorized as PURCHASE. This app does not yet ingest store fulfilled orders, COGS, customer retention or profit.

Run ecommerce checks with `node --conditions=react-server --import tsx --test scripts/test-ecommerce-reporting.mjs`.

### Updating an existing local installation

Back up uncommitted source changes before pulling an update; do not use `git reset --hard` on a working copy with unfinished work. `npm run db:migrate` reconciles the known reporting migration if an earlier local release already added those columns, then applies remaining Drizzle migrations. It does not clear client data.

Website integration regression checks: `node --conditions=react-server --import tsx --test scripts/test-site-connections.mjs`. These use mocked APIs, not a live Shopify or WordPress store. Live article publishing and store dashboard/report panels remain separate follow-up work; this release sends website content as drafts.

### SEO article studio

Open **SEO → Article Drafting** for a client. Discover up to three topic ideas using the last 28 complete Search Console days (ending three days ago), the client’s business profile/goals and your campaign focus, or add a topic manually. Evidence and query metrics stay attached to the idea. Select this week, next week or a date in another week.

Write and edit full Markdown articles, target keywords, SEO titles, descriptions and suggested slugs. Generated internal links are restricted to that client’s website and page URLs returned by Search Console; pages are not independently crawled. The review checklist is editorial guidance, not a ranking guarantee. SEO titles/slugs remain in Hub for manual entry in the website’s SEO plugin; descriptions export as excerpts, not plugin-specific meta fields.

Schedule either **AI generation → review** or **saved article → website draft**. Choose a timezone, date and time; Shopify destinations include an explicit blog selection. Recurring automation is disabled by default. Owner/Admin can select weekdays and time for one new AI topic/article per selected day, optionally authorising automatic website draft creation. It never publishes articles live. Turning recurrence off does not cancel existing one-off queued actions.

The `editorial` cron job checks every 15 minutes. Local trials use the existing signed-in, awake Mac scheduler and keep the original trial expiry; hosted deployments must call `/api/cron/editorial` with the configured `CRON_SECRET` bearer header. Work is deliberately bounded (one recurring discovery and one due article per tick); busy queues may take additional ticks. Recurrence catches up only within the same local day and skips missed days. One-off scheduled work runs on the next available tick. Errors are visible on each article. Uncertain remote delivery is paused for manual reconciliation to prevent duplicate drafts. Existing saved articles can be imported without deleting their originals.

The article studio uses three focused tabs: Topics, Drafts and Schedule. Existing drafts stay collapsed until opened; source evidence, duplicate checks, SEO details and recurring automation are expandable. Drafts use an on-demand visual editor with headings, bold/italic, lists, quotations, HTTPS links, tables, undo/redo, live word count and read-only preview. Article content remains Markdown in storage; preview and website delivery render sanitized HTML. Saving is explicit. Viewer accounts cannot edit the document.

### Article originality policy

Related topics, shared keywords and AI similarity opinions do not block drafting or website draft delivery. Existing published articles provide context for new audiences, questions, use cases and buying stages. "Write article with AI" remains the main action; related reading and refreshing are optional. Only an exact normalized published title or substantial copied body text (80% of the proposed article's five-word shingles, for articles of 100+ words) blocks the new copy. A small quotation in a longer original article is not treated as a duplicate of the shorter source. Incomplete website coverage is informational, not a lockout. Old broad AI classifications are discarded. Human review is still required.

## Sign-in security

- **Forgot password:** the login page links to `/forgot-password`. It emails a single-use link (valid 1 hour) and signs out every other session when the password changes. It needs email delivery configured in Settings and `APP_URL` set; if email isn't configured, use `npm run create-user -- email 'new password'` on the server.
- **Rate limiting:** failed logins and reset requests are counted in Postgres (5 per account, 20 per IP, per 15 minutes), so restarts don't clear them. Set `TRUSTED_PROXY_HOPS` to the number of reverse proxies in front of the app (default 1) so the real visitor IP is used.
- **First admin:** `ADMIN_EMAIL` / `ADMIN_PASSWORD` only create the very first owner. The password must be 12+ characters and cannot be `change-me`.
- **Outbound fetches:** pages the app reads from client websites (audits, sitemaps, CTR/refresh, repurpose-from-URL) are refused if they resolve to localhost, private networks or cloud metadata addresses.

### CTR Rewriter: target keyword, progress and history

- **Target keyword (required):** pick the keyword a page is meant to rank for. It comes from the page's Search Console queries; keywords another page of the site already ranks for as well or better are flagged with a warning and are kept out of the AI's focus. Every title and every description must contain the exact phrase, enforced when options are generated (the AI is retried, then the request is refused) and again when you save an edited version. The weekly automation picks the top query that no other page owns.
- **Mark as done:** a progress bar shows rewrites done vs in progress. Done rewrites move to **Completed rewrites** at the bottom, with before/after text, the metrics when suggested, and the measured 14- and 28-day results (CTR before vs after). Pages with a completed rewrite (or a completed title & meta task) are hidden from "Pages worth reviewing", the weekly automation and the daily SEO ideas. **Reopen** puts one back in progress and clears its results.
- **Delete:** every saved or completed rewrite can be deleted (needs delete permission). Deleting a completed one removes its tracking and lets the page be suggested again; the automation's 60-day cooldown for that page still applies.

### Website type

Each client has a **Website type** (Custom, WordPress, WordPress & WooCommerce, Shopify) on the client form. It tailors the "how to apply this title and description" instructions, hides "Apply to Shopify" for non-Shopify clients, and is passed to the AI as context. Existing clients start as "Not set" and behave as before.

## Client marketing profile

Each client has a **Marketing profile** step in onboarding and Edit client. Thirteen fields (what you sell, target customers, markets, differentiators, customer problems, key facts and numbers, certifications, pricing, conversion action, priority keywords, competitors, languages, never-say rules) are stored in `clients.business_profile` and added to every AI prompt through `brandContext` (`lib/business-profile.ts`). Five are marked essential; the client page shows a warning until they are filled in. The AI states only facts supplied here and treats "Never say or do" as a hard rule.
