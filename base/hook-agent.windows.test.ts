import assert from "node:assert/strict";
import { test } from "node:test";
import { packFile, starts, startsIn, withRound } from "./hook-agent-testing.ts";
import { byShare, isolateGit } from "./testing.ts";

isolateGit();

test(
  "on Windows a reviewer starts with the path of its pack in either slash",
  { skip: process.platform !== "win32" && "elsewhere a backslash is no slash" },
  () => {
    const { project, prompt } = withRound();
    const other = `Pack: ${prompt.slice("Pack: ".length).replaceAll("/", "\\")}`;
    assert.notEqual(other, prompt);
    for (const each of [prompt, other]) assert.equal(startsIn(project, "honsha:reviewer", each).status, 0, each);
  },
);

test("a pack that is named on another host is not looked for, and the agent does not start", (t) => {
  const shared = byShare(packFile("pack.md"));
  if (shared === null) return t.skip("this machine shares no drive");
  assert.equal(starts("honsha:reviewer", `Pack: ${shared}`).status, 2);
});
