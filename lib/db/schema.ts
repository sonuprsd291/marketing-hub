import type { ReviewInsightsData } from "../review-insight-rules";
import type { ClientRule } from "../seo-profile-rules";
import type { AiCheck } from "../seo-fit-rules";
import type { Skip, SkipReason } from "../seo-rank-rules";
import type { GbpFacts, OutsideChange, ProfileKeywords } from "../gbp-check-rules";
import type { ItemData } from "../gbp-items-rules";
import type { MapPlace } from "../map-grid-rules";
import type { ProfileEdit, ProfileValue } from "../gbp-profile-rules";
import { sql } from "drizzle-orm";
import type { UserRole } from "../permissions";
import type { BusinessType, ReportingConfig } from "../client-reporting";
import type { WebsiteType } from "../website-type";
import type { BusinessProfile } from "../business-profile";
import type { KeywordStrategy, GscInfo, SeedOrigin } from "../keyword-research-math";
import type { CrawlFacts } from "../crawl-math";
import type { StudioDesign, StudioKind } from "../studio-rules";
import {
  pgTable,
  uuid,
  text,
  boolean,
  timestamp,
  date,
  integer,
  doublePrecision,
  jsonb,
  serial,
  uniqueIndex,
  customType,
  index,
  check,
  primaryKey,
  numeric,
} from "drizzle-orm/pg-core";

export type Thresholds = {
  /** Max acceptable cost per lead (client currency). Alert when exceeded. */
  cplMax?: number;
  /** Min acceptable Meta CTR in %. */
  ctrMin?: number;
  /** Alert when a day spends this much with zero leads. */
  zeroLeadSpend?: number;
  /** Alert when daily spend exceeds this. */
  dailySpendMax?: number;
  /** Planned monthly ad budget; drives pacing alerts. */
  monthlyBudget?: number;
};

// ─── Users ──────────────────────────────────────────────
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  passwordHash: text("password_hash").notNull(),
  role: text("role").$type<UserRole>().notNull().default("viewer"),
  active: boolean("active").notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(0),
  lastLoginAt: timestamp("last_login_at", {withTimezone:true}),
  /** Push notification switches, {feature: on}. A missing feature uses its default (lib/notify-rules.ts). */
  notifications: jsonb("notifications").$type<Record<string, boolean>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t=>[check("users_role_valid",sql`${t.role} in ('owner','admin','editor','viewer')`),uniqueIndex("users_single_owner").on(t.role).where(sql`${t.role}='owner'`),uniqueIndex("users_email_normalized").on(sql`lower(${t.email})`)]);

/** Phones and browsers that receive push notifications. The subscription (address and keys) is sealed; only its hash is searchable. */
export const pushDevices = pgTable("push_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpointHash: text("endpoint_hash").notNull().unique(),
  secret: text("secret").notNull(),
  label: text("label").notNull(),
  /** Login version when it was added: "sign out everywhere" and password changes stop old devices. */
  sessionVersion: integer("session_version").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("push_devices_user").on(t.userId)]);

// ─── Clients ────────────────────────────────────────────
export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** The client this business belongs to, when one client has several businesses (e.g. one company owns three brands). Null = the business is its own client. */
  clientGroup: text("client_group"),
  website: text("website"),
  /** Platform the client's website runs on; null = not set. */
  websiteType: text("website_type").$type<WebsiteType>(),
  sitemapUrl: text("sitemap_url"),
  industry: text("industry"),
  businessType: text("business_type").$type<BusinessType>().notNull().default("lead_gen"),
  reporting: jsonb("reporting").$type<ReportingConfig>(),
  contactName: text("contact_name"),
  /** Comma-separated list of report recipients */
  reportEmails: text("report_emails"),
  currency: text("currency").notNull().default("INR"),
  brandVoice: text("brand_voice"),
  goals: text("goals"),
  /** Marketing profile the AI reads before writing or automating anything for this client. */
  businessProfile: jsonb("business_profile").$type<BusinessProfile>(),
  /** Words the team always excludes from this client's keywords, on top of the profile. */
  keywordRules: jsonb("keyword_rules").$type<ClientRule[]>().notNull().default([]),
  /** Brand searches: extra words that mean this brand (abbreviations, misspellings, sub-brands) and words that never count as brand. */
  brandSearch: jsonb("brand_search").$type<{ terms?: string[]; notBrand?: string[] }>(),
  /** Rankings: keyword groups in the order the team arranged them. Null = A–Z. Groups missing here follow A–Z; ungrouped is always last. */
  rankGroupOrder: jsonb("rank_group_order").$type<string[]>(),
  /** Services the agency provides (seo, google_ads, meta_ads, social). Null = all. Others are hidden in the dashboard. */
  services: jsonb("services").$type<string[]>(),
  active: boolean("active").notNull().default(true),
  /** No longer used: every report waits for a person to approve and send it. */
  autoSendReports: boolean("auto_send_reports").notNull().default(false),
  /** Publish AI-generated social posts without manual approval */
  autoPublishSocial: boolean("auto_publish_social").notNull().default(false),

  // Platform connections
  gscSiteUrl: text("gsc_site_url"),
  ga4PropertyId: text("ga4_property_id"),
  metaAdAccountId: text("meta_ad_account_id"),
  googleAdsCustomerId: text("google_ads_customer_id"),
  /** Daily live Google position checks (DataForSEO, paid per check). Off by default; an owner or admin turns it on per client. */
  serpTracking: boolean("serp_tracking").notNull().default(false),
  /** City for live checks in DataForSEO's form, e.g. "Mumbai,Maharashtra,India". Null = the agency's country. */
  serpLocation: text("serp_location"),
  facebookPageId: text("facebook_page_id"),
  instagramAccountId: text("instagram_account_id"),

  thresholds: jsonb("thresholds").$type<Thresholds>().notNull().default({}),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Integrations (agency-level OAuth / tokens) ─────────
