import assert from "node:assert/strict";
import { test } from "node:test";
import { isObject, parseObject } from "./json.ts";

test("an object is what JSON calls one: a list, a text and nothing are not", () => {
  assert.ok(isObject({}));
  assert.ok(isObject({ a: 1 }));
  for (const other of [[], [{}], "a", 1, true, null, undefined]) assert.ok(!isObject(other), JSON.stringify(other));
});

test("a file's text is read as its one object, and what is wrong is said with the file's name", () => {
  assert.deepEqual(parseObject('{"a": {"b": 1}}\n', "a.json", "with a"), { a: { b: 1 } });
  assert.deepEqual(parseObject("{}", "a.json", "with a"), {});
  // What the parser says is kept on one line, and the first error is the cause of the one that is thrown.
  assert.throws(
    () => parseObject("a = 1\n", "a.json", "with a"),
    (error: unknown) =>
      error instanceof Error &&
      /^a\.json is not JSON: [^\n]+$/.test(error.message) &&
      error.cause instanceof SyntaxError,
  );
  for (const other of ["[]", '"a"', "1", "null"]) {
    assert.throws(() => parseObject(other, "a.json", "with a"), /a\.json must hold one JSON object, with a$/);
  }
});
