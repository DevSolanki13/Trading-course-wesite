import { afterEach, expect, it, vi } from "vitest";
import { GatewayError } from "../backend/payments/gateway-error";
import { createPurchase } from "../backend/purchase/service";
import type { PurchaseUser } from "../shared/purchase";
const { rpc, read, orders, quote, course, releaseClaim, bind, reconcile } = vi.hoisted(() => ({
  rpc: vi.fn(),
  read: vi.fn(),
  orders: vi.fn(),
  quote: vi.fn(),
  course: vi.fn(),
  releaseClaim: vi.fn(),
  bind: vi.fn(),
  reconcile: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../backend/purchase/session", () => ({
  purchaseUser: async () => ({
    id: "student",
    name: "Student",
    email: "student@example.invalid",
    role: "student",
  }),
}));
vi.mock("../backend/purchase/mode", () => ({ localDemoEnabled: () => false }));
vi.mock("../backend/purchase/mail", () => ({ sendPurchaseReceipt: vi.fn() }));
vi.mock("../backend/local/http", () => ({ purchaseOrigin: vi.fn() }));
vi.mock("../backend/local/auth", () => ({ localRateLimit: vi.fn() }));
vi.mock("../backend/auth/http", () => ({
  AuthError: class extends Error {},
  body: (request: Request) => request.json(),
  failure: vi.fn(),
  limit: vi.fn(),
  json: (value: unknown, status = 200) => Response.json(value, { status }),
}));
vi.mock("../backend/payments/providers.ts", () => ({
  getCheckoutProvider: () => ({ name: "upi" }),
  PaymentsUnavailableError: class extends Error {},
  InvalidPaymentSignatureError: class extends Error {},
}));
vi.mock("../backend/payments/indianxtrade.ts", () => ({ sharedUpiGateway: () => true }));
vi.mock("../backend/purchase/upi-gateway.ts", () => ({
  bindGatewayPurchase: bind,
  reconcileGatewayPurchase: reconcile,
}));
vi.mock("../backend/purchase/repository.ts", async () => {
  const actual = await vi.importActual<typeof import("../backend/purchase/repository.ts")>(
    "../backend/purchase/repository.ts",
  );
  return {
    ...actual,
    purchaseRpc: rpc,
    purchaseOrder: read,
    purchaseOrders: orders,
    purchaseQuoteCoupon: quote,
    purchaseCourse: course,
    purchaseReleaseClaim: releaseClaim,
  };
});
const user = {
  id: "student",
  name: "Student",
  email: "student@example.invalid",
  role: "student",
} as PurchaseUser;
afterEach(() => vi.resetAllMocks());
it("rejects a coupon below the gateway minimum with 400 TOTAL_UNSUPPORTED before creating any saved or remote payment", async () => {
  orders.mockResolvedValue([]);
  quote.mockResolvedValue({ total: 100 });
  await expect(
    createPurchase(user, "course", "https://academy.example", "LOWTOTAL"),
  ).rejects.toMatchObject({
    name: "GatewayError",
    code: "TOTAL_UNSUPPORTED",
    status: 400,
  });
  expect(rpc).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
});
it("binds an allowed course order through the shared gateway adapter", async () => {
  orders.mockResolvedValue([]);
  course.mockResolvedValue({ price: 199900 });
  rpc.mockResolvedValue("saved-order");
  bind.mockResolvedValue({ id: "saved-order", amount: 199050 });
  expect(await createPurchase(user, "course", "https://academy.example")).toEqual({
    id: "saved-order",
    amount: 199050,
  });
  expect(bind).toHaveBeenCalledWith("saved-order", "student");
});
it("reconciles an already completed gateway payment before a retry can create another order", async () => {
  const existing = {
    id: "saved-order",
    courseId: "course",
    status: "pending",
    provider: "upi",
    providerOrderId: "upi_saved-order",
  };
  orders.mockResolvedValue([existing]);
  reconcile.mockResolvedValue({ ...existing, status: "paid" });
  expect((await createPurchase(user, "course", "https://academy.example")).status).toBe("paid");
  expect(rpc).not.toHaveBeenCalled();
  expect(bind).not.toHaveBeenCalled();
});

it("resumes the saved unbound quote instead of applying a changed coupon or creating another order", async () => {
  const existing = {
    id: "saved-order",
    courseId: "course",
    status: "pending",
    provider: "upi",
    providerOrderId: null,
  };
  orders.mockResolvedValue([existing]);
  reconcile.mockResolvedValue(existing);
  bind.mockResolvedValue(existing);
  expect(await createPurchase(user, "course", "https://academy.example", "CHANGED")).toEqual(
    existing,
  );
  expect(bind).toHaveBeenCalledWith("saved-order", "student");
  expect(quote).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("serializes concurrent createPurchase calls per userId to avoid coupon cross-contamination", async () => {
  const timeline: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  orders.mockImplementation(async () => {
    timeline.push("orders:start");
    if (timeline.length === 1) {
      await firstGate;
    }
    timeline.push("orders:end");
    return [];
  });
  quote.mockResolvedValue({ total: 149900 });
  course.mockResolvedValue({ price: 199900 });
  rpc.mockResolvedValue("order-1");
  bind.mockResolvedValue({ id: "order-1", amount: 149900 });

  const first = createPurchase(user, "course", "https://academy.example", "FIRST");
  const second = createPurchase(user, "course", "https://academy.example", "SECOND");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(timeline).toEqual(["orders:start"]);
  releaseFirst();
  await Promise.all([first, second]);
  expect(timeline).toEqual(["orders:start", "orders:end", "orders:start", "orders:end"]);
});

it.each([
  ["COUPON_INVALID", "This coupon code is invalid or inactive."],
  ["COUPON_EXPIRED", "This coupon code has expired."],
  ["COUPON_COURSE_MISMATCH", "This coupon code does not apply to this course."],
  ["COUPON_LIMIT_REACHED", "This coupon has reached its usage limit."],
  ["COUPON_MISMATCH", "Your saved checkout already uses a different coupon."],
  [
    "COUPON_MIN_SUBTOTAL",
    "The order total after applying this coupon is below the minimum allowed.",
  ],
] as const)(
  "maps 22023 domain tag %s to HTTP 400 with distinct { code, error }",
  async (tag, expectedMessage) => {
    const { purchaseRequest } = await import("../backend/handlers/purchase");
    quote.mockRejectedValue(
      Object.assign(new Error(`${tag}: internal sql detail`), { code: "22023" }),
    );
    const response = await purchaseRequest(
      new Request("https://academy.example/api/purchase/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId: "course", coupon: "TEST" }),
      }),
    );
    expect(response.status).toBe(400);
    const payload = await response.json();
    expect(payload).toEqual({ code: tag, error: expectedMessage });
  },
);

it("returns 400 TOTAL_UNSUPPORTED when createPurchase rejects below INR 510", async () => {
  const { purchaseRequest } = await import("../backend/handlers/purchase");
  orders.mockResolvedValue([]);
  quote.mockResolvedValue({ total: 100 });
  const response = await purchaseRequest(
    new Request("https://academy.example/api/purchase/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ courseId: "course", terms: true, coupon: "LOWTOTAL" }),
    }),
  );
  expect(response.status).toBe(400);
  const payload = await response.json();
  expect(payload.code).toBe("TOTAL_UNSUPPORTED");
  expect(payload.error).toBe(new GatewayError("TOTAL_UNSUPPORTED").message);
});
