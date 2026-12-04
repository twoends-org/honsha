import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CliError } from "../../src/lib/errors.ts";
import { MAX_BUFFER, runOk } from "../../src/lib/exec.ts";
import type { GhRunner } from "../../src/lib/gh.ts";
import { ciListBehind, ciNames, hostNames, maskNames, nameSpans, parseNames, recordPrinted, scanChange, withoutRepo } from "../../src/lib/names.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";

const REPOS_CALL = "api --paginate user/repos?per_page=100 --jq .[].full_name";
const SECRET_CALL = "api repos/org/kit/environments/names/secrets/HONSHA_NAMES --jq .updated_at";

/**
 * gh as the agent Acme-Agent: these repositories are the ones it can reach; GitHub's clock says `now`, and the
 * secret HONSHA_NAMES of org/kit was last stored at `stored`.
 */
function reposGh(repos: string[], calls: string[] = [], { now = "Fri, 04 Dec 2026 10:00:00 GMT", stored = "2026-12-04T09:00:00Z" } = {}): GhRunner {
  const answers: Record<string, string> = {
    [REPOS_CALL]: repos.map((repo) => `${repo}\n`).join(""),
    "api user --jq .login": "Acme-Agent\n",
    "api --include rate_limit --jq .rate.reset": `HTTP/2.0 200 OK\r\nDate: ${now}\r\n\r\n1796378400\n`,
    [SECRET_CALL]: `${stored}\n`,
  };
  return (args) => {
    calls.push(args.join(" "));
    const stdout = answers[args.join(" ")];
    return Promise.resolve(stdout === undefined ? { code: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\n", timedOut: false } : { code: 0, stdout, stderr: "", timedOut: false });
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
  assert.deepEqual(calls, [REPOS_CALL, "api user --jq .login"]);
  assert.deepEqual(withoutRepo(names, "Org/Kit"), ["Pat Doe", "widgetco", "portal"]);
});

test("the host's list never holds the login gh runs as, the agent's: every commit it makes carries it", async (t) => {
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, "names.txt"), "Pat Doe\nacme-agent\n");
  // The agent's own fork makes its login the owner of a repository it can reach.
  assert.deepEqual(await hostNames(reposGh(["org/kit", "ACME-AGENT/kit-fork"]), dir), ["Pat Doe", "org", "kit", "kit-fork"]);
});

test("the CI list is reported behind until the host's list, as printed last, is stored after the print", async (t) => {
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, "names.txt"), "Pat Doe\n");
  const changed = /this host's list changed since `honsha names --list` last printed it/;
  const notStored = /the list was printed after HONSHA_NAMES was last stored/;
  // Never printed on this host.
  assert.match((await ciListBehind(reposGh(["org/kit"]), dir, "org/kit")) ?? "", changed);

  const printed = await hostNames(reposGh(["org/kit"]), dir);
  await recordPrinted(reposGh(["org/kit"], [], { now: "Fri, 04 Dec 2026 10:00:00 GMT" }), dir, printed);
  const record = readFileSync(path.join(dir, "names-printed.json"), "utf8");
  assert.doesNotMatch(record, /Pat|Doe|kit/i, "the record holds a fingerprint, no name");
  // GitHub's times on both sides: stored before the print, at the print's second, after it.
  assert.match((await ciListBehind(reposGh(["org/kit"], [], { stored: "2026-12-04T09:59:59Z" }), dir, "org/kit")) ?? "", notStored);
  assert.equal(await ciListBehind(reposGh(["org/kit"], [], { stored: "2026-12-04T10:00:00Z" }), dir, "org/kit"), undefined);
  const calls: string[] = [];
  assert.equal(await ciListBehind(reposGh(["Org/Kit"], calls, { stored: "2026-12-05T08:00:00Z" }), dir, "org/kit"), undefined, "order and case do not count");
  assert.deepEqual(calls, [REPOS_CALL, "api user --jq .login", SECRET_CALL]);
  // No secret, or no readable time, is not a pass.
  await assert.rejects(ciListBehind(reposGh(["org/kit"]), dir, "org/other"), /Not Found/);
  assert.match((await ciListBehind(reposGh(["org/kit"], [], { stored: "null" }), dir, "org/kit")) ?? "", notStored);
  await assert.rejects(recordPrinted(reposGh([], [], { now: "soon" }), dir, printed), /no readable Date header/);

  // A repository the agent can now reach, or a name added to names.txt, changes the list.
  assert.match((await ciListBehind(reposGh(["org/kit", "widgetco/portal"], [], { stored: "2026-12-05T08:00:00Z" }), dir, "org/kit")) ?? "", changed);
  writeFileSync(path.join(dir, "names.txt"), "Pat Doe\nWidgetco\n");
  assert.match((await ciListBehind(reposGh(["org/kit"], [], { stored: "2026-12-05T08:00:00Z" }), dir, "org/kit")) ?? "", changed);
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

