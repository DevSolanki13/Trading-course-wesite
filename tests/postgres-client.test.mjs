import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { bootstrapStandalonePostgres } from "../backend/database/standalone-bootstrap.mjs";
import { createPgAdminClient } from "../backend/database/postgres.ts";

test("pg.Pool adapter handles nested selects, counts, filters, mutations, RPCs and auth.users lookup", async () => {
  const db = new PGlite();
  try {
    await bootstrapStandalonePostgres(db);
    for (const name of readdirSync("backend/database/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await db.exec(readFileSync(`backend/database/migrations/${name}`, "utf8"));
    }

    const client = createPgAdminClient(db);
    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const courseId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const moduleId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const lessonId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    await db.query(
      "insert into auth.users(id, email, email_confirmed_at) values ($1, 'pg@example.test', now())",
      [userId],
    );

    const insertedCourse = await client
      .from("courses")
      .insert({
        id: courseId,
        slug: "pg-test-course",
        title: "PG Test Course",
        description: "Test course",
        level: "beginner",
        language: "Hindi",
        price_paise: 199900,
        status: "published",
        outcomes: ["Learn Postgres", "Zero Supabase"],
      })
      .select("id,created_at,outcomes")
      .single();
    assert.equal(insertedCourse.error, null);
    assert.equal(typeof insertedCourse.data?.created_at, "string");
    assert.deepEqual(insertedCourse.data?.outcomes, ["Learn Postgres", "Zero Supabase"]);

    await client
      .from("modules")
      .insert({ id: moduleId, course_id: courseId, title: "Mod 1", position: 1 });
    await client.from("lessons").insert({
      id: lessonId,
      module_id: moduleId,
      title: "Lesson 1",
      position: 1,
      duration_seconds: 120,
      is_preview: true,
      published: true,
    });
    await client
      .from("lesson_assets")
      .upsert(
        { lesson_id: lessonId, provider_video_id: "vid_123", notes: "Hello" },
        { onConflict: "lesson_id" },
      );

    const nested = await client
      .from("courses")
      .select(
        "id,title,modules(id,title,position,lessons(id,title,lesson_assets(provider_video_id,notes)))",
      )
      .eq("status", "published")
      .ilike("title", "%PG Test%")
      .range(0, 9)
      .maybeSingle();
    assert.equal(nested.error, null);
    assert.equal(nested.data?.modules[0]?.lessons[0]?.lesson_assets?.provider_video_id, "vid_123");

    const counted = await client
      .from("courses")
      .select("id", { count: "exact" })
      .in("status", ["published", "archived"]);
    assert.equal(counted.error, null);
    assert.equal(counted.count, 1);

    const authLookup = await client.auth.admin.getUserById(userId);
    assert.equal(authLookup.error, null);
    assert.equal(authLookup.data.user?.email, "pg@example.test");

    const rpcScalar = await client.rpc("auth_admitted_context", {
      p_user: userId,
      p_session: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    });
    assert.equal(rpcScalar.error, null);
    assert.equal(rpcScalar.data?.profile?.id, userId);
    assert.equal(rpcScalar.data?.admitted, false);

    const rpcTable = await client.rpc("learning_progress", { p_user: userId });
    assert.equal(rpcTable.error, null);
    assert.deepEqual(rpcTable.data, []);

    const updated = await client
      .from("lessons")
      .update({ title: "Lesson 1 Updated" })
      .eq("id", lessonId)
      .select("title")
      .single();
    assert.equal(updated.error, null);
    assert.equal(updated.data?.title, "Lesson 1 Updated");

    const couponsRes = await client.from("coupons").select("*,coupon_redemptions(state)").limit(5);
    assert.equal(couponsRes.error, null);
    assert.deepEqual(couponsRes.data, []);

    await client.from("lesson_assets").delete().eq("lesson_id", lessonId);
    await client.from("lessons").delete().eq("id", lessonId);
    await client.from("modules").delete().eq("id", moduleId);
    const deleted = await client.from("courses").delete().eq("id", courseId).select("id").single();
    assert.equal(deleted.error, null);
    assert.equal(deleted.data?.id, courseId);
  } finally {
    await db.close();
  }
});
