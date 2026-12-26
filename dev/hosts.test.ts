// What every host does, whichever it is: a module that gives a `host` passes these with the examples of its own
// `testing.ts`. `docs/hosts.md` says how one is made.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";

import { mustGit } from "../base/git.ts";
import type { HostExamples } from "../base/host-testing.ts";
import { HOST_SECONDS, hostOf, hosts } from "../base/host.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { projectAt } from "../base/project.ts";
import { allModules, modulesOffIn, modulesOn } from "../base/registry.ts";
import { commitFile, isolateGit, joinedProject, temporaryRepository } from "../base/testing.ts";
import { shellRefusal } from "../modules/guards/shell.ts";
import { projectLines } from "../modules/setup/host-lines.ts";
import { init } from "../modules/setup/init.ts";

isolateGit();

const LINE = /^\S[^\r\n]*$/;
const refused = (line: string): string | null =>
  shellRefusal({ line, branch: "work/0007-add-login", defaultBranch: "main" });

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
      if (host.program === undefined) {
        assert.equal(host.refuses, undefined);
        return;
      }
      assert.match(host.program, /^[a-z0-9-]+$/);
      const module = allModules().find(({ name }) => name === host.name);
      assert.ok(
        module?.tools?.some(({ name }) => name === host.program),
        "its program is one of its tools",
      );
      for (const lines of [EXAMPLES.merges, EXAMPLES.approves, EXAMPLES.settings, EXAMPLES.accounts, EXAMPLES.allowed])
        assert.ok(lines === null || lines.length > 0);
      for (const line of EXAMPLES.merges) assert.match(refused(line) ?? "", /The person merges: you never do/, line);
      for (const line of EXAMPLES.approves) assert.match(refused(line) ?? "", /The person approves/, line);
      for (const line of EXAMPLES.settings) assert.match(refused(line) ?? "", /The person changes the settings/, line);
      for (const line of EXAMPLES.accounts ?? [])
        assert.match(
          refused(line) ?? "",
          /The person chooses the account .+ and the rights of its sign-in: .+ give them its line/,
          line,
        );
      for (const line of EXAMPLES.allowed) assert.equal(refused(line), null, line);
    });

    test("a host that cannot be asked says why, in a line for each question, and stops nothing", () => {
      // The repository has no remote, and no program is found: nothing leaves the machine.
      const project = projectAt(joinedProject({ provider: host.name }));
      const asked = host.asked(project.root);
      const { PATH } = process.env;
      process.env.PATH = "";
      try {
        const began = Date.now();
        const wanted = asked.settings("main");
        const settings = Object.values(wanted);
        const passing = [wanted.history.passing(), wanted.pullRequest.passing()];
        for (const answer of [
          asked.readers(),
          asked.vulnerabilities(),
          ...passing,
          ...settings.flatMap(({ read, write }) => [read(), write()]),
        ]) {
          assert.ok(typeof answer === "object" && answer !== null && !Array.isArray(answer), JSON.stringify(answer));
          // One that the host does not have is refused, whether it can be asked or not.
          assert.match("refused" in answer ? answer.refused : answer.unknown, LINE);
        }
        assert.ok(Date.now() - began < HOST_SECONDS * 1000);
      } finally {
        process.env.PATH = PATH;
      }
      const lines = projectLines(project).filter((line) => line.includes(host.label));
      // Its five settings, and who can read the repository.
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
