// The files that gitleaks passes over by their names, where its own list is in force: a secret written in one would go
// unsaid. What the commits add to them is given to gitleaks as files that a number names, and each finding its file again.

import { randomUUID } from "node:crypto";
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { addedTo } from "../../base/text.ts";

/**
 * As its config/gitleaks.toml had them at 8.30.1, and with `zip`, which it had before 8.27. They hold in any capitals:
 * gitleaks makes one pattern of them all, where the first `(?i)` holds for each that comes after it, and so for all but
 * the name of its own configuration. `pre-commit` holds the same two texts, and reads them with awk: so no sign in them
 * stands behind a backslash.
 */
export const PASSED_OVER =
  "[.](bmp|gif|jpe?g|png|svg|tiff?|eot|[ot]tf|woff2?|docx?|xlsx?|pdf|bin|socket|vsidx|v2|suo|wsuo|.dll|pdb|exe|gltf|zip|gem)$|gitleaks[.]toml|go[.](mod|sum|work([.]sum)?)$|(^|/)vendor/(modules[.]txt$|(github[.]com|golang[.]org/x|google[.]golang[.]org|gopkg[.]in|istio[.]io|(sigs[.])?k8s[.]io|bundle|ruby)(/|$))|(^|/)(gradlew([.]bat)?|gradle[.]lockfile|mvnw([.]cmd)?|[.]mvn/wrapper/mavenwrapperdownloader[.]java|javascript[.]json|[.]git|deno[.]lock|npm-shrinkwrap[.]json|package-lock[.]json|pnpm-lock[.]yaml|yarn[.]lock|pipfile[.]lock|poetry[.]lock)$|(^|/)(node_modules|bower_components|(v?env|virtualenv)/lib(64)?|lib(64)?/python[23]([.][0-9][0-9]?)+|python/[23]([.][0-9][0-9]?)+/lib(64)?|[a-z0-9_.]+-[0-9.]+[.]dist-info)(/|$)|(^|/)(angular|bootstrap|jquery(-?ui)?|plotly|swagger-?ui)[a-z0-9.-]*[.]js([.]map)?$|verification-metadata[.]xml|database.refactorlog";

/**
 * Of those, what is read by no scan: the configuration of gitleaks, whose entries hold the values that they let through,
 * and the sums of Go, which its rules take for secrets by the dozen.
 */
export const LEFT_OUT = "(^|/)([.]?gitleaks[.]toml|go([.]work)?[.]sum)$";

const passedOver = new RegExp(PASSED_OVER, "ius");
const leftOut = new RegExp(LEFT_OUT, "iu");

/** What a commit adds to a file, whose number is its place among the others, from 1. */
interface Added {
  file: string;
  commit: string;
}

const READ_AT_ONCE = 1024 * 1024;

/** So many lines are held before they are written, since each write takes long. */
const HELD_LINES = 100_000;

/** Each with the LF that ends it. */
function* linesOf(file: string, atOnce: number): Generator<Buffer> {
  const opened = openSync(file, "r");
  try {
    let begun: Buffer[] = [];
    for (;;) {
      const chunk = Buffer.allocUnsafe(atOnce);
      const read = chunk.subarray(0, readSync(opened, chunk));
      if (read.length === 0) return;
      let from = 0;
      for (let end = read.indexOf("\n"); end !== -1; end = read.indexOf("\n", from)) {
        const last = read.subarray(from, end + 1);
        yield begun.length === 0 ? last : Buffer.concat([...begun, last]);
        begun = [];
        from = end + 1;
      }
      begun.push(read.subarray(from));
    }
  } finally {
    closeSync(opened);
  }
}

/** The branch of a folder apart whose one commit adds each file of a number. */
export const ADDED = "refs/heads/added";

/**
 * The number, with the last part of the file's name behind it, since some of gitleaks's rules hold for some names alone,
 * as the one for a Secret of Kubernetes for `.yaml`. That goes where gitleaks passes over the name all the same, as over
 * an image's. A sign that git would quote gives way.
 */
function numbered(number: number, file: string): string {
  const name = `${number}-${file.slice(file.lastIndexOf("/") + 1).replaceAll(/[^\w.-]/g, "_")}`;
  return passedOver.test(name) ? String(number) : name;
}

/**
 * Of the patches in a file, each after a line `commit <hash>`, writes for `git fast-import` the lines that they add to
 * those files, and gives these in the order of their numbers.
 */
export function writeAdded(patches: string, stream: string, atOnce = READ_AT_ONCE): Added[] {
  const files: Added[] = [];
  const out = openSync(stream, "w");
  // It ends each text: no commit can hold it.
  const end = randomUUID();
  let [commit, file, held] = ["", "", [] as Buffer[]];
  let [isTaken, isOpen] = [false, false];
  // Before the first `@@` of a file a line is git's own, and after it one is the file's, whatever it says.
  let isGits = true;
  const write = (): void => {
    writeSync(out, Buffer.concat(held));
    held = [];
  };
  const add = (line: Buffer): void => {
    if (!isOpen) {
      if (files.push({ file, commit }) === 1) writeSync(out, `commit ${ADDED}\ncommitter honsha <> 0 +0000\ndata 0\n`);
      held.push(Buffer.from(`M 100644 inline ${numbered(files.length, file)}\ndata <<${end}\n`));
      isOpen = true;
    }
    if (held.push(line) >= HELD_LINES) write();
  };
  const close = (): void => {
    if (!isOpen) return;
    held.push(Buffer.from(`${end}\n`));
    write();
    isOpen = false;
  };
  try {
    for (const line of linesOf(patches, atOnce)) {
      const sign = String.fromCharCode(line[0] ?? 0);
      if (sign === "+" && isGits) {
        file = addedTo(line.toString("utf8", 0, line.length - 1)) ?? "";
        isTaken = passedOver.test(file) && !leftOut.test(file);
      } else if (sign === "+" && isTaken) add(line.subarray(1));
      else if (sign === "@") isGits = false;
      else if (sign === "d" || sign === "c") {
        close();
        isGits = true;
        if (sign === "c") commit = line.toString("latin1").slice("commit ".length).trim();
      }
    }
    close();
  } finally {
    closeSync(out);
  }
  return files;
}

/** Gives each finding in those files its own and its commit, and leaves what holds of the number alone. */
export function placed(findings: unknown[], files: Added[]): unknown[] {
  return findings.map((finding) => {
    const { RuleID, Description, Match, File: name } = finding as Record<string, unknown>;
    const { file, commit } = files[Number.parseInt(String(name), 10) - 1] ?? { file: "", commit: "" };
    return { RuleID, Description, Match, File: file, Commit: commit };
  });
}
