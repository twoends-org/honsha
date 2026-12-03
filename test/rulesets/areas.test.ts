// The default mapping in standards/areas.json, on paths any project may have.
import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, loadAreaMap } from "../../src/lib/areas.ts";

const map = loadAreaMap();

function areasOf(file: string): string[] {
  const result = classify([file], map);
  return [...result.areas.keys()].toSorted((a, b) => a.localeCompare(b));
}

test("the four first areas, and which are sensitive", () => {
  assert.deepEqual(Object.keys(map.areas).toSorted((a, b) => a.localeCompare(b)), ["ci-deploy", "dependencies", "input", "secrets"]);
  assert.equal(map.areas["secrets"]?.sensitive, true);
  assert.equal(map.areas["ci-deploy"]?.sensitive, true);
  assert.equal(map.areas["dependencies"]?.sensitive, false);
  assert.equal(map.areas["input"]?.sensitive, false);
});

test("secrets: env files, keys, token files and code named for secrets", () => {
  for (const file of [".env", "apps/web/.env.production", "certs/server.pem", "deploy.p12", ".ssh/id_ed25519", "config/secrets/db.json", "src/lib/credentials.ts", "client_secret.json"]) {
    assert.ok(areasOf(file).includes("secrets"), file);
  }
  assert.deepEqual(areasOf(".npmrc"), ["dependencies", "secrets"]);
  assert.deepEqual(classify(["src/lib/keyboard.ts"], map).sensitiveFiles, []);
});

test("secrets: what could silence the secret scan or stop ignoring a secret file", () => {
  for (const file of [".betterleaksignore", ".gitleaksignore", "betterleaks.toml", ".gitleaks.toml", "sub/.betterleaks.toml", ".gitignore"]) {
    assert.deepEqual(areasOf(file), ["secrets"], file);
  }
});

test("dependencies: manifests, lockfiles and the package manager's settings at any depth", () => {
  for (const file of ["package.json", "packages/core/package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".pnpmfile.cjs", "package-lock.json", "yarn.lock", "bun.lockb", ".nvmrc"]) {
    assert.ok(areasOf(file).includes("dependencies"), file);
  }
  assert.deepEqual(areasOf(".github/dependabot.yml"), ["ci-deploy", "dependencies"]);
  assert.deepEqual(areasOf("patches/left-pad@1.3.0.patch"), ["dependencies"], "pnpm's patched dependencies");
});

test("ci-deploy: workflows, the project's honsha.json, containers, infrastructure and agent settings", () => {
  for (const file of [".github/workflows/ci.yml", "honsha.json", "Dockerfile", "docker/Dockerfile.prod", "compose.yaml", "docker-compose.override.yml", "infra/main.tf", "deploy/prod.yaml", ".claude/settings.json", ".mcp.json", ".husky/pre-commit", ".claude-plugin/plugin.json", "hooks/hooks.json"]) {
    assert.ok(areasOf(file).includes("ci-deploy"), file);
  }
  assert.deepEqual(areasOf("fixtures/honsha.json"), [], "only the root honsha.json configures verify");
  assert.deepEqual(areasOf("src/hooks/hooks.json"), [], "only a plugin's own hooks file wires hooks");
});

test("input: request handlers by their usual folders", () => {
  for (const file of ["src/api/users.ts", "app/routes/login.tsx", "server/middleware/auth.ts", "src/webhooks/stripe.ts"]) {
    assert.deepEqual(areasOf(file), ["input"], file);
  }
  assert.deepEqual(areasOf("src/lib/api-client.ts"), [], "a file name is not a folder");
});

test("the typescript stack: sources and tsconfig files, not JavaScript", () => {
  const files = ["src/a.ts", "src/b.tsx", "scripts/c.mts", "d.cts", "types/e.d.ts", "tsconfig.json", "tsconfig.build.json", "f.js", "package.json"];
  assert.deepEqual(classify(files, map).stacks.get("typescript"), files.slice(0, 7));
});
