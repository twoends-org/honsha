// Dependencies as a diff against the base (design §6): every package that the change adds to pnpm-lock.yaml, or
// moves to another version, must have been published at least 7 days ago, unless pnpm-workspace.yaml has an
// exception for that exact version which names the advisory it fixes:
//
//   minimumReleaseAgeExclude:
//     - left-pad@1.3.1 # GHSA-xxxx-xxxx-xxxx
//
// pnpm reads the entry itself, so the same line lets the fix install; the comment is where the advisory lives.
// Every dependency a tracked package.json lists is pinned to one exact version.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CliError } from "../../lib/errors.ts";
import { runOk, runSync } from "../../lib/exec.ts";
import { visibleLine } from "../../lib/invisible.ts";
import { isRecord, readJsonFile } from "../../lib/json.ts";
import { RELEASE_AGE_MINUTES } from "../../lib/pnpm.ts";
import { quoted } from "../../lib/quoted.ts";
import { readTopLevelYaml } from "./settings.ts";
import { failed, passed, type Context, type StepResult } from "./step.ts";

const LOCKFILE = "pnpm-lock.yaml";
const WORKSPACE = "pnpm-workspace.yaml";
const NAME = /^(?:@[\w.~-]+\/)?[\w.~-]+$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const ADVISORY = /\b(GHSA(?:-[0-9a-z]{4}){3}|CVE-\d{4}-\d{4,})\b/i;
const RELEASE_AGE_MS = RELEASE_AGE_MINUTES * 60_000;

interface PackageVersion {
  name: string;
  version: string;
}

interface Exception extends PackageVersion {
  advisory: string;
}

type PublishedAt = (pkg: PackageVersion) => Promise<Date | undefined>;

/** `name@1.2.3` with one exact version; undefined for a bare name, a pattern, a range or a list. */
export function parseExact(spec: string): PackageVersion | undefined {
  const parsed = registryVersion(spec);
  return parsed && NAME.test(parsed.name) ? parsed : undefined;
}

/** The `name@version` keys of every `packages:` section, in every document of the lockfile. */
export function lockfilePackages(text: string): Set<string> {
  const keys = new Set<string>();
  let inPackages = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\S/.test(line)) {
      inPackages = line.trimEnd() === "packages:";
      continue;
    }
    const key = inPackages ? /^ {2}(\S.*?):(?: \{\})?$/.exec(line)?.[1] : undefined;
    if (key !== undefined) keys.add(key.replace(/^'(.*)'$/, "$1"));
  }
  return keys;
}

/** The exceptions in pnpm-workspace.yaml, and why any entry is refused. */
export function readExceptions(yaml: string | undefined): { exceptions: Exception[]; problems: string[] } {
  const exceptions: Exception[] = [];
  const problems: string[] = [];
  const entries = yaml === undefined ? undefined : readTopLevelYaml(yaml).get("minimumReleaseAgeExclude");
  if (entries !== undefined && entries !== null && !Array.isArray(entries))
    problems.push(`${WORKSPACE}: minimumReleaseAgeExclude must be a list`);
  for (const entry of Array.isArray(entries) ? entries : []) {
    const spec = parseExact(entry.value);
    const advisory = ADVISORY.exec(entry.comment)?.[1];
    if (spec === undefined)
      problems.push(`${WORKSPACE}: exception "${entry.value}" must name one exact version (name@1.2.3)`);
    if (advisory === undefined)
      problems.push(
        `${WORKSPACE}: exception "${entry.value}" must name the advisory it fixes (# GHSA-... or # CVE-...)`,
      );
    if (spec !== undefined && advisory !== undefined) exceptions.push({ ...spec, advisory: advisory.toUpperCase() });
  }
  return { exceptions, problems };
}

