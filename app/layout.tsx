import type { Metadata } from "next";
import { Figtree, Geist_Mono } from "next/font/google";
import { SessionProviderWrapper } from "@/components/providers/SessionProviderWrapper";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dental Offer Generator",
  description: "Treatment plan builder and luxury offer PDF exporter",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // `next-themes` sets `class="dark"` (or leaves it off) via a script
      // that runs before hydration, based on the visitor's saved preference
      // or OS setting — something this server-rendered markup can never
      // know in advance. That's a deliberate, expected mismatch on this one
      // attribute, which is exactly what `suppressHydrationWarning` exists
      // for (per next-themes' own setup docs), not a workaround for a bug.
      suppressHydrationWarning
      className={`${figtree.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <SessionProviderWrapper>{children}</SessionProviderWrapper>
        </ThemeProvider>
      </body>
    </html>
  );
}