export const integrations = pgTable("integrations", {
  provider: text("provider").primaryKey(), // google | meta
  /** Encrypted (lib/secret-box, purpose oauth-token:<provider>) through getIntegration/saveIntegration. Older rows may be plain text until re-sealed. */
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  accountLabel: text("account_label"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Key/value settings ─────────────────────────────────
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value"),
});

// ─── Daily metrics (one row per client/source/day) ──────
export const metricsDaily = pgTable(
  "metrics_daily",
  {
    id: serial("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // gsc | ga4 | meta | google_ads
    date: date("date", { mode: "string" }).notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    /** GSC: impression-weighted position sum (position * impressions) */
    positionSum: doublePrecision("position_sum").notNull().default(0),
    sessions: integer("sessions").notNull().default(0),
    users: integer("users").notNull().default(0),
    conversions: doublePrecision("conversions").notNull().default(0),
    spend: doublePrecision("spend").notNull().default(0),
    leads: doublePrecision("leads").notNull().default(0),
    revenue: doublePrecision("revenue").notNull().default(0),
    purchases: doublePrecision("purchases").notNull().default(0),
    purchaseRevenue: doublePrecision("purchase_revenue").notNull().default(0),
  },
  (t) => [uniqueIndex("metrics_daily_uniq").on(t.clientId, t.source, t.date)],
);

// ─── SEO snapshots (replaced on each sync) ──────────────
export const keywordStats = pgTable(
  "keyword_stats",
  {
    id: serial("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    query: text("query").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    ctr: doublePrecision("ctr").notNull().default(0),
    position: doublePrecision("position").notNull().default(0),
    prevClicks: integer("prev_clicks").notNull().default(0),
    prevPosition: doublePrecision("prev_position"),
  },
  (t) => [index("keyword_stats_client").on(t.clientId)],
);

/** Search Console by month, kept after Google's 16-month window: one row per query or page per finished month. */
export const gscMonthly = pgTable(
  "gsc_monthly",
  {
    id: serial("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    month: text("month").notNull(), // YYYY-MM
    kind: text("kind").notNull(), // query | page | total
    key: text("key").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    position: doublePrecision("position").notNull().default(0),
  },
  (t) => [uniqueIndex("gsc_monthly_key").on(t.clientId, t.month, t.kind, t.key), index("gsc_monthly_client_month").on(t.clientId, t.month)],
);

/**
 * Full Search Console data, one row per day × query × page × country × device (country is ISO alpha-3, device DESKTOP/MOBILE/TABLET).
 * page = "" rows are Google's own per-query figures (one impression per results page, position of the best page);
 * page rows are counted per page, so a query shown with two pages counts twice there. Position is stored as a sum × impressions.
 */
export const gscFacts = pgTable(
  "gsc_facts",
  {
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    query: text("query").notNull(),
    page: text("page").notNull().default(""),
    country: text("country").notNull().default(""),
    device: text("device").notNull().default(""),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    positionSum: doublePrecision("position_sum").notNull().default(0),
  },
  (t) => [index("gsc_facts_client_date").on(t.clientId, t.date), index("gsc_facts_client_query").on(t.clientId, t.query), index("gsc_facts_client_page").on(t.clientId, t.page)],
);

/** Which days of full Search Console data are stored for a client (a day is loaded once Google marks it final). */
export const gscFactDays = pgTable(
  "gsc_fact_days",
  {
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    queryRows: integer("query_rows").notNull().default(0),
    pageRows: integer("page_rows").notNull().default(0),
    /** Google stopped at its per-day row limit, so the long tail of that day is missing. */
    capped: boolean("capped").notNull().default(false),
    appearance: boolean("appearance").notNull().default(false),
    /** Google's own total per page is stored for this day (gsc_page_days). */
    pageTotals: boolean("page_totals").notNull().default(false),
    loadedAt: timestamp("loaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.date] })],
);

/**
 * Google's own total per page per day, including the searches it hides for privacy. Adding up a page's searches in
 * gsc_facts misses those, so every page total comes from here.
 */
export const gscPageDays = pgTable(
  "gsc_page_days",
  {
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    page: text("page").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    positionSum: doublePrecision("position_sum").notNull().default(0),
  },
  (t) => [index("gsc_page_days_client_date").on(t.clientId, t.date), index("gsc_page_days_client_page").on(t.clientId, t.page)],
);

/** Rich results and other search appearances (review stars, FAQ, video…) per day and page. */
export const gscAppearance = pgTable(
  "gsc_appearance",
  {
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    appearance: text("appearance").notNull(),
    page: text("page").notNull().default(""),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    positionSum: doublePrecision("position_sum").notNull().default(0),
  },
  (t) => [index("gsc_appearance_client_date").on(t.clientId, t.date)],
);

export const pageStats = pgTable(
  "page_stats",
  {
    id: serial("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    page: text("page").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    ctr: doublePrecision("ctr").notNull().default(0),
    position: doublePrecision("position").notNull().default(0),
    prevClicks: integer("prev_clicks").notNull().default(0),
  },
  (t) => [index("page_stats_client").on(t.clientId)],
);

// ─── Campaign snapshot (last 7 days, replaced on sync) ──
export const campaignStats = pgTable(
  "campaign_stats",
  {
    id: serial("id").primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // meta | google_ads
    campaignId: text("campaign_id").notNull(),
    name: text("name").notNull(),
    status: text("status"),
    spend: doublePrecision("spend").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    leads: doublePrecision("leads").notNull().default(0),
    revenue: doublePrecision("revenue").notNull().default(0),
    purchases: doublePrecision("purchases").notNull().default(0),
    purchaseRevenue: doublePrecision("purchase_revenue").notNull().default(0),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("campaign_stats_client").on(t.clientId)],
);

// ─── Reports ────────────────────────────────────────────
export type ReportStatus = "draft" | "sent" | "failed";

export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // weekly | monthly
  periodStart: date("period_start", { mode: "string" }).notNull(),
  periodEnd: date("period_end", { mode: "string" }).notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  summary: text("summary"),
  /** Team-only brief: every drop, causes and risk. Never emailed, rendered into the client report or returned by MCP. */
  teamSummary: text("team_summary"),
  status: text("status").$type<ReportStatus>().notNull().default("draft"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  sentTo: text("sent_to"),
  /** The person who approved and sent it. */
  sentBy: text("sent_by"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Social posts ───────────────────────────────────────
/** draft = waiting for approval. scheduled = approved, waits for its time. rejected = turned down, kept so the app that sent it can see that. */
export type PostStatus = "draft" | "scheduled" | "publishing" | "published" | "failed" | "rejected";
export type PostKind = "reel" | "carousel" | "picture" | "story" | "text";
export type PostMediaRef = { id: string; role: "media" | "cover" };

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Images uploaded for social posts. Served from /api/media/<id> and deleted once the post is published. */
export const mediaUploads = pgTable("media_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Plugins and add-ons the agency makes, for download in Settings. Files only: no client data. */
export const addons = pgTable("addons", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  kind: text("kind").$type<"wordpress" | "shopify" | "browser" | "script" | "other">().notNull(),
  version: text("version").notNull(),
  description: text("description").notNull().default(""),
  filename: text("filename").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const socialPosts = pgTable("social_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  platforms: text("platforms").array().notNull(), // facebook | instagram
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  link: text("link"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  status: text("status").$type<PostStatus>().notNull().default("draft"),
  source: text("source").notNull().default("manual"), // manual | ai
  results: jsonb("results").$type<Record<string, unknown>>().notNull().default({}),
  error: text("error"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** What the files make together; null for posts written in the Hub (text, or one picture in imageUrl). */
  kind: text("kind").$type<PostKind>(),
  /** Files from post_media, in the order they are shown. */
  media: jsonb("media").$type<PostMediaRef[]>().notNull().default([]),
  /** The sending app's own reference. One post per client and reference. */
  externalRef: text("external_ref"),
  /** Publishing lock: only the run holding this token may post, until the time runs out. */
  lockToken: text("lock_token"),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  failedAt: timestamp("failed_at", { withTimezone: true }),
}, (t) => [uniqueIndex("social_posts_client_ref").on(t.clientId, t.externalRef)]);

/** Pictures and videos for social posts. The file itself is in S3-type storage (lib/storage.ts); this is its record. */
export const postMedia = pgTable("post_media", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull(),
  filename: text("filename").notNull(),
  contentType: text("content_type").$type<"image/jpeg" | "video/mp4">().notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  storageKey: text("storage_key").notNull(),
  /** Set once the file arrived and its size, type and sha256 were checked. */
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  /** Storage's fingerprint of the checked file, so a later swap is noticed. */
  etag: text("etag"),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Content studio: graphics and short videos. Only the design is kept; the picture or video file is made in the browser when someone downloads it. */
export const studioPieces = pgTable("studio_pieces", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  kind: text("kind").$type<StudioKind>().notNull(),
  title: text("title").notNull(),
  brief: text("brief").notNull().default(""),
  caption: text("caption").notNull().default(""),
  design: jsonb("design").$type<StudioDesign>().notNull(),
  /** Last time it was added to the Social calendar as a draft. */
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("studio_pieces_client_updated").on(t.clientId, t.updatedAt)]);
export type StudioPiece = typeof studioPieces.$inferSelect;

// ─── Content ideas / SEO tasks ──────────────────────────
export const contentIdeas = pgTable("content_ideas", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // blog | refresh | ctr_fix | ad_copy
  title: text("title").notNull(),
  brief: text("brief"),
  keywords: text("keywords").array().notNull().default([]),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("new"), // new | approved | done | dismissed | archived (not opened for 30 days) | merged (duplicate)
  /** When a person last opened it (or it was made or restored). Unopened for 30 days = archived. */
  lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Technical SEO issues (site crawl, Google Search Console, Bing Webmaster) ──
export const seoIssues = pgTable(
  "seo_issues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    source: text("source").notNull(), // site | gsc | bing
    kind: text("kind").notNull(),
    severity: text("severity").notNull().default("medium"), // high | medium | low
    url: text("url").notNull().default(""),
    title: text("title").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").notNull().default("open"), // open | awaiting_approval | fixed | ignored
    fix: jsonb("fix").$type<Record<string, unknown>>().notNull().default({}),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("seo_issues_uniq").on(t.clientId, t.source, t.kind, t.url)],
);
export type SeoIssue = typeof seoIssues.$inferSelect;

// Google index status of every sitemap page (URL Inspection API). No PII: page addresses only.
export const indexStatus = pgTable(
  "index_status",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    inSitemap: boolean("in_sitemap").notNull().default(true),
    sitemap: text("sitemap").notNull().default(""), // the first sitemap file that lists it
    sitemaps: text("sitemaps").array().notNull().default([]), // every sitemap file that lists it
    state: text("state").notNull().default("unchecked"), // indexed | not_indexed | unchecked | error
    reason: text("reason").notNull().default(""),
    verdict: text("verdict").notNull().default(""),
    coverage: text("coverage").notNull().default(""),
    robots: text("robots").notNull().default(""),
    indexing: text("indexing").notNull().default(""),
    fetchState: text("fetch_state").notNull().default(""),
    googleCanonical: text("google_canonical").notNull().default(""),
    userCanonical: text("user_canonical").notNull().default(""),
    lastCrawl: timestamp("last_crawl", { withTimezone: true }),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    // Bing Webmaster (GetUrlInfo): same states and reasons as Google.
    bingState: text("bing_state").notNull().default("unchecked"),
    bingReason: text("bing_reason").notNull().default(""),
    bingHttp: integer("bing_http"),
    bingNote: text("bing_note").notNull().default(""),
    bingDiscovered: timestamp("bing_discovered", { withTimezone: true }),
    bingCrawl: timestamp("bing_crawl", { withTimezone: true }),
    bingCheckedAt: timestamp("bing_checked_at", { withTimezone: true }),
    // Where the page came from: the sitemap, Search Console (shown in search but not in the sitemap) or added by hand.
    origin: text("origin").notNull().default("sitemap"),
    // The Hub's own fetch of the page: answer code, where redirects lead, title, canonical, robots, word count.
    crawl: jsonb("crawl").$type<CrawlFacts | null>(),
    crawledAt: timestamp("crawled_at", { withTimezone: true }),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("index_status_uniq").on(t.clientId, t.url), index("index_status_client_state").on(t.clientId, t.state)],
);
export type IndexStatus = typeof indexStatus.$inferSelect;

// Each sitemap file of a client: does it open, what it lists, and what Search Console / Bing say about it.
export const sitemapFiles = pgTable(
  "sitemap_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    parent: text("parent").notNull().default(""),
    kind: text("kind").notNull().default("error"), // index | urlset | invalid | error | unread (known to Google/Bing only)
    http: integer("http").notNull().default(0),
    pages: integer("pages").notNull().default(0),
    children: integer("children").notNull().default(0),
    bytes: integer("bytes").notNull().default(0),
    error: text("error").notNull().default(""),
    google: jsonb("google").$type<{ submitted: boolean; lastRead: string | null; errors?: number; warnings?: number; pending?: boolean; urls?: number } | null>(),
    bing: jsonb("bing").$type<{ submitted: boolean; lastRead: string | null; status?: string; urls?: number } | null>(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sitemap_files_uniq").on(t.clientId, t.url)],
);
export type SitemapFileRow = typeof sitemapFiles.$inferSelect;

// ─── Alerts ─────────────────────────────────────────────
export const alerts = pgTable(
  "alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    severity: text("severity").notNull().default("warning"), // info | warning | critical
    message: text("message").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    resolved: boolean("resolved").notNull().default(false),
    /** Why it happened, added by the team (e.g. "Paused on purpose for Diwali"). Reports use it instead of guessing. */
    note: text("note"),
    /** AI suggestion {why, next, confidence} as JSON. Shown to the team only; reports never use it (only `note` counts). */
    aiExplanation: text("ai_explanation"),
    aiExplainedAt: timestamp("ai_explained_at", { withTimezone: true }),
    /** Last day the daily check saw the problem (day = the first). */
    lastDay: date("last_day", { mode: "string" }),
    /** Last retest: still (seen again) | unknown (could not be confirmed) | gone. */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    checkState: text("check_state"),
    /** What is wrong, so the next check can test exactly that (lib/alert-recheck-rules.ts). */
    evidence: jsonb("evidence").$type<{ items?: string[]; ours?: string[]; usual?: number }>(),
    /** fixed | ours | away | auto | replaced. Null on alerts closed before this was kept. */
    closedHow: text("closed_how"),
    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** "This was us" and "Put away": the same problem stays closed until a check has seen it gone once (put away: or until it is worse). */
    quiet: boolean("quiet").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("alerts_dedupe").on(t.clientId, t.type, t.day)],
);

/** Every open, close and reopen of an alert: who, when and their note. */
export const alertEvents = pgTable("alert_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  alertId: uuid("alert_id").notNull().references(() => alerts.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // opened | reopened | fixed | ours | away | auto
  by: text("by").notNull(),
  note: text("note"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("alert_events_alert").on(t.alertId, t.at)]);

// ─── Job log ────────────────────────────────────────────
export const jobRuns = pgTable("job_runs", {
  id: serial("id").primaryKey(),
  job: text("job").notNull(),
  status: text("status").notNull(), // success | partial | error
  message: text("message"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Report = typeof reports.$inferSelect;
export type SocialPost = typeof socialPosts.$inferSelect;
export type ContentIdea = typeof contentIdeas.$inferSelect;
export type Alert = typeof alerts.$inferSelect;

// ─── Per-client website / store connections ─────────────
export type SiteProvider = "shopify" | "wordpress";
export const siteConnections = pgTable(
  "site_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    provider: text("provider").$type<SiteProvider>().notNull(),
    /** Shopify: shop.myshopify.com · WordPress: https://site.com */
    siteUrl: text("site_url").notNull(),
    /** Shopify: client ID (blank when using an shpat_ token) · WordPress: username */
    username: text("username"),
    /** Encrypted: Shopify client secret or shpat_ token · WordPress application password */
    secret: text("secret").notNull(),
    /** Sync orders into conversion data (Shopify orders / WooCommerce orders) */
    syncOrders: boolean("sync_orders").notNull().default(true),
    status: text("status").notNull().default("ok"), // ok | error
    lastError: text("last_error"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("site_connections_client_provider").on(t.clientId, t.provider)],
);
export type SiteConnection = typeof siteConnections.$inferSelect;

// Expiring, one-use team invitations. The raw bearer token is never persisted.
export const teamInvites=pgTable("team_invites",{
 id:uuid("id").primaryKey().defaultRandom(),
 email:text("email").notNull(),
 name:text("name"),
 role:text("role").$type<Exclude<UserRole,"owner">>().notNull(),
 tokenHash:text("token_hash").notNull().unique(),
 invitedBy:uuid("invited_by").notNull().references(()=>users.id,{onDelete:"cascade"}),
 expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),
 usedAt:timestamp("used_at",{withTimezone:true}),
 revokedAt:timestamp("revoked_at",{withTimezone:true}),
 createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[check("team_invites_role_valid",sql`${t.role} in ('admin','editor','viewer')`),uniqueIndex("team_invites_pending_email").on(t.email).where(sql`${t.usedAt} is null and ${t.revokedAt} is null`)]);

// Durable editorial queue. A unique occurrence prevents recurring runs making duplicate topics.
export const editorialEntries=pgTable('editorial_entries',{
 id:uuid('id').primaryKey().defaultRandom(),
 clientId:uuid('client_id').notNull().references(()=>clients.id,{onDelete:'cascade'}),
 title:text('title').notNull(),brief:text('brief').notNull().default(''),
 keywords:text('keywords').array().notNull().default([]),
 weekStart:date('week_start',{mode:'string'}).notNull(),
 status:text('status').notNull().default('topic'),
 article:text('article').notNull().default(''),
 data:jsonb('data').$type<Record<string,unknown>>().notNull().default({}),
 scheduledAt:timestamp('scheduled_at',{withTimezone:true}),
 provider:text('provider').$type<SiteProvider>(),
 blogId:text('blog_id'),
 occurrence:text('occurrence').unique(),
 error:text('error'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
});
export const editorialAutomations=pgTable('editorial_automations',{
 clientId:uuid('client_id').primaryKey().references(()=>clients.id,{onDelete:'cascade'}),
 enabled:boolean('enabled').notNull().default(false),
 days:jsonb('days').$type<number[]>().notNull().default([]),
 time:text('time').notNull().default('09:00'),
 timezone:text('timezone').notNull().default('Asia/Kolkata'),
 provider:text('provider').$type<SiteProvider>(),blogId:text('blog_id'),
 deliver:boolean('deliver').notNull().default(false),
 focus:text('focus').notNull().default(''),
 enabledAt:timestamp('enabled_at',{withTimezone:true}).notNull().defaultNow(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
});
export type EditorialEntry=typeof editorialEntries.$inferSelect;

// Public website copy only; credentials remain in site_connections.
export const siteContentSnapshots=pgTable('site_content_snapshots',{
 clientId:uuid('client_id').notNull().references(()=>clients.id,{onDelete:'cascade'}),
 provider:text('provider').notNull(),siteUrl:text('site_url').notNull(),
 articles:jsonb('articles').$type<import('../content-overlap').PublishedArticle[]>().notNull().default([]),
 complete:boolean('complete').notNull().default(false),
 error:text('error'),checkedAt:timestamp('checked_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('site_content_snapshots_client_provider').on(t.clientId,t.provider)]);

// Weekly CTR suggestions. Creates review-only rewrites; it never edits a live website.
export const ctrAutomations=pgTable('ctr_automations',{
 clientId:uuid('client_id').primaryKey().references(()=>clients.id,{onDelete:'cascade'}),
 enabled:boolean('enabled').notNull().default(false),
 days:jsonb('days').$type<number[]>().notNull().default([]),
 time:text('time').notNull().default('09:00'),
 timezone:text('timezone').notNull().default('Asia/Kolkata'),
 pagesPerRun:integer('pages_per_run').notNull().default(2),
 enabledAt:timestamp('enabled_at',{withTimezone:true}).notNull().defaultNow(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
});
export const ctrAutoRuns=pgTable('ctr_auto_runs',{
 id:uuid('id').primaryKey().defaultRandom(),
 clientId:uuid('client_id').notNull().references(()=>clients.id,{onDelete:'cascade'}),
 page:text('page').notNull(),
 runDay:date('run_day',{mode:'string'}).notNull(),
 status:text('status').notNull().default('running'),
 ideaId:uuid('idea_id'),
 error:text('error'),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('ctr_auto_runs_client_page_day').on(t.clientId,t.page,t.runDay),index('ctr_auto_runs_client_created').on(t.clientId,t.createdAt)]);

// ─── Login protection and password reset ────────────────
/** One row per failed login or password-reset request, used for rate limiting that survives restarts. */
export const authAttempts = pgTable("auth_attempts", {
  id: serial("id").primaryKey(),
  kind: text("kind").$type<"login" | "reset" | "register">().notNull(),
  key: text("key").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("auth_attempts_lookup").on(t.kind, t.key, t.at)]);

/** Single-use password reset links. Only a SHA-256 hash of the token is stored. */
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("password_reset_tokens_user").on(t.userId)]);

// ─── On-page SEO changes (draft → approved → live → verified, with rollback) ───
export type ChangeField = "title" | "meta" | "h1" | "alt" | "canonical" | "noindex" | "schema" | "og_title" | "og_description" | "redirect" | "content" | "site_file";
export type ChangeStatus = "draft" | "approved" | "queued" | "live" | "verified" | "failed" | "manual" | "rejected" | "rolled_back";
export type ChangeRoute = "wordpress" | "shopify" | "github" | "manual";
export const seoChanges = pgTable(
  "seo_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    field: text("field").$type<ChangeField>().notNull(),
    /** Extra address inside the page, e.g. { src } for an image's alt text or { from } for a redirect. */
    target: jsonb("target").$type<Record<string, string>>().notNull().default({}),
    before: text("before").notNull().default(""),
    after: text("after").notNull(),
    reason: text("reason").notNull().default(""),
    source: text("source").notNull().default("manual"), // technical | ctr | refresh | manual | autopilot
    sourceId: text("source_id"),
    status: text("status").$type<ChangeStatus>().notNull().default("draft"),
    route: text("route").$type<ChangeRoute>(),
    /** What the website returned when the change went live (ids, previous value, PR link). Used for rollback. */
    applied: jsonb("applied").$type<Record<string, unknown>>().notNull().default({}),
    error: text("error"),
    approvedBy: text("approved_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
  },
  (t) => [index("seo_changes_client_status").on(t.clientId, t.status)],
);
export type SeoChange = typeof seoChanges.$inferSelect;

// ─── Per-client code repository (custom-built websites: changes go out as pull requests) ───
export const repoConnections = pgTable("repo_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().unique().references(() => clients.id, { onDelete: "cascade" }),
  provider: text("provider").notNull().default("github"),
  /** owner/name */
  repo: text("repo").notNull(),
  /** Branch the live site deploys from. */
  branch: text("branch").notNull().default("main"),
  /** Encrypted fine-grained access token (contents + pull requests on this one repo). */
  secret: text("secret").notNull(),
  /** weekly = one batched pull request per week · each = one pull request per approved change */
  batching: text("batching").notNull().default("weekly"),
  status: text("status").notNull().default("ok"),
  lastError: text("last_error"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type RepoConnection = typeof repoConnections.$inferSelect;

/** What the team did with an AI draft: approved as written, edited, or rejected. Feeds each client's AI lessons. Never holds personal data. */
export const aiFeedback = pgTable(
  "ai_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(), // website_copy | social_post | article | gmb_post | report_summary | alert_explainer
    outcome: text("outcome").notNull(), // approved | edited | rejected
    aiText: text("ai_text").notNull().default(""),
    finalText: text("final_text").notNull().default(""),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_feedback_client_feature").on(t.clientId, t.feature, t.createdAt)],
);
export type AiFeedback = typeof aiFeedback.$inferSelect;

/** Saved AI answers for identical requests, so asking the same thing twice costs nothing. Expired rows are deleted daily. */
export const aiCache = pgTable("ai_cache", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  feature: text("feature"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One AI request: which provider answered, tokens used and the estimated cost (paid providers). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    providerId: text("provider_id").notNull(),
    providerLabel: text("provider_label").notNull(),
    model: text("model").notNull(),
    tier: text("tier").notNull().default("free"),
    feature: text("feature").notNull().default("Other"),
    client: text("client"),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    /** True when the provider did not report tokens and they were estimated from the text length. */
    estimated: boolean("estimated").notNull().default(false),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
  },
  (t) => [index("ai_usage_at_idx").on(t.at), index("ai_usage_provider_at_idx").on(t.providerId, t.at)],
);

// ─── Rank tracking: keywords a client wants to watch, and their daily Google position ──
export const rankKeywords = pgTable(
  "rank_keywords",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    /** Optional label to group keywords (product line, service, location); null = ungrouped. */
    groupName: text("group_name"),
    /** A main target keyword: first in every SEO list, queue and AI brief. Tracked keywords come next. */
    main: boolean("main").notNull().default(false),
    /** The page meant to rank for this keyword; a different page ranking (or several sharing it) is flagged. Null = not set. */
    targetUrl: text("target_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("rank_keywords_client_keyword").on(t.clientId, t.keyword)],
);

export const rankHistory = pgTable(
  "rank_history",
  {
    keywordId: uuid("keyword_id").notNull().references(() => rankKeywords.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    position: doublePrecision("position").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    /** The page Google showed most for this keyword that day. */
    page: text("page"),
    /** Position on phones and on computers that day (Search Console device split). */
    mobilePosition: doublePrecision("mobile_position"),
    desktopPosition: doublePrecision("desktop_position"),
  },
  (t) => [primaryKey({ columns: [t.keywordId, t.date] })],
);
/** Live Google position from a real results page (DataForSEO). Null position = not in the results read. */
export const serpRanks = pgTable(
  "serp_ranks",
  {
    keywordId: uuid("keyword_id").notNull().references(() => rankKeywords.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    position: integer("position"),
    url: text("url"),
    /** How many results were read, so "not in top 30" can be shown. */
    depth: integer("depth").notNull().default(100),
    /** mobile | desktop: which results page was read. */
    device: text("device"),
    /** City or country checked, as sent to DataForSEO. */
    location: text("location"),
    /** The client's place in the map pack (1–3), null when not in it or there was none. */
    localPack: integer("local_pack"),
    /** Google showed an AI Overview above the results: clicks fall even when the position holds. */
    aiOverview: boolean("ai_overview").notNull().default(false),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.keywordId, t.date] })],
);

/** Every domain on a live Google results page (top 20 organic, best position per domain), for competitor share of voice. Kept 180 days. */
export const serpResults = pgTable(
  "serp_results",
  {
    keywordId: uuid("keyword_id").notNull().references(() => rankKeywords.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    domain: text("domain").notNull(),
    position: integer("position").notNull(),
    url: text("url"),
  },
  (t) => [primaryKey({ columns: [t.keywordId, t.date, t.domain] }), index("serp_results_date").on(t.date)],
);

/** Monthly Google searches per keyword (Google Ads Keyword Planner), refreshed about monthly. */
export const keywordVolumes = pgTable(
  "keyword_volumes",
  {
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    searches: integer("searches"),
    competition: text("competition"),
    competitionIndex: integer("competition_index"),
    /** Top-of-page bid range, in the Google Ads account's currency. */
    lowBid: doublePrecision("low_bid"),
    highBid: doublePrecision("high_bid"),
    /** Last 12 months of searches, oldest first. */
    trend: jsonb("trend").$type<number[]>().notNull().default([]),
    /** Where the numbers came from: google_ads, dataforseo, upload or keyword_research. Null = before this was recorded. */
    source: text("source"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.keyword] })],
);

/** Keyword research searches (SEO > Check > Keyword research): the seeds asked and the ideas returned, kept so a search is never paid for twice. */
export const keywordResearch = pgTable(
  "keyword_research",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    seeds: text("seeds").array().notNull().default([]),
    url: text("url"),
    locationCode: integer("location_code").notNull(),
    languageCode: text("language_code").notNull(),
    /** google_ads | dataforseo */
    source: text("source").notNull(),
    /** Currency of the bid columns: the Google Ads account's, or USD from DataForSEO. */
    currency: text("currency"),
    ideas: jsonb("ideas").$type<{ keyword: string; searches: number | null; competition: "low" | "medium" | "high" | null; competitionIndex: number | null; lowBid: number | null; highBid: number | null; trend: number[] }[]>().notNull().default([]),
    /** What this research is for, in the team's words (optional); the AI strategy works toward it. */
    goal: text("goal"),
    /** AI keyword strategy built from these ideas and the client's profile (null until asked). */
    strategy: jsonb("strategy").$type<KeywordStrategy | null>(),
    /** Search Console for the research keywords (query → totals and pages), last 90 days at search time. Null = not connected. */
    gsc: jsonb("gsc").$type<Record<string, GscInfo> | null>(),
    /** Where each seed came from: the site's Search Console queries, the AI (business profile) or typed by a person. */
    seedOrigin: jsonb("seed_origin").$type<Record<string, SeedOrigin>>().notNull().default({}),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("keyword_research_client_created").on(t.clientId, t.createdAt)],
);
export type KeywordResearch = typeof keywordResearch.$inferSelect;

/** Spend on paid data APIs per month, so a monthly cap can be enforced. */
export const apiSpend = pgTable(
  "api_spend",
  {
    provider: text("provider").notNull(),
    month: text("month").notNull(),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    calls: integer("calls").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.provider, t.month] })],
);
export type RankKeyword = typeof rankKeywords.$inferSelect;
export type RankHistory = typeof rankHistory.$inferSelect;

// ─── Paid ads changes: every change the app makes in Meta / Google Ads, with what it replaced (for undo) ──
export type AdAction = "pause_ad" | "turn_on" | "add_negatives" | "add_keywords" | "budget_change" | "create_ad" | "shopping_title";
export type AdChangeStatus = "draft" | "approved" | "live" | "failed" | "rolled_back" | "rejected";
export const adChanges = pgTable(
  "ad_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // meta | google_ads | merchant
    action: text("action").$type<AdAction>().notNull(),
    title: text("title").notNull(),
    reason: text("reason").notNull().default(""),
    /** What to change: ids, names, terms, amounts. */
    target: jsonb("target").$type<Record<string, unknown>>().notNull().default({}),
    /** Filled when applied: what it replaced and what was created, so it can be undone. */
    applied: jsonb("applied").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").$type<AdChangeStatus>().notNull().default("draft"),
    source: text("source").notNull().default("autopilot"),
    error: text("error"),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ad_changes_client_status").on(t.clientId, t.status)],
);
export type AdChange = typeof adChanges.$inferSelect;

/** Ads workflow ticks per client (lib/ad-workflow-steps.ts). Monthly and weekly ticks stop counting when a new month or week starts. */
export const adWorkflow = pgTable("ad_workflow", {
  clientId: uuid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  ticks: jsonb("ticks").$type<Record<string, { at: string; by: string; skip?: boolean }>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─── Meta ad rules: checked daily; changes they ask for are drafts in ad_changes ──
export const adRules = pgTable("ad_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Conditions, filters and action (RuleSpec in lib/ad-rules-math.ts). */
  spec: jsonb("spec").$type<Record<string, unknown>>().notNull(),
  mode: text("mode").$type<"off" | "watch" | "on">().notNull().default("off"),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastNote: text("last_note"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ad_rules_client").on(t.clientId)]);
export type AdRule = typeof adRules.$inferSelect;

/** Each time a rule caught something. */
export const adRuleHits = pgTable("ad_rule_hits", {
  id: uuid("id").primaryKey().defaultRandom(),
  ruleId: uuid("rule_id").notNull().references(() => adRules.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  objectId: text("object_id").notNull(),
  objectName: text("object_name").notNull(),
  campaignId: text("campaign_id").notNull().default(""),
  /** Last day of data the rule looked at. */
  day: date("day", { mode: "string" }).notNull(),
  outcome: text("outcome").$type<"watched" | "drafted" | "task" | "alert" | "skipped">().notNull(),
  /** The numbers that matched, or why nothing was drafted. */
  note: text("note").notNull().default(""),
  changeId: uuid("change_id").references(() => adChanges.id, { onDelete: "set null" }),
  /** The campaign 7 days before and after an applied change. */
  result: jsonb("result").$type<{ before: { spend: number; results: number }; after: { spend: number; results: number } }>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("ad_rule_hits_once").on(t.ruleId, t.objectId, t.day), index("ad_rule_hits_client").on(t.clientId, t.createdAt)]);
export type AdRuleHit = typeof adRuleHits.$inferSelect;

// ─── Social media results (every post on the account, not only Hub posts) ──
export type MediaFormat = "reel" | "video" | "carousel" | "image" | "text" | "story";
export const socialMedia = pgTable("social_media", {
  id: serial("id").primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  platform: text("platform").$type<"facebook" | "instagram">().notNull(),
  mediaId: text("media_id").notNull(),
  format: text("format").$type<MediaFormat>().notNull(),
  caption: text("caption").notNull().default(""),
  permalink: text("permalink"),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
  views: integer("views"),
  reach: integer("reach"),
  likes: integer("likes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  shares: integer("shares"),
  saves: integer("saves"),
  watchTimeMs: integer("watch_time_ms"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("social_media_uniq").on(t.clientId, t.platform, t.mediaId), index("social_media_client_posted").on(t.clientId, t.postedAt)]);
export type SocialMedia = typeof socialMedia.$inferSelect;

// ─── OAuth for the Claude connector (MCP). Secrets are stored only as SHA-256 hashes. ──
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(), // random id (DCR) or the https URL of a Client ID Metadata Document
  name: text("name").notNull().default("Claude"),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope").notNull(),
  resource: text("resource"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
export const oauthTokens = pgTable("oauth_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: text("client_id").notNull(),
  clientName: text("client_name").notNull().default("Claude"),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessHash: text("access_hash").notNull(),
  refreshHash: text("refresh_hash").notNull(),
  scope: text("scope").notNull(),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
  refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("oauth_tokens_access").on(t.accessHash), uniqueIndex("oauth_tokens_refresh").on(t.refreshHash), index("oauth_tokens_user").on(t.userId)]);
export type OauthToken = typeof oauthTokens.$inferSelect;

// ─── Extra per-client connections (DBS Business Suite, IndiaMART, Google Business Profile, Merchant Center, LinkedIn) ──
export type ExtraProvider = "dbs_suite" | "indiamart" | "gbp" | "merchant" | "linkedin";
export const clientIntegrations = pgTable("client_integrations", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  provider: text("provider").$type<ExtraProvider>().notNull(),
  /** Non-secret settings: workspace URL, location / account ids, names shown in the UI */
  config: jsonb("config").$type<Record<string, string>>().notNull().default({}),
  /** Encrypted (lib/secret-box) API key or token; null for providers that use the agency's Google/LinkedIn sign-in */
  secret: text("secret"),
  /** The last good sync. Null = never read, also when the link was changed to another address, account or page since (lib/client-integrations-rules.ts) */
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  /** When the link was made. For a Business Suite, Merchant Center and LinkedIn: when it was last changed to another one, and from the first good read on the time of that read. Earlier when the same account or page was linked and read before (linkStart). For IndiaMART: when this account was linked */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.provider] })]);
export type ClientIntegration = typeof clientIntegrations.$inferSelect;

/** Leads from the client's CRM (DBS Business Suite) or IndiaMART, with campaign data only — no names, phones or emails. */
export const crmLeads = pgTable("crm_leads", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  origin: text("origin").$type<"dbs_suite" | "indiamart">().notNull(),
  externalId: text("external_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  channel: text("channel").notNull(),
  source: text("source"),
  stageName: text("stage_name"),
  stageType: text("stage_type").$type<"open" | "won" | "lost">().notNull().default("open"),
  stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }),
  value: doublePrecision("value").notNull().default(0),
  invoiced: doublePrecision("invoiced").notNull().default(0),
  paid: doublePrecision("paid").notNull().default(0),
  campaign: text("campaign"),
  adGroup: text("ad_group"),
  ad: text("ad"),
  campaignId: text("campaign_id"),
  adGroupId: text("ad_group_id"),
  adId: text("ad_id"),
  /** In a stage the CRM calls qualified, or won. Null = stored before the Hub kept this. */
  qualified: boolean("qualified"),
  term: text("term"),
  landingPath: text("landing_path"),
  formName: text("form_name"),
  /** Product or requirement (IndiaMART) */
  product: text("product"),
  city: text("city"),
  /** IndiaMART enquiry already sent on to the client's Business Suite (counted from there, not twice) */
  forwarded: boolean("forwarded").notNull().default(false),
}, (t) => [primaryKey({ columns: [t.clientId, t.origin, t.externalId] }), index("crm_leads_client_created").on(t.clientId, t.createdAt)]);
export type CrmLead = typeof crmLeads.$inferSelect;

/** Store orders (Shopify / WooCommerce) for the profit page: money, outcome and campaign only. No names, phones, emails or addresses. */
export const storeOrders = pgTable("store_orders", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  source: text("source").$type<"shopify" | "woocommerce">().notNull(),
  externalId: text("external_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  /** Order date in the store's time zone. */
  day: date("day", { mode: "string" }).notNull(),
  payment: text("payment").$type<"cod" | "prepaid">().notNull(),
  outcome: text("outcome").$type<"delivered" | "shipped" | "open" | "returned" | "cancelled">().notNull(),
  total: doublePrecision("total").notNull().default(0),
  net: doublePrecision("net").notNull().default(0),
  channel: text("channel").notNull(),
  campaign: text("campaign"),
  adRefs: jsonb("ad_refs").$type<string[]>().notNull().default([]),
  items: jsonb("items").$type<{ key: string; title: string; qty: number; sales: number; cost: number | null }[]>().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.clientId, t.source, t.externalId] }), index("store_orders_client_day").on(t.clientId, t.day)]);
export type StoreOrder = typeof storeOrders.$inferSelect;

/** Google Business Profile: daily actions (calls, website clicks, directions) and views, one row per location. */
export const gbpDaily = pgTable("gbp_daily", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id; empty on rows from before branches whose profile was already unlinked */
  location: text("location").notNull().default(""),
  date: date("date").notNull(),
  views: integer("views").notNull().default(0),
  searchViews: integer("search_views").notNull().default(0),
  mapsViews: integer("maps_views").notNull().default(0),
  calls: integer("calls").notNull().default(0),
  websiteClicks: integer("website_clicks").notNull().default(0),
  directions: integer("directions").notNull().default(0),
  bookings: integer("bookings").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clientId, t.location, t.date] })]);

/** Google reviews. A reply is drafted here and posted only when someone clicks “Post reply”. */
export const gbpReviews = pgTable("gbp_reviews", {
  name: text("name").primaryKey(), // accounts/…/locations/…/reviews/…
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  reviewer: text("reviewer"),
  rating: integer("rating").notNull().default(0),
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
  reply: text("reply"),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  draft: text("draft"),
  draftedBy: text("drafted_by"),
}, (t) => [index("gbp_reviews_client").on(t.clientId, t.createdAt)]);
export type GbpReview = typeof gbpReviews.$inferSelect;

/** The latest profile check and Maps searches per Google location. Overwritten on every read and dropped after 30 days (Google's limit on keeping profile data). */
export const gbpChecks = pgTable("gbp_checks", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id */
  location: text("location").notNull(),
  facts: jsonb("facts").$type<GbpFacts>(),
  factsAt: timestamp("facts_at", { withTimezone: true }),
  factsError: text("facts_error"),
  keywords: jsonb("keywords").$type<ProfileKeywords>(),
  keywordsAt: timestamp("keywords_at", { withTimezone: true }),
  keywordsError: text("keywords_error"),
  /** Public details that changed on Google without the Hub, until a person says they are right. */
  changes: jsonb("changes").$type<OutsideChange[]>().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.clientId, t.location] })]);

/** Edits to a Google Business Profile: a draft reaches Google only when someone approves it. Old values are cleared after 30 days (Google's limit on keeping profile data). */
export const gbpChanges = pgTable("gbp_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id */
  location: text("location").notNull(),
  edit: text("edit").$type<ProfileEdit>().notNull(),
  /** What Google had when it was drafted (and, once live, what undo puts back) */
  before: jsonb("before").$type<ProfileValue>(),
  after: jsonb("after").$type<ProfileValue>(),
  source: text("source").notNull().default("person"), // person | ai | hub
  status: text("status").$type<"draft" | "live" | "undone">().notNull().default("draft"),
  error: text("error"),
  approvedBy: text("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
}, (t) => [index("gbp_changes_client").on(t.clientId, t.status), uniqueIndex("gbp_changes_one_draft").on(t.clientId, t.location, t.edit).where(sql`${t.status} = 'draft'`)]);
export type GbpChange = typeof gbpChanges.$inferSelect;

/** Posts and photos for a Google Business Profile. A draft goes out only after someone approves it: at once, or at its time. */
export const gbpItems = pgTable("gbp_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id */
  location: text("location").notNull(),
  kind: text("kind").$type<"post" | "photo">().notNull(),
  data: jsonb("data").$type<ItemData>().notNull(),
  mediaId: uuid("media_id"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  source: text("source").notNull().default("person"), // person | ai
  status: text("status").$type<"draft" | "approved" | "sending" | "live">().notNull().default("draft"),
  error: text("error"),
  /** Google's own name for it, so it can be taken off again */
  googleName: text("google_name"),
  approvedBy: text("approved_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (t) => [index("gbp_items_client").on(t.clientId, t.status), index("gbp_items_due").on(t.status, t.scheduledAt)]);
export type GbpItem = typeof gbpItems.$inferSelect;

/** Products prepared for the profile. Google has no way for apps to add them, so a person copies each one in and ticks it off. */
export const gbpProducts = pgTable("gbp_products", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  category: text("category").notNull().default(""),
  price: text("price").notNull().default(""),
  description: text("description").notNull().default(""),
  link: text("link").notNull().default(""),
  mediaId: uuid("media_id"),
  source: text("source").notNull().default("person"), // person | ai
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("gbp_products_client").on(t.clientId)]);
export type GbpProduct = typeof gbpProducts.$inferSelect;

/** What customers praise and complain about, read by AI from the synced reviews when someone asks. Dropped after 30 days (Google's limit on keeping profile data). */
export const gbpInsights = pgTable("gbp_insights", {
  clientId: uuid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<ReviewInsightsData>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Nearby competitors a person keeps an eye on. Their figures are typed in by hand: nothing is read from Google. */
export const localCompetitors = pgTable("local_competitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id of the branch they compete with */
  location: text("location").notNull(),
  name: text("name").notNull(),
  mapsUrl: text("maps_url").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("local_competitors_client").on(t.clientId)]);
export type LocalCompetitor = typeof localCompetitors.$inferSelect;
/** One competitor's rating and review count, once a month (a second entry in the month replaces the first). */
export const localCompetitorChecks = pgTable("local_competitor_checks", {
  competitorId: uuid("competitor_id").notNull().references(() => localCompetitors.id, { onDelete: "cascade" }),
  month: text("month").notNull(), // YYYY-MM
  rating: doublePrecision("rating").notNull(),
  reviews: integer("reviews").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.competitorId, t.month] })]);

/** Google Maps ranking grid, per branch: where its middle is, how far it reaches and whether it is checked weekly (paid, off by default). */
export const mapBranches = pgTable("map_branches", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The bare Google location id */
  location: text("location").notNull(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  reachKm: integer("reach_km").notNull().default(5),
  weekly: boolean("weekly").notNull().default(false),
  keywords: text("keywords").array().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.clientId, t.location] })]);
/** One search checked from every spot of the grid on one day, with the grid as it was then. */
export const mapScans = pgTable("map_scans", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  location: text("location").notNull(),
  placeId: text("place_id").notNull(),
  keyword: text("keyword").notNull(),
  date: date("date").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  reachKm: integer("reach_km").notNull(),
  /** Spots DataForSEO accepted */
  expected: integer("expected").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("map_scans_once_a_day").on(t.clientId, t.location, t.keyword, t.date)]);
/** The answer at one spot: the branch's place on Google Maps (null = not in the results read) and the top three. */
export const mapSpots = pgTable("map_spots", {
  scanId: uuid("scan_id").notNull().references(() => mapScans.id, { onDelete: "cascade" }),
  point: integer("point").notNull(),
  rank: integer("rank"),
  top: jsonb("top").$type<MapPlace[]>().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.scanId, t.point] })]);

