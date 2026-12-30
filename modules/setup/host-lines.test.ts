import assert from "node:assert/strict";
import { unaskedLines, unknownHostLines, projectLines, readersLine } from "./host-lines.ts";
import { type Pipeline, pipelineLine } from "../quality/pipeline.ts";
import { asker, HOST_SECONDS, hostOf, isPipeline, spawner, unknownBy } from "../../base/host.ts";
import type { SpawnSyncReturns } from "../../base/programs.ts";
import { mustGit } from "../../base/git.ts";
import { type Project, projectAt } from "../../base/project.ts";
import { type Readers, readersFor } from "../../base/readers.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { test } from "node:test";
import { lineOf } from "../../base/report.ts";

isolateGit();

test("the readers that the host names are held against what the profile says of them", () => {
  assert.equal(
    readersLine("GitHub", "anyone", true),
    "ok       anyone can read the repository on GitHub, and the profile says so (`public`)",
  );
  assert.match(
    readersLine("GitHub", "anyone", false),
    /^wrong {4}anyone can read the repository on its host, and the profile does not say so: .* The person sets `"public": true` in the profile, as a change of the project$/,
  );
  // A profile that says more than the host does keeps the findings out of what is committed, and harms nothing.
  for (const said of [true, false])
    assert.equal(readersLine("GitHub", "some", said), "ok       not everyone can read the repository on GitHub");
  assert.equal(
    readersLine("GitHub", { unknown: "HTTP 500" }, false),
    "unknown  whether anyone can read the repository on GitHub: it could not be read (HTTP 500)",
  );
});

test("of a host that the plugin does not know the lines say what the person sees to there", () => {
  const [protection = "", alerts = ""] = unknownHostLines("trunk").map(lineOf);
  assert.match(
    protection,
    /^unknown {2}whether the repository's host protects `trunk`: the plugin does not know it, .+ The person sees that the host has a rule for the branch$/,
  );
  assert.match(
    alerts,
    /^unknown {2}whether the repository's host warns of vulnerable dependencies: the plugin does not know it, .+ The person sees that the host, or a job that it runs by the clock, does$/,
  );
});

const yaml = (text: string): Pipeline => ({ file: ".github/workflows/check.yml", text });

test("a pipeline that names one of the project's checks is said to name it, and none is said to be missing", () => {
  const pipeline =
    "jobs:\n  check:\n    steps:\n      - run: pnpm install --frozen-lockfile\n      - run: pnpm check\n";
  assert.deepEqual(pipelineLine(["pnpm check", "node --test"], [yaml(pipeline)], []), [
    "ok       a pipeline of the repository names `pnpm check`, by its text alone: what it runs is seen on the host",
  ]);
  assert.deepEqual(pipelineLine(["pnpm test", "pnpm run lint"], [yaml(pipeline)], []), [
    "unknown  whether a pipeline of the repository runs the project's checks: none names `pnpm test` or `pnpm run lint` as the profile writes them, and one may run them under another form",
  ]);
  assert.deepEqual(pipelineLine(["npm run test"], [yaml("steps:\n  - run: npm test\n")], []), [
    "unknown  whether a pipeline of the repository runs the project's checks: none names `npm run test` as the profile writes them, and one may run them under another form",
  ]);
  assert.equal(
    pipelineLine(["mvn verify"], [], [])[0],
    "missing  a pipeline on the host that runs the project's checks: the repository holds none that the plugin knows, so they run on this machine alone",
  );
  // Where the profile names no check, the line about `verify` says so already.
  assert.deepEqual(pipelineLine([], [yaml(pipeline)], []), []);
});

test("a pipeline that takes the commands from the profile is said to name them there, and a comment that does is not", () => {
  const reads =
    "ok       a pipeline of the repository names `verify` of `honsha.json`, by its text alone: what it runs is seen on the host";
  for (const line of [
    `node -e 'for (const command of require("./honsha.json").verify) console.log(command)' |`,
    "- run: jq --raw-output '.verify[]' honsha.json | sh -e",
    "- run: jq --raw-output '(.verify // [])[]' honsha.json | sh -e # none by default",
  ]) {
    for (const file of [".github/workflows/check.yml", ".github/workflows/check.yaml"]) {
      const pipeline = { file, text: `steps:\n  ${line}\n` };
      assert.deepEqual(pipelineLine(["pnpm check", "node --test"], [pipeline], []), [reads], `${file}: ${line}`);
    }
  }
  for (const pipeline of [
    yaml("# It runs what honsha.json holds in .verify\nsteps: []\n"),
    yaml("steps:\n  - run: pnpm install # .verify of honsha.json is run by another job\n"),
    yaml("steps:\n  - run: cat honsha.json\n  - run: ./tools.verify\n"),
    { file: "Jenkinsfile", text: "/*\n  Another job runs .verify of honsha.json\n*/\npipeline {}\n" },
  ]) {
    assert.match(
      pipelineLine(["pnpm check"], [pipeline], [])[0] ?? "",
      /^unknown {2}whether a pipeline of the repository/,
      pipeline.text,
    );
  }
});

