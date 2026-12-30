// What every host does, whichever it is: a module that gives a `host` passes these with the examples of its own
// `testing.ts`. `docs/hosts.md` says how one is made.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { mustGit } from "../base/git.ts";
import type { HostExamples } from "../base/host-testing.ts";
import { HOST_SECONDS, hostOf, hostRefusal, hosts } from "../base/host.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { projectAt } from "../base/project.ts";
import { allModules, modulesOffIn, modulesOn } from "../base/registry.ts";
import { commitFile, isolateGit, joinedProject, temporaryRepository } from "../base/testing.ts";
import { projectLines } from "../modules/setup/host-lines.ts";
import { init } from "../modules/setup/init.ts";
import { lineOf } from "../base/report.ts";
import { commandsIn } from "../base/shell-line.ts";

isolateGit();

const LINE = /^\S[^\r\n]*$/;

for (const host of hosts()) {
  describe(`the host \`${host.name}\``, async () => {
    const file = join(PLUGIN_ROOT, "modules", host.name, "testing.ts");
    assert.ok(existsSync(file), `modules/${host.name}/testing.ts holds the host's examples`);
    const { EXAMPLES } = (await import(pathToFileURL(file).href)) as { EXAMPLES: HostExamples };

    test("it knows its own addresses, and no other host takes them", () => {
      assert.ok(EXAMPLES.addresses.length > 0 && EXAMPLES.others.length > 0);
      for (const address of EXAMPLES.addresses)
        assert.deepEqual(
          hosts()
            .filter(({ holds }) => holds(address))
            .map(({ name }) => name),
          [host.name],
          address,
        );
      for (const address of EXAMPLES.others) assert.equal(host.holds(address), false, address);
    });

    test("a repository that joins with such an `origin` names it, and it is on there alone", () => {
      const repository = temporaryRepository();
      commitFile(repository, "a.txt", "one\n");
      mustGit(repository, "remote", "add", "origin", EXAMPLES.addresses[0] ?? "");
      init(repository, () => {});
      const { profile } = projectAt(repository);
      assert.equal(profile.provider, host.name);
      assert.equal(hostOf(profile)?.label, host.label);
      const isOn = (provider: string): boolean =>
        modulesOn({ ...profile, provider }).some(({ name }) => name === host.name);
      assert.deepEqual([isOn(host.name), isOn("other"), isOn("none")], [true, false, false]);
      assert.deepEqual(modulesOffIn({ modulesOff: [host.name] }), []);
    });

    test("what is the person's alone is refused, and what a session needs goes on", () => {
      const { program } = host;
      const module = allModules().find(({ name }) => name === host.name);
      const folder = join(PLUGIN_ROOT, "modules", host.name);
      const starts = readdirSync(folder)
        .filter((name) => name.endsWith(".ts") && !name.endsWith("test.ts"))
        .some((name) => /\b(spawner|spawn|spawnSync|execFile)\b/.test(readFileSync(join(folder, name), "utf8")));
      const uses = starts || (module?.tools ?? []).length > 0;
      assert.equal(program !== undefined, uses, "a module gives the list of the program that it uses, and of no other");
      if (program === undefined) return;
      const refused = (line: string, follows: string | null = null): string | null => {
        const commands = commandsIn(line);
        assert.ok(typeof commands !== "string", line);
        return hostRefusal(program, commands, () => follows);
      };
      assert.match(program.name, /^[a-z0-9-]+$/);
      assert.ok(
        module?.tools?.some(({ name }) => name === program.name),
        "its program is one of its tools",
      );
      const { merges, approves, settings, accounts, follows, unlisted, allowed } = EXAMPLES;
      for (const lines of [merges, approves, settings, accounts, unlisted, allowed])
        assert.ok(lines === null || lines.length > 0);
      for (const line of merges) assert.match(refused(line) ?? "", /The person merges: you never do/, line);
      for (const line of approves) assert.match(refused(line) ?? "", /The person approves/, line);
      for (const line of settings)
        assert.match(
          refused(line) ?? "",
          /The person changes the settings .+ its secrets and its collaborators: you never do\..* Where it is a setting that the plugin asks for, `honsha host`/,
          line,
        );
      for (const line of accounts ?? [])
        assert.match(
          refused(line) ?? "",
          /The person chooses the account .+ and the rights of its sign-in: .+ give them its line/,
          line,
        );
      const runs = program.runs();
      assert.match(runs, LINE);
      for (const line of follows)
        assert.match(refused(line, "honsha x") ?? "", /: run `honsha x` in the background, which ends when/, line);
      // With no such command of the plugin's it is refused as any other.
      for (const line of [...unlisted, ...follows]) {
        const why = refused(line) ?? "";
        assert.match(why, /is not on the list of what a session runs/, line);
        assert.ok(why.includes(runs), line);
        // An unlisted command may be a merge, an approval or a setting by a direct call.
        assert.match(why, /Where the change is ready to be merged or approved, say so;/, line);
        assert.match(why, /for a setting that the plugin asks for, `honsha host` gives them its line;/, line);
        assert.match(why, /for the rest that the work needs, tell them why, and give them the line\.$/, line);
      }
      for (const line of allowed) assert.equal(refused(line), null, line);
      // The line does not show all the words that `xargs` gives, so even a reading is refused.
      const alone = allowed.filter((line) => line.startsWith(program.name));
      assert.ok(alone.length > 0);
      for (const line of alone)
        for (const by of ["cat words | xargs", "xargs -a words -n 1 env A=1", "sudo xargs -I {} timeout 9"])
          assert.match(
            refused(`${by} ${line}`) ?? "",
            /`xargs` gives .+ Write its command whole, .+ as "\$value"/,
            `${by} ${line}`,
          );
      assert.match(refused(`cat words | xargs ${merges[0]}`) ?? "", /The person merges: you never do/);
    });

    test("a host that cannot be asked says why, in a line for each question, and stops nothing", () => {
      // The repository has no remote, and no program is found: nothing leaves the machine.
      const project = projectAt(joinedProject({ provider: host.name }));
      const asked = host.asked(project.root);
      const { PATH } = process.env;
      process.env.PATH = "";
      try {
        const began = Date.now();
        const wanted = asked.settings("main", ["check"]);
        const settings = Object.values(wanted);
        const passing = [wanted.history, wanted.pullRequest, wanted.checks].map((rule) => rule.passing());
        for (const answer of [
          asked.readers(),
          asked.vulnerabilities(),
          asked.codeAlerts(),
          asked.check("HEAD", "check"),
          asked.pullRequest("work/0007-add-login", "main"),
          asked.failedChecks("HEAD"),
          ...passing,
          ...settings.flatMap(({ read, write }) => [read(), write()]),
        ]) {
          assert.ok(typeof answer === "object" && answer !== null && !Array.isArray(answer), JSON.stringify(answer));
          // Only an answer of the host's own can say that it stays so, or that the scan is not on.
          assert.ok(!("stands" in answer || "off" in answer), JSON.stringify(answer));
          // One that the host does not have is refused, whether it can be asked or not.
          assert.match("refused" in answer ? answer.refused : answer.unknown, LINE);
        }
        assert.ok(Date.now() - began < HOST_SECONDS * 1000);
      } finally {
        process.env.PATH = PATH;
      }
      const lines = projectLines(project)
        .map(lineOf)
        .filter((line) => line.includes(host.label));
      // The five settings that are asked for where no check is named, and who can read the repository.
      assert.equal(lines.length, 6);
      for (const line of lines) assert.match(line, /^(unknown {2}whether |missing {2}on .+, which it does not offer )/);
    });

    test("the way to propose a change names the two branches, its title and its text as they are given", () => {
      const change = { base: "trunk", branch: "work/0007-add-login", title: "'Add a login'", file: "'C:/x/text.md'" };
      const lines = host.propose({ root: temporaryRepository(), ...change });
      for (const each of Object.values(change)) assert.ok(lines.join("\n").includes(each), each);
      for (const line of lines) assert.match(line, /^ {0,2}\S[^\r\n]*$/);
    });
  });
}
