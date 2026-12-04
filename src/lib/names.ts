// No personal name reaches a public repository (core, "Personal data"; design §15). The list is private, so nothing
// here prints a name: a hit is reported by its place only, with any name in that place masked.
//
// On a host the list is generated, so that a project is covered as soon as it exists: the owner and the name of every
// repository the signed-in gh account can reach, plus names.txt in the host folder for the names that no repository
// carries (the person, clients). names.txt holds one name per line; blank and `#` lines are ignored; `!word` drops a
// generated name that is a common word. The login gh runs as, the agent's, is never in the list: every commit the
// agent makes carries it, so a list that held it would fail every change. In CI the list is the HONSHA_NAMES
// variable, from an environment secret that the person stores by hand from `names --list`.
// The repository under scan never counts its own owner and name: they are public as its address.
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CliError } from "./errors.ts";
import { MAX_BUFFER, runOk } from "./exec.ts";
import { ghOk, type GhRunner } from "./gh.ts";
import { isRecord, readJsonFileIfExists } from "./json.ts";
import { agentLogin } from "./person.ts";

export const NAMES_FILE = "names.txt";
/**
 * What `names --list` last printed, as a fingerprint, and when: in the host folder, beside names.txt. Like names.txt,
 * it is trusted host state: whoever can write there could empty the list itself, which hiding doctor's report is less
 * than.
 */
const PRINTED_FILE = "names-printed.json";

export function parseNames(text: string): { names: string[]; drops: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  return {
    names: lines.filter((line) => !line.startsWith("!")),
    drops: lines.filter((line) => line.startsWith("!")).map((line) => line.slice(1).trim()),
  };
}

/** The host's list. Without names.txt there is no list, and the scan refuses rather than pass. */
export async function hostNames(gh: GhRunner, hostDir: string): Promise<string[]> {
  const file = path.join(hostDir, NAMES_FILE);
  if (!existsSync(file))
    throw new CliError(
      `no names list on this host: the person creates ${file}, one name per line: ` +
        `their own, their clients', any name that no repository carries`,
    );
  const { names, drops } = parseNames(readFileSync(file, "utf8"));
  const repos = await ghOk(gh, ["api", "--paginate", "user/repos?per_page=100", "--jq", ".[].full_name"]);
  const agent = await agentLogin(gh);
  const dropped = new Set(drops.map((name) => name.toLowerCase()));
  const generated = repos
    .split(/\s+/)
    .flatMap((repo) => repo.split("/"))
    .filter((name) => name !== "" && !dropped.has(name.toLowerCase()));
  return [...new Set([...names, ...generated])].filter((name) => name.toLowerCase() !== agent);
}

/** What the scan matches, whatever the order or the case. */
function fingerprint(names: readonly string[]): string {
  return createHash("sha256")
    .update([...new Set(names.map((name) => name.toLowerCase()))].toSorted().join("\n"))
    .digest("hex");
}

/**
 * `names --list` records the list before it prints it, for ciListBehind: its fingerprint, and GitHub's time (the Date
 * header of an answer), which the secret's time is compared with. A call to the rate limit's endpoint does not count
 * against the rate limit.
 */
export async function recordPrinted(gh: GhRunner, hostDir: string, names: readonly string[]): Promise<void> {
  const headers = await ghOk(gh, ["api", "--include", "rate_limit", "--jq", ".rate.reset"]);
  const at = new Date((/^date:(.*)$/im.exec(headers)?.[1] ?? "").trim());
  if (Number.isNaN(at.getTime()))
    throw new CliError("GitHub's answer has no readable Date header: the list's print cannot be recorded");
  writeFileSync(
    path.join(hostDir, PRINTED_FILE),
    `${JSON.stringify({ fingerprint: fingerprint(names), at: at.toISOString() })}\n`,
  );
}

/**
 * Why HONSHA_NAMES, the CI list stored in `repo`, may not be the host's list; undefined when it is. The secret's value
 * cannot be read, and the run logs of a public repository are public, so CI shows nothing of the list: the host
 * compares two of GitHub's times. The secret holds the host's list when the list `--list` last printed is the host's
 * list now, and the secret was stored after that print. Storing anything else than the last print is not detected.
 */
