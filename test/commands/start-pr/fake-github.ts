// A fake GitHub behind the gh runner, for the start and pr tests: it answers the calls those commands make and
// records them, so no real GitHub call is made.
import type { RunResult } from "../../../src/lib/exec.ts";
import type { GitHubIO } from "../../../src/lib/gh.ts";

export interface FakeIssue {
  title: string;
  body: string;
  author: string;
  state?: "OPEN" | "CLOSED";
}

export interface FakeState {
  /** The login gh is signed in as. */
  agent: string;
  admins: string[];
  /** Collaborators with write; the agent always has write. */
  writers?: string[];
  issue?: FakeIssue;
  thumbsUp?: string[];
  openPrs?: { number: number; url: string; title: string }[];
  /** The reviews of every open PR, oldest first, as GitHub lists them. */
  reviews?: { login: string; state: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED" | "DISMISSED"; commit: string | null }[];
  /** What `gh repo view` says; PRIVATE by default. */
  visibility?: string;
  /** owner/name of every repository the agent can reach. */
  repos?: string[];
}

export interface FakeGitHub {
  io: GitHubIO;
  calls: { args: string[]; input: string | undefined }[];
  output: () => string;
}

export const NOW = new Date("2026-12-02T10:00:00Z");

export function fakeGitHub(state: FakeState): FakeGitHub {
  const calls: FakeGitHub["calls"] = [];
  let output = "";
  const io: GitHubIO = {
    gh: (args, input) => {
      calls.push({ args: [...args], input });
      const [first = "", ...rest] = args;
      const handler = first === "issue" ? issue : first === "api" ? api : first === "pr" ? pull : first === "repo" ? repo : undefined;
      const result = handler?.(state, rest);
      if (result === undefined) return Promise.reject(new Error(`unexpected gh call: gh ${args.join(" ")}`));
      return Promise.resolve(result);
    },
    write: (text) => {
      output += text;
    },
    now: () => NOW,
  };
  return { io, calls, output: () => output };
}

type Handler = (state: FakeState, args: string[]) => RunResult | undefined;

/** gh issue view <n> --repo <repo> --json ... */
const issue: Handler = (state, [verb, number = "", , repo = ""]) => {
  if (verb !== "view" || !state.issue) return undefined;
  const { title, body, author, state: issueState = "OPEN" } = state.issue;
  const url = `https://github.com/${repo}/issues/${number}`;
  return ok(JSON.stringify({ title, body, url, state: issueState, author: { login: author, is_bot: false } }));
};

const api: Handler = (state, args) => {
  const [first = "", second = ""] = args;
  if (first === "user") return ok(`${state.agent}\n`);
  if (first === "--paginate") return paginated(state, second);
  const [, encoded] = /^repos\/[^/]+\/[^/]+\/collaborators\/([^/]+)\/permission$/.exec(first) ?? [];
  if (encoded === undefined) return undefined;
  const login = decodeURIComponent(encoded);
  if (state.admins.includes(login)) return ok("admin\n");
  if (login === state.agent || (state.writers ?? []).includes(login)) return ok("write\n");
  return { code: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\n", timedOut: false };
};

/** gh api --paginate <path> --jq ...: what each command's jq program prints. */
function paginated(state: FakeState, path: string): RunResult | undefined {
  if (path.endsWith("/reactions")) return ok((state.thumbsUp ?? []).map((login) => `${login}\n`).join(""));
  if (path.startsWith("user/repos")) return ok((state.repos ?? []).map((name) => `${name}\n`).join(""));
  if (path.endsWith("/collaborators?affiliation=all&permission=admin")) return ok(state.admins.map((login) => `${login}\n`).join(""));
  if (!/^repos\/[^/]+\/[^/]+\/pulls\/\d+\/reviews$/.test(path)) return undefined;
  // pr's program: every review but a comment, as "<login> <state> <commit>" (jq writes null as null).
  const verdicts = (state.reviews ?? []).filter((review) => review.state !== "COMMENTED");
  return ok(verdicts.map(({ login, state: verdict, commit }) => `${login} ${verdict} ${commit ?? "null"}\n`).join(""));
}

const pull: Handler = (state, [verb]) => {
  if (verb === "list") return ok(JSON.stringify(state.openPrs ?? []));
  if (verb === "create") return ok("https://github.com/org/kit/pull/12\n");
  if (verb === "edit") return ok("");
  return undefined;
};

/** gh repo view <repo> --json visibility */
const repo: Handler = (state, [verb]) => (verb === "view" ? ok(JSON.stringify({ visibility: state.visibility ?? "PRIVATE" })) : undefined);

function ok(stdout: string): RunResult {
  return { code: 0, stdout, stderr: "", timedOut: false };
}
