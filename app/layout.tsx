import "./article-studio.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./channel-workspace.css";
import "./team-access.css";
import "./settings-workspace.css";
import "./dbs-brand.css";
import "./select.css";
import "./social-insights.css";
import "./dbs-suite-theme.css";
import "./ux-polish.css";
import "./today.css";
import "./modern.css";
import "./seo-flow.css";
import "./mobile.css";

export const metadata: Metadata = {
  title: { default: "Marketing Hub · DBS", template: "%s · Marketing Hub" },
  description: "SEO, paid media, social and client reporting — automated.",
  applicationName: "DBS Marketing Hub",
  authors: [{ name: "Marketing With DBS" }],
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Marketing Hub", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#2563eb", width: "device-width", initialScale: 1, viewportFit: "cover" };

// Self-hosted variable fonts (SIL Open Font License): no request to Google, preloaded, and a size-matched
// fallback while they load, so text shows immediately without a layout jump.
const inter = localFont({ src: "./fonts/inter.woff2", variable: "--font-inter", weight: "100 900", display: "swap", fallback: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"] });
const jakarta = localFont({ src: "./fonts/jakarta.woff2", variable: "--font-jakarta", weight: "200 800", display: "swap", fallback: ["ui-sans-serif", "system-ui", "sans-serif"] });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${inter.variable} ${jakarta.variable}`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