export async function ciListBehind(gh: GhRunner, hostDir: string, repo: string): Promise<string | undefined> {
  const printed = readJsonFileIfExists(path.join(hostDir, PRINTED_FILE));
  if (!isRecord(printed) || printed["fingerprint"] !== fingerprint(await hostNames(gh, hostDir))) {
    return "this host's list changed since `honsha names --list` last printed it";
  }
  // GitHub returns a secret's name and times, never its value, to a collaborator with the `repo` scope (REST docs, "Get
  // an environment secret"); the agent's write access suffices (run as the agent on the kit, 2026-12-04).
  const stored = await ghOk(gh, [
    "api",
    `repos/${repo}/environments/names/secrets/HONSHA_NAMES`,
    "--jq",
    ".updated_at",
  ]);
  // An unreadable time compares as false, and so reports.
  return Date.parse(stored.trim()) >= Date.parse(String(printed["at"]))
    ? undefined
    : "the list was printed after HONSHA_NAMES was last stored";
}

/** The list in CI, from the environment secret. An empty one fails: the scan must not pass by being skipped. */
export function ciNames(env: NodeJS.ProcessEnv): string[] {
  const { names } = parseNames(env["HONSHA_NAMES"] ?? "");
  if (names.length === 0)
    throw new CliError("no names list: HONSHA_NAMES is empty, and CI fails closed (the environment `names` holds it)");
  return names;
}

/** The list without the scanned repository's own owner and name (owner/name). */
export function withoutRepo(names: readonly string[], repo: string): string[] {
  const own = new Set(repo.toLowerCase().split("/"));
  return names.filter((name) => !own.has(name.toLowerCase()));
}

/**
 * Where the names occur in `text`, as whole words and ignoring case. A camelCase, `_` or `-` join is a word break,
 * so "acme" is found in "acmeClient" and "acme_x" but not in "acmes".
 */
export function nameSpans(text: string, names: readonly string[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const name of names) {
    for (const match of text.matchAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"))) {
      const end = match.index + match[0].length;
      if (wordStart(text, match.index) && !/[\p{Ll}\p{N}]/u.test(text[end] ?? " ")) spans.push([match.index, end]);
    }
  }
  return spans;
}

function wordStart(text: string, at: number): boolean {
  const before = text[at - 1] ?? " ";
  return !/[\p{L}\p{N}]/u.test(before) || (/\p{Ll}/u.test(before) && /\p{Lu}/u.test(text[at] ?? ""));
}

export function maskNames(text: string, names: readonly string[]): string {
  return nameSpans(text, names).reduce(
    (out, [start, end]) => out.slice(0, start) + "*".repeat(end - start) + out.slice(end),
    text,
  );
}

/** Bytes that are UTF-8 text: valid UTF-8, with no NUL. */
const isText = (bytes: Buffer): boolean => !bytes.includes(0) && isUtf8(bytes);

// The encodings a line that is not UTF-8 text is read in, the two UTF-16 ones last. The WHATWG label "latin1" reads
// windows-1252, whose letters are Latin-1's and more. A byte order mark is kept, as a character, so that each UTF-16
// unit of a reading stays two bytes (coveredLines).
const DECODERS = ["utf-8", "latin1", "utf-16le", "utf-16be"].map(
  (label) => new TextDecoder(label, { ignoreBOM: true }),
);

/**
 * The bytes of a line that is not UTF-8 text, read in each encoding, from its first byte and from its second: a UTF-16
 * character may start at either, after a diff's `+` and the second byte of the newline that git ended the line before
 * at. The readings are joined by newlines, which break words.
 */
const readings = (bytes: Buffer): string =>
  [bytes, bytes.subarray(1)].flatMap((from) => DECODERS.map((decoder) => decoder.decode(from))).join("\n");

/** A file of a commit's diff: its place ("commit <sha> <path>"), its blob after the commit, the lines the diff adds. */
type FileDiff = { place: string; blob: string; added: number[] };

/**
 * Where a file that is not UTF-8 text holds a name in UTF-16 over a line its diff adds, as "<place> line <n>", at the
 * first added line the name covers. Git ends a line at each 0x0A byte, also one inside a UTF-16 character (U+010A in
 * little-endian, U+0A00 to U+0AFF in big-endian, many CJK characters): a name that holds one is cut between two
 * lines, one of which the change may keep, and the piece of a line between two such bytes may hold no NUL and read as
 * UTF-8 text. So the file, not its added lines, says whether it is read whole. Bytes that are UTF-8 text are read as
 * UTF-8 only, as a line's are: a UTF-16 file without a byte order mark whose bytes happen to be UTF-8 text, such as a
 * line of CJK characters with no newline, is not read in UTF-16.
 */
