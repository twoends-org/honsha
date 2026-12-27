// Builds the page that GitHub Pages serves, from the folder `site/` and from what the two plugins say of themselves:
// the modules by their declarations, and what each one does, its commands, its skills and its agents by the tables of the
// README and of `docs/reference.md`, which a test of each plugin holds to what there is. So nothing of it is written
// twice, but the path of a change (`site/path.json`). `node dev/site.ts <the hub plugin's folder> <the folder to write>`
// writes the page.
//
// To know a plugin's declarations is to run its code. The pipeline runs none of the hub's where the page is made, since
// that code could then write anything in it: `node dev/site.ts --declared <the hub plugin's folder>` prints them in a job
// by itself, and the page takes them as data, from the variable HUB_DECLARED, held to a form.
//
// It stops where a module, a command, a skill or an agent has no words: a page with a hole is never published. Every
// text goes through `html`, so that none of it is markup. The page loads nothing from another address, and its policy
// (`Content-Security-Policy`) refuses it. Without its script it shows everything, one thing below the other.
//
// How the page looks no test says: whoever changes that looks at it, on a small screen and in both themes, in what
// `node dev/site.ts <the hub plugin's folder> coverage/site` writes, served by any local server. The pipeline publishes it
// at every push to the default branch, and `page-daily.yml` once a day, because it shows another repository too: by itself,
// since GitHub disables a workflow with a schedule after sixty days with no activity, and the pushes go on publishing.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { isObject } from "../base/json.ts";
import { fencesIn } from "../base/markdown.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";

const load = createRequire(import.meta.url);

/** What the page reads of a module's declaration, in either of the plugins: names and words, and no code. */
interface Declared {
  name: string;
  title: string;
  competences: string[];
  commands: string[];
  agents: string[];
  keys: string[];
  gitHooks: string[];
  tools: string[];
  keeps: string[];
  turnedBy: TurnedBy;
}

/**
 * The key of the settings by which a module is on or off: the host's own by `provider`, as the address of the repository
 * has it, and any other by `modulesOff`. None for one that is always on.
 */
type TurnedBy = "modulesOff" | "provider" | null;

/** A module as the registry of a plugin gives it, by what the page reads of it. */
interface Loaded {
  name: string;
  title: string;
  competences: string[];
  always?: boolean;
  commands?: { name: string }[];
  agents?: string[];
  keys?: Record<string, unknown>;
  gitHooks?: { name: string }[];
  tools?: { name: string }[];
  keeps?: string[];
  host?: unknown;
}

/** A command, a skill or an agent, or anything else that a module has, with what it does. */
interface Thing {
  kind: string;
  name: string;
  what: string;
}

interface Shown {
  name: string;
  title: string;
  does: string;
  without: string;
  competences: string[];
  things: Thing[];
  turnedBy: TurnedBy;
}

interface Plugin {
  /** The word before its commands and its skills. */
  name: string;
  readme: string;
  modules: Shown[];
}

/** A step of a change, and what each module does at it. */
interface Step {
  id: string;
  name: string;
  /** The module with which the step waits for the person. */
  yours?: string;
  modules: Record<string, Act>;
}

/**
 * What a module does at a step. One that acts there only through others, as the second reader through the review, names
 * them: one of them has to be on too.
 */
type Act = string | { what: string; through: string[] };

const whatOf = (act: Act): string => (typeof act === "string" ? act : act.what);
const throughOf = (act: Act): string[] => (typeof act === "string" ? [] : act.through);

const escaped = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** A line of Markdown as HTML: code and bold stay, and of a link its words alone. */
export const html = (line: string): string =>
  escaped(line)
    .replaceAll(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replaceAll(/`([^`]+)`/g, "<code>$1</code>")
    .replaceAll(/\*\*([^*]+)\*\*/g, "<b>$1</b>");

/** The section of a document under a heading, with those below it. */
function section(text: string, heading: string): string {
  const lines = text.split("\n");
  const fences = fencesIn(lines);
  const start = lines.findIndex((line, at) => fences[at] === null && line === `## ${heading}`);
  if (start < 0) throw new Error(`there is no section "${heading}"`);
  const end = lines.findIndex((line, at) => at > start && fences[at] === null && line.startsWith("## "));
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

/** The rows of the first table of a section, each by its cells. */
export function rowsOf(text: string, heading: string): string[][] {
  const lines = section(text, heading).split("\n");
  const first = lines.findIndex((line) => line.startsWith("|"));
  const end = lines.findIndex((line, index) => index > first && !line.startsWith("|"));
  const table = first === -1 ? [] : lines.slice(first + 2, end === -1 ? undefined : end);
  return table.map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim().replaceAll("\\|", "|")),
  );
}