test("a name is found in a file in UTF-16, in either byte order, and in Latin-1, and in a commit's own Latin-1 bytes", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  const files = {
    // The UTF-16 files start with their byte order mark; their lines after the first start or end with one byte of the
    // newline before or after them.
    "le.txt": Buffer.from([0xff, 0xfe, ...Buffer.from("x\r\nFor Acme.\r\n", "utf16le")]),
    "be.txt": Buffer.from([0xfe, 0xff, ...Buffer.from("x\nFor Wiłbo.\n", "utf16le").swap16()]),
    "latin1.txt": Buffer.from("x\nFor Zoë.\n", "latin1"),
  };
  for (const [file, bytes] of Object.entries(files)) writeFileSync(path.join(repo.dir, file), bytes);
  repo.git("add", "--all");
  // A commit in Latin-1 with no `encoding` header, which `git commit` would have converted to UTF-8: git log passes
  // its bytes through.
  const author = "Zoë Test <test@example.invalid> 1700000000 +0000";
  const commit = `tree ${repo.git("write-tree").trim()}\nparent ${base}\nauthor ${author}\ncommitter ${author}\n\nEncodings, for Zoë\n`;
  writeFileSync(path.join(repo.dir, ".git", "commit"), Buffer.from(commit, "latin1"));
  repo.git("update-ref", "HEAD", repo.git("hash-object", "-t", "commit", "-w", ".git/commit").trim());
  const at = `commit ${short(repo)}`;

  const scan = scanChange(repo.dir, base, ["acme", "Zoë", "Wiłbo"], []);
  const places = ["author", "committer", "message line 1", "be.txt line 2", "latin1.txt line 2", "le.txt line 2"];
  assert.deepEqual(scan.hits, places.map((place) => `${at} ${place}`));
});