function splitNames(root: string, files: readonly FileDiff[], names: readonly string[]): string[] {
  // Blobs are read as stored, like the log. A submodule's commit, which the repository need not hold, is "missing".
  const cat = (format: string, ids: readonly string[]): string =>
    runOk("git", ["--no-replace-objects", "cat-file", format], {
      cwd: root,
      input: ids.map((id) => `${id}\n`).join(""),
      timeoutMs: 300_000,
      encoding: "latin1",
    });
  const kinds = cat(
    "--batch-check=%(objecttype) %(objectsize)",
    files.map(({ blob }) => blob),
  ).split("\n");
  const blobs = files.flatMap((file, index) => {
    const [type, size = "0"] = (kinds[index] ?? "").split(" ");
    if (type === "blob" && Number(size) > MAX_BUFFER / 2)
      throw new CliError(`${file.place} is ${size} bytes, more than the names scan reads whole (${MAX_BUFFER / 2})`);
    return type === "blob" ? [{ ...file, size: Number(size) }] : [];
  });
  // Blobs are read in batches, by the quarter of runOk's output buffer their running total ends in: a batch holds at
  // most a quarter and one blob of at most a half, and stays under the buffer.
  let end = 0;
  return [...Map.groupBy(blobs, ({ size }) => Math.floor((end += size) / (MAX_BUFFER / 4))).values()].flatMap(
    (batch) => {
      const out = cat(
        "--batch",
        batch.map(({ blob }) => blob),
      );
      let next = 0;
      return batch.flatMap(({ place, added, size }) => {
        // "<id> blob <size>\n<bytes>\n"
        const start = out.indexOf("\n", next) + 1;
        next = start + size + 1;
        const bytes = Buffer.from(out.slice(start, start + size), "latin1");
        return isText(bytes) ? [] : coveredLines(bytes, added, names).map((line) => `${place} line ${line}`);
      });
    },
  );
}

/**
 * The added lines that a name covers in `bytes` read in UTF-16, in either byte order, from the first byte and from the
 * second.
 */
function coveredLines(bytes: Buffer, added: readonly number[], names: readonly string[]): number[] {
  // Line n starts after the (n - 1)th 0x0A byte and ends with the nth. `owner`: the added line each byte is in, else
  // 0.
  const starts = [0];
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, at + 1)) starts.push(at + 1);
  const owner = new Uint32Array(bytes.length);
  for (const line of added) owner.fill(line, starts[line - 1] ?? bytes.length, starts[line]);
  const spans = DECODERS.slice(2).flatMap((decoder) =>
    [0, 1].flatMap((from) =>
      nameSpans(decoder.decode(bytes.subarray(from)), names).map(
        ([start, end]) => [from + 2 * start, from + 2 * end] as const,
      ),
    ),
  );
  return spans
    .map(([from, to]) => owner.subarray(from, to).find((line) => line > 0))
    .filter((line) => line !== undefined);
}

// The push publishes every commit after the base, not only the last state: the commits are read one by one, as git
// stores them and the push sends them, never as a local replace ref shows them. Raw headers, which no .mailmap
// rewrites, so the author and committer are what the commit holds; `--text`, so a binary file, or one that
// .gitattributes marks as binary, is read too. The output is read as bytes, since a file's lines need not be UTF-8:
// a line of a UTF-16 file has a NUL beside each ASCII letter, and a Latin-1 letter is not valid UTF-8. The output
// does not depend on the host's git config: each option that a setting could change is given (`--root` against
// `log.showRoot`, `--encoding=UTF-8` against `i18n.logOutputEncoding`, the diff's form and colour); `--pretty=raw`
// prints the full SHA whatever `log.abbrevCommit` says, and `--full-index` a file's blob ids in full. A merge is read
// against its first parent: when the item's branch merges the default branch, the scan reads what the default branch
// gained meanwhile too, which is public already.
const COMMITS =
  "--no-replace-objects log --pretty=raw --root --encoding=UTF-8 --no-show-signature --patch --text --unified=0 " +
  "--inter-hunk-context=0 --no-renames --no-prefix --full-index --diff-merges=first-parent --no-color " +
  "--no-ext-diff --no-textconv";

/**
 * Scans the change after `base`, commit by commit: its header (author, committer) and message, the paths it adds or
 * changes and the lines it adds, with the names git split in a file that is not UTF-8 text (splitNames). Then `texts`
 * (the branch name, the PR's title and body), each a [label, text] pair. Returns where a name occurs (`hits`, each
 * place masked) and how many commits were read.
 */
