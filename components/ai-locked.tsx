import { Sparkles } from "lucide-react";
import Link from "@/components/client-link";
import { lockedCopy, type AiFeatureId } from "@/lib/ai-features-rules";

/** Shown where an AI feature would be, when AI is not connected or the feature is switched off. */
export function AiLocked({ feature, state }: { feature: AiFeatureId; state: "no_ai" | "off" }) {
  const { title, body } = lockedCopy(feature, state);
  return (
    <div className="mb-4 flex items-start gap-3 rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 px-4 py-3">
      <Sparkles size={18} className="mt-0.5 shrink-0 text-indigo-500" aria-hidden="true" />
      <div className="text-sm">
        <p className="font-medium text-gray-900">{title}</p>
        <p className="text-gray-600">{body} <Link href="/settings?tab=ai" className="font-medium text-indigo-600 hover:underline">Open AI settings</Link></p>
      </div>
    </div>
  );
}
