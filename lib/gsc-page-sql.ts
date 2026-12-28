import "server-only";
import { sql } from "drizzle-orm";
import type { gscFacts, gscPageDays } from "./db";
import { noSection } from "./gsc-sync-math";

/** Days stored before sections were merged still hold "/page#part": read every address without it, so old and new days count the same way. */
type PageCol = typeof gscFacts.page | typeof gscPageDays.page;
export const wholePage = (col: PageCol) => sql<string>`split_part(${col}, '#', 1)`;
/** The page itself or one of its #sections. */
export const onPage = (col: PageCol, page: string) => sql`(${col} = ${noSection(page)} or ${col} like ${`${noSection(page).replace(/[\\%_]/g, (m) => `\\${m}`)}#%`})`;
