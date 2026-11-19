import "./article-studio.css";
import type { Metadata } from "next";
import "./globals.css";
import "./channel-workspace.css";
import "./team-access.css";
import "./settings-workspace.css";
import "./dbs-brand.css";
import "./select.css";
import "./social-insights.css";

export const metadata: Metadata = {
  title: "Marketing Hub",
  description: "SEO, paid media, social and client reporting — automated.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
