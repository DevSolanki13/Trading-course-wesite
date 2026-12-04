import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function setupDb() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now(),raw_user_meta_data jsonb not null default '{}');
    create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz default now(),not_after timestamptz);
    create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt()returns jsonb language sql stable as $$select '{}'::jsonb$$;
    grant usage on schema public,auth to anon,authenticated,service_role;`);
  const root = new URL("../backend/database/migrations/", import.meta.url);
  for (const file of (await readdir(root)).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, root), "utf8"));
  }
  return db;
}

test("coupon errors expose distinct 22023 domain codes for invalid, expired, course-mismatch, limit, mismatch and min-subtotal", async () => {
  const db = await setupDb();
  try {
    const user = "11111111-1111-4111-8111-111111111111";
    await db.query("insert into auth.users(id,email)values($1,'coupon@example.invalid')", [user]);
    const courseA = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('course-a','Course A',199900,'published') returning id",
      )
    ).rows[0].id;
    const courseB = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('course-b','Course B',199900,'published') returning id",
      )
    ).rows[0].id;

    // Seed expired, course-scoped, limited, and huge-discount coupons
    await db.query(
      "insert into coupons(code,kind,value,expires_at,active) values('NIKHIL','fixed',50000,now()-interval '1 day',true)",
    );
    await db.query(
      "insert into coupons(code,kind,value,course_id,active) values('ONLYB','fixed',50000,$1,true)",
      [courseB],
    );
    await db.query(
      "insert into coupons(code,kind,value,total_limit,per_user_limit,active) values('LIMITED','fixed',10000,1,1,true)",
    );
    await db.query(
      "insert into coupons(code,kind,value,active) values('FULLOFF','fixed',199900,true)",
    );

    await assert.rejects(
      db.query("select purchase_quote_coupon($1,$2,'BADCODE')", [user, courseA]),
      /COUPON_INVALID:/,
    );
    await assert.rejects(
      db.query("select purchase_quote_coupon($1,$2,'NIKHIL')", [user, courseA]),
      /COUPON_EXPIRED:/,
    );
    await assert.rejects(
      db.query("select purchase_quote_coupon($1,$2,'ONLYB')", [user, courseA]),
      /COUPON_COURSE_MISMATCH:/,
    );
    await assert.rejects(
      db.query(
        "select purchase_create_order($1,$2,'razorpay','https://academy.example','FULLOFF')",
        [user, courseA],
      ),
      /COUPON_MIN_SUBTOTAL:/,
    );

    // Redeem LIMITED once on courseB, then fail on second use
    const ordB = (
      await db.query<{ id: string }>(
        "select purchase_create_order($1,$2,'razorpay','https://academy.example','LIMITED') as id",
        [user, courseB],
      )
    ).rows[0].id;
    await db.query("update orders set provider_order_id='order_limit_1' where id=$1", [ordB]);
    await assert.rejects(
      db.query("select purchase_quote_coupon($1,$2,'LIMITED')", [user, courseA]),
      /COUPON_LIMIT_REACHED:/,
    );
    await assert.rejects(
      db.query("select purchase_create_order($1,$2,'razorpay','https://academy.example','OTHER')", [
        user,
        courseB,
      ]),
      /COUPON_MISMATCH:/,
    );
  } finally {
    await db.close();
  }
});

test("purchase_release_claim frees failed Razorpay claims and concurrent creates converge cleanly", async () => {
  const db = await setupDb();
  const localDbKey = Symbol.for("market-method.local-postgres");
  const holder = globalThis as typeof globalThis & { [key: symbol]: unknown };
  const prevDb = holder[localDbKey];
  const prevEnv = {
    LOCAL_DEMO: process.env.LOCAL_DEMO,
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  };
  const prevFetch = globalThis.fetch;

  try {
    const userId = "22222222-2222-4222-8222-222222222222";
    await db.query("insert into auth.users(id,email)values($1,'rzp@example.invalid')", [userId]);
    await db.query("update site_settings set payment_provider='razorpay' where id=true");
    const courseId = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('rzp-course','Razorpay Course',199900,'published') returning id",
      )
    ).rows[0].id;

    // 1. Concurrent SQL creates converge to the exact same pending order ID without 23505
    const concurrentIds = await Promise.all([
      db.query<{ id: string }>("select purchase_create_order($1,$2,'razorpay','') as id", [
        userId,
        courseId,
      ]),
      db.query<{ id: string }>("select purchase_create_order($1,$2,'razorpay','') as id", [
        userId,
        courseId,
      ]),
    ]);
    assert.equal(concurrentIds[0].rows[0].id, concurrentIds[1].rows[0].id);

    // 2. End-to-end Razorpay createOrder failure releases creation_claim for immediate retry
    holder[localDbKey] = Promise.resolve(db);
    process.env.LOCAL_DEMO = "true";
    delete process.env.PAYMENT_PROVIDER;
    process.env.RAZORPAY_KEY_ID = "rzp_test_fixture";
    process.env.RAZORPAY_KEY_SECRET = "fixture_secret_123456";

    let failNext = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/v1/orders?") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/v1/orders") && init?.method === "POST") {
        if (failNext) {
          failNext = false;
          return new Response("gateway error", { status: 502 });
        }
        return new Response(
          JSON.stringify({ id: "order_RetrySuccess1", amount: 199900, currency: "INR" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    const { createPurchase } = await import("../backend/purchase/service.ts");
    const user = {
      id: userId,
      name: "Razorpay Student",
      email: "rzp@example.invalid",
      role: "student" as const,
    };

    await assert.rejects(
      createPurchase(user, courseId, "https://academy.example"),
      /Payment service unavailable/,
    );

    const afterFail = (
      await db.query<{ creation_claim: string | null; provider_order_id: string | null }>(
        "select creation_claim, provider_order_id from orders where id=$1",
        [concurrentIds[0].rows[0].id],
      )
    ).rows[0];
    assert.equal(afterFail.creation_claim, null, "creation_claim must be released on failure");
    assert.equal(afterFail.provider_order_id, null);

    const retried = await createPurchase(user, courseId, "https://academy.example");
    assert.equal(retried.providerOrderId, "order_RetrySuccess1");

    // 3. Repository layer maps PGlite 22023 coupon tags cleanly without leaking raw SQL
    await db.query(
      "insert into coupons(code,kind,value,expires_at,active) values('EXPIRED1','fixed',50000,now()-interval '1 day',true)",
    );
    const { purchaseQuoteCoupon, purchaseRpc } = await import("../backend/purchase/repository.ts");
    await assert.rejects(
      purchaseQuoteCoupon(courseId, "EXPIRED1", userId),
      (err: Error & { code?: string; domainCode?: string }) =>
        err.code === "22023" &&
        err.domainCode === "COUPON_EXPIRED" &&
        err.message === "This coupon code has expired.",
    );
    await assert.rejects(
      purchaseQuoteCoupon(courseId, "MISSING1", userId),
      (err: Error & { code?: string; domainCode?: string }) =>
        err.code === "22023" &&
        err.domainCode === "COUPON_INVALID" &&
        err.message === "This coupon code is invalid or inactive.",
    );

    // Unrecognized 22023 never leaks raw SQL message
    await assert.rejects(
      purchaseRpc("purchase_create_order", {
        p_user: userId,
        p_course: "non-existent-course",
        p_provider: "razorpay",
        p_origin: "",
      }),
      (err: Error & { code?: string; domainCode?: string }) =>
        err.code === "22023" &&
        err.domainCode === undefined &&
        err.message === "Check your saved order or course configuration before retrying.",
    );

    // 4. Razorpay claimed === false polling: resolves if bound during poll, else throws 409 SETUP_PENDING
    const course2 = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('rzp-poll-course','Razorpay Poll Course',199900,'published') returning id",
      )
    ).rows[0].id;
    const pollOrderId = (
      await db.query<{ id: string }>("select purchase_create_order($1,$2,'razorpay','') as id", [
        userId,
        course2,
      ])
    ).rows[0].id;
    const otherClaim = "33333333-3333-4333-8333-333333333333";
    assert.equal(
      (
        await db.query<{ ok: boolean }>("select purchase_claim_creation($1,$2,$3) as ok", [
          userId,
          pollOrderId,
          otherClaim,
        ])
      ).rows[0].ok,
      true,
    );
    // Still claimed -> poll times out -> 409 SETUP_PENDING
    await assert.rejects(
      createPurchase(user, course2, "https://academy.example"),
      (err: Error & { code?: string; status?: number }) =>
        err.name === "GatewayError" && err.code === "SETUP_PENDING" && err.status === 409,
    );

    // Wrong claim does not release active claim, matching claim releases cleanly
    await db.query("select purchase_release_claim($1,$2,$3)", [
      userId,
      pollOrderId,
      "44444444-4444-4444-8444-444444444444",
    ]);
    assert.equal(
      (
        await db.query<{ creation_claim: string | null }>(
          "select creation_claim from orders where id=$1",
          [pollOrderId],
        )
      ).rows[0].creation_claim,
      otherClaim,
    );

    // Bound mid-poll resolves cleanly
    setTimeout(() => {
      void db.query("select purchase_bind_order($1,$2,$3,'order_BoundMidPoll')", [
        userId,
        pollOrderId,
        otherClaim,
      ]);
    }, 300);
    const bound = await createPurchase(user, course2, "https://academy.example");
    assert.equal(bound.providerOrderId, "order_BoundMidPoll");

    // 5. bindGatewayPurchase polls on busy and rejects < 51000 with 400 TOTAL_UNSUPPORTED
    const { bindGatewayPurchase } = await import("../backend/purchase/upi-gateway.ts");
    const smallCourse = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('small-upi','Small UPI',40000,'published') returning id",
      )
    ).rows[0].id;
    const smallOrder = (
      await db.query<{ id: string }>("select purchase_create_order($1,$2,'upi','') as id", [
        userId,
        smallCourse,
      ])
    ).rows[0].id;
    await assert.rejects(
      bindGatewayPurchase(smallOrder, userId),
      (err: Error & { code?: string; status?: number }) =>
        err.name === "GatewayError" && err.code === "TOTAL_UNSUPPORTED" && err.status === 400,
    );

    const busyCourse = (
      await db.query<{ id: string }>(
        "insert into courses(slug,title,price_paise,status) values('busy-upi','Busy UPI',149900,'published') returning id",
      )
    ).rows[0].id;
    const busyOrder = (
      await db.query<{ id: string }>("select purchase_create_order($1,$2,'upi','') as id", [
        userId,
        busyCourse,
      ])
    ).rows[0].id;
    const busyClaim = "55555555-5555-4555-8555-555555555555";
    await db.query("select purchase_upi_gateway_prepare($1,$2,$3)", [userId, busyOrder, busyClaim]);
    await db.query("select purchase_upi_gateway_save($1,$2,$3,$4)", [
      userId,
      busyOrder,
      busyClaim,
      "t".repeat(32),
    ]);
    setTimeout(() => {
      void db.query(
        "select purchase_upi_gateway_bind($1,$2,$3,$4,149050,'vpa@bank','Academy',clock_timestamp()+interval '45 minutes','upi://pay?pa=vpa@bank&am=1490.50&cu=INR')",
        [userId, busyOrder, busyClaim, "t".repeat(32)],
      );
    }, 300);
    const boundUpi = await bindGatewayPurchase(busyOrder, userId);
    assert.equal(boundUpi.providerOrderId, `upi_${busyOrder}`);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevDb === undefined) delete holder[localDbKey];
    else holder[localDbKey] = prevDb;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await db.close();
  }
});