/** Google Merchant Center: daily Shopping results and the latest product status snapshot, each with the account it is from. Only the rows of the account linked now are shown. */
export const merchantDaily = pgTable("merchant_daily", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** Empty = read before the account was kept: from which one is unknown, so these rows are not shown */
  accountId: text("account_id").notNull().default(""),
  date: date("date").notNull(),
  clicks: integer("clicks").notNull().default(0),
  impressions: integer("impressions").notNull().default(0),
  adClicks: integer("ad_clicks").notNull().default(0),
  freeClicks: integer("free_clicks").notNull().default(0),
  conversions: doublePrecision("conversions").notNull().default(0),
  conversionValue: doublePrecision("conversion_value").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clientId, t.accountId, t.date] })]);

export const merchantProducts = pgTable("merchant_products", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** As in merchant_daily */
  accountId: text("account_id").notNull().default(""),
  offerId: text("offer_id").notNull(),
  title: text("title"),
  /** ELIGIBLE | ELIGIBLE_LIMITED | PENDING | NOT_ELIGIBLE_OR_DISAPPROVED */
  status: text("status"),
  availability: text("availability"),
  price: doublePrecision("price"),
  /** In Shopping, last 30 days. Null = unknown: Google's report doesn't say which are this product's (lib/merchant-views-rules.ts) */
  clicks30: integer("clicks_30"),
  impressions30: integer("impressions_30"),
  issues: jsonb("issues").$type<{ code: string; attribute?: string; severity: string; resolution?: string }[]>().notNull().default([]),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.accountId, t.offerId] })]);
