import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CliError } from "../../src/lib/errors.ts";
import type { GhRunner } from "../../src/lib/gh.ts";
import { ciNames, hostNames, maskNames, nameSpans, parseNames, scanChange, withoutRepo } from "../../src/lib/names.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";

/** gh as the agent: these repositories are the ones it can reach. */
function reposGh(repos: string[], calls: string[] = []): GhRunner {
  return (args) => {
    calls.push(args.join(" "));
    return Promise.resolve({ code: 0, stdout: repos.map((repo) => `${repo}\n`).join(""), stderr: "", timedOut: false });
  };
}

test("names match as words, ignoring case, across camelCase and separators", () => {
  const names = ["acme", "Widgetco Ltd"];
  assert.equal(nameSpans("ACME and acmeClient and my_acme-x and fooAcme", names).length, 4);
  assert.equal(nameSpans("acmes, macme, acme1", names).length, 0);
  assert.equal(nameSpans("by widgetco ltd.", names).length, 1);
  assert.equal(maskNames("docs/acme-notes.md", names), "docs/****-notes.md");
  assert.deepEqual(parseNames("# private\n\n acme \r\nWidgetco Ltd\n! shop\n"), { names: ["acme", "Widgetco Ltd"], drops: ["shop"] });
});

test("the host's list: names.txt plus the owner and name of every repository gh reaches, less the dropped words", async (t) => {
  const dir = makeTempDir(t);
  await assert.rejects(hostNames(reposGh([]), dir), (error) => error instanceof CliError && /no names list on this host/.test(error.message));

  writeFileSync(path.join(dir, "names.txt"), "Pat Doe\nwidgetco\n!Shop\n");
  const calls: string[] = [];
  const names = await hostNames(reposGh(["org/kit", "org/shop", "widgetco/portal"], calls), dir);
  assert.deepEqual(names, ["Pat Doe", "widgetco", "org", "kit", "portal"]);
  assert.deepEqual(calls, ["api --paginate user/repos?per_page=100 --jq .[].full_name"]);
  assert.deepEqual(withoutRepo(names, "Org/Kit"), ["Pat Doe", "widgetco", "portal"]);
});

test("in CI the list is HONSHA_NAMES, and an empty one fails closed", () => {
  assert.deepEqual(ciNames({ HONSHA_NAMES: "acme\n\nwidgetco\n" }), ["acme", "widgetco"]);
  assert.throws(() => ciNames({}), /HONSHA_NAMES is empty, and CI fails closed/);
  assert.throws(() => ciNames({ HONSHA_NAMES: "# none\n" }), CliError);
});

test("a change's files, paths, commits and texts are scanned after its base only, and reported by place", (t) => {
  const repo = makeRepo(t, { "docs/old.md": "Written for Acme long ago.\n" });
  repo.commit({ "docs/before.md": "x\n" }, "Before the change, for Acme");
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "docs/notes.md": "line one\nmade for Acme\n", "docs/acme-plan.md": "x\n", "bin/tool": "\0acme" }, "Fix login\n\nAsked by WIDGETCO LTD.");
  const scan = scanChange(repo.dir, base, ["acme", "Widgetco Ltd"], [
    ["branch", "fix-acme-login"],
    ["PR title", "Acme fix"],
    ["PR body", "First line.\nFor acme."],
    ["PR body", undefined],
  ]);
  assert.deepEqual(scan.hits.map((hit) => hit.replace(/[0-9a-f]{12}/, "<sha>")), [
    "path docs/****-plan.md",
    "docs/notes.md line 2",
    "commit <sha> message line 3",
    "branch fix-****-login",
    "PR title",
    "PR body line 2",
  ]);
  assert.equal(scan.files, 3);
  assert.equal(scan.commits, 1);
  assert.doesNotMatch(scan.hits.join("\n"), /acme|widgetco/i);
});
