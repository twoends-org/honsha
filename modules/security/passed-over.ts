// What gitleaks does not see by itself: the files that it passes over by their names, where its own list is in force, the
// lines that hold a NUL, as those in UTF-16, and the texts that git takes for binary. A secret written there would go
// unsaid. What the commits add of these is given to gitleaks as files that a number names, and each finding its file again.

import { randomUUID } from "node:crypto";
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { join } from "node:path";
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
export interface Added {
  file: string;
  commit: string;
}

const READ_AT_ONCE = 1024 * 1024;

/** So many lines are held before they are written, since each write takes long. */
const HELD_LINES = 100_000;

function* piecesOf(file: string, atOnce: number): Generator<Buffer> {
  const opened = openSync(file, "r");
  try {
    for (;;) {
      const piece = Buffer.allocUnsafe(atOnce);
      const read = readSync(opened, piece);
      if (read === 0) return;
      yield piece.subarray(0, read);
    }
  } finally {
    closeSync(opened);
  }
}

/** Each with the LF that ends it. */
function* linesOf(pieces: Iterable<Buffer>): Generator<Buffer> {
  let begun: Buffer[] = [];
  for (const piece of pieces) {
    let from = 0;
    for (let end = piece.indexOf("\n"); end !== -1; end = piece.indexOf("\n", from)) {
      const last = piece.subarray(from, end + 1);
      yield begun.length === 0 ? last : Buffer.concat([...begun, last]);
      begun = [];
      from = end + 1;
    }
    begun.push(piece.subarray(from));
  }
}

/** Under it stand the branches of a folder apart that hold these files, one for each of `readingsOf`. */
export const ADDED = "added";

/**
 * The number, with the last part of the file's name behind it, since some of gitleaks's rules hold for some names alone,
 * as the one for a Secret of Kubernetes for `.yaml`. That goes where gitleaks passes over the name all the same, as over
 * an image's. A sign that git would quote gives way.
 */
function numbered(number: number, file: string): string {
  const name = `${number}-${file.slice(file.lastIndexOf("/") + 1).replaceAll(/[^\w.-]/g, "_")}`;
  return passedOver.test(name) ? String(number) : name;
}

const SPACE = 0x20;
const LF = 0x0a;

/** A line without its NULs, as one order of UTF-16 has it, with a space where a part in that order meets another. */
function readIn(line: Buffer, isNulFirst: boolean): Buffer {
  const [read, end] = [Buffer.allocUnsafe(2 * line.length), line.length - 1];
  let [at, to, wasPair, isParted] = [0, 0, false, false];
  while (at < end) {
    const isPair = at + 1 < end && (line[at] === 0) === isNulFirst && (line[at + 1] === 0) !== isNulFirst;
    if (isPair !== wasPair) isParted = to > 0;
    const sign = line[isPair && isNulFirst ? at + 1 : at] ?? 0;
    if (sign !== 0) {
      if (isParted) read[to++] = SPACE;
      read[to++] = sign;
      isParted = false;
    }
    at += isPair ? 2 : 1;
    wasPair = isPair;
  }
  read[to++] = LF;
  return read.subarray(0, to);
}

/**
 * Where a line in UTF-16 stands beside another kind, a key may end or begin where they meet, and only the order of the
 * bytes tells where: so it is read in either order, and once more with a space for each NUL. Each reading goes in a file
 * of its own, since one of gitleaks's rules counts the signs between two lines, and it hides the secret as the rule
 * found it alone.
 */
function readingsOf(line: Buffer): Buffer[] {
  if (!line.includes(0)) return [line];
  const [low, high] = [readIn(line, false), readIn(line, true)];
  return low.equals(high) ? [low] : [low, high, Buffer.from(line.map((byte) => byte || SPACE))];
}

/**
 * Git takes for binary what holds a NUL in its first 8000 bytes, as a text with a line in UTF-16, and with it the text
 * that takes the place of such a file. What is no text holds three in a row there, as UTF-16 never does, and only its
 * lines with four letters of UTF-16 are read.
 */
const isText = (content: Buffer): boolean => !content.subarray(0, 8000).includes("\0\0\0");
const holdsLetters = (line: Buffer): boolean => /([\t -~]\0){4}/.test(line.toString("latin1"));

/** With no rename the two names of a line `diff --git` are the same, which alone tells where a space parts them. */
function namedTwice(line: string): string {
  const both = line.slice("diff --git ".length);
  return addedTo(`+++ ${both.slice((both.length + 1) / 2)}`) ?? "";
}