export type MerchantProduct = typeof merchantProducts.$inferSelect;

/** LinkedIn company page: daily totals for the page's posts, with the page they are from. Only the rows of the page linked now are shown. */
export const linkedinDaily = pgTable("linkedin_daily", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** Empty = read before the page was kept: from which one is unknown, so these rows are not shown */
  orgId: text("org_id").notNull().default(""),
  date: date("date").notNull(),
  impressions: integer("impressions").notNull().default(0),
  uniqueImpressions: integer("unique_impressions").notNull().default(0),
  clicks: integer("clicks").notNull().default(0),
  likes: integer("likes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  shares: integer("shares").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.clientId, t.orgId, t.date] })]);

// ─── Tasks: the agency's work for each client (tracked for progress and monthly reporting) ───
export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Null = internal agency work not tied to a client. */
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  service: text("service").notNull().default("other"),
  type: text("type"),
  status: text("status").notNull().default("todo"),
  priority: text("priority").notNull().default("normal"),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  dueDate: date("due_date", { mode: "string" }),
  estimateMinutes: integer("estimate_minutes"),
  /** none | daily | weekly | monthly. A repeating task stays open; each time it is marked done a `work` entry is recorded in task_logs and the due date moves on. */
  recurrence: text("recurrence").notNull().default("none"),
  /** Weekdays a daily/weekly task repeats on (0 = Sunday … 6 = Saturday). Empty = every day (daily) or the due date's weekday (weekly). */
  repeatDays: jsonb("repeat_days").$type<number[]>().notNull().default([]),
  /** First day repeating work is expected (its due date moves on as days are logged, so this keeps the start). */
  startDate: date("start_date", { mode: "string" }),
  /** Last day a repeating task runs. After it, the task finishes on its own. Null = keeps going. */
  endDate: date("end_date", { mode: "string" }),
  /** How many items: per scheduled day for repeating work (e.g. 3 backlinks a day), in total for a one-off task. */
  target: integer("target"),
  /** Link to the finished work (post, doc, page, creative). */
  deliverableUrl: text("deliverable_url"),
  /** Every link to the finished work, with optional labels. `deliverableUrl` mirrors the first one. */
  links: jsonb("links").$type<{ url: string; label: string | null }[]>().notNull().default([]),
  /** Listed under "Work completed" in the client's report. */
  clientVisible: boolean("client_visible").notNull().default(true),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  /** Day the work was actually done (IST), separate from when it was closed. Filled from the due date when closed late; editable. Reports and month counts use this. */
  workDate: date("work_date", { mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("tasks_target_valid", sql`${t.target} is null or ${t.target} between 1 and 1000`),
  index("tasks_work_date").on(t.workDate),
  check("tasks_status_valid", sql`${t.status} in ('todo','in_progress','review','client_review','done','cancelled')`),
  check("tasks_priority_valid", sql`${t.priority} in ('low','normal','high','urgent')`),
  check("tasks_recurrence_valid", sql`${t.recurrence} in ('none','daily','weekly','monthly')`),
  index("tasks_client_status").on(t.clientId, t.status),
  index("tasks_assignee_status").on(t.assigneeId, t.status),
  index("tasks_completed").on(t.completedAt),
]);
export type Task = typeof tasks.$inferSelect;

/** Task activity: work entries (what was done, with links and time), comments, time logged and status changes. */
export const taskLogs = pgTable("task_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  /** work | comment | time | status | created */
  kind: text("kind").notNull(),
  minutes: integer("minutes").notNull().default(0),
  note: text("note"),
  /** Links to what was done in a `work` entry (e.g. the backlinks built that day). */
  links: jsonb("links").$type<{ url: string; label: string | null }[]>().notNull().default([]),
  /** Day the work was done (time entries), IST. */
  day: date("day", { mode: "string" }).notNull().default(sql`current_date`),
  /** Daily log on repeating work: done | partial | skipped | blocked. Null on one-off tasks and older entries. */
  outcome: text("outcome"),
  /** The day's target and how many were done (one link per item). */
  target: integer("target"),
  doneCount: integer("done_count"),
  /** Why the day was skipped or blocked. */
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("task_logs_task").on(t.taskId), index("task_logs_day").on(t.day),
  check("task_logs_outcome_valid", sql`${t.outcome} is null or ${t.outcome} in ('done','partial','skipped','blocked')`),
]);
export type TaskLog = typeof taskLogs.$inferSelect;

// ─── Work log: each person's day, written as they go ("what I worked on, for whom"). Separate from tasks: no task needed. ───
export const workLogs = pgTable("work_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Who did the work. Null only if the member was later removed. */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  /** Null = internal agency work. */
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
  /** Optional: the task this time was spent on. */
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  /** Day the work was done (IST). */
  day: date("day", { mode: "string" }).notNull(),
  service: text("service").notNull().default("other"),
  /** What was done, in a line or two. */
  note: text("note").notNull(),
  /** Optional link to the work (post, doc, sheet, page). */
  link: text("link"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("work_logs_note_valid", sql`length(${t.note}) between 1 and 2000`),
  index("work_logs_user_day").on(t.userId, t.day),
  index("work_logs_client_day").on(t.clientId, t.day),
  index("work_logs_day").on(t.day),
]);
export type WorkLog = typeof workLogs.$inferSelect;

// ─── SEO SOP: the agency's 10-step method, one workbook per client (no PII: business keywords and page addresses only) ───
/** Step 1: what the business sells and who buys it. Seeds are written per service in three groups. */
export const seoServices = pgTable("seo_services", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** auto | service | product | distributor: which searches its seeds use. */
  kind: text("kind").notNull().default("auto"),
  /** Buyer segments, e.g. hotels, offices, events. */
  segments: text("segments").array().notNull().default([]),
  /** Problems the service solves: used in page briefs, never as keywords. */
  problems: text("problems").array().notNull().default([]),
  /** Alternatives buyers compare against ("vs" seeds). */
  alternatives: text("alternatives").array().notNull().default([]),
  /** Cities or countries where it is sold. */
  areas: text("areas").array().notNull().default([]),
  /** The pillar page for this service, once it exists. */
  pillarUrl: text("pillar_url"),
  sort: integer("sort").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_services_client").on(t.clientId)]);
export type SeoService = typeof seoServices.$inferSelect;

/** Step 3 output: one row per URL (the Keyword Review the client reads), with its brief and checks. */
export const seoPages = pgTable("seo_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => seoServices.id, { onDelete: "set null" }),
  pillar: text("pillar"),
  cluster: text("cluster"),
  /** Null for a page still to be created (a gap). */
  url: text("url"),
  /** Working title for a new page. */
  title: text("title"),
  pageType: text("page_type").notNull().default("service"),
  intent: text("intent").notNull().default("transactional"),
  primaryKeyword: text("primary_keyword"),
  action: text("action").notNull().default("improve"),
  /** For Merge: the stronger URL this page goes into (the weaker one gets a 301). */
  mergeInto: text("merge_into"),
  note: text("note"),
  status: text("status").notNull().default("todo"),
  priority: text("priority"),
  /** Why these keywords share this page, in the Hub's words. */
  why: text("why"),
  /** Edited by a person: a rebuild of the map only suggests changes beside it. */
  locked: boolean("locked").notNull().default(false),
  /** The name was typed by a person. Otherwise the live title or the main keyword is shown. */
  named: boolean("named").notNull().default(false),
  /** When a person approved this row of the Keyword Review. */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  sort: doublePrecision("sort").notNull().default(0),
  /** The page brief (step 4): top-3 coverage, facts, links, CTA. */
  brief: jsonb("brief").$type<Record<string, unknown>>().notNull().default({}),
  /** Last page read: on-page, content, schema and quality results. */
  audit: jsonb("audit").$type<Record<string, unknown>>().notNull().default({}),
  /** Step 10: IndexNow, URL Inspection requested, last Google state. */
  indexing: jsonb("indexing").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_pages_client").on(t.clientId)]);
export type SeoPage = typeof seoPages.$inferSelect;

/** The Keyword Review being worked on: autosaved edits that reach seo_pages only when approved and saved. */
export const seoMaps = pgTable("seo_maps", {
  clientId: uuid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
  /** The saved map the draft was last compared with. */
  base: jsonb("base").$type<Record<string, unknown>>().notNull(),
  history: jsonb("history").$type<unknown[]>().notNull().default([]),
  /** How many steps of the history are applied (undo moves it back). */
  pos: integer("pos").notNull().default(0),
  rev: integer("rev").notNull().default(0),
  /** Words the AI read as the same for this client, and every word it was asked about. */
  synonyms: jsonb("synonyms").$type<{ asked: string[]; sets: string[][]; /** Which searches share a page, as judged once. */ pairs?: Record<string, "same" | "different" | "unsure"> }>().notNull().default({ asked: [], sets: [] }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/** The saved map as it was before each save, so it can be put back. */
export const seoMapVersions = pgTable("seo_map_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  by: text("by"),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_map_versions_client").on(t.clientId, t.createdAt)]);

/** One release of a page: the numbers before it, a freeze so the result can be read, then the comparison. Also logs work done outside the Hub. */
export const seoReleases = pgTable("seo_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  /** The address without protocol, www or trailing slash, so every spelling is one page. */
  key: text("key").notNull(),
  /** The day the page changed (IST). */
  changedOn: date("changed_on").notNull(),
  freezeUntil: date("freeze_until").notNull(),
  /** hub = an approved change went live here; outside = logged by hand (GitHub, WordPress, a developer). */
  source: text("source").notNull().default("hub"),
  note: text("note"),
  by: text("by"),
  /** seo_changes that went live in this release. */
  changeIds: text("change_ids").array().notNull().default([]),
  baseline: jsonb("baseline").$type<Record<string, unknown> | null>(),
  result: jsonb("result").$type<Record<string, unknown> | null>(),
  /** Set when a person ends the freeze early, the change is undone, or a newer change replaces it. */
  endedAt: timestamp("ended_at", { withTimezone: true }),
  endReason: text("end_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_releases_client_key").on(t.clientId, t.key), index("seo_releases_client_freeze").on(t.clientId, t.freezeUntil)]);
export type SeoRelease = typeof seoReleases.$inferSelect;

/** Steps 1–3: the client's keyword sheet (Seed Research, Buyer Keywords and Excluded Keywords are views of it). */
export const seoKeywords = pgTable("seo_keywords", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  keyword: text("keyword").notNull(),
  serviceId: uuid("service_id").references(() => seoServices.id, { onDelete: "set null" }),
  seedGroup: text("seed_group").notNull().default("other"),
  /** Where it was found: seed, research, gsc, autocomplete, ai, manual, rank, profile, upload. */
  sources: text("sources").array().notNull().default([]),
  searches: integer("searches"),
  /** A volume lookup ran (searches null = Google had no figure). */
  volumeKnown: boolean("volume_known").notNull().default(false),
  /** Same number and same twelve months as another keyword = the same key (lib/volume-key.ts): Google gives close variants one shared figure, so a group counts it once. */
  volumeKey: text("volume_key"),
  impressions: integer("impressions").notNull().default(0),
  clicks: integer("clicks").notNull().default(0),
  position: doublePrecision("position"),
  /** The client's page that gets the most impressions for it (Search Console). */
  gscPage: text("gsc_page"),
  /** Keyword Planner competition index 0–100 (difficulty proxy) and top-of-page bid (CPC). */
  difficulty: integer("difficulty"),
  cpc: doublePrecision("cpc"),
  intent: text("intent").notNull().default("transactional"),
  /** What Google showed on page one (tagged by a person or Claude in the browser). */
  serpShows: text("serp_shows"),
  serpCheckedAt: timestamp("serp_checked_at", { withTimezone: true }),
  verdict: text("verdict").notNull().default("pending"),
  excludeReason: text("exclude_reason"),
  priority: text("priority"),
  note: text("note"),
  /** The AI's reading against the client profile (a suggestion only). */
  aiCheck: jsonb("ai_check").$type<AiCheck | null>(),
  /** A person let it through: the profile filter leaves it alone from then on. */
  allowed: boolean("allowed").notNull().default(false),
  cluster: text("cluster"),
  pageId: uuid("page_id").references(() => seoPages.id, { onDelete: "set null" }),
  /** primary | supporting, once mapped to a page. */
  role: text("role"),
  /** Area and group a person gave it. Null = the Hub reads them from the words. */
  area: text("area"),
  groupKey: text("group_key"),
  /** Fields a person edited: nothing but a person changes them. */
  locked: text("locked").array().notNull().default([]),
  editedBy: text("edited_by"),
  editedAt: timestamp("edited_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("seo_keywords_client_keyword").on(t.clientId, t.keyword), index("seo_keywords_page").on(t.pageId)]);
export type SeoKeyword = typeof seoKeywords.$inferSelect;

/** The last run of each keyword source: what it found, what went into the sheet and what was skipped, with the reason. */
export const seoKeywordRuns = pgTable("seo_keyword_runs", {
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** KeywordSource. */
  source: text("source").notNull(),
  found: integer("found").notNull(),
  added: integer("added").notNull(),
  /** Of those added, the ones the client profile sent to Excluded. */
  excluded: integer("excluded").notNull().default(0),
  already: integer("already").notNull(),
  reasons: jsonb("reasons").$type<Partial<Record<SkipReason, number>>>().notNull().default({}),
  skipped: jsonb("skipped").$type<Skip[]>().notNull().default([]),
  note: text("note"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.clientId, t.source] })]);
export type SeoKeywordRun = typeof seoKeywordRuns.$inferSelect;

/** Keywords cleared from a client's sheet, so the last clear can be undone. */
export const seoKeywordBackups = pgTable("seo_keyword_backups", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  clearedBy: text("cleared_by"),
  rows: jsonb("rows").$type<Record<string, unknown>[]>().notNull(),
  count: integer("count").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_keyword_backups_client").on(t.clientId, t.createdAt)]);

/** Keyword research on one screen (steps 1–2): what belongs to the whole list of a client. The verdicts are on seo_keywords. */
export const seoResearch = pgTable("seo_research", {
  clientId: uuid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  /** Names and main keywords a person gave to groups. */
  groups: jsonb("groups").$type<Record<string, { name?: string; main?: string }>>().notNull().default({}),
  /** Keywords a person removed, with their row, so they can be put back and a new pull leaves them out. */
  removed: jsonb("removed").$type<Record<string, Record<string, unknown>>>().notNull().default({}),
  /** Seeds a person took out of the Keyword Planner searches. */
  seedsOff: text("seeds_off").array().notNull().default([]),
  rev: integer("rev").notNull().default(0),
  confirmed: jsonb("confirmed").$type<{ by: string; at: string } | null>(),
  approved: jsonb("approved").$type<{ by: string; at: string } | null>(),
  /** The last AI run and the last AI test. */
  ai: jsonb("ai").$type<Record<string, unknown> | null>(),
  aiTest: jsonb("ai_test").$type<Record<string, unknown> | null>(),
  /** Where each person stopped. */
  places: jsonb("places").$type<Record<string, { stage: string; tab: string; group: string | null }>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
/** Every change of the keyword list: who, what, when, and what is needed to take it back. */
export const seoResearchSteps = pgTable("seo_research_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  n: integer("n").notNull(),
  label: text("label").notNull(),
  by: text("by").notNull(),
  patch: jsonb("patch").$type<unknown[]>().notNull(),
  /** done | undone (can be redone) | dropped (undone, then something else was done). */
  state: text("state").notNull().default("done"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("seo_research_steps_client_n").on(t.clientId, t.n)]);

/** Step 5: the questions behind a page's keyword, where each is answered (H2, FAQ) or logged as an open fact. */
export const seoHiddenQueries = pgTable("seo_hidden_queries", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  pageId: uuid("page_id").notNull().references(() => seoPages.id, { onDelete: "cascade" }),
  question: text("question").notNull(),
  type: text("type").notNull().default("what"),
  source: text("source").notNull().default("manual"),
  placement: text("placement").notNull().default("todo"),
  answered: boolean("answered").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("seo_hidden_queries_page_question").on(t.pageId, t.question)]);
export type SeoHiddenQuery = typeof seoHiddenQueries.$inferSelect;

/** Client facts still missing (prices, MOQ, lead times, certifications). Asked once in bulk; never filled in by the Hub. */
export const seoOpenFacts = pgTable("seo_open_facts", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  pageId: uuid("page_id").references(() => seoPages.id, { onDelete: "set null" }),
  question: text("question").notNull(),
  /** open | asked | answered | dropped */
  status: text("status").notNull().default("open"),
  answer: text("answer"),
  /** Where an answer already published on the client's site lives (counts as a client fact). */
  sourceUrl: text("source_url"),
  askedAt: timestamp("asked_at", { withTimezone: true }),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("seo_open_facts_client").on(t.clientId)]);
export type SeoOpenFact = typeof seoOpenFacts.$inferSelect;

/** Step 7 monthly test: what each AI assistant said for a buyer question, and which sources it cited. */
export const aiVisibilityChecks = pgTable("ai_visibility_checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** First day of the month the check belongs to. */
  month: date("month", { mode: "string" }).notNull(),
  prompt: text("prompt").notNull(),
  assistant: text("assistant").notNull(),
  present: boolean("present").notNull().default(false),
  said: text("said"),
  sources: text("sources").array().notNull().default([]),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("ai_visibility_client_month").on(t.clientId, t.month)]);
export type AiVisibilityCheck = typeof aiVisibilityChecks.$inferSelect;

/** Per-client SOP state: checklist ticks, site audits (AI access, llms.txt, schema, security) and the IndexNow key. */
export const seoWorkflow = pgTable("seo_workflow", {
  clientId: uuid("client_id").primaryKey().references(() => clients.id, { onDelete: "cascade" }),
  ticks: jsonb("ticks").$type<Record<string, { at: string; by: string }>>().notNull().default({}),
  audits: jsonb("audits").$type<Record<string, unknown>>().notNull().default({}),
  /** IndexNow key (not a secret: it is published on the site as /{key}.txt). */
  indexnowKey: text("indexnow_key"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type SeoWorkflow = typeof seoWorkflow.$inferSelect;

/** Off-page: one row per site to get a link from (todo), then the link itself once built. No contact details. */
export const offpageLinks = pgTable("offpage_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** The site, without www. */
  domain: text("domain").notNull(),
  type: text("type").$type<import("../offpage-rules").SiteType>().notNull(),
  status: text("status").$type<import("../offpage-rules").OffpageStatus>().notNull().default("todo"),
  /** found = picked by the Hub; added = by a person; logged = read from links the team logged earlier (never in client reports). */
  source: text("source").$type<"found" | "added" | "logged">().notNull().default("found"),
  /** Why this site, in one line. */
  why: text("why"),
  /** Its page that ranks for the client's keyword. */
  foundUrl: text("found_url"),
  /** The client's keyword it ranks for: the topic of the article. */
  keyword: text("keyword"),
  score: integer("score").notNull().default(0),
  targetUrl: text("target_url"),
  anchor: text("anchor"),
  anchorKind: text("anchor_kind").$type<import("../offpage-rules").AnchorKind>(),
  draft: jsonb("draft").$type<import("../offpage-rules").OffpageDraft>(),
  skipReason: text("skip_reason").$type<import("../offpage-rules").SkipReason>(),
  /** The page that holds the link. */
  liveUrl: text("live_url"),
  /** Day it was built (IST). */
  builtOn: date("built_on", { mode: "string" }),
  builtBy: uuid("built_by").references(() => users.id, { onDelete: "set null" }),
  /** The repeating task it was logged on. Null = the client report lists it under links built. */
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  state: text("state").$type<import("../offpage-rules").LinkState>(),
  nofollow: boolean("nofollow").notNull().default(false),
  noindex: boolean("noindex").notNull().default(false),
  /** Checks in a row that did not find the link. */
  misses: integer("misses").notNull().default(0),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("offpage_status_valid", sql`${t.status} in ('todo','built','skipped')`),
  uniqueIndex("offpage_one_job").on(t.clientId, t.domain).where(sql`${t.status} = 'todo'`),
  uniqueIndex("offpage_live_url").on(t.clientId, t.liveUrl),
  index("offpage_client").on(t.clientId, t.status), index("offpage_domain").on(t.domain), index("offpage_checked").on(t.checkedAt),
]);
export type OffpageLink = typeof offpageLinks.$inferSelect;

// ─── Creator collaborations (Instagram creators: public username and deal only, no phone, email or address) ───
export const creatorCollabs = pgTable("creator_collabs", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** Instagram username, lower case, without @. */
  username: text("username").notNull(),
  /** The month the collaboration is planned for, YYYY-MM. */
  month: text("month").notNull(),
  stage: text("stage").$type<import("../creator-collab-rules").CollabStage>().notNull().default("shortlisted"),
  followers: integer("followers"),
  /** Why this creator fits. */
  reason: text("reason"),
  product: text("product"),
  deliverables: text("deliverables"),
  brief: text("brief"),
  /** Agreed fee in the client's currency. 0 = products only; null = not agreed yet. */
  fee: numeric("fee", { mode: "number" }),
  paid: boolean("paid").notNull().default(false),
  /** Day the reel should go live. */
  reelDate: date("reel_date", { mode: "string" }),
  draftUrl: text("draft_url"),
  postUrl: text("post_url"),
  adPermission: text("ad_permission").$type<import("../creator-collab-rules").AdPermission>().notNull().default("none"),
  /** Meta ad made from the reel. */
  adId: text("ad_id"),
  note: text("note"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("creator_collabs_once").on(t.clientId, t.username, t.month), index("creator_collabs_month").on(t.month)]);
export type CreatorCollab = typeof creatorCollabs.$inferSelect;

/** Messages to creators. A draft goes out only after a person approves it. */
export const creatorMessages = pgTable("creator_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  collabId: uuid("collab_id").notNull().references(() => creatorCollabs.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  status: text("status").$type<import("../creator-collab-rules").MessageStatus>().notNull().default("draft"),
  /** meta = sent by the Hub; hand = a person sent it and marked it. */
  sentVia: text("sent_via"),
  error: text("error"),
  createdBy: text("created_by"),
  decidedBy: text("decided_by"),
  /** When a person last approved, dropped or marked it. */
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("creator_messages_collab").on(t.collabId), index("creator_messages_status").on(t.status)]);
export type CreatorMessage = typeof creatorMessages.$inferSelect;

/** New leads and reviews noticed during a sync, kept until the next push notification run. Counts only, never names. */
export const notifyEvents = pgTable("notify_events", {
  id: serial("id").primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // lead | review
  n: integer("n").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("notify_events_at").on(t.at)]);

/** What Content Hub is making for a client, as it last reported. Shown here, changed only there. */
export const contentHubItems = pgTable("content_hub_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  /** Content Hub's own reference, the same one its post is sent with. */
  ref: text("ref").notNull(),
  kind: text("kind").$type<import("../content-hub-rules").HubKind>().notNull(),
  title: text("title").notNull(),
  stage: text("stage").$type<import("../content-hub-rules").HubStage>().notNull(),
  day: date("day"),
  link: text("link"),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("content_hub_items_ref").on(t.clientId, t.ref)]);
export type ContentHubItem = typeof contentHubItems.$inferSelect;

/** Content asked for in the Hub, to be made in Content Hub. open = not collected yet. */
export const contentRequests = pgTable("content_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  kind: text("kind").$type<import("../content-hub-rules").HubKind>().notNull(),
  topic: text("topic").notNull(),
  note: text("note").notNull().default(""),
  day: date("day"),
  status: text("status").$type<"open" | "taken">().notNull().default("open"),
  itemRef: text("item_ref"),
  /** The social idea it came from, so one idea is asked for once. */
  ideaId: uuid("idea_id"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  takenAt: timestamp("taken_at", { withTimezone: true }),
}, (t) => [index("content_requests_client").on(t.clientId, t.status), uniqueIndex("content_requests_idea").on(t.ideaId)]);
export type ContentRequest = typeof contentRequests.$inferSelect;
