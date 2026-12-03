# Dependencies

(tool) marks what `verify` enforces; the reviewer checks the rest on the diff. The items that matter most come first. pnpm reads its settings from `pnpm-workspace.yaml`; `.npmrc` holds only registry, sign-in, TLS and proxy lines.

## Release age and exceptions
- Every package the change adds to the lockfile, or moves to another version, was published at least 7 days ago (tool). `minimumReleaseAge` stays at least `10080`, in minutes (tool).
- A security fix younger than that gets an entry `<pkg>@<exact version> # GHSA-…` (or `CVE-…`) in `minimumReleaseAgeExclude`, in the same PR (tool). Never a bare name, a pattern, a range or an `||` list (tool). The version is the one the advisory names as fixed, checked against the advisory, which the PR links.
- An exception whose version is now 7 days old is removed by the next change to dependencies; `verify` lists it.
- A known vulnerability with no fixed release: the item records the mitigation, and its exception has an `until` date. Never an open-ended one.
- Nothing loosens pnpm's policy: no `minimumReleaseAgeStrict: false`, `trustLockfile: true`, `blockExoticSubdeps: false`, `strictDepBuilds: false`, `dangerouslyAllowAllBuilds: true`, `trustPolicy: off` where it was on, and no new `registry`, `strict-ssl` or proxy line.

## Lockfile and pins
- `pnpm-lock.yaml` is committed, written only by pnpm, in the same commit as the manifest it follows. No other manager's lockfile (`package-lock.json`, `yarn.lock`, `bun.lock`). CI installs with `--frozen-lockfile`.
- Every version in `package.json` is exact (`1.2.3`): no `^`, `~`, `*`, tag, range, git or URL spec. `workspace:` only for the workspace's own packages. `packageManager` names pnpm at an exact version.
- A lockfile entry resolved from git, a tarball URL or another registry is a new dependency to justify. A change of registry is a change of every dependency.
- A dependency's install script runs only if `allowBuilds` names it at its exact version (`<pkg>@<exact>: true`), added after reading what the script does. Never a bare name.
- `overrides`, `packageExtensions`, `patchedDependencies` and a `.pnpmfile.*`, which runs code at every install, each carry their reason beside them. An override that forces a fixed transitive version goes once its parent ships the fix.

## The dependency diff
- The PR lists each direct dependency added, removed or moved, with the transitive packages it brings or drops, from the lockfile diff.
- A major version is a change of its own, following the release notes' migration steps.
- A new dependency needs a reason: the standard library, the platform and the dependencies already present cannot do it in a few lines.
- The PR records the new package's registry facts (`pnpm view <name>`): exact name, not a lookalike of a known package; repository and publisher; first and latest publish dates; maintainers; licence (SPDX, compatible with the project's); install scripts.
- No deprecated or archived package. One with no release in 12 months, or a single maintainer, only with that risk stated in the PR.
- Build, lint and test tools are `devDependencies`. A package the code no longer uses leaves the manifest and the lockfile.
- Copied code keeps its licence notice and records its origin and version beside it.

## Dependabot
- `.github/dependabot.yml` keeps, for each ecosystem, weekly grouped version updates with `cooldown: default-days: 7` or more.
- It needs no exception for security fixes: the cooldown does not apply to Dependabot security updates.

## Sources

- https://pnpm.io/settings/dependency-resolution pnpm: minimumReleaseAge, its exclusions, trustPolicy, blockExoticSubdeps
- https://pnpm.io/settings/build pnpm: allowBuilds, strictDepBuilds
- https://pnpm.io/cli/install pnpm: --frozen-lockfile
- https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference Dependabot: cooldown, groups, schedule
- https://docs.github.com/en/code-security/dependabot/dependabot-security-updates/about-dependabot-security-updates Dependabot security updates
- https://best.openssf.org/Concise-Guide-for-Evaluating-Open-Source-Software OpenSSF: evaluating a new dependency
- https://research.swtch.com/deps Cox: the cost of a dependency
- https://spdx.org/licenses/ SPDX licence identifiers
