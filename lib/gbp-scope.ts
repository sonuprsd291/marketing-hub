import "server-only";
import { sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { gbpChanges, gbpItems, gbpReviews } from "./db";

/** Only reviews of locations still linked to the client: a removed branch's reviews stay stored but aren't shown or counted. */
export const linkedReview = sql`exists (select 1 from client_integrations ci where ci.client_id = ${gbpReviews.clientId} and ci.provider = 'gbp'
  and (ci.config->>'location' = split_part(${gbpReviews.name}, '/reviews/', 1) or strpos(coalesce(ci.config->>'locations', ''), '"' || split_part(${gbpReviews.name}, '/reviews/', 1) || '"') > 0))`;

/** The same for profile edits, posts and photos, which hold the bare location id. */
const linked = (t: { clientId: AnyPgColumn; location: AnyPgColumn }) => sql`exists (select 1 from client_integrations ci where ci.client_id = ${t.clientId} and ci.provider = 'gbp'
  and (split_part(ci.config->>'location', '/locations/', 2) = ${t.location} or strpos(coalesce(ci.config->>'locations', ''), '/locations/' || ${t.location} || '"') > 0))`;
export const linkedLocation = linked(gbpChanges), linkedItem = linked(gbpItems);
