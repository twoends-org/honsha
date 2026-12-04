import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CliError } from "../../src/lib/errors.ts";
import { runOk } from "../../src/lib/exec.ts";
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

/** The short SHA that a hit names, of the commit `ref` points at. */
function short(repo: { git(...args: string[]): string }, ref = "HEAD"): string {
  return repo.git("rev-parse", ref).trim().slice(0, 12);
}

test("a change's commits and texts are scanned after its base only, and reported by place", (t) => {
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
  const at = `commit ${short(repo)}`;
  assert.deepEqual(scan.hits, [
    `${at} message line 3`,
    `${at} bin/tool line 1`,
    `${at} path docs/****-plan.md`,
    `${at} docs/notes.md line 2`,
    "branch fix-****-login",
    "PR title",
    "PR body line 2",
  ]);
  assert.equal(scan.commits, 1);
  assert.doesNotMatch(scan.hits.join("\n"), /acme|widgetco/i);
});

test("what a later commit removes is still found: a name reworded away, a file added then deleted, an author or committer", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "docs/plan.md": "Scope.\nAsked by Acme.\n" }, "Add the plan");
  const added = short(repo);
  repo.commit({ "docs/plan.md": "Scope.\nAsked by a client.\n" }, "Reword the plan");
  repo.commit({ "docs/widgetco.md": "x\n", "docs/notes.md": "Made for Widgetco.\n" }, "Add notes");
  const deleted = short(repo);
  // A commit that only deletes is read too, here for its author.
  repo.git("rm", "--quiet", "docs/widgetco.md", "docs/notes.md");
  repo.git("commit", "--quiet", "--author", "Pat Acme <pat@example.org>", "--message", "Remove the notes");
  const author = short(repo);
  repo.commit({ "docs/kit.md": "x\n" });
  repo.write({ "docs/kit.md": "y\n" });
  repo.git("-c", "user.email=bot@widgetco.example", "commit", "--quiet", "--all", "--author", "Test <test@example.invalid>", "--message", "Kit notes");
  const committer = short(repo);
  const last = repo.git("ls-tree", "-r", "--name-only", "HEAD") + repo.git("show", "HEAD:docs/plan.md", "HEAD:docs/kit.md");
  assert.doesNotMatch(last, /acme|widgetco/i, "the last commit holds no name");

  const scan = scanChange(repo.dir, base, ["acme", "widgetco"], []);
  assert.deepEqual(scan.hits, [
    `commit ${committer} committer`,
    `commit ${author} author`,
    `commit ${deleted} docs/notes.md line 1`,
    `commit ${deleted} path docs/********.md`,
    `commit ${added} docs/plan.md line 2`,
  ]);
  assert.equal(scan.commits, 6);
});

test("what git would hide is read: a file .gitattributes marks as binary, an author a .mailmap renames, a merge's own lines", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.git("switch", "--quiet", "--create", "side");
  repo.commit({ "docs/side.md": "x\n" }, "Side");
  repo.git("switch", "--quiet", "main");
  repo.write({ ".gitattributes": "*.txt -diff\n", ".mailmap": "Kit Bot <bot@example.org> <pat@example.org>\n", "docs/a.txt": "For acme.\n" });
  repo.git("add", "--all");
  repo.git("commit", "--quiet", "--author", "Pat Acme <pat@example.org>", "--message", "Attributes");
  const hidden = short(repo);
  repo.git("merge", "--quiet", "--no-ff", "--no-commit", "side");
  repo.write({ "docs/side.md": "x\nMerged for Acme.\n" });
  repo.git("add", "--all");
  repo.git("commit", "--quiet", "--message", "Merge side");
  const merge = short(repo);

  const scan = scanChange(repo.dir, base, ["acme"], []);
  assert.deepEqual(scan.hits, [`commit ${merge} docs/side.md line 2`, `commit ${hidden} author`, `commit ${hidden} docs/a.txt line 1`]);
  assert.equal(scan.commits, 3);
});

test("a commit is read as stored, not as a replace ref shows it; its other headers too, but not its signature", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "docs/a.md": "For Acme.\n" }, "Notes");
  const stored = short(repo);
  const clean = repo.git("commit-tree", `${base}^{tree}`, "-p", base, "-m", "Notes").trim();
  repo.git("replace", "HEAD", clean);
  // A signed commit whose Base64 holds "xAcmeQ" by chance, and a merged tag whose tagger is named.
  const signed = [
    `tree ${repo.git("rev-parse", "HEAD^{tree}").trim()}`,
    `parent ${repo.git("rev-parse", "HEAD").trim()}`,
    "author Test <test@example.invalid> 1700000000 +0000",
    "committer Test <test@example.invalid> 1700000000 +0000",
    `mergetag object ${base}`,
    " type commit",
    " tag v1",
    " tagger Pat Acme <pat@example.org> 1700000000 +0000",
    " ",
    " Release",
    "gpgsig -----BEGIN SSH SIGNATURE-----",
    " U1NIU0lHxAcmeQAAAA",
    " -----END SSH SIGNATURE-----",
    "",
    "Signed",
    "",
  ].join("\n");
  const sha = runOk("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: repo.dir, input: signed }).trim();
  repo.git("update-ref", "HEAD", sha);

  const scan = scanChange(repo.dir, base, ["acme"], []);
  assert.deepEqual(scan.hits, [`commit ${sha.slice(0, 12)} header`, `commit ${stored} docs/a.md line 1`]);
});
