import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { BETTERLEAKS, ensureBetterleaks, scanSecrets } from "../../../src/commands/verify/secrets.ts";
import type { Context, Io } from "../../../src/commands/verify/step.ts";
import { run, runOk } from "../../../src/lib/exec.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../../helpers/repo.ts";
import { fakeIo, result, testContext } from "./fixtures.ts";

const BINARY = process.platform === "win32" ? "betterleaks.exe" : "betterleaks";
const KEY = `${process.platform}-${process.arch}`;

/** A pin for this platform whose archive is built here with the system tar. */
function fakePin(t: TestContext): { pin: typeof BETTERLEAKS; bytes: Buffer } {
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, BINARY), "fake binary");
  const archive = path.join(dir, process.platform === "win32" ? "a.zip" : "a.tar.gz");
  if (process.platform === "win32") {
    runOk(path.join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", archive, "-C", dir, BINARY]);
  } else {
    runOk("tar", ["-czf", archive, "-C", dir, BINARY]);
  }
  const bytes = readFileSync(archive);
  const asset = { url: `https://example.org/${path.basename(archive)}`, sha256: sha256(bytes), binary: BINARY };
  return { pin: { version: "0.0.1", assets: { [KEY]: asset } }, bytes };
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Puts a binary in the cache so that the scan runs it without downloading. */
function cachedBinary(ctx: Context): string {
  const asset = BETTERLEAKS.assets[KEY];
  const dir = path.join(ctx.cacheDir, `betterleaks-${BETTERLEAKS.version}`);
  mkdirSync(dir, { recursive: true });
  const binary = path.join(dir, asset?.binary ?? BINARY);
  writeFileSync(binary, "");
  return binary;
}

function changeWithCommit(t: TestContext): { repo: TestRepo; base: string } {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "creds.txt": "nothing here\n" });
  return { repo, base };
}

test("the pinned archive is downloaded, checked against its SHA-256 and extracted into the cache", async (t) => {
  const { pin, bytes } = fakePin(t);
  const io = fakeIo({ fetch: () => Promise.resolve(new Response(new Uint8Array(bytes))), run });
  const ctx = testContext(t, makeTempDir(t), "HEAD", { io });
  const binary = await ensureBetterleaks(ctx, pin);
  assert.equal(binary, path.join(ctx.cacheDir, "betterleaks-0.0.1", BINARY));
  assert.equal(readFileSync(binary, "utf8"), "fake binary");

  // Each use touches the folder, which the cache's pruning goes by (lib/cache.ts).
  const folder = path.dirname(binary);
  utimesSync(folder, 1_000_000, 1_000_000);
  await ensureBetterleaks(ctx, pin);
  assert.equal(io.calls.filter((call) => call.kind === "fetch").length, 1, "the second call uses the cache");
  assert.ok(Math.abs(statSync(folder).mtimeMs - ctx.io.now().getTime()) < 1_000, "the second call touches the folder");
});

test("an archive with another hash is refused and nothing is cached", async (t) => {
  const { pin } = fakePin(t);
  const io = fakeIo({ fetch: () => Promise.resolve(new Response("tampered")) });
  const ctx = testContext(t, makeTempDir(t), "HEAD", { io });
  await assert.rejects(ensureBetterleaks(ctx, pin), /has SHA-256 [0-9a-f]{64}, expected/);
  assert.equal(existsSync(path.join(ctx.cacheDir, "betterleaks-0.0.1")), false);
});

test("a platform without a pin is a clear error", async (t) => {
  const ctx = testContext(t, makeTempDir(t), "HEAD");
  await assert.rejects(ensureBetterleaks(ctx, { version: "0.0.1", assets: {} }), new RegExp(`0.0.1 is not pinned for ${KEY}$`));
});

test("the pinned assets match the decided version and hashes", () => {
  assert.equal(BETTERLEAKS.version, "1.10.1");
  assert.equal(BETTERLEAKS.assets["linux-x64"]?.sha256, "c174b42d7aa60caf58c0c3e555c0e4bed01fe6b0d99a412bce777b5af4ce913e");
  assert.equal(BETTERLEAKS.assets["win32-x64"]?.sha256, "53d4b37635a999992fb8e1d79f8215279315cbb3b4139314289b69407e79143d");
});

test("the scan covers base..HEAD, cannot be silenced, and passes when Betterleaks finds nothing", async (t) => {
  const { repo, base } = changeWithCommit(t);
  let env: NodeJS.ProcessEnv | undefined;
  const io = fakeIo({
    run: (_file, _args, options) => {
      env = options?.env;
      return Promise.resolve(result(0));
    },
  });
  const ctx = testContext(t, repo.dir, base, { io });
  const binary = cachedBinary(ctx);
  // Windows matches variable names in any case.
  process.env["Gitleaks_Config"] = "/elsewhere/config.toml";
  t.after(() => delete process.env["Gitleaks_Config"]);

  const outcome = await scanSecrets(ctx);
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.summary, "no secrets in 1 commit(s)");
  const call = io.calls[0];
  assert.equal(call?.file, binary);
  assert.equal(call?.options?.cwd, repo.dir);
  assert.ok(call?.args.includes("--ignore-gitleaks-allow"));
  assert.ok(call?.args.includes("--redact"));
  assert.ok(!call?.args.some((arg) => arg.includes("unsafe-auto-load-config")));
  assert.ok(call?.args.some((arg) => arg.startsWith("--gitleaks-ignore-path=")));
  assert.equal(
    call?.args.at(-1),
    `--log-opts=--full-history --text --no-renames --diff-filter=uxdb --diff-merges=first-parent ${base}..HEAD`,
  );
  assert.deepEqual(Object.keys(env ?? {}).filter((name) => /^gitleaks_config$/i.test(name)), []);
  assert.notEqual(env?.["PATH"] ?? env?.["Path"], undefined, "the rest of the environment stays");
});

