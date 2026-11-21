import "./article-studio.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./channel-workspace.css";
import "./team-access.css";
import "./settings-workspace.css";
import "./dbs-brand.css";
import "./select.css";
import "./social-insights.css";

export const metadata: Metadata = {
  title: { default: "Marketing Hub · DBS", template: "%s · Marketing Hub" },
  description: "SEO, paid media, social and client reporting — automated.",
  applicationName: "DBS Marketing Hub",
  authors: [{ name: "Marketing With DBS" }],
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Marketing Hub", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#1746ff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
