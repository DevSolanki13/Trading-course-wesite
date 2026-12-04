import type { MetadataRoute } from "next";
import { siteOrigin } from "@/frontend/lib/metadata";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const stage = process.env.PROJECT_STAGE;
  const indexingEnabled =
    process.env.ALLOW_INDEXING === "true" &&
    (process.env.VERCEL_ENV === "production" || stage === "production" || stage === "vps");
  if (!indexingEnabled) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin", "/dashboard", "/checkout", "/auth", "/account", "/pay"],
    },
    sitemap: new URL("/sitemap.xml", siteOrigin()).toString(),
  };
}
