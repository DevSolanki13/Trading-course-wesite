import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { bootstrapStandalonePostgres } from "../backend/database/standalone-bootstrap.mjs";
import { resolveDatabaseTarget } from "../backend/scripts/database-target.mjs";

test("standalone Postgres bootstrap applies every migration and enforces credential/refresh RLS", async () => {
  const db = new PGlite();
  try {
    const bootstrapped = await bootstrapStandalonePostgres(db);
    assert.equal(bootstrapped, true);
    assert.equal(await bootstrapStandalonePostgres(db), false);

    const files = readdirSync("backend/database/migrations")
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const name of files) {
      const sql = readFileSync(`backend/database/migrations/${name}`, "utf8");
      await db.exec(sql);
    }

    const userId = "11111111-1111-4111-8111-111111111111";
    const sessionId = "22222222-2222-4222-8222-222222222222";
    const familyId = "33333333-3333-4333-8333-333333333333";
    const validHash = "a".repeat(64);

    await db.query(
      "insert into auth.users(id, email, email_confirmed_at) values ($1, 'vps@example.test', now())",
      [userId],
    );
    await db.query(
      "insert into public.auth_credentials(user_id, password_hash, google_sub) values ($1, '$2b$10$hash', 'google-sub-1')",
      [userId],
    );
    await db.query(
      "insert into public.refresh_tokens(user_id, auth_session_id, token_hash, family_id, expires_at) values ($1, $2, $3, $4, now() + interval '30 days')",
      [userId, sessionId, validHash, familyId],
    );

    await assert.rejects(
      db.query(
        "insert into public.refresh_tokens(user_id, auth_session_id, token_hash, family_id, expires_at) values ($1, $2, 'too-short', $3, now() + interval '1 day')",
        [userId, sessionId, familyId],
      ),
      /check constraint/,
    );

    await db.exec("set role anon");
    await assert.rejects(db.exec("select * from public.auth_credentials"), /permission denied/);
    await assert.rejects(db.exec("select * from public.refresh_tokens"), /permission denied/);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.exec("select * from public.auth_credentials"), /permission denied/);
    await assert.rejects(db.exec("select * from public.refresh_tokens"), /permission denied/);
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("resolveDatabaseTarget supports local VPS Postgres without TLS and enforces TLS remotely", () => {
  const local = resolveDatabaseTarget({
    DATABASE_URL: "postgresql://academy_user:secret@127.0.0.1:5432/academy_db",
    PROJECT_STAGE: "vps",
  });
  assert.equal(local.ssl, false);

  assert.throws(
    () =>
      resolveDatabaseTarget({
        DATABASE_URL:
          "postgresql://academy_user:secret@db.remote.internal:5432/academy_db?sslmode=disable",
        PROJECT_STAGE: "production",
      }),
    /VERIFIED_DATABASE_TLS_REQUIRED/,
  );
});
