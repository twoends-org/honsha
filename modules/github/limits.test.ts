import assert from "node:assert/strict";
import { test } from "node:test";
import { momentOf } from "../../base/days.ts";
import type { Answer } from "../../base/host.ts";
import { limits } from "./limits.ts";

const NOW = Date.parse("2026-12-30T17:00:20Z");
const MINUTE = 60_000;

/** As gh prints an answer with its headers. */
const page = (status: string, headers: string[], body: string): string =>
  `HTTP/2.0 ${status}\n${["Content-Type: application/json; charset=utf-8", ...headers, "", body].join("\r\n")}`;
const refused = (status: string, headers: string[], message = "Forbidden"): Answer => ({
  status: 1,
  stdout: page(status, headers, JSON.stringify({ message })),
  stderr: `gh: ${message} (HTTP ${status.slice(0, 3)})\n`,
});

const from = (ms: number): string =>
  `it refused for a limit of its requests, and it can be asked again from ${momentOf(new Date(ms))}`;
const UNSAID = "it refused for a limit of its requests, and when it can be asked again is not known";
const SECONDARY = "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.";

test("the headers go out of an answer, those of each page too, and nothing else does", () => {
  const { heard } = limits(() => NOW);
  const clean = (stdout: string) => heard({ status: 0, stdout, stderr: "" }).answer.stdout;
  assert.equal(clean(page("200 OK", ["X-Ratelimit-Remaining: 4999"], '{"a":1}\n')), '{"a":1}\n');
  assert.equal(clean(page("204 No Content", [], "")), "");
  const pages = `${page("200 OK", [], '{"a":1}\n{"a":2}\n')}\n${page("200 OK", [], '{"a":3}\n')}`;
  assert.deepEqual(clean(pages).split("\n").filter(Boolean), ['{"a":1}', '{"a":2}', '{"a":3}']);
  for (const plain of ["", "true\n", '{"text":"HTTP/2.0 429 x\\r\\n\\r\\n"}\n']) assert.equal(clean(plain), plain);
});

test("a refusal for a limit says when GitHub can be asked again, by the header that says it", () => {
  const reset = NOW / 1000 + 600;
  const spent = ["X-Ratelimit-Remaining: 0", `X-Ratelimit-Reset: ${reset}`];
  for (const [answer, why] of [
    // By the hour. The moment is said to the minute, and is never before the one that GitHub gave.
    [refused("403 Forbidden", spent, "API rate limit exceeded for user ID 1."), from(NOW + 640_000)],
    [refused("429 Too Many Requests", spent), from(NOW + 640_000)],
    [refused("403 Forbidden", ["Retry-After: 100", ...spent]), from(NOW + 100_000)],
    [refused("403 Forbidden", ["X-Ratelimit-Remaining: 12", "retry-after: 40"], SECONDARY), from(NOW + 40_000)],
    // What remains by the hour says nothing of a limit for a moment.
    [refused("403 Forbidden", ["X-Ratelimit-Remaining: 12", `X-Ratelimit-Reset: ${reset}`], SECONDARY), UNSAID],
    [refused("429 Too Many Requests", []), UNSAID],
    // Past already, by a clock that is ahead of GitHub's.
    [refused("403 Forbidden", ["X-Ratelimit-Remaining: 0", `X-Ratelimit-Reset: ${NOW / 1000 - 5}`]), UNSAID],
    [refused("429 Too Many Requests", ["Retry-After: 0"]), UNSAID],
    [refused("429 Too Many Requests", ["Retry-After: Wed, 30 Dec 2026 17:05:00 GMT"]), UNSAID],
    [refused("429 Too Many Requests", ["Retry-After: 999999999999"]), UNSAID],
    [{ status: 1, stdout: "", stderr: `gh: ${SECONDARY} (HTTP 403)\n` }, UNSAID],
  ] as const) {
    const held = limits(() => NOW);
    assert.equal(held.closed(), null);
    assert.equal(held.heard(answer).closed, why, answer.stdout);
    assert.equal(held.closed(), why);
  }
});

test("another refusal is none for a limit, and neither is an answer that spent the last request", () => {
  const held = limits(() => NOW);
  for (const answer of [
    refused("403 Forbidden", ["X-Ratelimit-Remaining: 12"], "Resource not accessible by personal access token"),
    refused("404 Not Found", ["X-Ratelimit-Remaining: 0", "X-Ratelimit-Reset: 1"]),
    refused("500 Internal Server Error", ["Retry-After: 5"]),
    { status: 1, stdout: "", stderr: "error connecting to api.github.com\n" },
    { status: 0, stdout: page("200 OK", ["X-Ratelimit-Remaining: 0"], '"rate limit (HTTP 403)"\n'), stderr: "" },
  ])
    assert.deepEqual([held.heard(answer).closed, held.closed()], [null, null], answer.stderr);
});

test("nothing is asked until the moment that GitHub gave, and without one for a minute, twice as long at each refusal", () => {
  let now = NOW;
  const held = limits(() => now);
  const isClosedFor = (ms: number): void => {
    now += ms - 1;
    assert.notEqual(held.closed(), null);
    now += 1;
    assert.equal(held.closed(), null);
  };
  held.heard(refused("403 Forbidden", ["Retry-After: 90"]));
  isClosedFor(90_000);
  held.heard({ status: 0, stdout: page("200 OK", [], "{}\n"), stderr: "" });
  const unsaid = refused("403 Forbidden", [], SECONDARY);
  for (const minutes of [1, 2, 4, 8, 16]) {
    held.heard(unsaid);
    // One that was open beside it makes the time no longer.
    held.heard(unsaid);
    isClosedFor(minutes * MINUTE);
  }
  // An answer ends the row.
  held.heard({ status: 0, stdout: page("200 OK", [], "{}\n"), stderr: "" });
  held.heard(unsaid);
  isClosedFor(MINUTE);
});
