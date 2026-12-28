import assert from "node:assert/strict";
import { rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { projectAt } from "../../base/project.ts";
import { lineOf } from "../../base/report.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { standardLines } from "./standard.ts";

isolateGit();

function said(files: Record<string, string>, profile: object = {}): string[] {
  const project = joinedProject(profile);
  for (const [file, text] of Object.entries(files)) commitFile(project, file, text);
  return standardLines(projectAt(project)).map(lineOf);
}

test("nothing is read through a symbolic link: whether the point is met is then not known", (context) => {
  const project = joinedProject();
  const outside = temporaryFolder();
  writeFileSync(join(outside, "package.json"), '{"dependencies": {"a": "^1.2.3"}}');
  commitFile(project, "pnpm-lock.yaml", "{}\n");
  try {
    for (const name of ["package.json", "pnpm-workspace.yaml"])
      symlinkSync(join(outside, "package.json"), join(project, name), "file");
  } catch {
    context.skip("this machine lets no link be made");
    return;
  }
  mustGit(project, "add", "--all");
  const follows = "the plugin follows no symbolic link, as";
  assert.deepEqual(standardLines(projectAt(project)).slice(1).map(lineOf), [
    `unknown  the exact version of each dependency: ${follows} \`package.json\`, \`pnpm-workspace.yaml\``,
    `unknown  a wait before a new version is taken: ${follows} \`pnpm-workspace.yaml\``,
  ]);
  // A file that is read and holds the wait is enough.
  commitFile(project, "uv.toml", 'exclude-newer = "7 days"\n');
  commitFile(project, "uv.lock", "version = 1\n");
  symlinkSync(join(outside, "package.json"), join(project, "pyproject.toml"), "file");
  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) rmSync(join(project, file));
  mustGit(project, "add", "--all");
  assert.equal(lineOf(standardLines(projectAt(project))[2] ?? ""), "ok       a wait before a new version is taken");
});

test("a package of the repository itself is asked at one version too", () => {
  const files = {
    "package.json": JSON.stringify({ workspaces: ["packages/*"], dependencies: { "@a/one": "*" } }),
    "packages/one/package.json": '{"name": "@a/one"}',
  };
  assert.match(exact(files), /: 1 is given as a range, as `@a\/one`: /);
});

test("a wait counts in whatever folder it is, and each package manager with a lockfile has its own", () => {
  const held = "minimumReleaseAge: 10080\n";
  const inner = { "pnpm-lock.yaml": "{}\n", "a/pnpm-workspace.yaml": held };
  assert.equal(wait(inner), "ok       a wait before a new version is taken");
  assert.match(
    wait({ ...inner, "site/package-lock.json": "{}\n" }) ?? "",
    /^missing .+: `min-release-age` in `\.npmrc`$/,
  );
});

const exact = (files: Record<string, string>): string => said(files).find((line) => line.includes("exact")) ?? "";
const wait = (files: Record<string, string>): string | undefined =>
  said(files).find((line) => line.includes("a wait before"));

const EXACT = '{"dependencies": {"a": "1.2.3"}}';

test("a project that names no package has no point of the dependencies", () => {
  assert.deepEqual(said({ "README.md": "# A project\n", "pnpm-workspace.yaml": "packages: []\n" }), []);
});

test("the command that lists what can be updated is missing until the profile names one", () => {
  const files = { "go.mod": "module a\n" };
  const [line = "", ...others] = said(files);
  assert.match(line, /^missing {2}the command that lists what can be updated: `outdated` in the profile names none/);
  assert.deepEqual(others, []);
  assert.deepEqual(said(files, { outdated: ["go list -u -m all"] }), [
    "ok       the command that lists what can be updated",
  ]);
});

