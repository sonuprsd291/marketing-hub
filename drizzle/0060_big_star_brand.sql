ALTER TABLE "seo_pages" ADD COLUMN "named" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Names a person typed stay. Every other name now follows the live title or the main keyword.
UPDATE "seo_pages" p SET "named" = true FROM "seo_maps" m
WHERE m."client_id" = p."client_id" AND p."title" IS NOT NULL AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(m."history") h, jsonb_array_elements(h->'patch') x
  WHERE x->>0 = 'pages' AND x->>1 = p."id"::text AND x->3->>'name' = p."title"
    AND lower(p."title") IS DISTINCT FROM lower(x->3->>'main') AND (h->>'label' LIKE 'Change%page name%' OR h->>'label' LIKE 'New page%' OR h->>'label' LIKE 'Add page%'));
--> statement-breakpoint
-- Pages arranged before locks existed: nobody can tell which ones a person edited, so every page that had keywords is locked.
UPDATE "seo_pages" p SET "locked" = true
WHERE NOT p."locked" AND CASE WHEN EXISTS (SELECT 1 FROM "seo_map_versions" v WHERE v."client_id" = p."client_id")
  THEN (SELECT jsonb_path_exists(f."data", '$.kw[*] ? (@.pageId == $p)', jsonb_build_object('p', p."id"::text)) FROM "seo_map_versions" f WHERE f."client_id" = p."client_id" ORDER BY f."created_at" LIMIT 1)
  ELSE EXISTS (SELECT 1 FROM "seo_keywords" k WHERE k."page_id" = p."id") END;
--> statement-breakpoint
-- A first version for every client with a map and none yet: the map as it stands now. The keys are the ones the Hub's own versions use.
INSERT INTO "seo_map_versions" ("client_id", "label", "by", "data")
SELECT c."client_id", 'First version: the map before the new page map', 'Hub', jsonb_build_object(
  'pages', (SELECT jsonb_agg((SELECT jsonb_object_agg(lower(left(replace(initcap(replace(e.key, '_', ' ')), ' ', ''), 1)) || substr(replace(initcap(replace(e.key, '_', ' ')), ' ', ''), 2), e.value) FROM jsonb_each(to_jsonb(p)) e)) FROM "seo_pages" p WHERE p."client_id" = c."client_id"),
  'kw', coalesce((SELECT jsonb_agg(jsonb_build_object('id', k."id", 'pageId', k."page_id", 'role', k."role", 'cluster', k."cluster")) FROM "seo_keywords" k WHERE k."client_id" = c."client_id" AND k."page_id" IS NOT NULL), '[]'::jsonb),
  'queries', coalesce((SELECT jsonb_agg((SELECT jsonb_object_agg(lower(left(replace(initcap(replace(e.key, '_', ' ')), ' ', ''), 1)) || substr(replace(initcap(replace(e.key, '_', ' ')), ' ', ''), 2), e.value) FROM jsonb_each(to_jsonb(q)) e)) FROM "seo_hidden_queries" q WHERE q."client_id" = c."client_id"), '[]'::jsonb),
  'facts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f."id", 'pageId', f."page_id")) FROM "seo_open_facts" f WHERE f."client_id" = c."client_id"), '[]'::jsonb))
FROM (SELECT DISTINCT "client_id" FROM "seo_pages") c
WHERE NOT EXISTS (SELECT 1 FROM "seo_map_versions" v WHERE v."client_id" = c."client_id");
