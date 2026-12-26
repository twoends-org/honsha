// Each module can be taken away: turned off in a project's profile, and out of the plugin as a folder. Either way what
// is left carries a change from its beginning to its end, by the commands and the hooks as a session starts them.

import assert from "node:assert/strict";
import { cpSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { mustGit } from "../base/git.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { execFile } from "../base/programs.ts";
import { allModules } from "../base/registry.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../base/testing.ts";
import { fillWork } from "../modules/flow/testing.ts";

isolateGit();

const PASSES = 'node -e "process.exit(0)"';
const WORK = "0001-add-login";
/** The modules that a project can go without. */
const NAMES = allModules().flatMap(({ name, always, host }) => (always === true || host !== undefined ? [] : [name]));
/** Those of a host, which a profile names by its `provider`. */
const HOSTS = allModules().flatMap(({ name, host }) => (host === undefined ? [] : [name]));

interface Ended {
  status: number | null;
  shown: string;
}

/** A session's side of the plugin in one repository: what it runs, and what its hooks let through. */
function sessionOf(plugin: string, repository: string) {
  const start = (args: string[], input: string): Promise<Ended> =>
    new Promise((ended) => {
      const words = [join(plugin, "base", "start.mjs"), ...args];
      const child = execFile(process.execPath, words, { cwd: repository }, (error, stdout, stderr) => {
        const status = error === null ? 0 : typeof error.code === "number" ? error.code : null;
        ended({ status, shown: `${stdout}${stderr}` });
      });
      // A command that ends before it reads its input closes it, which is no failure of the test's.
      child.stdin?.on("error", () => {}).end(input);
    });
  const hook = (name: string, input: object): Promise<Ended> =>
    start([name], JSON.stringify({ cwd: repository, ...input }));
  return {
    hook,
    /** Runs a command that has to pass, and gives what it printed. */
    async honsha(command: string, input = ""): Promise<string> {
      const { status, shown } = await start(["cli", ...command.split(" ")], input);
      assert.equal(status, 0, `honsha ${command}\n${shown}`);
      return shown;
    },
    async refused(command: string): Promise<string> {
      const { status, shown } = await start(["cli", ...command.split(" ")], "");
      assert.equal(status, 1, `honsha ${command}\n${shown}`);
      return shown;
    },
    edits: async (file: string): Promise<number | null> =>
      (await hook("hook-edit", { tool_name: "Edit", tool_input: { file_path: join(repository, file) } })).status,
    runs: async (command: string): Promise<number | null> =>
      (await hook("hook-shell", { tool_name: "Bash", tool_input: { command } })).status,
  };
}

type Session = ReturnType<typeof sessionOf>;

/** Starts each agent that a command named, as the platform does, and has it answer that all is well. */
async function answered({ hook }: Session, shown: string, answer: () => string): Promise<string[]> {
  const agents = [...shown.matchAll(/^ {2}(honsha:[a-z-]+) {3}(Pack: .+)$/gm)];
  // They run together, as a session starts them.
  const each = agents.map(async ([, agent = "", prompt]) => {
    const started = await hook("hook-agent", { tool_input: { subagent_type: agent, prompt } });
    assert.equal(started.status, 0, `${agent}\n${started.shown}`);
    const ended = await hook("hook-agent-stop", { agent_type: agent, last_assistant_message: answer() });
    assert.equal(ended.status, 0, `${agent}\n${ended.shown}`);
    return agent;
  });
  return Promise.all(each);
}

/** Carries a change of a sensitive file from its beginning to its end, with what the modules that are there ask. */
async function wholeChange(plugin: string, repository: string, there: (name: string) => boolean): Promise<void> {
  const origin = temporaryFolder();
  mustGit(origin, "init", "--quiet", "--bare", "--initial-branch", "main");
  mustGit(repository, "remote", "add", "origin", origin);
  mustGit(repository, "push", "--quiet", "origin", "main");
  mustGit(repository, "fetch", "--quiet", "origin");
  const session = sessionOf(plugin, repository);
  const { honsha } = session;

  const context = await session.hook("hook-start", {});
  assert.equal(context.status, 0, context.shown);
  assert.match(context.shown, /^# Honsha$/m);
  assert.doesNotMatch(context.shown, /undefined|cannot be read/);
  await honsha("modules");
  await honsha("doctor");

  // Outside a work the edits are the flow's to refuse, and what is the person's alone is the guards'.
  assert.equal(await session.edits("auth.js"), there("flow") ? 2 : 0);
  assert.equal(await session.runs("git push origin main"), there("guards") ? 2 : 0);
  assert.equal(await session.runs("git status"), 0);

  if (there("flow")) {
    await honsha("work new add-login --lane planned");
    fillWork(repository, WORK);
    assert.equal(await session.edits("auth.js"), 0);
  }
  commitFile(repository, "auth.js", "one\n");
  if (there("lessons")) {
    await honsha("lesson add project build", "Symptom: it fails\nCause: no lockfile\nDo: commit it\n");
    await honsha("lesson find lockfile");
    mustGit(repository, "add", "--all");
    mustGit(repository, "commit", "--quiet", "--message", "docs: a lesson");
  }
  if (there("quality")) await honsha("verify");
  if (there("dependencies")) await honsha("dependencies");

  if (there("review")) {
    if (!there("flow")) await honsha("review ask", "Let people log in.\n\n1. A person logs in.\n");
    const head = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
    const shown = await honsha("review");
    // The checks run while the agents read, where a module gives them.
    assert.equal(shown.includes("`honsha review checks`"), there("quality"));
    const [agents] = await Promise.all([
      answered(session, shown, () => `pass ${head}\n\n## Criteria\n\n1. met: auth.js:1\n\n## Findings\n\nnone\n`),
      there("quality") ? honsha("review checks") : null,
    ]);
    assert.deepEqual(agents, ["honsha:reviewer", ...(there("security") ? ["honsha:security-reviewer"] : [])]);
    assert.match(await honsha("review record"), /Round 1 passed/);
  }

  if (there("flow")) {
    await honsha("work check");
    await honsha("work close");
    mustGit(repository, "switch", "--quiet", "main");
    mustGit(repository, "merge", "--quiet", "--no-ff", "--no-verify", `work/${WORK}`);
    await honsha("work clear");
  } else if (there("review") && there("guards")) {
    // The session pushes the branch of the change, and the person merges it.
    assert.match(await session.refused("publish"), /by the module `guards`, the default branch is the person's/);
  } else if (there("review")) {
    assert.match(await honsha("publish"), /^pushed {3}main, on /m);
    assert.equal(mustGit(origin, "--git-dir=.", "rev-parse", "main"), mustGit(repository, "rev-parse", "HEAD"));
  }

  if (!there("upkeep")) return;
  // The branch that a change is read from is where origin has it.
  mustGit(repository, "push", "--quiet", "--no-verify", "origin", "main");
  mustGit(repository, "fetch", "--quiet", "origin");
  const gathered = await honsha("upkeep");
  await honsha(/`honsha (upkeep record [0-9a-f]+)`/.exec(gathered)?.[1] ?? "upkeep record");
  const kinds = ["security", "quality"].filter(there);
  if (kinds.length === 0) return;
  const head = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
  const agents = await answered(
    session,
    await honsha("assess"),
    () =>
      `assessment ${head}\n\n## Summary\n\nSound.\n\n## Findings\n\nnone\n\n## Weak points\n\nnone\n\n## False alarms\n\nnone\n\n## Not read\n\nnone\n`,
  );
  assert.deepEqual(
    agents,
    kinds.map((kind) => `honsha:${kind}-assessor`),
  );
  await honsha("assess record");
  for (const kind of kinds) assert.ok(existsSync(join(repository, "docs", kind, "assessment.md")), kind);
}

const projectWithout = (modulesOff: string[]): string => joinedProject({ verify: [PASSES], modulesOff });

/** The plugin in a folder of its own, without the folders of these modules. */
function pluginWithout(names: string[]): string {
  const plugin = temporaryFolder();
  for (const part of ["base", "modules", "bin", "package.json"])
    cpSync(join(PLUGIN_ROOT, part), join(plugin, part), { recursive: true });
  for (const name of names) rmSync(join(plugin, "modules", name), { recursive: true });
  return plugin;
}

// Each test waits for the programs that it starts, and they run together.
describe("the plugin without a module", { concurrency: 8 }, () => {
  for (const name of NAMES) {
    test(`a change goes from its beginning to its end where \`${name}\` is off`, async () => {
      const repository = projectWithout([name]);
      await wholeChange(PLUGIN_ROOT, repository, (each) => each !== name);
      // Its commands and its agents are refused there, by what is off.
      const session = sessionOf(PLUGIN_ROOT, repository);
      const module = allModules().find((each) => each.name === name);
      const commands = (module?.commands ?? []).map(async ({ name: command }) => {
        const said = new RegExp(`the module \`${name}\` .* is off in this project`);
        assert.match(await session.refused(command), said, command);
      });
      const agents = (module?.agents ?? []).map(async (agent) => {
        const prompt = { subagent_type: `honsha:${agent}`, prompt: "Pack: x" };
        const { status, shown } = await session.hook("hook-agent", { tool_input: prompt });
        assert.equal(status, 2);
        assert.match(shown, /is off in this project/);
      });
      await Promise.all([...commands, ...agents]);
    });
  }

  test("a change goes from its beginning to its end where every module is on, and where all that can be are off", async () => {
    await Promise.all([
      wholeChange(PLUGIN_ROOT, projectWithout([]), () => true),
      wholeChange(PLUGIN_ROOT, projectWithout(NAMES), () => false),
    ]);
  });

  // Where a folder is gone, its module gives nothing, as where it is off: what is left has to load, and to run alone.
  for (const name of NAMES) {
    test(`the plugin loads and runs without the folder of \`${name}\``, async () => {
      // Its keys are unknown where its folder is gone, and the profile names none.
      const repository = joinedProject({});
      const session = sessionOf(pluginWithout([name]), repository);
      const context = await session.hook("hook-start", {});
      assert.equal(context.status, 0, context.shown);
      assert.match(context.shown, /^# Honsha$/m);
      const shown = await session.honsha("modules");
      assert.deepEqual(
        NAMES.filter((each) => !new RegExp(`^on +${each}:`, "m").test(shown)),
        [name],
      );
      const answers = await Promise.all([
        session.edits("auth.js"),
        session.runs("git push origin main"),
        session.honsha("doctor"),
        session.honsha("help"),
      ]);
      assert.deepEqual(answers.slice(0, 2), [name === "flow" ? 0 : 2, name === "guards" ? 0 : 2]);
    });
  }

  for (const name of HOSTS) {
    test(`a change goes from its beginning to its end without the folder of \`${name}\`, on a host that the plugin does not know`, async () => {
      const repository = joinedProject({ verify: [PASSES], provider: "other", public: false });
      await wholeChange(pluginWithout([name]), repository, () => true);
    });
  }

  test("the git hooks of a module that is turned off leave the clone once the default branch turns it off", async () => {
    const repository = projectWithout([]);
    const session = sessionOf(PLUGIN_ROOT, repository);
    await session.hook("hook-start", {});
    const hook = (name: string): string => join(repository, ".git", "hooks", name);
    for (const name of ["pre-push", "commit-msg", "pre-commit"]) assert.ok(existsSync(hook(name)), name);
    // A change that turns a module off is held to it until the default branch has it.
    writeFileSync(join(repository, "honsha.json"), `${JSON.stringify({ modulesOff: ["guards"] })}\n`);
    await session.hook("hook-start", {});
    assert.ok(existsSync(hook("pre-push")));
    mustGit(repository, "commit", "--quiet", "--all", "--message", "chore: turn the guards off");
    await session.hook("hook-start", {});
    assert.deepEqual(
      ["pre-push", "commit-msg", "pre-commit"].map((name) => existsSync(hook(name))),
      [false, false, true],
    );
  });
});
