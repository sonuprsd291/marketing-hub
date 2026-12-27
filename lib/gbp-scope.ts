import "server-only";
import { sql } from "drizzle-orm";
import { gbpReviews } from "./db";

/** Only reviews of locations still linked to the client: a removed branch's reviews stay stored but aren't shown or counted. */
export const linkedReview = sql`exists (select 1 from client_integrations ci where ci.client_id = ${gbpReviews.clientId} and ci.provider = 'gbp'
  and (ci.config->>'location' = split_part(${gbpReviews.name}, '/reviews/', 1) or strpos(coalesce(ci.config->>'locations', ''), '"' || split_part(${gbpReviews.name}, '/reviews/', 1) || '"') > 0))`;
