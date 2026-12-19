/**
 * For end-to-end tests that import server modules outside Next.js: next/navigation and next/cache need the Next
 * runtime (React client context), so tests get small stand-ins. redirect()/notFound() throw, as they do in Next.
 */
import { registerHooks } from "node:module";

const STUBS = {
  "next/navigation": "export function redirect(u) { const e = new Error(`NEXT_REDIRECT ${u}`); e.digest = 'NEXT_REDIRECT'; throw e; } export function notFound() { throw new Error('NEXT_NOT_FOUND'); } export const useRouter = () => ({}); export const usePathname = () => '/'; export const useSearchParams = () => new URLSearchParams();",
  "next/cache": "export const revalidatePath = () => {}; export const revalidateTag = () => {}; export const unstable_cache = (f) => f; export const unstable_noStore = () => {};",
};

registerHooks({
  resolve(specifier, context, next) {
    if (STUBS[specifier]) return { url: `stub:${specifier}`, shortCircuit: true };
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("stub:")) return { format: "module", source: STUBS[url.slice(5)], shortCircuit: true };
    return next(url, context);
  },
});
