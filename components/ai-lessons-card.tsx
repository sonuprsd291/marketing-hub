import { Card } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { lessonsFor } from "@/lib/ai-learning";
import { clearAiLessons } from "@/app/(app)/actions";

/** What the AI has learned from this client's approvals, edits and rejections. The team can clear a set if it went wrong. */
export async function AiLessonsCard({ clientId, bare = false }: { clientId: string; /** Without its own box, inside a fold. */ bare?: boolean }) {
  const sets = await lessonsFor(clientId).catch(() => []);
  const body = sets.length ? (
        <div className="space-y-4 text-sm">
          {sets.map((s) => (
            <div key={s.feature}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-gray-900">{s.label}</p>
                <form action={clearAiLessons}>
                  <input type="hidden" name="clientId" value={clientId} />
                  <input type="hidden" name="feature" value={s.feature} />
                  <input type="hidden" name="returnTo" value={`/clients/${clientId}`} />
                  <SubmitButton className="text-xs text-gray-500 hover:text-red-600" confirm="Clear these lessons? The AI relearns from new decisions.">Clear</SubmitButton>
                </form>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">{s.lessons.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>
              <p className="mt-1 text-xs text-gray-500">From {s.lessons.from} decisions · updated {s.lessons.at.slice(0, 10)}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">Nothing learned yet. As your team approves, edits or rejects AI drafts for this client, short rules appear here each week and every later draft follows them.</p>
      );
  return bare ? body : <Card title="AI lessons">{body}</Card>;
}
