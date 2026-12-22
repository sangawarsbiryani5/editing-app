import type { Metadata, Viewport } from "next";
import { Toasts } from "@/components/ui";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";
import { currentUser } from "@/server/auth";
import "./fonts.css";
import "./globals.css";

export const metadata: Metadata = { title: { default: APP_NAME, template: `%s · ${APP_NAME}` }, description: APP_TAGLINE };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#111113" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await currentUser().catch(() => null))?.settings.theme ?? "dark";
  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <body>{children}<Toasts /></body>
    </html>
  );
}
