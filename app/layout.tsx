import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import RootLayout from "@/frontend/layouts/root-layout";
import { site } from "@/frontend/content/site";
import { siteOrigin } from "@/frontend/lib/metadata";
import { publicCatalog } from "@/backend/public/catalogue";
import { isDiwaliThemeActive } from "@/shared/theme";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return {
    metadataBase: siteOrigin(),
    title: {
      default: "indianXtrade | Learn the process. Respect the risk.",
      template: "indianXtrade | %s",
    },
    description: site.description,
    icons: {
      icon: [
        {
          url: "/favicon-dark.png",
          type: "image/png",
          sizes: "32x32",
          media: "(prefers-color-scheme: dark)",
        },
        {
          url: "/favicon-light.png",
          type: "image/png",
          sizes: "32x32",
          media: "(prefers-color-scheme: light)",
        },
        {
          url: "/favicon.ico",
          sizes: "any",
        },
      ],
      apple: [
        {
          url: "/apple-touch-icon.png",
          sizes: "180x180",
          type: "image/png",
        },
      ],
    },
    robots:
      process.env.VERCEL_ENV === "production" && process.env.ALLOW_INDEXING === "true"
        ? { index: true, follow: true }
        : { index: false, follow: false },
  };
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const [headerList, cookieStore, catalog] = await Promise.all([
    headers(),
    cookies(),
    publicCatalog().catch(() => null),
  ]);
  const nonce = headerList.get("x-nonce") ?? undefined;
  const hasSessionCookie = Boolean(
    cookieStore.get("mm_access")?.value ||
    cookieStore.get("mm_refresh")?.value ||
    cookieStore.get("mm_local_session")?.value,
  );
  const diwaliThemeActive = isDiwaliThemeActive(catalog?.diwaliTheme);
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('market-method-theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;window.addEventListener('DOMContentLoaded',function(){var f=document.querySelectorAll('link[rel=\"icon\"]');f.forEach(function(el){el.href=t==='light'?'/favicon-light.png':'/favicon-dark.png';});});}}catch(e){}`,
          }}
        />
      </head>
      <body>
        <RootLayout diwaliThemeActive={diwaliThemeActive} hasSessionCookie={hasSessionCookie}>
          {children}
        </RootLayout>
      </body>
    </html>
  );
}