export async function checkDependencies(ctx: Context): Promise<StepResult> {
  const head = readIfExists(path.join(ctx.root, LOCKFILE));
  const base = runSync("git", ["show", `${ctx.base}:${LOCKFILE}`], { cwd: ctx.root });
  const before = lockfilePackages(base.code === 0 ? base.stdout : "");
  const added = [...lockfilePackages(head ?? "")].filter((key) => !before.has(key)).toSorted();
  const { exceptions, problems } = readExceptions(readIfExists(path.join(ctx.root, WORKSPACE)));
  problems.push(...loosePins(ctx.root));
  const notes: string[] = [];
  const publishedAt = registryTimes(ctx);
  try {
    const refusals = await Promise.all(added.map((key) => refusal(ctx, publishedAt, key, exceptions)));
    problems.push(...refusals.filter((refused) => refused !== undefined));
    for (const exception of exceptions) {
      const published = await publishedAt(exception);
      if (published && ageMs(ctx, published) >= RELEASE_AGE_MS)
        notes.push(`exception ${exception.name}@${exception.version} is now older than 7 days: remove it`);
    }
  } catch (error) {
    problems.push(`cannot check the release ages: ${quoted(error)}`);
  }
  const summary =
    head === undefined && base.code !== 0 ? `no ${LOCKFILE}` : `${added.length} new or changed package(s)`;
  // A lockfile key and a workspace entry are the change's text: each problem shows as a visible line.
  const shown = problems.map(visibleLine);
  return problems.length > 0 ? failed("deps", summary, [...shown, ...notes]) : passed("deps", summary, notes);
}

/**
 * Each dependency of a tracked package.json whose version is neither one exact version (area dependencies: every
 * version pinned) nor a `workspace:` one, which pnpm resolves only to the workspace's own packages.
 */
function loosePins(root: string): string[] {
  const files = runOk("git", ["ls-files", "-z"], { cwd: root })
    .split("\0")
    .filter((file) => path.posix.basename(file) === "package.json");
  return files.flatMap((file) => {
    const manifest = readJsonFile(path.join(root, file));
    return ["dependencies", "devDependencies", "optionalDependencies"].flatMap((field) => {
      const listed = isRecord(manifest) ? manifest[field] : undefined;
      return Object.entries(isRecord(listed) ? listed : {})
        .filter(
          ([, version]) => typeof version !== "string" || !(VERSION.test(version) || version.startsWith("workspace:")),
        )
        .map(([name, version]) => `${file}: ${field} ${name} is ${JSON.stringify(version)}, not one exact version`);
    });
  });
}

/** Why a package that the change adds cannot stay, or undefined when it can. */
async function refusal(
  ctx: Context,
  publishedAt: PublishedAt,
  key: string,
  exceptions: Exception[],
): Promise<string | undefined> {
  const pkg = registryVersion(key);
  if (!pkg) return `${key} does not come from the registry: its release age cannot be checked`;
  const published = await publishedAt(pkg);
  if (!published) return `${key}: the registry has no publish time for it`;
  const age = ageMs(ctx, published);
  if (age >= RELEASE_AGE_MS || exceptions.some((e) => e.name === pkg.name && e.version === pkg.version))
    return undefined;
  const days = Math.floor(age / 86_400_000);
  return (
    `${key} was published ${days} day(s) ago (${published.toISOString().slice(0, 10)}); ` +
    `a dependency must be at least 7 days old, or have an exception in ${WORKSPACE} ` +
    `naming the advisory it fixes`
  );
}

function ageMs(ctx: Context, published: Date): number {
  return ctx.io.now().getTime() - published.getTime();
}

/** `name@version` split at its last `@`, when the version is exact, as the registry publishes it. */
function registryVersion(key: string): PackageVersion | undefined {
  const at = key.lastIndexOf("@");
  const version = key.slice(at + 1);
  return at > 0 && VERSION.test(version) ? { name: key.slice(0, at), version } : undefined;
}

/** Publish times from the registry, one request per package name. */
function registryTimes(ctx: Context): PublishedAt {
  const times = new Map<string, Promise<Record<string, unknown>>>();
  return async ({ name, version }) => {
    const known = times.get(name) ?? fetchTimes(ctx, name);
    times.set(name, known);
    const value = (await known)[version];
    return typeof value === "string" ? new Date(value) : undefined;
  };
}

async function fetchTimes(ctx: Context, name: string): Promise<Record<string, unknown>> {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2f")}`;
  const response = await ctx.io.fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new CliError(`${url} answered ${response.status}`);
  const body: unknown = await response.json();
  return isRecord(body) && isRecord(body["time"]) ? body["time"] : {};
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}
