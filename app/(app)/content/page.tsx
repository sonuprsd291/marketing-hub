import { today } from "@/lib/dates";
import {Select} from "@/components/select";
import { DateToolbar } from "@/components/date-toolbar";
import { selectedRange, rangeQuery, timestampBounds } from "@/lib/date-range";
import { ClientField } from "@/components/client-field";
import { and, desc, eq, inArray, gte, lt } from "drizzle-orm";
import { db, contentIdeas, clients } from "@/lib/db";
import { clientOptions, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { isConfigured } from "@/lib/settings";
import { prettyDate } from "@/lib/dates";
import { PageHeader, Card, Badge, statusTone, Empty, Flash, Field, Tabs } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { generateIdeas, createAdCopy, setIdeaStatus, ideaToPost, sendIdeaToSite } from "../actions";
import { siteConnections } from "@/lib/db";

const TYPE_LABEL: Record<string, string> = {
  ctr_fix: "Title & meta fix",
  blog: "New content",
  refresh: "Content refresh",
  ad_copy: "Ad copy",
};

export default async function ContentPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const {current}=selectedRange(sp,30);
  const bounds=timestampBounds({...current,end:current.end<today()?today():current.end});
  const options = await clientOptions();
  const client = await findClient(await selectedClientId(sp));
  const view = one(sp.view) === "done" ? "done" : "open";
  const type = one(sp.type);
  const base = new URLSearchParams({...Object.fromEntries(rangeQuery(sp)), client: client?.id ?? "" });
  const link = (extra: Record<string, string>) => `/content?${new URLSearchParams({ ...Object.fromEntries(base), ...extra })}`;
  const here = link({ view, ...(type ? { type } : {}) });

  const ideas = await db
    .select({ idea: contentIdeas, clientName: clients.name })
    .from(contentIdeas)
    .innerJoin(clients, eq(contentIdeas.clientId, clients.id))
    .where(
      and(
        gte(contentIdeas.createdAt,bounds.start), lt(contentIdeas.createdAt,bounds.end),
        client ? eq(contentIdeas.clientId, client.id) : undefined,
        inArray(contentIdeas.status, view === "open" ? ["new", "approved"] : ["done", "dismissed"]),
        type && TYPE_LABEL[type] ? eq(contentIdeas.type, type) : undefined,
      ),
    )
    .orderBy(desc(contentIdeas.createdAt))
    .limit(100);

  const sites = await db.select({ clientId: siteConnections.clientId, provider: siteConnections.provider }).from(siteConnections);
  const hasSite = (clientId: string, p: string) => sites.some((x) => x.clientId === clientId && x.provider === p);

  return (
    <>
      <PageHeader
        title="Content & Copy"
        description="SEO tasks generated from Search Console data, plus AI ad copy. Approve, assign, and tick off."
      />
      <DateToolbar defaultDays={30} description="Content tasks by creation date" compare={false}/>
      <Flash sp={sp} />

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Card title="Generate SEO content tasks">
          <form action={generateIdeas} className="space-y-3">
            <input type="hidden" name="returnTo" value={here} />
            <ClientField options={options} clientId={client?.id} />
            <p className="text-xs text-gray-500">
              Finds low-CTR pages, striking-distance keywords and declining pages from the last Search Console sync, then writes titles, meta descriptions and briefs{(await isConfigured.ai()) ? " with AI" : " (configure AI in Settings for AI-written briefs)"}.
            </p>
            <SubmitButton className="btn-primary" pendingText="Analysing…">Find opportunities</SubmitButton>
          </form>
        </Card>
        <Card title="✨ Ad copy generator">
          <span id="ad-copy" />
          {!(await isConfigured.ai()) ? (
            <Empty title="AI not configured">Add your AI API key in Settings to generate ad copy.</Empty>
          ) : (
            <form action={createAdCopy} className="space-y-3">
              <input type="hidden" name="returnTo" value={here} />
              <div className="grid gap-3 md:grid-cols-2">
                <ClientField options={options} clientId={client?.id} />
                <Field label="Platform">
                  <Select aria-label="Platform" name="platform" className="input">
                    <option value="meta">Meta (FB/IG)</option>
                    <option value="google">Google Search</option>
                  </Select>
                </Field>
              </div>
              <Field label="Offer / product">
                <input name="offer" required className="input" placeholder="Free skin consultation + 15% off first order" />
              </Field>
              <Field label="Audience (optional)">
                <input name="audience" className="input" placeholder="Women 25-40 in metro cities with dry skin" />
              </Field>
              <SubmitButton className="btn-primary" pendingText="Writing…">Generate ad copy</SubmitButton>
            </form>
          )}
        </Card>
      </div>

      <Tabs
        active={type ?? view}
        items={[
          { key: "open", label: "Open", href: link({ view: "open" }) },
          ...Object.entries(TYPE_LABEL).map(([k, label]) => ({ key: k, label, href: link({ view: "open", type: k }) })),
          { key: "done", label: "Done / dismissed", href: link({ view: "done" }) },
        ]}
      />

      {!ideas.length ? (
        <Card><Empty title="No tasks here">Generate opportunities above, or wait for Monday’s automatic run.</Empty></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {ideas.map(({ idea, clientName }) => (
            <Card key={idea.id}>
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold">{clientName}</span>
                <Badge tone="indigo">{TYPE_LABEL[idea.type] ?? idea.type}</Badge>
                <Badge tone={statusTone(idea.status)}>{idea.status}</Badge>
                <span className="text-gray-400">{prettyDate(idea.createdAt)}</span>
              </div>
              <h3 className="font-medium">{idea.title}</h3>
              {(idea.data as { page?: string }).page && (
                <a href={(idea.data as { page: string }).page} target="_blank" className="link text-xs">{(idea.data as { page: string }).page}</a>
              )}
              {idea.brief && <p className="mt-2 whitespace-pre-line text-sm text-gray-700">{idea.brief}</p>}
              {idea.keywords.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">{idea.keywords.map((k) => <Badge key={k}>{k}</Badge>)}</div>
              )}
              <form action={setIdeaStatus} className="mt-4 flex flex-wrap gap-1.5">
                <input type="hidden" name="id" value={idea.id} />
                <input type="hidden" name="returnTo" value={here} />
                {idea.status === "new" && <SubmitButton name="status" value="approved" className="btn-primary btn-sm">Approve</SubmitButton>}
                {idea.status !== "done" && <SubmitButton name="status" value="done" className="btn btn-sm">Mark done</SubmitButton>}
                {idea.status !== "dismissed" && idea.status !== "done" && <SubmitButton name="status" value="dismissed" className="btn btn-sm">Dismiss</SubmitButton>}
                {view === "done" && <SubmitButton name="status" value="new" className="btn btn-sm">Reopen</SubmitButton>}
                <SubmitButton className="btn btn-sm" formAction={ideaToPost}>→ Social draft</SubmitButton>
                {(idea.type === "blog" || idea.type === "refresh") && hasSite(idea.clientId, "wordpress") && (
                  <SubmitButton className="btn btn-sm" name="site" value="wordpress" formAction={sendIdeaToSite} pendingText="Sending…">→ WordPress draft</SubmitButton>
                )}
                {idea.type === "blog" && hasSite(idea.clientId, "shopify") && (
                  <SubmitButton className="btn btn-sm" name="site" value="shopify" formAction={sendIdeaToSite} pendingText="Sending…">→ Shopify blog draft</SubmitButton>
                )}
              </form>
              {(idea.data as { sentTo?: { provider: string; url: string } }).sentTo && (
                <a href={(idea.data as { sentTo: { url: string } }).sentTo.url} target="_blank" className="link mt-2 inline-block text-xs">
                  Draft created in {(idea.data as { sentTo: { provider: string } }).sentTo.provider} — open to review →
                </a>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
