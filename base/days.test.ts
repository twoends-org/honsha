import assert from "node:assert/strict";
import { test } from "node:test";
import { momentOf } from "./days.ts";

test("a moment is the day and the minute on the machine's clock, with its offset", () => {
  for (const [now, moment] of [
    [new Date(2026, 11, 15, 10, 32, 47), "2026-12-15T10:32"],
    [new Date(2026, 6, 1, 0, 5), "2026-07-01T00:05"],
    [new Date(2027, 0, 1, 23, 59, 59), "2027-01-01T23:59"],
  ] as const)
    assert.match(momentOf(now), new RegExp(`^${moment}[+-]\\d{2}:\\d{2}$`));
});
