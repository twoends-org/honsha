import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { checkDependencies, lockfilePackages, parseExact, readExceptions } from "../../../src/commands/verify/deps.ts";
import { quoted } from "../../../src/lib/quoted.ts";
import { makeRepo, type TestRepo } from "../../helpers/repo.ts";
import { daysAgo, fakeIo, lockfile, registry, testContext, type FakeIo } from "./fixtures.ts";

test("exact specs parse; names, patterns, ranges and lists do not", () => {
  assert.deepEqual(parseExact("@acme/tool@1.2.3-rc.1"), { name: "@acme/tool", version: "1.2.3-rc.1" });
  for (const spec of ["left-pad", "left-pad@^1.2.3", "left-pad@1.2.3 || 1.2.4", "@acme/*@1.2.3", "left-pad@1.2"]) {
    assert.equal(parseExact(spec), undefined, spec);
  }
});

test("the lockfile's packages come from every document, never from snapshots or importers", () => {
  const pnpmItself = "lockfileVersion: '9.0'\n\npackages:\n\n  pnpm@12.25.1:\n    resolution: {integrity: x}\n";
  const keys = lockfilePackages(`---\n${pnpmItself}\n---\n${lockfile(["@types/node@26.6.10", "typescript@7.0.2"])}`);
  assert.deepEqual([...keys].toSorted(), ["@types/node@26.6.10", "pnpm@12.25.1", "typescript@7.0.2"]);
});

