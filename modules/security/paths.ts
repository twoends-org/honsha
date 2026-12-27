// Which paths call for the security reviewer, by the words and the names in them.

import { HOST_FOLDER, PIPELINE_FILE } from "../../base/host.ts";
import { DEPENDENCY_FILE } from "../../base/manifests.ts";
import { shownName } from "../../base/text.ts";

/** Between separators, so that `auth` is found in `src/auth/login.ts` and not in `author.ts`. */
const word = (words: string): RegExp => new RegExp(`(^|[/._-])(${words})([/._-]|$)`, "i");

/**
 * Parts the words that capitals and digits join, so that `AuthService`, `JWTValidator` and `oauth2` hold the words that
 * `auth_service.py` or `login-form.tsx` would.
 */
function worded(path: string): string {
  return path
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replaceAll(/([A-Za-z])(\d)/g, "$1-$2");
}

/**
 * The name of prose or of a style sheet says what it is about, not what it does, as `docs/lessons/auth.md` and
 * `tokens.css`.
 */
const NAMED_ONLY = /^docs\/|\.(md|mdx|txt|css|scss|sass|less|svg|png|jpe?g|gif|webp|ico)$/i;

const SENSITIVE_WORDS: [RegExp, string][] = [
  [
    word(
      "auth|authn|authz|authentication|authorization|authorisation|login|logout|signin|signup|session|sessions|password|passwords|passwd|credential|credentials|oauth|oidc|saml|sso|jwt|permission|permissions|acl|rbac|role|roles|policy|policies",
    ),
    "authentication, sessions or permissions",
  ],
  [
    word(
      "secret|secrets|token|tokens|apikey|crypto|cryptography|encrypt|encryption|decrypt|cipher|certificate|certificates",
    ),
    "secrets or cryptography",
  ],
];

/** What a path cannot show belongs to the planned lane, which is always read for security. */
const SENSITIVE: [RegExp, string][] = [
  [/(^|\/)\.env[^/]*$/, "secrets or cryptography"],
  [HOST_FOLDER, "CI or deployment"],
  [PIPELINE_FILE, "CI or deployment"],
  [/(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml)$|\.tf$/, "CI or deployment"],
  [/(^|\/)(deploy|deployment|infra|infrastructure|terraform|k8s|kubernetes|helm)\//, "CI or deployment"],
  [DEPENDENCY_FILE, "dependencies or the package manager"],
  [/^\.gitmodules$/, "code that comes from another repository"],
  [/(^|\/)migrations?\/|\.sql$/, "a data schema"],
  [
    /(^|\/)(\.gitleaks[^/]*|\.betterleaks[^/]*|\.trivyignore|\.snyk|osv-scanner\.toml|CODEOWNERS)$/,
    "security testing or the code owners",
  ],
  // At the root alone: `src/hooks/` holds a framework's hooks, which are code like any other.
  [/^(hooks|\.husky|\.githooks)\//, "hooks, which run by themselves"],
  [/(^|\/)(\.claude\/|\.mcp\.json$)/, "the session's own settings, hooks, permissions and servers"],
  [/^honsha\.json$/, "the project's profile, whose commands the checks run"],
];

export function sensitiveReasons(paths: string[], listed: string[], shown = 3): string[] {
  const byReason = new Map<string, string[]>();
  const add = (reason: string, path: string): void => {
    byReason.set(reason, [...(byReason.get(reason) ?? []), path]);
  };
  for (const path of paths) {
    const inProfile = listed.find((entry) => path === entry || path.startsWith(entry.replace(/\/*$/, "/")));
    if (inProfile !== undefined) add("listed in the profile's `sensitivePaths`", path);
    const words = worded(path);
    const builtIn =
      (NAMED_ONLY.test(path) ? undefined : SENSITIVE_WORDS.find(([pattern]) => pattern.test(words))) ??
      SENSITIVE.find(([pattern]) => pattern.test(path));
    if (builtIn !== undefined) add(builtIn[1], path);
  }
  return [...byReason].map(
    ([reason, files]) =>
      `${reason}: ${files.slice(0, shown).map(shownName).join(", ")}${files.length > shown ? `, and ${files.length - shown} more` : ""}`,
  );
}
