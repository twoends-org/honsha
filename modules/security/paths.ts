// Which paths call for the security reviewer, by the words and the names in them.

import { HOST_FOLDER, PIPELINE_FILE } from "../../base/host.ts";
import { DEPENDENCY_FILE } from "../../base/manifests.ts";
import { asCode, folded, shownName } from "../../base/text.ts";

/**
 * No path of git holds it, so a hyphen of the path's own parts no word but where the list has one: `cost-per-mission`
 * is no `permission`.
 */
const PARTED = "\0";

/**
 * Between separators, so that `auth` is found in `src/auth/login.ts` and not in `author.ts`. A word may be parted
 * itself, as `worded` leaves the `password` of `PassWord`. One with a hyphen in the list is written in two parts too, or
 * in one: `sign-in` is found in `sign_in.rb` and in `signin.ts`.
 */
function word(words: string): RegExp {
  const parted = words.replaceAll(/[a-z](?=[a-z])/g, `$&${PARTED}?`).replaceAll("-", `[_${PARTED}-]?`);
  return new RegExp(`(^|[/._${PARTED}-])(${parted})([/._${PARTED}-]|$)`, "i");
}

/**
 * Parts the words that capitals and digits join, so that `AuthService`, `JWTValidator` and `oauth2` hold the words that
 * `auth_service.py` or `login-form.tsx` would. A sign that `folded` makes letters of, as `ß`, stands as those letters.
 */
function worded(path: string): string {
  const between = `$1${PARTED}$2`;
  return path
    .replaceAll(/[^\p{ASCII}]/gu, (sign) => {
      const letters = folded(sign);
      if (!/^[a-z]+$/.test(letters)) return sign;
      return sign === sign.toLowerCase() ? letters : letters.toUpperCase();
    })
    .replaceAll(/([a-z0-9])([A-Z])/g, between)
    .replaceAll(/([A-Z])([A-Z][a-z])/g, between)
    .replaceAll(/([A-Za-z])(\d)/g, between);
}

/**
 * The name of prose or of a style sheet says what it is about, not what it does, as `docs/lessons/auth.md` and
 * `tokens.css`.
 */
const NAMED_ONLY = /^docs\/|\.(md|mdx|txt|css|scss|sass|less|svg|png|jpe?g|gif|webp|ico)$/i;

const SENSITIVE_WORDS: [RegExp, string][] = [
  [
    word(
      "auth|authn|authz|authentication|authorization|authorisation|log-in|log-out|sign-in|sign-up|sign-out|session|sessions|password|passwords|passwd|credential|credentials|oauth|oidc|saml|sso|jwt|permission|permissions|acl|rbac|role|roles|policy|policies",
    ),
    "authentication, sessions or permissions",
  ],
  [
    word(
      "secret|secrets|token|tokens|api-key|api-keys|crypto|cryptography|encrypt|encryption|decrypt|cipher|certificate|certificates",
    ),
    "secrets or cryptography",
  ],
];

/** What a path cannot show belongs to the planned lane, which is always read for security. */
const SENSITIVE_NAMES: [RegExp, string][] = [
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
  [/(^|\/)((CLAUDE(\.local)?|AGENTS|SKILL)\.md$|\.claude-plugin\/)/, "what a session is told to follow"],
  [/^honsha\.json$/, "the project's profile, whose commands the checks run"],
];

/** git tells capitals apart, and a disk of Windows or of macOS does not: there `Hooks/` lands in `hooks/`. */
const IN_ANY_CAPITALS = SENSITIVE_NAMES.map(([pattern, reason]): [RegExp, string] => [
  new RegExp(pattern, "i"),
  reason,
]);

export function sensitiveReasons(paths: string[], listed: string[], shown = 3): string[] {
  const byReason = new Map<string, string[]>();
  const add = (reason: string, path: string): void => {
    byReason.set(reason, [...(byReason.get(reason) ?? []), path]);
  };
  const inProfile = listed.map((entry) => folded(entry).replace(/\/+$/, ""));
  for (const path of paths) {
    const plain = folded(path);
    if (inProfile.some((entry) => plain === entry || plain.startsWith(`${entry}/`)))
      add("listed in the profile's `sensitivePaths`", path);
    const words = worded(path);
    const builtIn =
      (NAMED_ONLY.test(path) ? undefined : SENSITIVE_WORDS.find(([pattern]) => pattern.test(words))) ??
      // What bears a folder's name counts as the folder: git gives a link by its own name, with nothing after it.
      IN_ANY_CAPITALS.find(([pattern]) => pattern.test(plain) || pattern.test(`${plain}/`));
    if (builtIn !== undefined) add(builtIn[1], path);
  }
  return [...byReason].map(
    ([reason, files]) =>
      `${reason}: ${files
        .slice(0, shown)
        .map((file) => asCode(shownName(file)))
        .join(", ")}${files.length > shown ? `, and ${files.length - shown} more` : ""}`,
  );
}
