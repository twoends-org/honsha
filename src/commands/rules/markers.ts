// Which rules a session has already received: one empty file per area, stack or host, in a folder per session
// (and per subagent inside it). The folders sit in the session folder's state (`<git-dir>/honsha/rules/`), or
// under the OS temp folder when the session's folder is not in a repository.
//
// A marker is created exclusively, so of two tool calls checked at the same moment only one delivers the rules.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stateDir } from "../../lib/state.ts";

const ID = /^[\w-]{1,128}$/;
/** A session idle this long gets its rules again if it comes back; until then its folder is kept. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function markersRoot(cwd: string): string {
  // The folder is not created here: SessionStart runs in repositories Honsha does not manage.
  try {
    return path.join(stateDir(cwd, { create: false }), "rules");
  } catch {
    return path.join(tmpdir(), "honsha", "rules");
  }
}

/** Records that `key` reached this session (or subagent); false when it already had. */
export function claim(root: string, sessionId: string, agentId: string | undefined, key: string): boolean {
  const dir =
    agentId === undefined ? sessionDir(root, sessionId) : path.join(sessionDir(root, sessionId), checkId(agentId));
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(path.join(dir, key), "", { flag: "wx" });
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Forgets what this session received, so that each area's next edit, and the next shell command, get their rules
 * again.
 */
export function clearSession(root: string, sessionId: string): void {
  rmSync(sessionDir(root, sessionId), { recursive: true, force: true });
}

export function pruneSessions(root: string, now: number = Date.now()): void {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    const dir = path.join(root, name);
    if (now - statSync(dir).mtimeMs > MAX_AGE_MS) rmSync(dir, { recursive: true, force: true });
  }
}

function sessionDir(root: string, sessionId: string): string {
  return path.join(root, checkId(sessionId));
}

function checkId(id: string): string {
  // The id becomes a folder name: anything but a plain id could point outside the markers folder.
  if (!ID.test(id)) throw new Error(`unexpected id in the hook input: ${id.slice(0, 40)}`);
  return id;
}
