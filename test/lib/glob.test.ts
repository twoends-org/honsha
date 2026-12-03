import assert from "node:assert/strict";
import { test } from "node:test";
import { globToRegExp, matchAny, matchGlob } from "../../src/lib/glob.ts";

test("** matches zero or more segments, dot folders included", () => {
  assert.equal(matchGlob("a.ts", "**/*.ts"), true);
  assert.equal(matchGlob("src/a/b.ts", "**/*.ts"), true);
  assert.equal(matchGlob(".github/workflows/ci.yml", "**/*.yml"), true);
  assert.equal(matchGlob("src/a.tsx", "**/*.ts"), false);
});

test("a pattern without a slash matches at any depth", () => {
  assert.equal(matchGlob("package.json", "package.json"), true);
  assert.equal(matchGlob("apps/web/package.json", "package.json"), true);
  assert.equal(matchGlob("config/.env.local", ".env*"), true);
});

test("a leading slash anchors to the root", () => {
  assert.equal(matchGlob("package.json", "/package.json"), true);
  assert.equal(matchGlob("apps/web/package.json", "/package.json"), false);
});

test("* and ? stay within one segment", () => {
  assert.equal(matchGlob("src/a.ts", "src/*.ts"), true);
  assert.equal(matchGlob("src/x/a.ts", "src/*.ts"), false);
  assert.equal(matchGlob("src/ab.ts", "src/a?.ts"), true);
  assert.equal(matchGlob("src/a/.ts", "src/a?.ts"), false);
});

test("trailing ** matches everything below, not the folder itself", () => {
  assert.equal(matchGlob(".github/workflows/ci.yml", ".github/**"), true);
  assert.equal(matchGlob(".github", ".github/**"), false);
  assert.equal(matchGlob("a/b", "a/**/b"), true);
  assert.equal(matchGlob("a/x/y/b", "a/**/b"), true);
});

test("braces give alternatives", () => {
  assert.equal(matchGlob("a.tsx", "*.{ts,tsx}"), true);
  assert.equal(matchGlob("a.mts", "*.{ts,tsx}"), false);
  assert.equal(matchAny("compose.yaml", ["compose*.yml", "compose*.yaml"]), true);
});

test("regular expression characters are literal", () => {
  assert.equal(matchGlob("a+b(c).ts", "a+b(c).ts"), true);
  assert.equal(matchGlob("aXts", "a.ts"), false);
});

test("malformed patterns are refused", () => {
  assert.throws(() => globToRegExp(""), /empty/);
  assert.throws(() => globToRegExp("*.{ts"), /unclosed/);
  assert.throws(() => globToRegExp("*.ts}"), /unopened/);
  assert.throws(() => globToRegExp("{a,{b,c}}"), /nested/);
});
