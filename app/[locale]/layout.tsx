import type { Metadata } from "next";
import { Figtree, Geist_Mono } from "next/font/google";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { SessionProviderWrapper } from "@/components/providers/SessionProviderWrapper";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { routing } from "@/lib/i18n";
import "@/app/globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DentaRoute",
  description: "CRM and operations for dental clinics that treat international patients",
};

export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  // With `routing.localePrefix: "never"` (lib/i18n.ts) this segment's value
  // only ever comes from proxy.ts's own internal rewrite (a negotiated,
  // always-valid locale), never a raw URL segment — this guard is standard
  // next-intl/next.js boilerplate belt-and-suspenders, not a route this app
  // can actually reach today.
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
  }

  const messages = await getMessages();

  return (
    <html
      lang={locale}
      // `next-themes` sets `class="dark"` (or leaves it off) via a script
      // that runs before hydration, based on the visitor's saved preference
      // or OS setting — something this server-rendered markup can never
      // know in advance. That's a deliberate, expected mismatch on this one
      // attribute, which is exactly what `suppressHydrationWarning` exists
      // for (per next-themes' own setup docs), not a workaround for a bug.
      suppressHydrationWarning
      className={`${figtree.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body
        className="min-h-full flex flex-col"
        // Browser extensions (Grammarly's `data-gr-ext-installed` /
        // `data-new-gr-c-s-check-loaded`, password managers, …) add attributes
        // to <body> before React hydrates. This only silences mismatches on
        // <body>'s own attributes — everything inside is still checked.
        suppressHydrationWarning
      >
        <NextIntlClientProvider locale={locale as (typeof routing.locales)[number]} messages={messages}>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <SessionProviderWrapper>{children}</SessionProviderWrapper>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
