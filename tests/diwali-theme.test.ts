import assert from "node:assert/strict";
import test from "node:test";
import { isDiwaliThemeActive } from "../shared/theme.ts";

test("isDiwaliThemeActive respects toggle and custom time period", () => {
  const now = new Date("2026-11-08T12:00:00.000Z");

  assert.equal(isDiwaliThemeActive(null, now), true);
  assert.equal(isDiwaliThemeActive({ enabled: true, startsAt: null, endsAt: null }, now), true);
  assert.equal(
    isDiwaliThemeActive(
      {
        enabled: false,
        startsAt: "2026-11-01T00:00:00.000Z",
        endsAt: "2026-11-15T00:00:00.000Z",
      },
      now,
    ),
    false,
  );
  assert.equal(
    isDiwaliThemeActive(
      {
        enabled: true,
        startsAt: "2026-11-09T00:00:00.000Z",
        endsAt: "2026-11-15T00:00:00.000Z",
      },
      now,
    ),
    false,
  );
  assert.equal(
    isDiwaliThemeActive(
      {
        enabled: true,
        startsAt: "2026-11-01T00:00:00.000Z",
        endsAt: "2026-11-07T00:00:00.000Z",
      },
      now,
    ),
    false,
  );
  assert.equal(
    isDiwaliThemeActive(
      {
        enabled: true,
        startsAt: "2026-11-01T00:00:00.000Z",
        endsAt: "2026-11-15T00:00:00.000Z",
      },
      now,
    ),
    true,
  );
});