export function scanChange(
  root: string,
  base: string,
  names: readonly string[],
  texts: readonly [string, string | undefined][],
): { hits: string[]; commits: number } {
  const hits: string[] = [];
  const hit = (text: string, place: string): void => {
    if (nameSpans(text, names).length > 0) hits.push(place);
  };
  // A run that times out fails, so the scan denies rather than pass.
  const log = runOk("git", ["-c", "core.quotePath=false", ...COMMITS.split(" "), `${base}..HEAD`], {
    cwd: root,
    timeoutMs: 300_000,
    encoding: "latin1",
  });
  // `line`: -1 in a commit's header and message, 0 in a file's header, else the number of the next added line.
  // `field`: the header line, or the header a continuation line (one that starts with a space) belongs to.
  // `armored`: inside an armor block, from its BEGIN line to the line before its END line.
  // `diff`: the file whose diff is being read; `files`: each file of each commit.
  let [commits, at, file, line, message, field, armored, diff] = [
    0,
    "",
    "",
    -1,
    0,
    "",
    false,
    { place: "", blob: "", added: [] } as FileDiff,
  ];
  const files: FileDiff[] = [];
  // Reads a header line, but not the Base64 body of a signature, in the armor block of `gpgsig`, `gpgsig-sha256` or a
  // merged tag: a short name could match there by chance, and no one can edit it out of a commit. The armor's other
  // lines (BEGIN, END, `Comment: …`) are read.
  const header = (text: string, read: string): void => {
    if (!text.startsWith(" ")) field = text.split(" ")[0] ?? "";
    armored = text.includes("-----BEGIN ") || (armored && !text.includes("-----END "));
    if (!(armored && ["gpgsig", "gpgsig-sha256", "mergetag"].includes(field) && /^ [A-Za-z0-9+/=]+$/.test(text)))
      hit(read, `${at} ${["author", "committer"].includes(field) ? field : "header"}`);
  };
  const lines = log.split("\n");
  for (const [index, stored] of lines.entries()) {
    // Each byte is one character of `stored`. Git's own lines are UTF-8, and so is a commit's text unless the commit
    // holds other bytes without naming their encoding. A line that is not UTF-8 text is scanned in its readings.
    const bytes = Buffer.from(stored, "latin1");
    const text = bytes.toString("utf8");
    const read = isText(bytes) ? text : readings(bytes);
    if (text.startsWith("commit "))
      [commits, at, line, message, armored] = [commits + 1, `commit ${text.slice(7, 19)}`, -1, 0, false];
    else if (text.startsWith("diff --git ")) {
      // Without renames and prefixes the line holds the path twice: "diff --git <path> <path>". A deleted path, which
      // its next line says, is not published again.
      const both = text.slice("diff --git ".length);
      const raw = both.slice((both.length + 1) / 2);
      [file, line] = [maskNames(raw, names), 0];
      files.push((diff = { place: `${at} ${file}`, blob: "", added: [] }));
      if (file !== raw && lines[index + 1]?.startsWith("deleted file mode ") !== true) hits.push(`${at} path ${file}`);
    } else if (text.startsWith("@@ ")) line = Number.parseInt(text.slice(text.indexOf(" +") + 2), 10);
    else if (line > 0 && text.startsWith("+")) {
      diff.added.push(line);
      hit(read, `${at} ${file} line ${line++}`);
    } else if (line < 0 && text.startsWith("    ")) hit(read, `${at} message line ${++message}`);
    else if (line < 0) header(text, read);
    // In a file's header: "index <old blob>..<new blob>", then its mode unless the header gave it.
    else if (text.startsWith("index ")) diff.blob = text.replace(/^index \w+\.\.(\w+).*$/, "$1");
  }
  // A split name that a line's own reading found already is not reported twice.
  for (const place of new Set(
    splitNames(
      root,
      files.filter(({ added }) => added.length > 0),
      names,
    ),
  ).difference(new Set(hits)))
    hits.push(place);
  for (const [label, value = ""] of texts) {
    const place = label === "branch" ? `branch ${maskNames(value, names)}` : label;
    value
      .split(/\r?\n/)
      .forEach((text, index, all) => hit(text, all.length > 1 ? `${place} line ${index + 1}` : place));
  }
  return { hits, commits };
}
