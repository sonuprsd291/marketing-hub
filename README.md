# Marketing Hub

A complete marketing automation platform for agencies — SEO, Paid Ads, Social Media, and automated client reporting in one place.

## What it does

- **Client Management** — Add clients, connect their Google/Meta/Instagram accounts
- **SEO Automation** — Weekly GSC + GA4 pulls, AI-written summaries, rank tracking
- **Paid Ads** — Meta Ads + Google Ads reporting, budget alerts, performance trends  
- **Social Planner** — Write, schedule, and publish posts across all platforms
- **Auto Reports** — Weekly + monthly reports emailed to clients automatically
- **Alerts** — CTR drops, zero leads, budget spikes → notified instantly

## Tech Stack

- **Frontend/Backend** — Next.js 15 (App Router) + TypeScript
- **UI** — Tailwind CSS + shadcn/ui + Recharts
- **Database** — PostgreSQL + Prisma ORM
- **Auth** — NextAuth.js
- **APIs** — Google Search Console, GA4, Google Ads, Meta Marketing API, Instagram Graph API
- **Social Publishing** — Ayrshare
- **AI** — OpenAI / Gemini (content + summaries)

## Getting Started

```bash
# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local

# Set up database
npx prisma migrate dev

# Run dev server
npm run dev
```

## Project Structure

```
app/
  dashboard/        # Unified metrics overview
  clients/          # Client list + individual client pages
  seo/              # SEO reports and keyword tracking
  ads/              # Meta + Google Ads management
  social/           # Social media planner + calendar
  reports/          # Generated reports + history
  settings/         # API connections + account settings
lib/
  api/
    google/         # GSC + GA4 + Google Ads API clients
    meta/           # Meta Marketing API client
    gsc/            # Search Console helpers
    instagram/      # Instagram Graph API client
  automation/       # Scheduled jobs (reports, alerts, content)
  db/               # Prisma client + db helpers
prisma/
  schema.prisma     # Database schema
```

## Automation Jobs

| Job | Frequency | What it does |
|-----|-----------|--------------|
| SEO Data Pull | Weekly (Mon) | Pulls GSC + GA4 for all active clients |
| SEO Report | Weekly (Mon) | Generates AI summary + emails client |
| Ads Report | Weekly (Mon) | Meta + Google Ads KPIs + AI summary |
| Monthly Report | 1st of month | Full performance PDF to client |
| Daily Alerts | Daily | CTR drops, budget spikes, zero leads |
| Content Ideas | Weekly | AI-generated from ranking opportunities |
| Social Repurpose | On blog publish | Captions from new WordPress posts |