const unknown = (name: string): string =>
  `unknown  whether \`${name}\` runs the project's checks: git tracks it, and the working folder does not hold it`;

test("a pipeline that git tracks and the working folder lacks is said not to be known, and keeps any from being missing", () => {
  const pipeline = "check:\n  script:\n    - mvn verify\n";
  assert.deepEqual(pipelineLine(["mvn verify"], [yaml(pipeline)], [".github/workflows/check.yml"]), [
    "ok       a pipeline of the repository names `mvn verify`, by its text alone: what it runs is seen on the host",
    unknown(".github/workflows/check.yml"),
  ]);
  // The one that was not read may run the checks, so no pipeline is said to be missing, whatever the others run.
  assert.deepEqual(pipelineLine(["mvn verify"], [], [".github/workflows/check.yml", "Jenkinsfile"]), [
    unknown(".github/workflows/check.yml"),
    unknown("Jenkinsfile"),
  ]);
  assert.deepEqual(pipelineLine(["mvn verify"], [yaml("jobs: {}\n")], [".gitlab-ci.yml"]), [unknown(".gitlab-ci.yml")]);
  assert.deepEqual(pipelineLine([], [yaml(pipeline)], [".github/workflows/check.yml"]), []);
});

const linked = (name: string): string =>
  `unknown  whether \`${name}\` runs the project's checks: it is a symbolic link, or lies behind one, and a file of the repository is read through none`;

