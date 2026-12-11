import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { PUBLIC_CATALOG_TAG } from "./cache";
import { requireEnv } from "../config/env";
import { createPgAdminClient } from "../database/postgres";
import type { SiteDocument } from "../../shared/admin";
import { defaultDiwaliThemeSettings, type DiwaliThemeSettings } from "../../shared/theme";
import { localDemoEnabled } from "../purchase/mode";
import { purchaseCatalog } from "../purchase/repository";
class PartialCatalogue<T> extends Error {
  readonly catalogue: T;
  constructor(catalogue: T) {
    super("Public settings are temporarily unavailable.");
    this.catalogue = catalogue;
  }
}
type RawCourse = {
  id: string;
  slug: string;
  title: string;
  description: string;
  level: string;
  language: string;
  price_paise: number;
  sale_price_paise: number | null;
  access_period: number;
  access_unit: "days" | "months";
  thumbnail_url: string | null;
  artwork: string;
  outcomes: unknown;
  audience: string;
  prerequisites: string;
  version?: number;
  created_at?: string;
  status?: string;
  modules: {
    title: string;
    position: number;
    lessons: {
      title: string;
      position: number;
      duration_seconds: number;
      is_preview: boolean;
      published: boolean;
      id: string;
    }[];
  }[];
};
const format = (value: number) =>
  `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
function social(raw: unknown, hosts: string[]) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" && hosts.includes(u.hostname) && !u.username && !u.password
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export const publicCatalog = cache(async function publicCatalog() {
  if (localDemoEnabled()) {
    const list = await purchaseCatalog();
    const { localDatabase } = await import("../local/database");
    const db = await localDatabase();
    const [courseMeta, siteSettings] = await Promise.all([
      db.query<{
        id: string;
        created_at: string;
        version: number;
        status: string;
      }>("select id,created_at,version,status from courses"),
      db
        .query<{
          diwali_theme_enabled: boolean | null;
          diwali_theme_starts_at: string | null;
          diwali_theme_ends_at: string | null;
        }>(
          "select diwali_theme_enabled,diwali_theme_starts_at,diwali_theme_ends_at from site_settings where id=true",
        )
        .catch(() => ({ rows: [] })),
    ]);
    const metaMap = new Map(courseMeta.rows.map((r) => [r.id, r]));
    const localSettings = siteSettings.rows[0];
    const diwaliTheme: DiwaliThemeSettings = {
      enabled: localSettings?.diwali_theme_enabled ?? defaultDiwaliThemeSettings.enabled,
      startsAt: localSettings?.diwali_theme_starts_at
        ? new Date(localSettings.diwali_theme_starts_at).toISOString()
        : null,
      endsAt: localSettings?.diwali_theme_ends_at
        ? new Date(localSettings.diwali_theme_ends_at).toISOString()
        : null,
    };
    return {
      courses: list.map((c) => {
        const meta = metaMap.get(c.id);
        return {
          id: c.id,
          slug: c.slug,
          title: c.title,
          shortTitle: c.description,
          summary: c.description,
          level: c.level[0].toUpperCase() + c.level.slice(1),
          duration: `${c.modules.flatMap((m) => m.lessons).reduce((sum, l) => sum + l.duration, 0) / 60}m`,
          lessons: c.modules.flatMap((m) => m.lessons).length,
          price: c.price / 100,
          accessPeriod: c.accessPeriod,
          accessUnit: c.accessUnit,
          created_at: meta?.created_at,
          version: meta?.version ?? 1,
          status: meta?.status ?? "published",
          artwork: c.slug === "advance-course-with-live-qna" ? "structure" : "foundations",
          color: "mint",
          outcomes: ["Test a complete purchase and learning journey"],
          audience: "Local demo learners",
          prerequisites: "Sample content for testing only",
          modules: c.modules.map((m) => ({
            title: m.title,
            lessons: m.lessons.map((l) => ({
              id: l.id,
              title: l.title,
              duration: `${Math.floor(l.duration / 60)}:${String(l.duration % 60).padStart(2, "0")}`,
              preview: l.preview,
            })),
          })),
          thumbnailUrl: c.thumbnail,
          provisional: false,
          previewLessonId: c.modules.flatMap((m) => m.lessons).find((l) => l.preview)?.id,
        };
      }),
      content: null,
      telegramUrl: null,
      instagramUrl: null,
      supportEmail: null,
      diwaliTheme,
      failed: false,
    };
  }
  try {
    return await cachedPublicCatalog();
  } catch (error) {
    // Preserve the existing partial response, but never retain a transient settings failure.
    if (error instanceof PartialCatalogue)
      return error.catalogue as Awaited<ReturnType<typeof loadPublicCatalog>>;
    console.error("Public course catalogue could not be loaded.");
    return {
      courses: [],
      content: null,
      telegramUrl: null,
      instagramUrl: null,
      supportEmail: null,
      diwaliTheme: defaultDiwaliThemeSettings,
      failed: true,
    };
  }
});

// This function has no session/cookie inputs. Errors escape so failures are never cached.
async function loadPublicCatalog() {
  const admin = createPgAdminClient();
  const [courses, content, settings] = await Promise.all([
    admin
      .from("courses")
      .select(
        "id,slug,title,description,level,language,price_paise,sale_price_paise,access_period,access_unit,thumbnail_url,artwork,outcomes,audience,prerequisites,version,created_at,status,modules(title,position,lessons(id,title,position,duration_seconds,is_preview,published))",
      )
      .eq("status", "published")
      .order("created_at")
      .limit(100),
    admin.from("site_content").select("document").eq("id", true).maybeSingle(),
    admin
      .from("site_settings")
      .select(
        "public_telegram_url,public_instagram_url,support_email,diwali_theme_enabled,diwali_theme_starts_at,diwali_theme_ends_at",
      )
      .eq("id", true)
      .maybeSingle(),
  ]);
  if (courses.error) throw Error("Course catalogue unavailable");
  const result = (courses.data as RawCourse[]).map((raw) => {
    const modules = [...raw.modules]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({
        title: m.title,
        lessons: m.lessons
          .filter((l) => l.published && l.duration_seconds > 0)
          .sort((a, b) => a.position - b.position)
          .map((l) => ({
            title: l.title,
            duration: format(l.duration_seconds),
            preview: l.is_preview,
            id: l.id,
          })),
      }));
    const lessons = modules.flatMap((m) => m.lessons);
    const seconds = [...raw.modules]
      .flatMap((m) => m.lessons)
      .filter((l) => l.published && l.duration_seconds > 0)
      .reduce((n, l) => n + l.duration_seconds, 0);
    return {
      id: raw.id,
      slug: raw.slug,
      title: raw.title,
      shortTitle: raw.description.split(".")[0]?.slice(0, 100) ?? raw.title,
      summary: raw.description,
      level: raw.level[0].toUpperCase() + raw.level.slice(1),
      duration: `${Math.floor(seconds / 3600)}h ${String(Math.round((seconds % 3600) / 60)).padStart(2, "0")}m`,
      lessons: lessons.length,
      price: (raw.sale_price_paise ?? raw.price_paise) / 100,
      accessPeriod: raw.access_period,
      accessUnit: raw.access_unit,
      artwork: ["foundations", "structure", "risk"].includes(raw.artwork)
        ? raw.artwork
        : "foundations",
      color: "mint",
      outcomes: Array.isArray(raw.outcomes)
        ? raw.outcomes.filter((x): x is string => typeof x === "string")
        : [],
      audience: raw.audience,
      prerequisites: raw.prerequisites,
      created_at: raw.created_at,
      version: raw.version ?? 1,
      status: raw.status ?? "published",
      modules,
      thumbnailUrl: raw.thumbnail_url,
      provisional: false,
      previewLessonId: lessons.find((l) => l.preview)?.id,
    };
  });
  const doc = content.data?.document as SiteDocument | undefined;
  const catalogue = {
    courses: result,
    content: doc && typeof doc === "object" ? doc : null,
    telegramUrl: social(settings.data?.public_telegram_url, ["t.me", "telegram.me"]),
    instagramUrl: social(settings.data?.public_instagram_url, [
      "instagram.com",
      "www.instagram.com",
    ]),
    supportEmail:
      typeof settings.data?.support_email === "string" &&
      /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(settings.data.support_email)
        ? settings.data.support_email
        : null,
    diwaliTheme: {
      enabled:
        typeof settings.data?.diwali_theme_enabled === "boolean"
          ? settings.data.diwali_theme_enabled
          : defaultDiwaliThemeSettings.enabled,
      startsAt:
        typeof settings.data?.diwali_theme_starts_at === "string"
          ? settings.data.diwali_theme_starts_at
          : null,
      endsAt:
        typeof settings.data?.diwali_theme_ends_at === "string"
          ? settings.data.diwali_theme_ends_at
          : null,
    },
    failed: false,
  };
  if (content.error || settings.error) throw new PartialCatalogue(catalogue);
  return catalogue;
}

function catalogueCacheScope(): string {
  const scopeSource = process.env.DATABASE_URL?.trim() || requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  return createHash("sha256").update(scopeSource).digest("hex").slice(0, 16);
}

function cachedPublicCatalog() {
  // Read dynamically so preview/test/VPS processes never share another database's cache.
  return unstable_cache(loadPublicCatalog, ["public-catalogue-v2", catalogueCacheScope()], {
    revalidate: 300,
    tags: [PUBLIC_CATALOG_TAG],
  })();
}