/**
 * Of the patches in a file, each after a line `commit <hash>`, writes in `streams` for `git fast-import` what gitleaks
 * does not see by itself, and gives the files that it is of in the order of their numbers. `contentsOf` gives by its hash
 * what git takes for binary, or null where it is too large, and `unread` names these.
 */
export function writeAdded(
  patches: string,
  folder: string,
  contentsOf: (hashes: string[]) => Iterable<Buffer | null>,
  atOnce = READ_AT_ONCE,
): { files: Added[]; unread: Added[]; streams: string[] } {
  const files: Added[] = [];
  const unread: Added[] = [];
  const binaries: (Added & { hash: string })[] = [];
  const streams: { path: string; out: number; held: Buffer[]; isOpen: boolean }[] = [];
  // It ends each text: no commit can hold it.
  const end = randomUUID();
  let [commit, file, hash] = ["", "", ""];
  let [isRead, isShown, isWhole] = [false, true, false];
  // Before the first `@@` of a file a line is git's own, and after it one is the file's, whatever it says.
  let isGits = true;
  const streamOf = (reading: number): (typeof streams)[number] => {
    const path = join(folder, `stream.${reading}`);
    const begun = Buffer.from(`commit refs/heads/${ADDED}/${reading}\ncommitter honsha <> 0 +0000\ndata 0\n`);
    return (streams[reading] ??= { path, out: openSync(path, "w"), held: [begun], isOpen: false });
  };
  const write = (stream: (typeof streams)[number]): void => {
    writeSync(stream.out, Buffer.concat(stream.held));
    stream.held = [];
  };
  const add = (line: Buffer): void => {
    if (!isWhole && !(line.includes(0) && (isShown || holdsLetters(line)))) return;
    for (const [at, reading] of readingsOf(line).entries()) {
      const stream = streamOf(at);
      if (!stream.isOpen) {
        if (at === 0) files.push({ file, commit });
        stream.held.push(Buffer.from(`M 100644 inline ${numbered(files.length, file)}\ndata <<${end}\n`));
        stream.isOpen = true;
      }
      if (stream.held.push(reading) >= HELD_LINES) write(stream);
    }
  };
  const close = (): void => {
    for (const stream of streams.filter(({ isOpen }) => isOpen)) {
      stream.held.push(Buffer.from(`${end}\n`));
      write(stream);
      stream.isOpen = false;
    }
  };
  try {
    for (const line of linesOf(piecesOf(patches, atOnce))) {
      const sign = String.fromCharCode(line[0] ?? 0);
      if (sign === "+" && isGits) {
        file = addedTo(line.toString("utf8", 0, line.length - 1)) ?? "";
        isRead = !leftOut.test(file);
        isWhole = passedOver.test(file);
      } else if (sign === "+" && isRead) add(line.subarray(1));
      else if (sign === "@") isGits = false;
      else if (sign === "i") hash = /\.\.([0-9a-f]+)/.exec(line.toString("latin1"))?.[1] ?? "";
      else if (sign === "B") {
        if (!/^0+$/.test(hash) && !leftOut.test(file)) binaries.push({ file, commit, hash });
      } else if (sign === "d" || sign === "c") {
        close();
        isGits = true;
        const said = line.toString("utf8", 0, line.length - 1);
        if (sign === "c") commit = said.slice("commit ".length);
        else if (said.startsWith("diff ")) file = namedTwice(said);
      }
    }
    close();
    isShown = false;
    let at = 0;
    for (const content of contentsOf(binaries.map((each) => each.hash))) {
      ({ file, commit } = binaries[at++] ?? { file, commit });
      if (content === null) {
        unread.push({ file, commit });
        continue;
      }
      isWhole = isText(content);
      for (const line of linesOf([content, Buffer.from("\n")])) add(line);
      close();
    }
  } finally {
    for (const { out } of streams) closeSync(out);
  }
  return { files, unread, streams: streams.map(({ path }) => path) };
}

/** Gives each finding in those files its own and its commit, and leaves what holds of the number alone. */
export function placed(findings: unknown[], files: Added[]): unknown[] {
  return findings.map((finding) => {
    const { RuleID, Description, Match, File: name } = finding as Record<string, unknown>;
    const { file, commit } = files[Number.parseInt(String(name), 10) - 1] ?? { file: "", commit: "" };
    return { RuleID, Description, Match, File: file, Commit: commit };
  });
}