test("a pipeline that is a link, or lies behind one, is said not to be known, and why, after those that are not held", () => {
  assert.deepEqual(pipelineLine(["mvn verify"], [], [], [".github/workflows/check.yml"]), [
    linked(".github/workflows/check.yml"),
  ]);
  assert.deepEqual(
    pipelineLine(["mvn verify"], [yaml("check:\n  script:\n    - mvn verify\n")], ["Jenkinsfile"], [".gitlab-ci.yml"]),
    [
      "ok       a pipeline of the repository names `mvn verify`, by its text alone: what it runs is seen on the host",
      unknown("Jenkinsfile"),
      linked(".gitlab-ci.yml"),
    ],
  );
  assert.deepEqual(pipelineLine([], [], [], [".gitlab-ci.yml"]), []);
  assert.match(
    pipelineLine(["mvn verify"], [], [], [".github/workflows/a`b.yml"])[0] ?? "",
    /^unknown {2}whether `` \.github\/workflows\/a`b\.yml `` runs the project's checks: it is a symbolic link, /,
  );
});

test("a pipeline that takes the commands from the profile hides none that could not be read", () => {
  const pipeline = "steps:\n  - run: jq --raw-output '.verify[]' honsha.json | sh -e\n";
  assert.deepEqual(pipelineLine(["mvn verify"], [yaml(pipeline)], ["Jenkinsfile"], [".gitlab-ci.yml"]).slice(1), [
    unknown("Jenkinsfile"),
    linked(".gitlab-ci.yml"),
  ]);
});

test("a pipeline is known on whatever host runs it, and what is not one is not read as one", () => {
  for (const path of [
    ".github/workflows/check.yml",
    ".gitlab-ci.yml",
    ".gitlab/ci/build.yaml",
    "azure-pipelines.yml",
    "build/azure-pipelines.release.yml",
    "bitbucket-pipelines.yml",
    ".circleci/config.yml",
    "Jenkinsfile",
    ".gitea/workflows/check.yaml",
  ]) {
    assert.equal(isPipeline(path), true, path);
  }
  for (const path of [".github/CODEOWNERS", "docs/Jenkinsfile.md", "src/pipeline.yml", ".gitignore"]) {
    assert.equal(isPipeline(path), false, path);
  }
});

const late = (): SpawnSyncReturns<string> =>
  ({
    status: null,
    stdout: "",
    stderr: "",
    error: Object.assign(new Error("spawnSync gh ETIMEDOUT"), { code: "ETIMEDOUT" }),
  }) as unknown as SpawnSyncReturns<string>;

test("a host that gives no answer within the limit is asked nothing more, and says so", () => {
  let calls = 0;
  const ask = asker(() => {
    calls += 1;
    return late();
  });
  const silent = { status: null, stdout: "", stderr: "", why: `it gave no answer within ${HOST_SECONDS} seconds` };
  assert.deepEqual(ask(["repos/{owner}/{repo}/branches/main"]), silent);
  assert.deepEqual(ask(["repos/{owner}/{repo}/vulnerability-alerts"]), silent);
  assert.equal(calls, 1);
  assert.deepEqual(unknownBy(silent), { unknown: "it gave no answer within 15 seconds" });
  // Node.js leaves the texts of a program that could not be started undefined.
  const answered = { status: 0, stdout: "true\n", stderr: "" } as SpawnSyncReturns<string>;
  assert.deepEqual(asker(() => answered)(["x"]), { status: 0, stdout: "true\n", stderr: "" });
  // What the system says of it is as much data as the program's own error.
  assert.deepEqual(unknownBy({ status: null, stdout: "", stderr: "spawnSync gh ENOENT" }), {
    unknown: "`spawnSync gh ENOENT`",
  });
  // What a module writes there itself is no more than one line.
  assert.deepEqual(unknownBy({ status: null, stdout: "", stderr: "", why: "no\nok       host\u202e" }), {
    unknown: "no ok host",
  });
  const unstarted = { error: new Error("spawnSync gh ENOENT") } as unknown as SpawnSyncReturns<string>;
  assert.deepEqual(asker(() => unstarted)(["x"]), { status: null, stdout: "", stderr: "spawnSync gh ENOENT" });
  let none = 0;
  assert.deepEqual(asker(() => (none++, answered), 0)(["x"]), {
    status: null,
    stdout: "",
    stderr: "",
    why: "it gave no answer within 0 seconds",
  });
  assert.equal(none, 0);
});

const after = (ms: number) =>
  asker(spawner([process.execPath, "-e", `setTimeout(() => console.log("true"), ${ms})`], process.cwd()), 1);

test("the questions to a host share one limit, which stops the program that is asked", () => {
  const began = Date.now();
  assert.deepEqual(after(5000)(["x"]), {
    status: null,
    stdout: "",
    stderr: "",
    why: "it gave no answer within 1 seconds",
  });
  assert.ok(Date.now() - began < 3000, `${Date.now() - began} ms`);
  // Each answer would come within the limit on its own: the second does not within what the first left.
  const ask = after(600);
  ask(["first"]);
  assert.deepEqual(ask(["second"]), {
    status: null,
    stdout: "",
    stderr: "",
    why: "it gave no answer within 1 seconds",
  });
});

test("a program that is asked reads what it is given, and is told what is said beside the environment", () => {
  const script = "process.stdin.on('data', (text) => console.log(process.env.TOLD + ' ' + text))";
  const ask = asker(spawner([process.execPath, "-e", script], process.cwd(), { TOLD: "told" }));
  assert.deepEqual(ask([], '{"a":true}'), { status: 0, stdout: 'told {"a":true}\n', stderr: "" });
});

test("a command that holds a backquote is shown whole as code", () => {
  const command = "echo `date`";
  assert.deepEqual(pipelineLine([command], [yaml(`- run: ${command}\n`)], []), [
    "ok       a pipeline of the repository names `` echo `date` ``, by its text alone: what it runs is seen on the host",
  ]);
  assert.match(pipelineLine([command], [yaml("- run: other\n")], [])[0] ?? "", /none names `` echo `date` `` as the/);
});

test("without the host its module is not asked, not even to begin", () => {
  const known = hostOf({ provider: "github" }) ?? assert.fail("GitHub is no host");
  const host = { ...known, asked: () => assert.fail("the host is asked") };
  const lines = unaskedLines(host, projectAt(joinedProject({ provider: "github", publishChecks: ["check"] })));
  assert.equal(lines.length, 6);
  // A host that nobody can ask says what it said before.
  const other = projectAt(joinedProject({ provider: "other" }));
  assert.deepEqual(projectLines(other, false), projectLines(other));
});

const never = (): Readers => assert.fail("no host is asked");

const doctorSays = (project: Project): string => projectLines(project).map(lineOf).join("\n");
const ASKS =
  /^unknown {2}whether anyone can read the repository: the plugin knows no host of it to ask, and the profile here and a merged one do not both say it, .+ committed as its count alone\. The person says it in the profile, `public` true or false, and has that merged$/m;
const NAMES_NONE = /^wrong {4}the host: the repository has an `origin`, and the profile names none\./m;

const onBranch = (merged: object, own: object): string => {
  const repository = joinedProject(merged);
  mustGit(repository, "switch", "--quiet", "--create", "work/0001-say");
  commitFile(repository, "honsha.json", `${JSON.stringify(own)}\n`);
  return repository;
};

test("where the plugin knows no host to ask, who can read the repository is asked for until the profile says it", () => {
  for (const provider of ["none", "other"]) {
    const unsaid = projectAt(joinedProject({ provider }));
    assert.equal(readersFor(unsaid, never), "unsaid", provider);
    assert.match(doctorSays(unsaid), ASKS, provider);
    for (const saidPublic of [true, false]) {
      const said = projectAt(joinedProject({ provider, public: saidPublic }));
      assert.equal(readersFor(said, never), undefined, `${provider}, ${saidPublic}`);
      assert.doesNotMatch(doctorSays(said), ASKS, `${provider}, ${saidPublic}`);
    }
  }
  const known = projectAt(joinedProject({ provider: "github" }));
  assert.equal(
    readersFor(known, () => "some"),
    "some",
  );
  assert.doesNotMatch(doctorSays(known), ASKS);
});

test("with no host to ask, a `true` of one profile alone says who can read the repository, and a `false` does not", () => {
  for (const [merged, own] of [
    [{}, { public: true }],
    [{ public: true }, {}],
  ]) {
    const said = projectAt(onBranch({ provider: "other", ...merged }, { provider: "other", ...own }));
    assert.equal(readersFor(said, never), undefined);
    assert.doesNotMatch(doctorSays(said), ASKS);
  }
  for (const [merged, own] of [
    [{}, { public: false }],
    [{ public: false }, {}],
  ]) {
    const unsaid = projectAt(onBranch({ provider: "other", ...merged }, { provider: "other", ...own }));
    assert.equal(readersFor(unsaid, never), "unsaid");
    assert.match(doctorSays(unsaid), ASKS);
  }
});

test("a remote changes nothing of what is asked, and an `origin` has the host asked for too", () => {
  const address = "https://example.invalid/team/project.git";
  const project = projectAt(joinedProject());
  mustGit(project.root, "remote", "add", "elsewhere", address);
  assert.match(doctorSays(project), ASKS);
  assert.doesNotMatch(doctorSays(project), NAMES_NONE);
  mustGit(project.root, "remote", "add", "origin", address);
  assert.equal(readersFor(project, never), "unsaid");
  assert.match(doctorSays(project), ASKS);
  assert.match(doctorSays(project), NAMES_NONE);
});

test("the doctor asks nobody who reads the repository while the merged profile names a host that it can ask", () => {
  const { root } = projectAt(joinedProject({ provider: "github" }));
  mustGit(root, "switch", "--quiet", "--create", "work/0001-move");
  for (const provider of ["none", "other"]) {
    commitFile(root, "honsha.json", `${JSON.stringify({ provider })}\n`);
    assert.doesNotMatch(doctorSays(projectAt(root)), ASKS, provider);
  }
  mustGit(root, "branch", "--force", "main", "HEAD");
  assert.match(doctorSays(projectAt(root)), ASKS);
});

test("a branch that names another host, or none, has the merged one asked who reads the repository", () => {
  const { root } = projectAt(joinedProject({ provider: "github", public: false }));
  mustGit(root, "remote", "add", "origin", "https://example.invalid/team/project.git");
  mustGit(root, "switch", "--quiet", "--create", "work/0001-move");
  for (const provider of ["none", "other"]) {
    commitFile(root, "honsha.json", `${JSON.stringify({ provider, public: false })}\n`);
    assert.equal(
      readersFor(projectAt(root), () => "anyone"),
      "anyone",
      provider,
    );
  }
  mustGit(root, "branch", "--force", "main", "HEAD~1");
  assert.equal(readersFor(projectAt(root), never), undefined);
});
