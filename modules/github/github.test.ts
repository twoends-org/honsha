import assert from "node:assert/strict";
import { test } from "node:test";
import type { spawner } from "../../base/host.ts";
import { mustGit } from "../../base/git.ts";
import type { SpawnSyncReturns } from "../../base/programs.ts";
import { isolateGit, temporaryRepository } from "../../base/testing.ts";
import { asked, namedBy, propose } from "./github.ts";

isolateGit();
// The person who runs the tests may have named a host of theirs.
delete process.env.GH_HOST;

/** What the machine's SSH says of a name: these are github.com, and any other is its own host. */
const WORK = ["github.com-work", "github.com_work", "github.work", "work", "GitHub-Work"];
const hostnameOf = (name: string): string => (WORK.includes(name) ? "github.com" : name);
const unasked = (name: string): string => assert.fail(`SSH was asked of ${name}`);

test("gh is told of a repository on GitHub's own hosts, by the remote's address", () => {
  for (const address of [
    "https://github.com/octo/hello.js.git",
    "https://github.com/octo/hello.js/",
    "https://GitHub.com/octo/hello.js",
    "https://me:word@github.com/octo/hello.js",
    "git@github.com:octo/hello.js.git",
    "github.com:octo/hello.js",
    "ssh://git@ssh.github.com:443/octo/hello.js.git",
  ])
    // Whatever other host is the person's own.
    assert.deepEqual(
      namedBy(address, "github.example.com", unasked),
      { GH_HOST: "github.com", GH_REPO: "octo/hello.js" },
      address,
    );
  assert.deepEqual(namedBy("git@example.ghe.com:team/project.git", "", unasked), {
    GH_HOST: "example.ghe.com",
    GH_REPO: "team/project",
  });
});

test("another server is asked only where the person's own GH_HOST is that one", () => {
  for (const host of ["github.example.com", "github.com.example.net", "10.0.0.7", "server"])
    for (const address of [`https://${host}/team/project.git`, `git@${host}:team/project.git`]) {
      for (const ownHost of ["", "github.com", "github.other.example"])
        assert.deepEqual(namedBy(address, ownHost, hostnameOf), {
          why: `\`origin\` is on ${host}: where that is a server of GitHub Enterprise, the person sets GH_HOST to its name`,
        });
      assert.deepEqual(namedBy(address, host, unasked), { GH_HOST: host, GH_REPO: "team/project" });
    }
});

test("a name that the machine's SSH gives a host is that host, in an address by SSH alone", () => {
  for (const name of WORK) {
    for (const address of [`git@${name}:octo/hello.js.git`, `ssh://git@${name}/octo/hello.js.git`])
      assert.deepEqual(namedBy(address, "", hostnameOf), { GH_HOST: "github.com", GH_REPO: "octo/hello.js" }, address);
    assert.ok("why" in namedBy(`https://${name}/octo/hello.js.git`, "", unasked));
  }
  assert.deepEqual(
    namedBy("git@work:team/project.git", "github.example.com", () => "GitHub.example.com"),
    { GH_HOST: "github.example.com", GH_REPO: "team/project" },
  );
  const why = "ssh does not say";
  assert.deepEqual(
    namedBy("git@work:team/project.git", "", () => ({ why })),
    { why },
  );
});

test("an address that names no repository of a host, or hides its host, is told to nobody", () => {
  for (const address of [
    "https://github.example.net?x.ghe.com/team/project.git",
    "https://github.example.net#x.ghe.com/team/project.git",
    "https://github.example.net/x@github.com/team/project.git",
    "https://github.example.net\\@github.com/team/project.git",
    "git@-oProxyCommand=x:team/project.git",
    "-G:team/project.git",
    "",
    "../octo/hello.js",
    "/srv/octo/hello.js.git",
    "C:/octo/hello.js",
    "https://github.com/octo",
  ])
    assert.deepEqual(
      namedBy(address, "", unasked),
      { why: "there is no `origin`, or its address names no repository of a host" },
      address,
    );
});

