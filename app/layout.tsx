import "./article-studio.css";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./channel-workspace.css";
import "./team-access.css";
import "./settings-workspace.css";
import "./dbs-brand.css";
import "./select.css";
import "./social-insights.css";
import "./dbs-suite-theme.css";
import "./ux-polish.css";

export const metadata: Metadata = {
  title: { default: "Marketing Hub · DBS", template: "%s · Marketing Hub" },
  description: "SEO, paid media, social and client reporting — automated.",
  applicationName: "DBS Marketing Hub",
  authors: [{ name: "Marketing With DBS" }],
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Marketing Hub", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#2563eb" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