const unquoted = (cell: string): string => cell.replaceAll("`", "");

/** The words of a thing, from the row of the table that names it: those of its columns `at`, a sentence each. */
function said(rows: string[][], name: string, ...at: number[]): { name: string; what: string } {
  const row = rows.find(([first = ""]) => {
    const written = unquoted(first);
    // A command is written with what it takes, which opens with a sign: `review record` is no `review` that takes a word.
    return written === name || (written.startsWith(`${name} `) && /^[<["(-]/.test(written.slice(name.length + 1)));
  });
  const words = at.map((column) => (row?.[column] ?? "").replace(/\.$/, ""));
  const what = words.join(". ");
  if (words.includes("")) throw new Error(`no table says what \`${name}\` does`);
  return { name: unquoted(row?.[0] ?? name), what };
}

const names = (each: { name: string }[] = []): string[] => each.map(({ name }) => name);

/** The declarations of the plugin in a folder, by its own code, which runs here. */
export function declaredIn(folder: string): Declared[] {
  const { allModules } = load(join(folder, "base", "registry.ts")) as { allModules(): Loaded[] };
  return allModules().map((module) => ({
    name: module.name,
    title: module.title,
    competences: module.competences,
    commands: names(module.commands),
    agents: module.agents ?? [],
    keys: Object.keys(module.keys ?? {}),
    gitHooks: names(module.gitHooks),
    tools: names(module.tools),
    keeps: module.keeps ?? [],
    turnedBy: module.always === true ? null : module.host === undefined ? "modulesOff" : "provider",
  }));
}

const LISTS = ["competences", "commands", "agents", "keys", "gitHooks", "tools", "keeps"] as const;

/** Whether a value has the form of a declaration. The name is that of a folder too, and leads to no other. */
const isDeclared = (value: unknown): value is Declared =>
  isObject(value) &&
  typeof value["name"] === "string" &&
  /^[a-z][a-z0-9-]*$/.test(value["name"]) &&
  typeof value["title"] === "string" &&
  [null, "modulesOff", "provider"].some((each) => each === value["turnedBy"]) &&
  LISTS.every((key) => {
    const held = value[key];
    return Array.isArray(held) && held.every((each) => typeof each === "string");
  });

/** The declarations that another job printed, read as data. */
export function readDeclared(text: string): Declared[] {
  const wrong = "the declarations of the hub's plugin, in HUB_DECLARED, are not in the form that `--declared` prints";
  let declared: unknown;
  try {
    declared = JSON.parse(text);
  } catch {
    throw new Error(wrong);
  }
  if (!Array.isArray(declared) || declared.length === 0 || !declared.every(isDeclared)) throw new Error(wrong);
  return declared;
}

/** What a plugin says of itself, by the documents of the folder that it is in and by its declarations. */
export function readPlugin(folder: string, name: string, declarations: Declared[]): Plugin {
  const read = (file: string): string => readFileSync(join(folder, file), "utf8").replaceAll("\r\n", "\n");
  const readme = read("README.md");
  const reference = read("docs/reference.md");
  const rows = rowsOf(readme, "The modules");
  const order = rows.map(([first = ""]) => unquoted(first));
  const modules = declarations.map((declared): Shown => {
    const { agents, commands, gitHooks, keeps, keys, tools } = declared;
    const row = rows.find(([first = ""]) => unquoted(first) === declared.name);
    if (row === undefined) throw new Error(`no table says what the module \`${declared.name}\` does`);
    const [, does = "", without = ""] = row;
    if (does === "" || without === "") throw new Error(`a table says too little of the module \`${declared.name}\``);
    const skillsAt = join(folder, "modules", declared.name, "skills");
    const skills = existsSync(skillsAt) ? readdirSync(skillsAt) : [];
    const things = [
      ...commands.map((each) => ({
        kind: "Commands",
        ...said(rowsOf(reference, "Commands"), `${name} ${each}`, 2),
      })),
      ...skills.map((each) => ({
        kind: "Skills",
        ...said(rowsOf(/^## The skills$/m.test(reference) ? reference : readme, "The skills"), `${name}:${each}`, 1, 2),
      })),
      ...agents.map((each) => ({
        kind: "Agents",
        ...said(rowsOf(reference, "The agents"), `${name}:${each}`, 1, 2),
      })),
      ...keys.map((key) => ({ kind: "Settings", ...said(rowsOf(reference, "The settings"), key, 2) })),
      ...gitHooks.map((each) => ({ kind: "Git hooks", name: each, what: "" })),
      ...tools.map((each) => ({ kind: "Programs", name: each, what: "" })),
      ...keeps.map((each) => ({ kind: "Keeps in your home", name: each, what: "" })),
    ];
    const { competences, title, turnedBy } = declared;
    return {
      name: declared.name,
      title,
      does,
      without,
      competences,
      things,
      turnedBy,
    };
  });
  // The README's order is that of a change; the folders' is that of the alphabet.
  return {
    name,
    readme,
    modules: modules.toSorted((one, other) => order.indexOf(one.name) - order.indexOf(other.name)),
  };
}

/** The steps of a change, held to the modules that there are: each is at one step at least, and no other is named. */
export function stepsOf(text: string, modules: string[]): Step[] {
  const steps = JSON.parse(text) as Step[];
  const named = new Set(
    steps.flatMap((step) => [...Object.keys(step.modules), ...Object.values(step.modules).flatMap(throughOf)]),
  );
  const wrong = [...named].filter((name) => !modules.includes(name));
  const missing = modules.filter((name) => !named.has(name));
  if (wrong.length > 0) throw new Error(`site/path.json names what is no module: ${wrong.join(", ")}`);
  if (missing.length > 0) throw new Error(`site/path.json names at no step: ${missing.join(", ")}`);
  return steps;
}

const idOf = (plugin: Plugin, module: string): string => `${plugin.name}-${module}`;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The tiles of a plugin's modules. Each is a link to what is said of the module below, which works without a script. On
 * the map of a change a module that can go has a switch; where there is none to turn, the tile says in words which can.
 */
function tiles(plugin: Plugin, steps: Step[]): string {
  return plugin.modules
    .map(({ name, title, turnedBy }) => {
      const at = steps.flatMap((step) => {
        const act = step.modules[name];
        return act === undefined ? [] : [`<span data-at="${escaped(step.id)}">${html(whatOf(act))}</span>`];
      });
      const onMap = steps.length > 0;
      const turn =
        onMap && turnedBy !== null
          ? `<button type="button" role="switch" aria-checked="true" aria-label="${escaped(name)}" data-turn="${escaped(name)}" data-by="${turnedBy}" hidden></button>`
          : "";
      const words = turnedBy === null ? "Always on" : onMap ? "" : "Optional";
      const stays = words === "" ? "" : `<span class="stays">${words}</span>`;
      const id = escaped(idOf(plugin, name));
      return `<li data-module="${escaped(name)}"><a href="#${id}"><b>${escaped(name)}</b><span class="title">${html(capital(title))}</span>${at.join("")}${stays}</a>${turn}</li>`;
    })
    .join("\n");
}

/** What a module has of one kind: with its words where it has some, and by its name alone elsewhere. */
function thingsOf(things: Thing[]): string {
  return [...new Set(things.map(({ kind }) => kind))]
    .map((kind) => {
      const own = things.filter((thing) => thing.kind === kind);
      const items = own
        .map(
          ({ name, what }) =>
            `<li><code>${escaped(name)}</code>${what === "" ? "" : `<span>${html(what)}</span>`}</li>`,
        )
        .join("");
      return `<h4>${kind}</h4><ul class="${own.some(({ what }) => what !== "") ? "said" : "names"}">${items}</ul>`;
    })
    .join("");
}

/** What is said of each module of a plugin, all of it there: the script shows one at a time. */
function details(plugin: Plugin, steps: Step[]): string {
  return plugin.modules
    .map(({ name, does, without, competences, things, turnedBy }) => {
      const at = steps.flatMap((step) => {
        const act = step.modules[name];
        if (act === undefined) return [];
        const through = throughOf(act).map((each) => `\`${each}\``);
        const words = through.length === 0 ? whatOf(act) : `${whatOf(act)}, with ${through.join(" or ")} on`;
        return [`<li><b>${html(step.name)}</b><span>${html(words)}</span></li>`];
      });
      const acts = at.length === 0 ? "" : `<h4>Where it acts</h4><ul class="said">${at.join("")}</ul>`;
      const off = turnedBy === null ? without : `Without it: ${without}`;
      return `<article id="${escaped(idOf(plugin, name))}"><div><h3>${escaped(name)}</h3><p class="does">${html(does)}.</p><p class="off">${html(off)}.</p><h4>What it takes care of</h4><ul class="plain">${competences.map((each) => `<li>${html(each)}</li>`).join("")}</ul></div><div>${acts}${thingsOf(things)}</div></article>`;
    })
    .join("\n");
}

const LISTED = ["Commands", "Skills", "Agents"];

/** Every command, skill and agent of the plugins, one row each. */
function list(plugins: Plugin[]): string {
  return LISTED.flatMap((kind) =>
    plugins.flatMap((plugin) =>
      plugin.modules.flatMap((module) =>
        module.things
          .filter((thing) => thing.kind === kind)
          .map(
            ({ name, what }) =>
              `<li data-kind="${kind}"><code>${escaped(name)}</code><span>${html(what)}</span><a href="#${escaped(idOf(plugin, module.name))}">${escaped(module.name)}</a></li>`,
          ),
      ),
    ),
  ).join("\n");
}

function path(steps: Step[]): string {
  return steps
    .map(
      ({ id, name, yours, modules }) =>
        `<li data-step="${escaped(id)}" data-acts="${escaped(JSON.stringify(Object.fromEntries(Object.entries(modules).map(([module, act]) => [module, throughOf(act)]))))}"${yours === undefined ? "" : ` data-yours="${escaped(yours)}"`}><button type="button" aria-pressed="false">${html(name)}</button></li>`,
    )
    .join("\n");
}

/** What the README has the person type to install the plugin: the lines of its first block of code. */
function typed(readme: string): string[] {
  const [, block = ""] = /^```\n([\s\S]*?)^```$/m.exec(section(readme, "Start")) ?? [];
  const lines = block.split("\n").filter((line) => line !== "");
  if (lines.length === 0) throw new Error("no block of the README says how the plugin is installed");
  return lines;
}

/** What is needed first, as the README's section says it in its first sentence. */
function needs(readme: string): string {
  const [first] = /^You need [\s\S]*?\.(?=\s)/m.exec(section(readme, "Start")) ?? [];
  if (first === undefined) throw new Error("the README does not say what is needed");
  return first.replaceAll("\n", " ");
}

/** The page, from its template: each `<!--{name}-->` gives way to its part, and none is left. */
export function pageOf(template: string, own: Plugin, hub: Plugin, steps: Step[]): string {
  const parts: Record<string, string> = {
    path: path(steps),
    modules: tiles(own, steps),
    details: details(own, steps),
    asked: rowsOf(hub.readme, "What you can ask")
      .map(
        ([say = "", happens = ""]) =>
          `<li><q>${html(say.replaceAll(/^"|"$/g, ""))}</q><span>${html(happens)}.</span></li>`,
      )
      .join("\n"),
    "hub-modules": tiles(hub, []),
    "hub-details": details(hub, []),
    list: list([own, hub]),
    needs: html(needs(own.readme)),
    install: escaped(typed(own.readme).join("\n")),
    "hub-install": escaped(typed(hub.readme).join("\n")),
  };
  return template.replaceAll(/<!--\{([a-z-]+)\}-->/g, (_, name: string) => {
    const part = parts[name];
    if (part === undefined || part === "") throw new Error(`site/index.html asks for "${name}", and nothing gives it`);
    return part;
  });
}

/** Writes the page and what it loads in a folder. */
export function buildSite(hubFolder: string, out: string, hubDeclared = declaredIn(hubFolder)): void {
  const site = join(PLUGIN_ROOT, "site");
  const own = readPlugin(PLUGIN_ROOT, "honsha", declaredIn(PLUGIN_ROOT));
  const steps = stepsOf(
    readFileSync(join(site, "path.json"), "utf8"),
    own.modules.map(({ name }) => name),
  );
  const page = pageOf(
    readFileSync(join(site, "index.html"), "utf8"),
    own,
    readPlugin(hubFolder, "honsha-hub", hubDeclared),
    steps,
  );
  mkdirSync(out, { recursive: true });
  for (const file of ["style.css", "page.js", "map.js", "icon.svg", "fonts"])
    cpSync(join(site, file), join(out, file), { recursive: true });
  writeFileSync(join(out, "index.html"), page);
}

if (import.meta.main) {
  const [first, second, ...more] = process.argv.slice(2);
  if (first === undefined || second === undefined || more.length > 0) {
    throw new Error("node dev/site.ts <the hub plugin's folder> <the folder to write>, or --declared <its folder>");
  }
  const declared = process.env["HUB_DECLARED"];
  if (first === "--declared") process.stdout.write(`${JSON.stringify(declaredIn(resolve(second)))}\n`);
  else if (declared === undefined && process.env["CI"] !== undefined)
    throw new Error("in a pipeline the page is made from HUB_DECLARED, and none of the hub's code runs beside it");
  else buildSite(resolve(first), resolve(second), declared === undefined ? undefined : readDeclared(declared));
}
