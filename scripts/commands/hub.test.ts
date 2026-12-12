import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../lib/testing.ts";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import { hub, hubSet } from "./hub.ts";

/** What a command says. */
function said(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

const quiet = (): void => {};

/** The folder that the file of this home names. */
function written(home: string): unknown {
  return (JSON.parse(readFileSync(join(home, "hub.json"), "utf8")) as { folder?: unknown }).folder;
}

const OFF = "off      the hub: no folder of this machine is named as it. `honsha hub <folder>` names one";

test("with nothing written the machine has no hub, and saying so writes nothing", () => {
  const home = join(temporaryFolder(), ".honsha");
  assert.equal(
    said((log) => hub(log, home)),
    OFF,
  );
  assert.ok(!existsSync(home), "saying where the hub is wrote something");
});

test("a folder is named as the hub by its whole path, in a home folder that the command makes", () => {
  const home = join(temporaryFolder(), ".honsha");
  const from = temporaryFolder();
  mkdirSync(join(from, "hub"));

  // A path that is not whole is read from where the command runs.
  const set = said((log) => hubSet(from, "hub", log, home));
  assert.match(set, /^ok {7}the hub of this machine is .+\/hub, by .+\/\.honsha\/hub\.json$/);
  assert.equal(written(home), join(from, "hub"));
  assert.equal(
    said((log) => hub(log, home)),
    set,
  );

  const other = temporaryFolder();
  hubSet(from, other, quiet, home);
  assert.equal(written(home), other);

  // However the folder is given, one path is written for it.
  hubSet(from, join("hub", "..", "hub") + sep, quiet, home);
  assert.equal(written(home), join(from, "hub"));
});

test("what is no folder is refused, and the hub stays what it was", () => {
  const home = join(temporaryFolder(), ".honsha");
  const from = temporaryFolder();
  writeFileSync(join(from, "a-file"), "");
  assert.throws(
    () => hubSet(from, "nowhere", quiet, home),
    /\/nowhere is no folder: the hub is a folder that is there$/,
  );
  assert.throws(() => hubSet(from, "a-file", quiet, home), /\/a-file is no folder: the hub is a folder that is there$/);
  assert.throws(() => hubSet(from, "  ", quiet, home), /hub takes the hub's folder after it/);
  assert.throws(
    () => hubSet(from, "a\nfolder", quiet, home),
    /the hub is a folder whose path holds no line break and no other control character/,
  );
  assert.ok(!existsSync(home), "a refusal wrote something");

  hubSet(from, from, quiet, home);
  assert.throws(() => hubSet(from, "nowhere", quiet, home), /is no folder/);
  assert.equal(written(home), from);

  // The plugin's own folder of the home holds the machine's lessons under the name that a hub's have: as the hub it
  // would make one store of the two, and a project would write in the hub.
  assert.throws(
    () => hubSet(from, home, quiet, home),
    /\/\.honsha is the plugin's own folder on this machine, and the hub is another$/,
  );
  assert.equal(written(home), from);
});

test("a hub whose folder is gone is said to be missing, and another folder is named in its place", () => {
  const home = join(temporaryFolder(), ".honsha");
  const folder = join(temporaryFolder(), "hub");
  mkdirSync(folder);
  hubSet(folder, folder, quiet, home);
  rmSync(folder, { recursive: true });
  assert.match(
    said((log) => hub(log, home)),
    /^missing {2}the hub: .+\/\.honsha\/hub\.json names .+\/hub, and no folder is there\. `honsha hub <folder>` names another$/,
  );

  const other = temporaryFolder();
  assert.match(
    said((log) => hubSet(other, other, log, home)),
    /^ok {7}the hub of this machine is /,
  );
});

test("a file that cannot be read is said by its name, and naming the hub writes over it", () => {
  const home = temporaryFolder();
  writeFileSync(join(home, "hub.json"), "folder = here\n");
  assert.throws(() => hub(quiet, home), { message: "hub.json is not JSON. `honsha hub <folder>` writes it anew" });

  const folder = temporaryFolder();
  hubSet(folder, folder, quiet, home);
  assert.equal(written(home), folder);
});

test("a folder inside the plugin or inside a project is refused, and a project's own folder is taken", () => {
  const home = join(temporaryFolder(), ".honsha");
  // What is the hub's would lie in the repository of the plugin, or in a project's.
  for (const inside of [PLUGIN_ROOT, join(PLUGIN_ROOT, "scripts")]) {
    assert.throws(
      () => hubSet(inside, inside, quiet, home),
      /is inside the plugin, .+: the hub is a folder of its own$/,
    );
  }
  const project = temporaryFolder();
  writeFileSync(join(project, "honsha.json"), "{}\n");
  mkdirSync(join(project, "docs", "hub"), { recursive: true });
  assert.throws(
    () => hubSet(project, join("docs", "hub"), quiet, home),
    /\/docs\/hub is inside the project of .+: the hub is a folder of its own$/,
  );
  assert.ok(!existsSync(home), "a refusal wrote something");

  // The hub works with the plugin as a project does: a folder that holds a profile of its own is a hub like another.
  hubSet(project, ".", quiet, home);
  assert.equal(written(home), project);
});
