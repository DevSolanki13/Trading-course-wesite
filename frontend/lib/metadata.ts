import type { Metadata } from "next";
import { site } from "../content/site";

const PUBLIC_APP_URL_KEY = ["NEXT", "PUBLIC", "APP", "URL"].join("_");

export function siteOrigin() {
  const runtimeEnv: Record<string, string | undefined> = process.env;
  const configured = runtimeEnv.APP_URL?.trim() || runtimeEnv[PUBLIC_APP_URL_KEY]?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (
        !url.username &&
        !url.password &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            (url.hostname === "localhost" || url.hostname === "127.0.0.1")))
      ) {
        return new URL(url.origin);
      }
    } catch {}
  }
  return new URL("http://localhost:3000");
}
export function pageMetadata(title: string, description: string, path: string): Metadata {
  return {
    title: { absolute: `${site.name} | ${title}` },
    description,
    alternates: { canonical: path },
    openGraph: {
      title: `${site.name} | ${title}`,
      description,
      url: path,
      siteName: site.name,
      type: "website",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "indianXtrade: Learn the process. Respect the risk.",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${site.name} | ${title}`,
      description,
      images: ["/opengraph-image"],
    },
  };
}
