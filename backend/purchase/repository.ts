import { localDemoEnabled } from "./mode.ts";
import type {
  PurchaseCourse,
  PurchaseOrder,
  PurchaseLessonContent,
} from "../../shared/purchase.ts";

const COUPON_ERROR_MESSAGES = {
  COUPON_INVALID: "This coupon code is invalid or inactive.",
  COUPON_EXPIRED: "This coupon code has expired.",
  COUPON_COURSE_MISMATCH: "This coupon code does not apply to this course.",
  COUPON_LIMIT_REACHED: "This coupon has reached its usage limit.",
  COUPON_MISMATCH: "Your saved checkout already uses a different coupon.",
  COUPON_MIN_SUBTOTAL: "The order total after applying this coupon is below the minimum allowed.",
} as const;

export type CouponErrorCode = keyof typeof COUPON_ERROR_MESSAGES;

const COUPON_PREFIX_RE =
  /^(?:ERROR:\s*)?(COUPON_INVALID|COUPON_EXPIRED|COUPON_COURSE_MISMATCH|COUPON_LIMIT_REACHED|COUPON_MISMATCH|COUPON_MIN_SUBTOTAL):/;

function isCouponErrorCode(value: unknown): value is CouponErrorCode {
  return typeof value === "string" && value in COUPON_ERROR_MESSAGES;
}

export function parsePurchaseDomainError(
  error: unknown,
): { code: CouponErrorCode; message: string } | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { code?: unknown; domainCode?: unknown; message?: unknown };
  if (isCouponErrorCode(candidate.domainCode)) {
    return { code: candidate.domainCode, message: COUPON_ERROR_MESSAGES[candidate.domainCode] };
  }
  if (isCouponErrorCode(candidate.code)) {
    return { code: candidate.code, message: COUPON_ERROR_MESSAGES[candidate.code] };
  }
  if (candidate.code === "22023" && typeof candidate.message === "string") {
    const match = candidate.message.match(COUPON_PREFIX_RE);
    if (match && isCouponErrorCode(match[1])) {
      return { code: match[1], message: COUPON_ERROR_MESSAGES[match[1]] };
    }
  }
  return null;
}

function mapPurchaseDbError(
  error: unknown,
): Error & { code?: string; domainCode?: CouponErrorCode } {
  const err = error as { code?: unknown; message?: unknown } | null;
  const pgCode = typeof err?.code === "string" ? err.code : undefined;
  const rawMessage = typeof err?.message === "string" ? err.message : "";
  if (pgCode === "23505") {
    return Object.assign(new Error("You already own this course."), { code: "23505" });
  }
  if (pgCode === "42501") {
    return Object.assign(new Error("Purchase to unlock this course."), { code: "42501" });
  }
  if (pgCode === "22023") {
    const parsed = parsePurchaseDomainError({ code: pgCode, message: rawMessage });
    if (parsed) {
      return Object.assign(new Error(parsed.message), {
        code: "22023",
        domainCode: parsed.code,
      });
    }
    return Object.assign(
      new Error("Check your saved order or course configuration before retrying."),
      { code: "22023" },
    );
  }
  return Object.assign(new Error("Purchase service temporarily unavailable."), {
    ...(pgCode ? { code: pgCode } : {}),
  });
}

export async function purchaseRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  if (!/^purchase_[a-z_]+$/.test(name) || Object.keys(args).some((key) => !/^p_[a-z_]+$/.test(key)))
    throw new Error("Invalid purchase operation");
  if (localDemoEnabled()) {
    const { localDatabase } = await import("../local/database.ts");
    const db = await localDatabase();
    const keys = Object.keys(args);
    try {
      const result = await db.query<{ result: T }>(
        `select public.${name}(${keys.map((key, i) => `${key}=>$${i + 1}`).join(",")})as result`,
        Object.values(args),
      );
      return result.rows[0].result;
    } catch (error) {
      throw mapPurchaseDbError(error);
    }
  }
  const { createPgAdminClient } = await import("../database/postgres");
  const result = await createPgAdminClient().rpc(name, args);
  if (result.error) throw mapPurchaseDbError(result.error);
  return result.data as T;
}
export const purchaseCatalog = (userId: string | null = null) =>
  purchaseRpc<PurchaseCourse[]>("purchase_read", {
    p_action: "catalog",
    p_user: userId,
    p_ref: null,
  });
