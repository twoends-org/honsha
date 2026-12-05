import assert from "node:assert/strict";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkLoaded } from "../../../src/commands/verify/loaded.ts";
import { headCommit } from "../../../src/lib/git.ts";
import { toPosix } from "../../../src/lib/paths.ts";
import { writeWorkItem } from "../../../src/lib/state.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";
import { testContext } from "./fixtures.ts";

const ITEM = {
  repo: "acme/app",
  number: 7,
  title: "Add a thing",
  url: "https://github.com/acme/app/issues/7",
  author: "owner-a",
  approval: "wrote",
  intent: "Users can do the thing.",
  branch: "item/7-add-a-thing",
} as const;

test("a standard the session's loaded plugin copy holds otherwise is named, by its installed path", (t) => {
  const repo = makeRepo(t);
  const ctx = testContext(t, repo.dir, headCommit(repo.dir));
  mkdirSync(path.join(ctx.kitRoot, "standards", "areas"));
  writeFileSync(path.join(ctx.kitRoot, "standards", "areas", "input.md"), "# Input\n");
  const loaded = makeTempDir(t);
  cpSync(path.join(ctx.kitRoot, "standards"), path.join(loaded, "standards"), { recursive: true });
  assert.deepEqual(checkLoaded(ctx, loaded).details, [], "the same copy");
  assert.deepEqual(checkLoaded(ctx, undefined).details, [], "no hand-over");
  writeFileSync(path.join(loaded, "standards", "core.md"), "# Core rules\n\nAn older core.\n");
  writeFileSync(path.join(ctx.kitRoot, "standards", "areas", "new.md"), "# New\n");
  const changed = checkLoaded(ctx, loaded);
  assert.deepEqual([changed.status, changed.summary], ["ok", "changed since the session loaded it: read it again"]);
  assert.deepEqual(changed.details, [toPosix(path.join(ctx.kitRoot, "standards", "core.md"))], "a new standard was never loaded");
});

test("the decision log is named when main changed it after the item started", (t) => {
  const repo = makeRepo(t);
  repo.commit({ "docs/decisions.md": "# Decisions\n\n- A line.\n" }, "a decision");
  const ctx = testContext(t, repo.dir, headCommit(repo.dir));
  assert.deepEqual(checkLoaded(ctx, undefined).details, [], "no work item");
  writeWorkItem(repo.dir, { ...ITEM, startedAt: new Date(Date.now() + 3_600_000).toISOString() });
  assert.deepEqual(checkLoaded(ctx, undefined).details, [], "changed before the item started");
  writeWorkItem(repo.dir, { ...ITEM, startedAt: new Date(Date.now() - 3_600_000).toISOString() });
  assert.deepEqual(checkLoaded(ctx, undefined).details, ["docs/decisions.md"]);
});