test("findings are listed by place, never by value", async (t) => {
  const { repo, base } = changeWithCommit(t);
  const io = fakeIo({
    run: (_file, args) => {
      const report = args.find((arg) => arg.startsWith("--report-path="))?.slice("--report-path=".length) ?? "";
      const finding = { RuleID: "aws-access-token", File: "creds.txt", StartLine: 3, Commit: "a".repeat(40), Secret: "REDACTED" };
      writeFileSync(report, JSON.stringify([finding]));
      return Promise.resolve(result(3));
    },
  });
  const ctx = testContext(t, repo.dir, base, { io });
  cachedBinary(ctx);
  const outcome = await scanSecrets(ctx);
  assert.equal(outcome.status, "failed");
  assert.deepEqual(outcome.details, [`creds.txt:3 aws-access-token (commit ${"a".repeat(12)})`]);
});

test("a finding's place is a visible line: escapes and control characters in a file name or rule leave it, counted", async (t) => {
  const { repo, base } = changeWithCommit(t);
  const io = fakeIo({
    run: (_file, args) => {
      const report = args.find((arg) => arg.startsWith("--report-path=")) ?? "";
      const finding = { RuleID: "aws\u0007-token", File: "creds\u001b[8m\n.txt", StartLine: 3, Commit: "a".repeat(40) };
      writeFileSync(report.slice("--report-path=".length), JSON.stringify([finding]));
      return Promise.resolve(result(3));
    },
  });
  const ctx = testContext(t, repo.dir, base, { io });
  cachedBinary(ctx);
  const outcome = await scanSecrets(ctx);
  assert.deepEqual(outcome.details, [`creds .txt:3 aws-token (commit ${"a".repeat(12)}) (control or invisible characters removed: 5)`]);
});

test("a scan that stops part way fails", async (t) => {
  const { repo, base } = changeWithCommit(t);
  const io = fakeIo({ run: () => Promise.resolve(result(1, "", "partial scan completed")) });
  const ctx = testContext(t, repo.dir, base, { io });
  cachedBinary(ctx);
  const outcome = await scanSecrets(ctx);
  assert.equal(outcome.status, "failed");
  assert.match(outcome.summary, /exit 1\): the scan is incomplete/);
});

test("an ignore file or a shallow clone fails before any scan", async (t) => {
  const { repo, base } = changeWithCommit(t);
  repo.commit({ ".gitleaksignore": "creds.txt:aws-access-token:1\n" });
  const io = fakeIo();
  const withIgnore = await scanSecrets(testContext(t, repo.dir, base, { io }));
  assert.equal(withIgnore.status, "failed");
  assert.match(withIgnore.details[0] ?? "", /remove \.gitleaksignore/);

  const shallow = path.join(makeTempDir(t), "shallow");
  runOk("git", ["clone", "--quiet", "--depth", "1", `file://${repo.dir.replace(/\\/g, "/")}`, shallow]);
  const outcome = await scanSecrets(testContext(t, shallow, "HEAD", { io }));
  assert.match(outcome.details[0] ?? "", /the clone is shallow/);
  assert.equal(io.calls.length, 0);
});

// Downloads the real Betterleaks and scans a planted key: HONSHA_LIVE_BETTERLEAKS=1 to run it.
test("live: the pinned Betterleaks finds a planted key in the range", { skip: process.env["HONSHA_LIVE_BETTERLEAKS"] !== "1" }, async (t) => {
  const repo = makeRepo(t);
  const base = repo.git("rev-parse", "HEAD").trim();
  // Made at run time: a key written in this file would fail the kit's own secret scan.
  const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
  repo.commit({ "key.pem": key });
  repo.commit({ "key.pem": "removed\n" });
  const io: Io = { ...fakeIo({ run, fetch: (url, init) => fetch(url, init) }) };
  const ctx = testContext(t, repo.dir, base, { io, cacheDir: makeTempDir(t) });
  const outcome = await scanSecrets(ctx);
  assert.equal(outcome.status, "failed", outcome.details.join("\n"));
  assert.match(outcome.details[0] ?? "", /^key\.pem:1 private-key \(commit [0-9a-f]{12}\)$/);
  const body = key.split("\n")[1] ?? "";
  assert.ok(body.length > 20 && !outcome.details.join("\n").includes(body));
});
