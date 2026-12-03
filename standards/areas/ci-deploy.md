# CI and deploy

These files run with the repository's tokens, or in every session.

## Workflows
- No `pull_request_target`, `workflow_run` or `issue_comment` job runs or builds the PR's code, takes scripts or config
  from it, or restores a cache or artifact a PR's run wrote.
- No untrusted event field (title, body, comment, branch name, `head_ref`, commit message, label) inside `${{ }}` in
  `run:` or in `github-script`'s `script:`: it goes through `env:` and is quoted (`"$TITLE"`).
- Nothing untrusted is written to `$GITHUB_ENV`, `$GITHUB_PATH` or `$GITHUB_OUTPUT`.
- Top-level `permissions:` is `{}` or `contents: read`; a job raises only the scopes it uses; never `write-all`.
- Deploy and publish secrets live only in an environment whose deployment branches are the default branch alone, never
  as repository or organisation secrets; no job started by a PR, branch push or comment names that environment.
- Where the target accepts OIDC, it replaces a stored key: `id-token: write` only in the deploy job, the trust bound to
  the repository and that environment.
- `actions/checkout` sets `persist-credentials: false`, unless a later step of the job pushes.
- Every `uses:` from outside the repository, `actions/*` included, names a full 40-character commit SHA with its
  version in a comment; only the kit's reusable `verify.yml` is called at `@main`. `docker://` images by digest.
- A tool fetched in a step has an exact version and its SHA-256 checked before it runs; no `curl | sh`, no unpinned
  `npx` or `pnpm dlx`.
- The required check `verify` still runs on every PR: no `if:`, path filter, `continue-on-error` or renamed job drops it.
- No workflow approves a PR, turns on auto-merge or pushes to a default branch.
- No secret is echoed, traced (`set -x`) or put in an artifact, cache or image; a value derived from one is masked.
- Every job has `timeout-minutes`; a public repository uses no self-hosted runner.

## Hooks and agent settings
- A hook (a plugin's `hooks.json`, `.claude/settings*.json`, `.husky/`, `lefthook.yml`) runs in every session or commit:
  it runs only this repository's code or a pinned tool and downloads nothing. A Claude Code hook uses the exec form
  (`command` with `args`), never a shell string.
- A hook bounds its run time and what it reads; its stdin and the project's files are untrusted input.
- A Claude Code hook exits 2 only to block (Claude Code reads 2 as a block).
- No settings change adds an `allow` rule or MCP server, removes a `deny` rule, or sets `bypassPermissions`,
  `disableAllHooks` or `enableAllProjectMcpServers`, without a line in `docs/decisions.md`. An MCP server runs at an
  exact version.
- An agent or skill lists only the tools its task needs; one that reads untrusted content gets no shell, write, web or
  messaging tool.

## honsha.json
- Every check `verify` ran still runs: no command removed, narrowed or made to pass on failure (`|| true`,
  `--passWithNoTests`); no path leaves `sensitive` or an area without a reason in the PR.
- Its commands run through a shell: they contain no value from outside the repository.

## Containers
- Every `FROM`, `COPY --from=<image>` and compose `image:` is pinned by digest (`@sha256:`).
- No secret in `ARG`, `ENV`, `COPY` or a layer removed later: `RUN --mount=type=secret`. `.dockerignore` excludes
  `.git`, `.env*` and keys.
- The final stage holds only the runtime and the built artifact, and ends with a numeric non-root `USER`.
- `ADD` of a URL carries `--checksum`.
- Compose: published ports bind `127.0.0.1`; no `privileged: true`, no `docker.sock` mount; `cap_drop: [ALL]` and
  `no-new-privileges:true`; no secret in the file or in `environment:`.

## Deploy and infrastructure
- Production deploys only from CI on the default branch: one artifact, built once and promoted by digest.
- No ingress from `0.0.0.0/0` or `::/0` but at the public entry; no public bucket; no state file or filled `*.tfvars`
  committed.

## Sources

- https://docs.github.com/en/actions/reference/security/secure-use GitHub: pinning, script injection, untrusted checkout, token permissions
- https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments GitHub: environments, deployment branches, environment secrets
- https://docs.github.com/en/actions/reference/security/oidc GitHub: OIDC claims for branches and environments
- https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository GitHub: SHA pinning policy, default token permissions
- https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/ GitHub Security Lab: pull_request_target and workflow_run
- https://docs.github.com/en/actions/concepts/security/script-injections GitHub: script injection from event fields
- https://docs.zizmor.sh/audits/ zizmor audits: template injection, GITHUB_ENV, dangerous triggers, persisted credentials, cache poisoning
- https://github.com/actions/checkout actions/checkout: persist-credentials
- https://github.com/ossf/scorecard/blob/main/docs/checks.md OpenSSF Scorecard: Pinned-Dependencies, Token-Permissions, Dangerous-Workflow
- https://owasp.org/www-project-top-10-ci-cd-security-risks/ OWASP Top 10 CI/CD Security Risks
- https://slsa.dev/spec/v1.2/ SLSA: build once, provenance
- https://docs.docker.com/build/building/best-practices/ Docker: build best practices, pinning by digest, USER
- https://docs.docker.com/build/building/secrets/ Docker: build secrets
- https://docs.docker.com/engine/network/packet-filtering-firewalls/ Docker: published ports and the firewall
- https://cheatsheetseries.owasp.org/cheatsheets/Docker_Security_Cheat_Sheet.html OWASP: Docker security
- https://code.claude.com/docs/en/hooks Claude Code hooks: exit code 2, input on stdin
- https://code.claude.com/docs/en/settings-reference Claude Code settings: permissions, disableAllHooks, enableAllProjectMcpServers
