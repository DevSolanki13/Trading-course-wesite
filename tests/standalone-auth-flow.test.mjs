import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { bootstrapStandalonePostgres } from "../backend/database/standalone-bootstrap.mjs";
import {
  createUserSession,
  revokeRefreshSessions,
  rotateRefreshToken,
  signAccessToken,
  upgradeSessionAal,
  verifyAccessToken,
} from "../backend/auth/standalone.ts";

test("standalone JWT signing validates claims and rejects tampering or expiry", () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const sessionId = "22222222-2222-4222-8222-222222222222";
  const token = signAccessToken({
    sub: userId,
    session_id: sessionId,
    email: "jwt@example.test",
    aal: "aal1",
  });
  const claims = verifyAccessToken(token);
  assert.equal(claims?.sub, userId);
  assert.equal(claims?.session_id, sessionId);
  assert.equal(claims?.aal, "aal1");

  const tampered = `${token.slice(0, -2)}aa`;
  assert.equal(verifyAccessToken(tampered), null);

  const expired = signAccessToken(
    { sub: userId, session_id: sessionId, email: "jwt@example.test", aal: "aal1" },
    -10,
  );
  assert.equal(verifyAccessToken(expired), null);
});

test("refresh rotation preserves aal2, handles concurrent grace window, and revokes replay theft", async () => {
  const db = new PGlite();
  try {
    await bootstrapStandalonePostgres(db);
    for (const name of readdirSync("backend/database/migrations")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      await db.exec(readFileSync(`backend/database/migrations/${name}`, "utf8"));
    }

    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.query(
      "insert into auth.users(id, email, email_confirmed_at) values ($1, 'rotate@example.test', now())",
      [userId],
    );

    const session = await createUserSession(
      { userId, email: "rotate@example.test", remember: true, aal: "aal1" },
      db,
    );
    await upgradeSessionAal(userId, session.sessionId, db);

    const rotated1 = await rotateRefreshToken(session.refreshToken, true, db);
    assert.ok(rotated1?.refreshToken);
    assert.equal(rotated1?.aal, "aal2");
    assert.notEqual(rotated1?.refreshToken, session.refreshToken);

    // Concurrent request within 5s grace window mints an access token without revoking the session.
    const grace = await rotateRefreshToken(session.refreshToken, true, db);
    assert.ok(grace?.accessToken);
    assert.equal(grace?.refreshToken, null);

    // Simulate replay outside the 5s grace window -> revokes entire family.
    await db.query("update public.refresh_tokens set used_at = now() - interval '30 seconds'");
    const stolen = await rotateRefreshToken(session.refreshToken, true, db);
    assert.equal(stolen, null);

    // The legitimate child refresh token is now revoked as well.
    const blockedAfterTheft = await rotateRefreshToken(rotated1.refreshToken, true, db);
    assert.equal(blockedAfterTheft, null);

    // Revoke explicitly on a second fresh session.
    const session2 = await createUserSession(
      { userId, email: "rotate@example.test", remember: false, aal: "aal1" },
      db,
    );
    await revokeRefreshSessions(userId, session2.sessionId, false, db);
    assert.equal(await rotateRefreshToken(session2.refreshToken, false, db), null);
  } finally {
    await db.close();
  }
});