test("a name that git splits at a 0x0A byte in a UTF-16 file is found, also when a line the change keeps holds a part", (t) => {
  // Ċ (U+010A) is 0A 01 and 上 (U+4E0A) 0A 4E in little-endian, ਕ (U+0A15) 0A 15 in big-endian: git ends a line after
  // the 0A, inside the character. The names are invented.
  const le = (text: string): Buffer => Buffer.from([0xff, 0xfe, ...Buffer.from(text, "utf16le")]);
  const be = (text: string): Buffer => Buffer.from([0xfe, 0xff, ...Buffer.from(text, "utf16le").swap16()]);
  const repo = makeRepo(t);
  const commit = (files: Record<string, Buffer>, more: string[] = []): void => {
    for (const [file, bytes] of Object.entries(files)) writeFileSync(path.join(repo.dir, file), bytes);
    repo.git("add", "--all");
    if (more.length > 0) repo.git(...more);
    repo.git("commit", "--quiet", "--message", "UTF-16");
  };
  // le.txt's first name, in its first two lines, stays as it was.
  const kept = { "le.txt": le("Ċelvo\r\nFor Ċxyz.\r\n"), "be.txt": be("For Zuਕxyz.\n"), "cjk-le.txt": le("For Zo上下\nx"), "gurmukhi-be.txt": be("For Zuਕਰਨ.\n") };
  commit(kept);
  const base = repo.git("rev-parse", "HEAD").trim();
  // The change keeps the line before each split and changes the one after it; the new files add both. The only line
  // the change adds to cjk-le.txt is 4E 2D 4E ("N-N"), and to gurmukhi-be.txt 32 ("2"): UTF-8 text, with no NUL.
  const changed = { "le.txt": le("Ċelvo\r\nFor Ċelvo.\r\n"), "be.txt": be("For Zuਕlo.\n"), "cjk-le.txt": le("For Zo上中\nx"), "gurmukhi-be.txt": be("For Zuਕਲਨ.\n") };
  // A submodule's commit, which the repository does not hold, has no blob to read.
  const submodule = ["update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},sub`];
  commit({ ...changed, "new-le.txt": le("x\r\nFor Ċelvo.\r\n"), "new-be.txt": be("x\nFor Zuਕlo.\n") }, submodule);
  const at = `commit ${short(repo)}`;

  const scan = scanChange(repo.dir, base, ["Ċelvo", "Zuਕlo", "Zo上中", "Zuਕਲਨ"], []);
  const places = ["be.txt line 2", "cjk-le.txt line 2", "gurmukhi-be.txt line 3", "le.txt line 4", "new-be.txt line 2", "new-le.txt line 2"];
  assert.deepEqual(scan.hits, places.map((place) => `${at} ${place}`));
});

test("blobs bigger together than the output buffer are read in batches, and a blob over half of it is refused by place", (t) => {
  const repo = makeRepo(t);
  const commit = (files: Record<string, Buffer>): string => {
    for (const [file, bytes] of Object.entries(files)) writeFileSync(path.join(repo.dir, file), bytes);
    repo.git("add", "--all");
    repo.git("commit", "--quiet", "--message", "Big");
    return repo.git("rev-parse", "HEAD").trim();
  };
  // Text in lines of 1 KiB, so that the diff of a big file that gains a line is that line alone.
  const text = (size: number): Buffer => Buffer.alloc(size, `${"a".repeat(1023)}\n`);
  const half = MAX_BUFFER / 2;
  const base = commit({ "a.txt": text(half - 1024), "c.txt": text(half - 1024) });
  // a.txt and c.txt grow to half the buffer each: one batch could not hold both. The UTF-16 files, which hold a name
  // git splits, are read after a.txt in the first batch and after c.txt in the second.
  const le = Buffer.from([0xff, 0xfe, ...Buffer.from("x\r\nFor Ċelvo.\r\n", "utf16le")]);
  const be = Buffer.from([0xfe, 0xff, ...Buffer.from("x\nFor Zuਕlo.\n", "utf16le").swap16()]);
  const batched = commit({ "a.txt": text(half), "b-le.txt": le, "c.txt": text(half), "d-be.txt": be });
  const at = `commit ${short(repo)}`;
  assert.deepEqual(scanChange(repo.dir, base, ["Ċelvo", "Zuਕlo"], []).hits, [`${at} b-le.txt line 2`, `${at} d-be.txt line 2`]);

  commit({ "c.txt": text(half + 1) });
  const refused = `commit ${short(repo)} c.txt is ${half + 1} bytes, more than the names scan reads whole (${half})`;
  assert.throws(() => scanChange(repo.dir, batched, ["Ċelvo"], []), (error) => error instanceof CliError && error.message === refused);
});

test("a commit is read as stored, not as a replace ref shows it; its headers too, but not a signature's Base64", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "docs/a.md": "For Acme.\n" }, "Notes");
  const stored = short(repo);
  const clean = repo.git("commit-tree", `${base}^{tree}`, "-p", base, "-m", "Notes").trim();
  repo.git("replace", "HEAD", clean);
  // Signatures whose Base64 holds "xAcmeQ" by chance are skipped. Read: a merged tag's tagger and message, an armor's
  // Comment line, and a header named like a signature that is not one.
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
    " Acme",
    " -----BEGIN PGP SIGNATURE-----",
    " ",
    " iQEzBAABCAAdFiEExAcmeQ",
    " =AcmeQ",
    " -----END PGP SIGNATURE-----",
    "gpgsig -----BEGIN PGP SIGNATURE-----",
    " Comment: signed for Acme",
    " ",
    " wsBcBAABCAAQBQJxAcmeQ",
    " =AcmeQ",
    " -----END PGP SIGNATURE-----",
    "gpgsig-sha256 -----BEGIN SSH SIGNATURE-----",
    " U1NIU0lHxAcmeQAAAA",
    " -----END SSH SIGNATURE-----",
    "gpgsigx -----BEGIN PGP SIGNATURE-----",
    " Acme",
    " -----END PGP SIGNATURE-----",
    "",
    "Signed",
    "",
  ].join("\n");
  const sha = runOk("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: repo.dir, input: signed }).trim();
  repo.git("update-ref", "HEAD", sha);

  const scan = scanChange(repo.dir, base, ["acme"], []);
  const at = `commit ${sha.slice(0, 12)}`;
  // The tagger, the tag's message, the Comment line, the false signature's line.
  assert.deepEqual(scan.hits, [`${at} header`, `${at} header`, `${at} header`, `${at} header`, `commit ${stored} docs/a.md line 1`]);
});

