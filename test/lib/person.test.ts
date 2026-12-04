import assert from "node:assert/strict";
import { test } from "node:test";
import { CliError } from "../../src/lib/errors.ts";
import type { GhRunner } from "../../src/lib/gh.ts";
import { isPerson, people } from "../../src/lib/person.ts";
import { quoted } from "../../src/lib/quoted.ts";

const answer = (code: number, stdout: string, stderr = ""): ReturnType<GhRunner> =>
  Promise.resolve({ code, stdout, stderr, timedOut: false });

/** The error says `message`, and holds no control or invisible character. */
const says = (message: string) => (error: unknown): boolean =>
  error instanceof CliError && error.message === message && !/[\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(error.message);

test("an error that embeds gh's answer quotes it: one line, without control or invisible characters", async () => {
  const login = "evil​\u001b[2Jbot";
  const odd: GhRunner = (args) => (args[1] === "user" ? answer(0, "agent-bot\n") : answer(0, `owner-a\n${login}\n`));
  await assert.rejects(people(odd, "org/kit"), says(`gh api: org/kit's admins include a login GitHub would not issue: ${quoted(login)}`));

  const said = "HTTP 502\u0007: bad​ gateway";
  const failing: GhRunner = () => answer(1, "", `${said}\nmore`);
  await assert.rejects(people(failing, "org/kit"), says(`gh api user failed (exit 1): ${quoted(said)}`));
  const who = "owner​-a";
  await assert.rejects(
    isPerson(failing, "org/kit", who, "agent-bot"),
    says(`gh api for ${quoted(who)}'s permission on org/kit failed (exit 1): ${quoted(said)}`),
  );
});
