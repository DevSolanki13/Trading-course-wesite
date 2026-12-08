import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  extractDomainLabel,
  isValidCommunityImageUrl,
  normalizeSafeHttpUrl,
  parseTextWithLinks,
} from "../shared/community.ts";
import { isAllowedWsOrigin, parseCookieHeader } from "../backend/community/ws-auth.ts";

test("parseTextWithLinks extracts formatting and http/https links cleanly", () => {
  const segments = parseTextWithLinks(
    "Check **NIFTY** *setup* `9:15` at https://indianxtrade.in/live?room=1 tonight!",
  );
  assert.deepEqual(segments, [
    { kind: "text", value: "Check " },
    { kind: "bold", value: "NIFTY" },
    { kind: "text", value: " " },
    { kind: "italic", value: "setup" },
    { kind: "text", value: " " },
    { kind: "code", value: "9:15" },
    { kind: "text", value: " at " },
    {
      kind: "link",
      value: "https://indianxtrade.in/live?room=1",
      href: "https://indianxtrade.in/live?room=1",
    },
    { kind: "text", value: " tonight!" },
  ]);
});

test("parseTextWithLinks supports multi-line bold, italic, bold+italic, underline, and code spans", () => {
  const segments = parseTextWithLinks(
    "***Bold & Italic*** and __Underlined__ and **Hello,\nWe welcome you all**",
  );
  assert.deepEqual(segments, [
    { kind: "bold_italic", value: "Bold & Italic" },
    { kind: "text", value: " and " },
    { kind: "underline", value: "Underlined" },
    { kind: "text", value: " and " },
    { kind: "bold", value: "Hello,\nWe welcome you all" },
  ]);
});

test("normalizeSafeHttpUrl allows http/https and rejects javascript/data URLs", () => {
  assert.equal(
    normalizeSafeHttpUrl("https://indianxtrade.in/chart"),
    "https://indianxtrade.in/chart",
  );
  assert.equal(normalizeSafeHttpUrl("javascript:alert(1)"), null);
  assert.equal(extractDomainLabel("https://www.tradingview.com/chart/123"), "tradingview.com");
});

test("isValidCommunityImageUrl validates internal community image UUID paths strictly", () => {
  assert.equal(
    isValidCommunityImageUrl("/api/community/images/123e4567-e89b-12d3-a456-426614174000"),
    true,
  );
  assert.equal(isValidCommunityImageUrl("https://evil.example/img.png"), false);
  assert.equal(isValidCommunityImageUrl("/api/community/images/not-a-uuid"), false);
});

test("community migration enables RLS and revokes anon/authenticated direct access", () => {
  const sql = readFileSync(
    join(process.cwd(), "backend/database/migrations/202612080002_community.sql"),
    "utf8",
  );
  for (const table of [
    "public.community_posts",
    "public.community_replies",
    "public.community_images",
    "public.community_reads",
  ]) {
    assert.ok(sql.includes(`alter table ${table} enable row level security;`));
    assert.ok(sql.includes(`revoke all on ${table} from public, anon, authenticated;`));
    assert.ok(sql.includes(`grant select, insert, update, delete on ${table} to service_role;`));
  }
});

test("ws-auth parses cookies and enforces same-origin CSWSH checks", () => {
  assert.deepEqual(parseCookieHeader("a=1; b=hello%20world; c=xyz"), {
    a: "1",
    b: "hello world",
    c: "xyz",
  });

  assert.equal(
    isAllowedWsOrigin({
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    } as never),
    true,
  );
  assert.equal(
    isAllowedWsOrigin({
      headers: { host: "127.0.0.1:3000", origin: "https://evil.example" },
    } as never),
    false,
  );
});