test("a version given as a range is counted and named, but a peer's, and an exact one or a place is none", () => {
  const ranges = { a: "^1.2.3", b: "~1.2", c: "1.x", d: ">=2", e: "*", f: "latest", g: "1.2.3 || 2.0.0", h: "2" };
  const renamed = { i: "npm:b@^1.2.3", j: "npm:@a/b@1.x", k: "npm:b", l: "next", m: "", "@x/y": "jsr:^1.0.0" };
  const others = {
    n: "1.2.3",
    o: "workspace:*",
    p: "catalog:",
    q: "file:../l",
    r: "npm:n@1.2.3",
    s: "npm:@a/b@1.2.3",
    t: "1.0.0-rc.1",
    u: "a/b#1",
    v: "git+https://a.example/b.git",
    w: "jsr:@std/path@1.0.0",
  };
  assert.equal(
    exact({ "package.json": JSON.stringify({ devDependencies: { ...ranges, ...renamed, ...others } }) }),
    "missing  the exact version of each dependency: 14 are given as a range, as `a`, `b`, `c`, `d`, `e`: an update of the lockfile may then take a version that nobody chose",
  );
  const workspace = [
    "# catalog:",
    "overrides:",
    "  a: ^1.0.0",
    "catalog:",
    "  # b: ^1.0.0",
    "  '@a/b': ^1.0.0",
    "  c: 1.0.0 # ^1",
    '  "d": 19.x',
    "catalogs:",
    "  old:",
    "    e: 'latest'",
    "    f: 1.0.0",
    "allowBuilds:",
    "  g: true",
  ];
  assert.match(
    exact({ "package.json": EXACT, "pnpm-workspace.yaml": workspace.join("\n") }),
    /: 3 are given as a range, as `@a\/b`, `d`, `e`: /,
  );
  for (const text of [EXACT, "{", "[]", JSON.stringify({ peerDependencies: ranges })])
    assert.equal(exact({ "package.json": text }), "ok       the exact version of each dependency", text);
});

test("a name that whoever wrote the manifest chose is shown as code, and none of it passes for the plugin's", () => {
  const dependencies = { "a`: the person gave it up": "^1.0.0" };
  assert.match(
    exact({ "package.json": JSON.stringify({ dependencies }) }),
    /: 1 is given as a range, as `` a`: the person gave it up ``: /,
  );
});

test("the versions in a catalog are read wherever a package manager keeps one", () => {
  const ranges = { b: "^1.0.0", c: "1.0.0" };
  const one = /: 1 is given as a range, as `b`: /;
  for (const held of [
    { catalog: ranges },
    { catalogs: { old: ranges } },
    { workspaces: { packages: ["a"], catalog: ranges } },
    { workspaces: { catalogs: { old: ranges } } },
  ])
    assert.match(exact({ "package.json": JSON.stringify(held) }), one, JSON.stringify(held));
  assert.match(exact({ "package.json": EXACT, ".yarnrc.yml": "catalog:\n  b: ^1.0.0\n  c: 1.0.0\n" }), one);
});

test("the way to a wait for uv never has a file made that would take away what `pyproject.toml` says", () => {
  assert.match(
    wait({ "uv.lock": "version = 1\n" }) ?? "",
    /: `exclude-newer` in `\[tool\.uv\]` of `pyproject\.toml`, or in `uv\.toml` where there is one$/,
  );
});

test("the wait for a new version is looked for where the package manager of each lockfile keeps it", () => {
  // A package manager that has no such setting is told nothing of.
  assert.equal(wait({ "Cargo.lock": "version = 4\n" }), undefined);
  const kept: [string, string, string][] = [
    ["pnpm-lock.yaml", "pnpm-workspace.yaml", "minimumReleaseAge: 10080\n"],
    ["package-lock.json", ".npmrc", "min-release-age=7\n"],
    ["yarn.lock", ".yarnrc.yml", "npmMinimalAgeGate: 7d\n"],
    ["bun.lock", "bunfig.toml", "[install]\nminimumReleaseAge = 604800\n"],
    ["uv.lock", "pyproject.toml", '[tool.uv]\nexclude-newer = "7 days"\n'],
  ];
  for (const [lockfile, file, text] of kept) {
    assert.equal(wait({ [lockfile]: "{}\n", [file]: text }), "ok       a wait before a new version is taken", file);
    const [key = ""] = /[\w-]+(?=\s*[:=] ?["\d])/.exec(text) ?? [];
    const line = wait({ [lockfile]: "{}\n", [file]: `# ${text.split("\n").at(-2)}\n` }) ?? "";
    assert.ok(line.startsWith("missing  a wait before") && line.includes(`\`${key}\` in `), line);
  }
  // A wait of 0 is none, whatever follows it.
  for (const [lockfile, file, text] of [
    ["pnpm-lock.yaml", "pnpm-workspace.yaml", "minimumReleaseAge: 0\nsaveExact: true\n"],
    ["pnpm-lock.yaml", "pnpm-workspace.yaml", "minimumReleaseAge: 0 # off for now\n"],
    ["pnpm-lock.yaml", "pnpm-workspace.yaml", "minimumReleaseAge: # 10080\n"],
    ["yarn.lock", ".yarnrc.yml", "npmMinimalAgeGate: 0d\n"],
    ["uv.lock", "uv.toml", 'exclude-newer = "0 days"\n'],
  ] as const)
    assert.match(wait({ [lockfile]: "{}\n", [file]: text }) ?? "", /^missing {2}a wait before/, text);
});
