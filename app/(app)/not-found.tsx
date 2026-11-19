import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">This page does not exist or has moved. Use the menu or press Ctrl/⌘ + K to jump to any page.</p>
      <Link href="/dashboard" className="btn-primary mt-5">Go to overview</Link>
    </div>
  );
}