test("the host's git config does not change what the scan reads", (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  const config = {
    "log.showRoot": "false",
    "i18n.logOutputEncoding": "ISO-8859-1",
    "log.abbrevCommit": "true",
    "log.decorate": "full",
    "color.ui": "always",
    "diff.noprefix": "true",
    "diff.interHunkContext": "10",
  };
  for (const [key, value] of Object.entries(config)) repo.git("config", key, value);
  repo.commit({ "docs/list.md": "one\ntwo\nthree\nfour\nfive\nsix\nseven\n" }, "List");
  repo.commit({ "docs/list.md": "one\n2\nthree\nfour\nfive\nsix\nseven\nfor Acme\n" }, "Extend the list");
  const extended = short(repo);
  // An unrelated history merged in: its root commit is in the change, and only its own diff holds the file.
  repo.git("switch", "--quiet", "--orphan", "other");
  repo.write({ "docs/f.md": "For Acme.\n" });
  repo.git("add", "--all");
  repo.git("commit", "--quiet", "--author", "Zoë Example <z@example.org>", "--message", "Asked by Zoë");
  const rooted = short(repo);
  repo.git("rm", "--quiet", "docs/f.md");
  repo.commit({ "docs/g.md": "x\n" }, "Other");
  repo.git("switch", "--quiet", "main");
  repo.git("merge", "--quiet", "--allow-unrelated-histories", "--no-edit", "other");

  const scan = scanChange(repo.dir, base, ["acme", "Zoë"], []);
  const expected = [`commit ${extended} docs/list.md line 8`, `commit ${rooted} author`, `commit ${rooted} message line 1`, `commit ${rooted} docs/f.md line 1`];
  assert.deepEqual(scan.hits.toSorted(), expected.toSorted());
  assert.equal(scan.commits, 5);
});

test("a merge of the default branch is read against its first parent, so what the default branch gained is read too", (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "item");
  repo.commit({ "docs/item.md": "x\n" }, "Item");
  repo.git("switch", "--quiet", "main");
  repo.commit({ "docs/main.md": "For Acme.\n" }, "On main");
  repo.git("switch", "--quiet", "item");
  repo.git("merge", "--quiet", "--no-edit", "main");
  // As `pr` and CI take it: where the branch and the default branch meet, now the default branch's head.
  const base = repo.git("merge-base", "HEAD", "main").trim();

  const scan = scanChange(repo.dir, base, ["acme"], []);
  assert.deepEqual(scan.hits, [`commit ${short(repo)} docs/main.md line 1`]);
});