test("an exception needs one exact version and the advisory it fixes", () => {
  const { exceptions, problems } = readExceptions(
    [
      "minimumReleaseAge: 10080",
      "minimumReleaseAgeExclude:",
      "  - left-pad@1.3.1 # fixes ghsa-abcd-efgh-ijkl",
      "  - '@acme/tool@2.0.0' # CVE-2026-12345",
      "  - right-pad@1.0.0",
      "  - lodash # GHSA-abcd-efgh-ijkl",
      "  - webpack@4.47.0 || 5.102.1 # GHSA-abcd-efgh-ijkl",
      "",
    ].join("\n"),
  );
  assert.deepEqual(exceptions, [
    { name: "left-pad", version: "1.3.1", advisory: "GHSA-ABCD-EFGH-IJKL" },
    { name: "@acme/tool", version: "2.0.0", advisory: "CVE-2026-12345" },
  ]);
  assert.equal(problems.length, 3);
  assert.match(problems[0] ?? "", /right-pad@1.0.0" must name the advisory/);
  assert.match(problems[1] ?? "", /"lodash" must name one exact version/);
  assert.match(problems[2] ?? "", /webpack@4.47.0 \|\| 5.102.1" must name one exact version/);
});

test("without a lockfile there is nothing to check", async (t) => {
  const repo = makeRepo(t);
  const result = await checkDependencies(testContext(t, repo.dir, repo.git("rev-parse", "HEAD").trim()));
  assert.equal(result.status, "ok");
  assert.equal(result.summary, "no pnpm-lock.yaml");
});

test("only added or moved packages are checked, and old enough ones pass", async (t) => {
  const { repo, base } = projectWith(t, ["left-pad@1.0.0", "kept@1.0.0"], ["left-pad@1.1.0", "kept@1.0.0", "@acme/new@3.0.0"]);
  const io = fakeIo({ fetch: registry({ "left-pad": { "1.1.0": daysAgo(8) }, "@acme/new": { "3.0.0": daysAgo(30) } }) });
  const result = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(result.status, "ok", result.details.join("\n"));
  assert.equal(result.summary, "2 new or changed package(s)");
  assert.deepEqual(fetched(io), ["https://registry.npmjs.org/@acme%2fnew", "https://registry.npmjs.org/left-pad"]);
});

test("a package younger than 7 days fails, unless an exception names its version and advisory", async (t) => {
  const { repo, base } = projectWith(t, [], ["left-pad@1.3.1"]);
  const io = fakeIo({ fetch: registry({ "left-pad": { "1.3.1": daysAgo(2) } }) });
  const refused = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(refused.status, "failed");
  assert.match(refused.details[0] ?? "", /^left-pad@1.3.1 was published 2 day\(s\) ago \(2026-11-30\)/);

  repo.commit({ "pnpm-workspace.yaml": "minimumReleaseAgeExclude:\n  - left-pad@1.3.1 # GHSA-abcd-efgh-ijkl\n" });
  const allowed = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(allowed.status, "ok", allowed.details.join("\n"));
  assert.deepEqual(allowed.details, []);
});

test("an exception older than 7 days is reported for removal", async (t) => {
  const { repo, base } = projectWith(t, ["left-pad@1.3.1"], ["left-pad@1.3.1"]);
  repo.commit({ "pnpm-workspace.yaml": "minimumReleaseAgeExclude:\n  - left-pad@1.3.1 # CVE-2026-0001\n" });
  const io = fakeIo({ fetch: registry({ "left-pad": { "1.3.1": daysAgo(9) } }) });
  const result = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(result.status, "ok");
  assert.deepEqual(result.details, ["exception left-pad@1.3.1 is now older than 7 days: remove it"]);
});

test("a malformed exception fails even when no package changed", async (t) => {
  const { repo, base } = projectWith(t, ["a@1.0.0"], ["a@1.0.0"]);
  repo.commit({ "pnpm-workspace.yaml": "minimumReleaseAgeExclude:\n  - '*'\n" });
  const result = await checkDependencies(testContext(t, repo.dir, base));
  assert.equal(result.status, "failed");
  assert.equal(result.details.length, 2);
});

test("a package from outside the registry, an unknown version or no network fails", async (t) => {
  const { repo, base } = projectWith(t, [], ["tarball@https://example.org/tarball.tgz", "ghost@9.9.9"]);
  const io = fakeIo({ fetch: registry({ ghost: { "1.0.0": daysAgo(100) } }) });
  const result = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(result.status, "failed");
  assert.deepEqual(result.details, [
    "ghost@9.9.9: the registry has no publish time for it",
    "tarball@https://example.org/tarball.tgz does not come from the registry: its release age cannot be checked",
  ]);

  const offline = await checkDependencies(testContext(t, repo.dir, base));
  assert.equal(offline.status, "failed");
  assert.match(offline.details.at(-1) ?? "", /^cannot check the release ages: no network in tests/);
});

test("the registry's error is quoted: one line, without control or invisible characters, which it counts", async (t) => {
  const { repo, base } = projectWith(t, [], ["left-pad@1.3.1"]);
  const body = "​\u001b[31m<html>\u0007\nsecond line";
  const io = fakeIo({ fetch: () => Promise.resolve(new Response(body)) });
  const result = await checkDependencies(testContext(t, repo.dir, base, { io }));
  assert.equal(result.status, "failed");
  const thrown: unknown = await new Response(body).json().catch((error: unknown) => error);
  assert.ok(String(thrown).includes("\u001b[31m"));
  assert.equal(result.details.at(-1), `cannot check the release ages: ${quoted(thrown)}`);
  assert.doesNotMatch(result.details.at(-1) ?? "", /[\p{Cc}\p{Default_Ignorable_Code_Point}]/u);
});

test("a lockfile key and a workspace entry show as visible lines: escapes and control characters leave them, counted", async (t) => {
  const { repo, base } = projectWith(t, [], ["tar\u001b[31mball\u0007@https://example.org/tarball.tgz"]);
  repo.commit({ "pnpm-workspace.yaml": "minimumReleaseAgeExclude:\n  - 'left\u001b[1m-pad@1.0.0' # GHSA-abcd-efgh-ijkl\n" });
  const result = await checkDependencies(testContext(t, repo.dir, base));
  assert.equal(result.status, "failed");
  const removed = (n: number) => `(control or invisible characters removed: ${n})`;
  assert.deepEqual(result.details, [
    `pnpm-workspace.yaml: exception "left-pad@1.0.0" must name one exact version (name@1.2.3) ${removed(4)}`,
    `tarball@https://example.org/tarball.tgz does not come from the registry: its release age cannot be checked ${removed(6)}`,
  ]);
});

test("every dependency of a tracked package.json is pinned to one exact version", async (t) => {
  const manifest = (deps: Record<string, unknown>) => JSON.stringify({ name: "x", devDependencies: deps, peerDependencies: { host: "^1" } });
  const repo = makeRepo(t, { "package.json": manifest({ typescript: "7.0.2" }), "apps/web/package.json": manifest({ "@acme/ui": "^2.0.0", "@acme/core": "workspace:*", left: "latest", odd: 1 }) });
  const result = await checkDependencies(testContext(t, repo.dir, repo.git("rev-parse", "HEAD").trim()));
  assert.equal(result.status, "failed");
  assert.deepEqual(result.details, [
    'apps/web/package.json: devDependencies @acme/ui is "^2.0.0", not one exact version',
    'apps/web/package.json: devDependencies left is "latest", not one exact version',
    "apps/web/package.json: devDependencies odd is 1, not one exact version",
  ]);
  const kit = await checkDependencies(testContext(t, process.cwd(), "HEAD"));
  assert.equal(kit.status, "ok", kit.details.join("\n"));
});

function projectWith(t: TestContext, before: string[], after: string[]): { repo: TestRepo; base: string } {
  const repo = makeRepo(t, { "pnpm-lock.yaml": lockfile(before) });
  const base = repo.git("rev-parse", "HEAD").trim();
  if (after.join() !== before.join()) repo.commit({ "pnpm-lock.yaml": lockfile(after) });
  return { repo, base };
}

function fetched(io: FakeIo): string[] {
  return io.calls.filter((call) => call.kind === "fetch").map((call) => call.file).toSorted();
}
