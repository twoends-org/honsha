// `node scripts/probe.ts <owner>/<repo>`: confirms on a throwaway repository that GitHub enforces the boundary of
// design §14 (at O1 on a public repository, at O2 on a private one), and prints a checklist.
//
// The person runs it in a terminal of their own, outside Claude Code: it needs the agent's token (GH_TOKEN) and the
// person's own gh login at once, and no Claude session may hold either. The agent's steps use GH_TOKEN; the
// person's steps (environment, approval, final check) use their gh login. scripts/probe/flow.ts has the sequence.
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { CliError, EXIT, usageError } from "../src/lib/errors.ts";
import { run } from "../src/lib/exec.ts";
import { withTempDir } from "../src/lib/paths.ts";
import { formatChecklist } from "./probe/checks.ts";
import { probe, type Io } from "./probe/flow.ts";
import { agentEnv, gitEnv, personEnv } from "./probe/identity.ts";

export const USAGE = `usage: node scripts/probe.ts <owner>/<repo>

Run it in a terminal of your own, outside Claude Code, against a throwaway repository whose default branch has the
kit's ruleset without the names check (README.md, "Probe it"). Set GH_TOKEN to the agent's token in that terminal
only, without writing it into your shell history; your own steps use your own gh login. Close the terminal afterwards.
`;

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** The repository, after the checks that keep both credentials out of any Claude session. */
export function checkStart(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  interactive: boolean,
): { repo: string; token: string } {
  if (args.length !== 1 || !REPO.test(args[0] ?? "")) throw usageError(USAGE);
  // Claude Code sets CLAUDECODE in the commands it runs.
  if ((env["CLAUDECODE"] ?? "") !== "")
    throw new CliError(
      "run the probe in a terminal of your own, outside Claude Code: it handles the agent's token and your login",
    );
  if (!interactive) throw new CliError("the probe asks you questions: run it in an interactive terminal");
  const token = env["GH_TOKEN"]?.trim() ?? "";
  if (token === "") throw new CliError("set GH_TOKEN to the agent account's token in this terminal first");
  return { repo: args[0] ?? "", token };
}

function realIo(token: string, clone: string, ask: (question: string) => Promise<string>): Io {
  const asAgent = agentEnv(process.env, token);
  const asPerson = personEnv(process.env);
  const forGit = gitEnv(process.env, token);
  return {
    gh: (who, args, input) =>
      run("gh", args, {
        env: who === "agent" ? asAgent : asPerson,
        timeoutMs: 120_000,
        ...(input === undefined ? {} : { input }),
      }),
    git: (args) => run("git", args, { cwd: clone, env: forGit, timeoutMs: 300_000 }),
    write: (file, content) => {
      const full = path.join(clone, ...file.split("/"));
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    },
    ask: async (question) => /^y(es)?$/i.test((await ask(`${question} [y/N] `)).trim()),
    say: (text) => process.stdout.write(`${text}\n`),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

async function main(args: string[]): Promise<number> {
  const { repo, token } = checkStart(args, process.env, process.stdin.isTTY);
  const options = {
    repo,
    id: new Date().toISOString().replace(/\D/g, "").slice(0, 14),
    secret: randomBytes(24).toString("hex"),
    pollMs: 10_000,
    runTries: 90,
    reviewTries: 6,
  };
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await withTempDir("honsha-probe-", async (clone) => {
      const { setup, results } = await probe(
        options,
        realIo(token, clone, (question) => lines.question(question)),
      );
      const checklist = formatChecklist(
        `\nHonsha probe of ${setup.repo} (${setup.visibility}), agent ${setup.agent}, person ${setup.person}:`,
        results,
      );
      process.stdout.write(`${checklist.text}Close this terminal: it holds the agent's token.\n`);
      return checklist.ok ? EXIT.ok : EXIT.failed;
    });
  } finally {
    lines.close();
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    process.stderr.write(`probe: ${error.message}\n`);
    process.exitCode = error.code;
  }
}