/** What `ssh -G` gives: the settings of a name, or why it cannot read its configuration. */
const ssh = (name: string): SpawnSyncReturns<string> =>
  (name === "broken"
    ? { status: 255, stdout: "", stderr: "config: line 1: Bad configuration option\n" }
    : {
        status: 0,
        stdout: `user git\nhostname ${hostnameOf(name)}\nport 22\n`,
        stderr: "",
      }) as SpawnSyncReturns<string>;

/** What gh is started with, and told, for a question of the repository `me/hello` on `host`. */
const question = (host: string): [string, NodeJS.ProcessEnv] => [
  "gh api repos/{owner}/{repo}",
  { GH_HOST: host, GH_REPO: "me/hello" },
];

test("the questions are of the repository of `origin`, whatever other remotes there are, within the limit given", (t) => {
  t.after(() => delete process.env.GH_HOST);
  const told: [string, NodeJS.ProcessEnv | undefined][] = [];
  const limits: number[] = [];
  const start: typeof spawner = (command, _, environment) => (args, ms) => {
    told.push([[...command, args[0]].join(" "), environment]);
    if (command[0] === "ssh") return ssh(args[0] ?? "");
    limits.push(ms);
    return { status: 0, stdout: "true\n", stderr: "" } as SpawnSyncReturns<string>;
  };
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "upstream", "https://github.com/octo/hello.git");
  mustGit(repository, "remote", "add", "origin", "https://github.com/me/hello.git");
  const toldOf = (address: string): typeof told => {
    mustGit(repository, "remote", "set-url", "origin", address);
    assert.equal(asked(repository, 60, start).readers(), "some");
    return told.splice(0);
  };
  assert.deepEqual(toldOf("https://github.com/me/hello.git"), [question("github.com")]);
  assert.deepEqual(toldOf("git@work:me/hello.git"), [["ssh -G work", undefined], question("github.com")]);
  for (const limit of limits) assert.ok(limit > 50_000 && limit <= 60_000);

  mustGit(repository, "remote", "set-url", "origin", "git@broken:me/hello.git");
  assert.deepEqual(asked(repository, 60, start).readers(), {
    unknown: "ssh does not say which host `broken` is: config: line 1: Bad configuration option",
  });
  assert.deepEqual(told.splice(0), [["ssh -G broken", undefined]]);

  const enterprise = "https://github.example.com/me/hello.git";
  mustGit(repository, "remote", "set-url", "origin", enterprise);
  const { readers, settings } = asked(repository, 60, start);
  for (const answer of [readers(), settings("main").warnings.write()])
    assert.match((answer as { unknown: string }).unknown, /^`origin` is on github\.example\.com: /);
  assert.deepEqual(told, []);
  process.env.GH_HOST = "github.example.com";
  assert.deepEqual(toldOf(enterprise), [question("github.example.com")]);
});

/** Starts `ssh -G` alone, as above. */
const startsSsh: typeof spawner = () => (args) => ssh(args[0] ?? "");

test("a pull request is opened on the repository of `origin`, and not on the one that it was forked from", () => {
  const root = temporaryRepository();
  mustGit(root, "remote", "add", "upstream", "https://github.com/octo/hello.git");
  mustGit(root, "remote", "add", "origin", "git@work:me/hello.git");
  const change = { root, base: "main", branch: "work/0007-add-login", title: "'Add a login'", file: "'text.md'" };
  assert.deepEqual(propose(change, startsSsh), [
    "Open the pull request:",
    "  gh pr create --repo=github.com/me/hello --base main --head work/0007-add-login --title='Add a login' --body-file='text.md'",
    "Where the branch's pull request is open already, as after a reopen, give it the new text instead:",
    "  gh pr edit work/0007-add-login --repo=github.com/me/hello --title='Add a login' --body-file='text.md'",
  ]);

  mustGit(root, "remote", "set-url", "origin", "https://github.example.com/me/hello.git");
  const [first, , create] = propose(change, startsSsh);
  assert.match(first ?? "", /^The repository is not named to gh below, since `origin` is on github\.example\.com: /);
  assert.doesNotMatch(create ?? "", /--repo/);
});
