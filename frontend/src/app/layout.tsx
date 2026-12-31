import type { Metadata } from "next";
import localFont from "next/font/local";
import "goey-toast/styles.css";
import "./globals.css";
import { site } from "@/config/site";
import { workspacePathRegexSource } from "@/config/routes";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { AppProviders } from "@/providers/app-providers";

const albertSans = localFont({
  src: [
    {
      path: "../assets/fonts/albert-sans/albert-sans-variable.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "../assets/fonts/albert-sans/albert-sans-italic-variable.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  display: "swap",
  variable: "--font-albert-sans",
});

// Keep CTA typography unchanged without fetching Google Fonts during builds.
const plusJakartaSans = localFont({
  src: "../assets/fonts/plus-jakarta-sans/plus-jakarta-sans-variable.ttf",
  variable: "--font-cta",
  weight: "500 800",
  style: "normal",
  display: "swap",
});

// Round display face for workspace headings and scores, subset to Latin and Vietnamese.
const baloo = localFont({
  src: "../assets/fonts/baloo-2/baloo-2-variable.woff2",
  variable: "--font-baloo",
  weight: "400 800",
  style: "normal",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.metadata");
  return {
    title: {
      default: site.name,
      template: `%s | ${site.name}`,
    },
    description: t("description"),
    icons: {
      icon: [
        {
          url: "/rolecue-cue.png",
          type: "image/png",
          sizes: "200x200",
        },
      ],
    },
  };
}
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  // Set by src/proxy.ts; the inline theme script needs it under the nonce-based CSP.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Keep inline theme script in sync with workspacePathPrefixes so dark mode never flashes.
  const themeInitScript = `var t="system";try{var p=JSON.parse(localStorage.getItem("rolecue.workspace-preferences")||"null");t=p?.state?.theme??p?.theme??t;if(t!=="light"&&t!=="dark"&&t!=="system")t="system"}catch{}var w=new RegExp(${JSON.stringify(workspacePathRegexSource())}).test(location.pathname);document.documentElement.classList.toggle("dark",w&&(t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches)))`;
  return (
    <html lang={locale} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: themeInitScript,
          }}
        />
      </head>
      <body
        className={`${albertSans.variable} ${plusJakartaSans.variable} ${baloo.variable} min-h-screen bg-background font-sans text-foreground antialiased`}
      >
        <NextIntlClientProvider>
          <AppProviders>{children}</AppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
