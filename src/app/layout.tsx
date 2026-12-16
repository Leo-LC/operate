import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Inter, JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import { Providers } from "@/components/providers";
import { Toaster } from "@/components/ui/sonner";
import { getOrgTheme } from "@/lib/theme";
import { ACCENT_INIT_SCRIPT } from "@/lib/accent";

// Inter as a VARIABLE font (no fixed weights) with the optical-size axis:
// the Fluid components animate labels through font-variation-settings, which
// only does anything on a variable font. The variables use an app- prefix so
// they can never collide with Tailwind's own --font-sans theme variable.
const sans = Inter({
  subsets: ["latin"],
  variable: "--font-app-sans",
  axes: ["opsz"],
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-app-mono",
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Operate",
  description: "Internal operations platform",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const orgTheme = await getOrgTheme();

  return (
    <html
      lang="en"
      data-theme={orgTheme}
      className={cn(
        "font-sans dark",
        sans.variable,
        mono.variable,
      )}
      suppressHydrationWarning
    >
      <body className="antialiased">
        <script dangerouslySetInnerHTML={{ __html: ACCENT_INIT_SCRIPT }} />
        <Providers>
          {children}
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
