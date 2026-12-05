// The secret scan of the change's commits with Betterleaks, version 1.10.1, pinned below by URL and SHA-256.
// verify fetches the binary itself, on the host and in CI alike, into a cache folder outside every repository, so
// the pin lives in one place.
//
// What a change could use to silence the scan is closed off: ignore files make the step fail, and Betterleaks is
// pointed at a fresh folder for its ignore file anyway; the repository's own config is read only with
// --unsafe-auto-load-config, which is never passed, and the config environment variables are removed. A shallow
// clone would scan part of the range without saying so, so it fails.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CliError } from "../../lib/errors.ts";
import { failure, runOk } from "../../lib/exec.ts";
import { visibleLine } from "../../lib/invisible.ts";
import { withTempDir } from "../../lib/paths.ts";
import { failed, lastLines, passed, type Context, type StepResult } from "./step.ts";

const VERSION = "1.10.1";
const RELEASE = `https://github.com/betterleaks/betterleaks/releases/download/v${VERSION}`;

/** Per `<platform>-<arch>`: the release archive, its SHA-256, and the executable's name at the archive's root. */
export const BETTERLEAKS: {
  version: string;
  assets: Record<string, { url: string; sha256: string; binary: string }>;
} = {
  version: VERSION,
  assets: {
    "linux-x64": {
      url: `${RELEASE}/betterleaks_${VERSION}_linux_x64.tar.gz`,
      sha256: "c174b42d7aa60caf58c0c3e555c0e4bed01fe6b0d99a412bce777b5af4ce913e",
      binary: "betterleaks",
    },
    "win32-x64": {
      url: `${RELEASE}/betterleaks_${VERSION}_windows_x64.zip`,
      sha256: "53d4b37635a999992fb8e1d79f8215279315cbb3b4139314289b69407e79143d",
      binary: "betterleaks.exe",
    },
  },
};

const IGNORE_FILES = [".betterleaksignore", ".gitleaksignore"];
const CONFIG_VARIABLES = ["BETTERLEAKS_CONFIG", "GITLEAKS_CONFIG", "BETTERLEAKS_CONFIG_TOML", "GITLEAKS_CONFIG_TOML"];
const FINDINGS_EXIT = 3;
const SCAN_OPTIONS = [
  "--no-banner",
  "--no-color",
  "--redact",
  "--ignore-gitleaks-allow",
  `--exit-code=${FINDINGS_EXIT}`,
  "--report-format=json",
];
const LOG_OPTIONS = "--full-history --text --no-renames --diff-filter=uxdb --diff-merges=first-parent";

/** The path of the pinned Betterleaks binary, downloaded, checked and extracted on first use. */
export async function ensureBetterleaks(ctx: Context, pin = BETTERLEAKS): Promise<string> {
  const platform = `${process.platform}-${process.arch}`;
  const asset = pin.assets[platform];
  if (!asset) throw new CliError(`Betterleaks ${pin.version} is not pinned for ${platform}`);
  const dir = path.join(ctx.cacheDir, `betterleaks-${pin.version}`);
  const binary = path.join(dir, asset.binary);
  if (existsSync(binary)) {
    // The use the cache's pruning goes by (lib/cache.ts).
    utimesSync(dir, ctx.io.now(), ctx.io.now());
    return binary;
  }

  const response = await ctx.io.fetch(asset.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new CliError(`cannot download ${asset.url}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== asset.sha256) throw new CliError(`${asset.url} has SHA-256 ${sha256}, expected ${asset.sha256}`);

  mkdirSync(ctx.cacheDir, { recursive: true });
  // In the cache folder, so that the binary is renamed into place within one volume.
  await withTempDir(
    "download-",
    async (temp) => {
      const archive = path.join(temp, path.basename(new URL(asset.url).pathname));
      writeFileSync(archive, bytes);
      // Windows' own tar reads zip archives; the GNU tar that Git Bash may put first on PATH does not.
      const tar =
        process.platform === "win32"
          ? path.join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe")
          : "tar";
      const result = await ctx.io.run(tar, ["-xf", archive, "-C", temp, asset.binary]);
      if (result.code !== 0) throw failure(`extracting ${archive}`, result);
      chmodSync(path.join(temp, asset.binary), 0o755);
      mkdirSync(dir, { recursive: true });
      renameSync(path.join(temp, asset.binary), binary);
    },
    ctx.cacheDir,
  );
  return binary;
}

export async function scanSecrets(ctx: Context): Promise<StepResult> {
  const shallow = runOk("git", ["rev-parse", "--is-shallow-repository"], { cwd: ctx.root }).trim() === "true";
  const problems = [
    ...(shallow
      ? ["the clone is shallow: the scan needs the whole history (actions/checkout with fetch-depth: 0)"]
      : []),
    ...IGNORE_FILES.filter((file) => existsSync(path.join(ctx.root, file))).map(
      (file) => `remove ${file}: a change must not be able to silence the secret scan`,
    ),
  ];
  if (problems.length > 0) return failed("secrets", "the secret scan cannot run on this checkout", problems);
  const binary = await ensureBetterleaks(ctx);
  const commits = runOk("git", ["rev-list", "--count", `${ctx.base}..HEAD`], { cwd: ctx.root }).trim();
  // Windows matches variable names in any case.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !CONFIG_VARIABLES.includes(name.toUpperCase())),
  );
  return withTempDir("honsha-secrets-", async (temp) => {
    const report = path.join(temp, "report.json");
    const emptyIgnoreDir = path.join(temp, "ignore");
    mkdirSync(emptyIgnoreDir);
    const args = [
      "git",
      ".",
      ...SCAN_OPTIONS,
      `--gitleaks-ignore-path=${emptyIgnoreDir}`,
      `--report-path=${report}`,
      `--log-opts=${LOG_OPTIONS} ${ctx.base}..HEAD`,
    ];
    const result = await ctx.io.run(binary, args, { cwd: ctx.root, env, timeoutMs: 600_000 });
    if (result.code === 0) return passed("secrets", `no secrets in ${commits} commit(s)`);
    if (result.code !== FINDINGS_EXIT)
      return failed(
        "secrets",
        `Betterleaks failed (exit ${result.code}): the scan is incomplete`,
        lastLines(result, 20),
      );
    // Where each finding is, never its value (the scan runs with --redact as well), as a visible line: a file name
    // is the change's text.
    const findings: unknown = JSON.parse(readFileSync(report, "utf8"));
    if (!Array.isArray(findings)) throw new CliError(`unexpected Betterleaks report in ${report}`);
    const places = findings.map((finding: Record<string, unknown>) => {
      const commit = typeof finding["Commit"] === "string" ? finding["Commit"].slice(0, 12) : "?";
      return visibleLine(
        `${String(finding["File"])}:${String(finding["StartLine"])} ` +
          `${String(finding["RuleID"])} (commit ${commit})`,
      );
    });
    return failed(
      "secrets",
      `${places.length} secret(s) found: revoke each one, then remove it from the history`,
      places,
    );
  });
}
