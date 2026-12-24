import assert from "node:assert/strict";
import { test } from "node:test";
import { either, warningsBy } from "./github.ts";

const printed = (stdout: string) => ({ status: 0, stdout, stderr: "" });
const failed = (stderr: string) => ({ status: 1, stdout: "", stderr });

test("what gh says of a field is one of its two values, and anything else is said not to be known", () => {
  assert.equal(either(printed("true\n"), "some", "anyone"), "some");
  assert.equal(either(printed("false\n"), "some", "anyone"), "anyone");
  assert.deepEqual(either(failed("gh: Not Found (HTTP 404)\nmore\n"), "yes", "no"), {
    unknown: "gh: Not Found (HTTP 404)",
  });
  assert.deepEqual(either(printed("null\n"), "yes", "no"), { unknown: "null" });
  assert.deepEqual(either({ status: 1, stdout: "true\n", stderr: "" }, "yes", "no"), { unknown: "true" });
  assert.deepEqual(either({ status: null, stdout: "", stderr: "" }, "yes", "no"), { unknown: "it gave no answer" });
  // What gh prints is shown with its control characters escaped: a CR would let a terminal draw another line over it.
  assert.deepEqual(either(failed("x\rok       GitHub protects `main`\u001b[K\n"), "yes", "no"), {
    unknown: "x\\u000dok       GitHub protects `main`\\u001b[K",
  });
});

const never = () => assert.fail("the rights are not asked");

test("where GitHub finds no warnings, whether they are off is known only where gh's user administers the repository", () => {
  const notFound = failed("gh: Not Found (HTTP 404)\n");
  assert.equal(warningsBy(printed(""), never), "on");
  assert.deepEqual(warningsBy(failed("gh: Forbidden (HTTP 403)\nmore\n"), never), {
    unknown: "gh: Forbidden (HTTP 403)",
  });
  assert.equal(
    warningsBy(notFound, () => printed("true\n")),
    "off",
  );
  const hidden = 'GitHub answers "not found" to a user who does not administer the repository, and ';
  assert.deepEqual(
    warningsBy(notFound, () => printed("false\n")),
    { unknown: `${hidden}gh's user does not: the person looks for it in the repository's settings` },
  );
  assert.deepEqual(
    warningsBy(notFound, () => failed("gh: Forbidden (HTTP 403)\n")),
    { unknown: `${hidden}whether gh's user does is not known: gh: Forbidden (HTTP 403)` },
  );
});
