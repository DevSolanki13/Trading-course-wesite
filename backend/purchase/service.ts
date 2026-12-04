import { randomUUID } from "node:crypto";
import { GatewayError } from "../payments/gateway-error.ts";
import { sharedUpiGateway } from "../payments/indianxtrade.ts";
import { bindGatewayPurchase, reconcileGatewayPurchase } from "./upi-gateway.ts";
import { upiConfig } from "../payments/upi-config.ts";
import { activeCheckoutProviderName } from "../payments/active-provider.ts";
import { getCheckoutProvider, type VerifiedPayment } from "../payments/providers.ts";
import {
  purchaseOrder,
  purchaseOrders,
  purchaseReleaseClaim,
  purchaseRpc,
  purchaseQuoteCoupon,
  purchaseCourse,
} from "./repository.ts";
import type { PurchaseOrder, PurchaseUser } from "../../shared/purchase.ts";

const userPurchaseLocks = new Map<string, Promise<void>>();

async function withUserPurchaseLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = userPurchaseLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = prev.then(
    () => next,
    () => next,
  );
  userPurchaseLocks.set(userId, queued);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userPurchaseLocks.get(userId) === queued) {
      userPurchaseLocks.delete(userId);
    }
  }
}

export async function createPurchase(
  user: PurchaseUser,
  course: string,
  origin: string,
  coupon?: string,
): Promise<PurchaseOrder> {
  return withUserPurchaseLock(user.id, async () => {
    const activeProvider = await activeCheckoutProviderName();
    const provider =
      activeProvider === "razorpay"
        ? getCheckoutProvider(process.env, user.id, "razorpay")
        : getCheckoutProvider(process.env, user.id);
    if (provider.name === "upi" && sharedUpiGateway()) {
      const existing = (await purchaseOrders(user.id)).find(
        (order) =>
          (order.courseId === course || order.slug === course) &&
          order.status === "pending" &&
          order.provider === "upi",
      );
      if (existing) {
        const reconciled = await reconcileGatewayPurchase(existing, user.id);
        if (reconciled.status === "paid") return reconciled;
        if (reconciled.status === "pending" && existing.providerOrderId)
          return (await purchaseOrder(existing.id, user.id))!;
        if (reconciled.status === "pending") return bindGatewayPurchase(existing.id, user.id);
      }
    }
    if (provider.name === "upi" && sharedUpiGateway()) {
      const quote = coupon ? await purchaseQuoteCoupon(course, coupon, user.id) : null;
      const catalogCourse = quote ? null : await purchaseCourse(course, user.id);
      const total = quote?.total ?? catalogCourse?.price;
      if (total !== undefined && total < 51000) {
        throw new GatewayError("TOTAL_UNSUPPORTED", { expectedAmount: total });
      }
    }
    const id = await purchaseRpc<string>("purchase_create_order", {
      p_user: user.id,
      p_course: course,
      p_provider: provider.name,
      p_origin: origin,
      ...(coupon ? { p_coupon: coupon } : {}),
    });
    if (provider.name === "upi" && sharedUpiGateway()) return bindGatewayPurchase(id, user.id);
    if (provider.name === "upi") {
      const config = upiConfig();
      await purchaseRpc("purchase_upi_reserve", {
        p_user: user.id,
        p_order: id,
        p_vpa: config.vpa,
        p_payee: config.payeeName,
      });
      return (await purchaseOrder(id, user.id))!;
    }
    if (provider.name === "razorpay") {
      const saved = (await purchaseOrder(id, user.id))!;
      if (!saved.providerOrderId) {
        const claim = randomUUID();
        const claimed = await purchaseRpc<boolean>("purchase_claim_creation", {
          p_user: user.id,
          p_order: id,
          p_claim: claim,
        });
        if (claimed) {
          try {
            const created = await provider.createOrder({
              userId: user.id,
              courseId: saved.courseId,
              amount: saved.amount,
              currency: "INR",
              receiptId: saved.id,
            });
            await purchaseRpc("purchase_bind_order", {
              p_user: user.id,
              p_order: id,
              p_claim: claim,
              p_provider_id: created.providerOrderId,
            });
          } catch (error) {
            try {
              await purchaseReleaseClaim(user.id, id, claim);
            } catch {
              // Preserve the original gateway/binding failure if claim cleanup fails.
            }
            throw error;
          }
        } else {
          for (let attempt = 0; attempt < 8; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 250));
            const latest = await purchaseOrder(id, user.id);
            if (latest?.providerOrderId || (latest && latest.status !== "pending")) {
              return latest;
            }
          }
          const latest = await purchaseOrder(id, user.id);
          const error = new GatewayError("SETUP_PENDING");
          error.orderId = id;
          error.order = latest ?? saved;
          error.retryAfter = 5;
          throw error;
        }
      }
      return (await purchaseOrder(id, user.id))!;
    }
    throw new Error("Unsupported checkout provider.");
  });
}

export async function settlePurchase(event: VerifiedPayment) {
  await purchaseRpc("purchase_settle", { p_event: event });
}