export const purchaseCourse = (ref: string, userId: string | null = null) =>
  purchaseRpc<PurchaseCourse | null>("purchase_read", {
    p_action: "course",
    p_user: userId,
    p_ref: ref,
  });
export const purchaseQuoteCoupon = (course: string, code: string, userId: string) =>
  purchaseRpc<{ base: number; discount: number; total: number }>("purchase_quote_coupon", {
    p_user: userId,
    p_course: course,
    p_code: code,
  });
export const purchaseReleaseClaim = (userId: string, orderId: string, claim: string) =>
  purchaseRpc<void>("purchase_release_claim", {
    p_user: userId,
    p_order: orderId,
    p_claim: claim,
  });
export async function purchaseOrder(id: string, userId: string) {
  const order = await purchaseRpc<PurchaseOrder | null>("purchase_read", {
    p_action: "order",
    p_user: userId,
    p_ref: id,
  });
  if (order || localDemoEnabled()) return order;
  const { commerceOrders } = await import("./billing");
  return (await commerceOrders(userId, id))[0] ?? null;
}
export async function purchaseConfirmation(id: string, userId: string) {
  const order = await purchaseOrder(id, userId);
  return {
    order,
    expired: !!order?.accessExpiresAt && Date.parse(order.accessExpiresAt) <= Date.now(),
  };
}
export async function purchaseOrders(userId: string) {
  const orders = await purchaseRpc<PurchaseOrder[]>("purchase_read", {
    p_action: "orders",
    p_user: userId,
    p_ref: null,
  });
  if (localDemoEnabled()) return orders;
  const { commerceOrders } = await import("./billing");
  return [...orders, ...(await commerceOrders(userId))].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}
export const purchaseLesson = async (id: string, userId: string | null) => {
  const content = await purchaseRpc<PurchaseLessonContent>("purchase_read", {
    p_action: "lesson",
    p_user: userId,
    p_ref: id,
  });
  if (localDemoEnabled()) {
    try {
      const { localDatabase } = await import("../local/database.ts");
      const db = await localDatabase();
      const asset = (
        await db.query<{ provider_video_id: string | null }>(
          "select provider_video_id from lesson_assets where lesson_id = $1",
          [id],
        )
      ).rows[0];
      if (asset?.provider_video_id) {
        content.providerVideoId = asset.provider_video_id;
        let secret = process.env.VDOCIPHER_API_SECRET;
        if (!secret) {
          const { existsSync, readFileSync } = await import("node:fs");
          if (existsSync(".env.local")) {
            const raw = readFileSync(".env.local", "utf8");
            const match = raw.match(/VDOCIPHER_API_SECRET=(.+)/);
            if (match) secret = match[1].trim().replace(/^['"]|['"]$/g, "");
          }
        }
        if (secret) {
          const res = await fetch(
            `https://dev.vdocipher.com/api/videos/${encodeURIComponent(asset.provider_video_id)}/otp`,
            {
              method: "POST",
              headers: {
                Authorization: `Apisecret ${secret}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                ttl: 300,
                annotate: JSON.stringify([
                  {
                    type: "rtext",
                    text: "indianXtrade Student",
                    alpha: "0.6",
                    color: "0xFFFFFF",
                    size: "15",
                    interval: "5000",
                    skip: "2000",
                  },
                ]),
              }),
              signal: AbortSignal.timeout(10000),
            },
          );
          if (res.ok) {
            const data = (await res.json()) as { otp?: string; playbackInfo?: string };
            if (data.otp && data.playbackInfo) {
              content.vdoCipher = {
                otp: data.otp,
                playbackInfo: data.playbackInfo,
              };
            }
          }
        }
      }
    } catch {
      // Continue with existing content if provider lookup fails
    }
  }
  return content;
};
