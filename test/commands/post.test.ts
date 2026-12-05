import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { post } from "../../src/commands/post.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import type { GitHubIO } from "../../src/lib/gh.ts";
import { makeTempDir } from "../helpers/repo.ts";

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });

/** GitHub as gh answers: the agent, the repositories it reaches, which are public, and the posts it receives. */
function setup(t: TestContext, publicRepos = ["acme/kit"]) {
  const names = makeTempDir(t);
  writeFileSync(path.join(names, "names.txt"), "Pat Doe\n");
  const posts: { call: string; input: string | undefined }[] = [];
  const io: GitHubIO = {
    gh: (args, input) => {
      const call = args.join(" ");
      if (call === "api user --jq .login") return Promise.resolve(ok("acme-agent\n"));
      if (call.startsWith("api --paginate user/repos")) return Promise.resolve(ok("acme/app\nacme/kit\nwidgetco/shop\n"));
      const repo = /^repo view (\S+) --json visibility$/.exec(call)?.[1];
      if (repo !== undefined)
        return Promise.resolve(ok(JSON.stringify({ visibility: publicRepos.includes(repo) ? "PUBLIC" : "PRIVATE" })));
      posts.push({ call, input });
      return Promise.resolve(ok("https://github.com/acme/kit/issues/7\n"));
    },
    write: (text) => output.push(text),
    now: () => new Date(),
  };
  const output: string[] = [];
  return { names, posts, output, send: (fields: Parameters<typeof post>[0]) => post(fields, io, names) };
}

test("a post to a public repository that names someone is refused, with the places and not the names", async (t) => {
  const s = setup(t);
  await assert.rejects(
    s.send({ repo: "acme/kit", title: "Ask pat doe", body: "Fine line.\nAsk Widgetco.\n" }),
    (error: Error) => {
      assert.match(error.message, /^acme\/kit is public, and 2 places of the post hold a personal name \(not printed here\):\n {2}title\n {2}body line 2\n/);
      assert.doesNotMatch(error.message, /pat|doe|widgetco/i);
      return true;
    },
  );
  assert.deepEqual(s.posts, []);
});

test("a clean post opens an issue or comments, through the API, and the repository's own name is no hit", async (t) => {
  const s = setup(t);
  assert.equal(await s.send({ repo: "acme/kit", title: "The kit", body: "See acme/kit.\n" }), 0);
  assert.equal(await s.send({ repo: "acme/kit", number: "5", body: "Thanks.\n" }), 0);
  assert.deepEqual(s.posts, [
    { call: "api --method POST repos/acme/kit/issues --input - --jq .html_url", input: '{"title":"The kit","body":"See acme/kit.\\n"}' },
    { call: "api --method POST repos/acme/kit/issues/5/comments --input - --jq .html_url", input: '{"body":"Thanks.\\n"}' },
  ]);
  assert.deepEqual(s.output, ["honsha post: https://github.com/acme/kit/issues/7\n", "honsha post: https://github.com/acme/kit/issues/7\n"]);
});

test("a private repository's post is not scanned; a public one's without a names list is refused", async (t) => {
  const s = setup(t, []);
  assert.equal(await s.send({ repo: "acme/app", number: "5", body: "Thanks, Pat Doe\n" }), 0);
  const io: GitHubIO = { gh: () => Promise.resolve(ok('{"visibility":"PUBLIC"}')), write: () => undefined, now: () => new Date() };
  await assert.rejects(post({ repo: "acme/kit", number: "5", body: "Thanks.\n" }, io, makeTempDir(t)), /no names list on this host/);
});

test("an issue takes a title, a comment none, and the body is not empty", async (t) => {
  const s = setup(t);
  await assert.rejects(s.send({ repo: "acme/kit", body: "x" }), /a new issue takes --title, a comment does not/);
  await assert.rejects(s.send({ repo: "acme/kit", number: "5", title: "x", body: "x" }), /a new issue takes --title/);
  await assert.rejects(s.send({ repo: "acme/kit", number: "5", body: " \n" }), /the body is empty/);
  assert.deepEqual(s.posts, []);
});
