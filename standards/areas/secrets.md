# Secrets

(tool) marks what `verify` enforces; the reviewer checks the rest on the diff. The items that matter most come first.

## Never in the change
- No real secret value anywhere in the diff: code, tests, fixtures, examples, docs, config, commit messages, PR text. Placeholders are visibly fake (`example-not-a-secret`). Betterleaks scans every commit of the change (tool).
- Read for a secret what the scan misses: commit messages, the PR title and body, lockfiles, binary files and screenshots, values in Base64, hex or UTF-16.
- Files of real values (`.env`, `.env.*`, `.dev.vars`, keys, `.netrc`) are git-ignored and never added. Only a template such as `.env.example` is committed, with names and placeholders. A new kind of secret file gets its `.gitignore` line in the same change.
- Nothing silences the scan: no `.betterleaksignore` or `.gitleaksignore` (tool), no shallow checkout (tool), no `gitleaks:allow` comment, allowlist or scanner config. A finding is fixed, never suppressed.
- A value seen in a commit (even amended away), a CI log, an issue, a PR or a session's output counts as leaked: the PR says the person was told to revoke it. Deleting the line is not the fix.

## In code
- A secret reaches the program at run time, from the environment or a secret store, read by name in one config module. A missing one fails at start, naming the variable, never the value. Rotating it needs no code change.
- Never logged, printed, or put in an error, a URL, a response or telemetry. No dump of config, headers, `process.env` or a request object that may carry one.
- Never a command-line argument, which process lists and CI logs show: pass it through the environment or stdin. A child process gets only the variables it needs.
- Nothing secret is built into an artifact: a client bundle (a public env prefix, browser code) or a container image (`ARG`, `ENV`, a copied file).
- Tests use invented values and pass without any real secret: PR runs get none.
- A tracked `.npmrc` holds no `_authToken`, `_auth` or password, not even as `${VAR}`: registry sign-ins live in the user's own config.

## Where secrets live
- In CI, only as secrets of a GitHub environment whose deployment branches are "Selected branches and tags" with the default branch alone. The job names that environment and runs only on the default branch. Never a repository or organisation secret: any pushed branch's workflow can read those.
- OIDC federation instead of a static key wherever the provider offers it. Otherwise the narrowest scope (one environment, read-only where enough) and an expiry.
- The PR lists each new secret by name, environment, scope, expiry and how to rotate it. The person creates it on github.com, as the host's gh is the agent's: the PR gives the path, **Settings** › **Environments** › the environment › **Add environment secret**.

## Host tokens (the kit's own code)
- The agent's GitHub token stays in the OS keyring, used through `gh` and git. Never written to a file, an env file, settings or an argument. It is a classic token with `repo` (which includes `security_events`), `workflow` and `read:org`, nothing more, expiring within a year.
- Only the Telegram channel and the timers read the bot token; the deny rule (PC) or the sandbox (VPS) keeps sessions' tools from its file. A change that moves it, widens who reads it or weakens that rule blocks.

## Keys and cryptography
- Values that must not be guessed (tokens, keys, reset codes) come from `crypto.randomBytes` or Web Crypto, at least 128 bits. Never `Math.random`, a timestamp or a counter.
- Tokens, signatures and MACs are compared with `crypto.timingSafeEqual`.
- TLS verification stays on: no `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED=0` or `strict-ssl=false`.
- Cryptography comes from `node:crypto` or Web Crypto at their highest level: authenticated encryption (AES-GCM, ChaCha20-Poly1305), HMAC-SHA-256. No home-made scheme; no MD5 or SHA-1 for security.

## Sources

- https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html OWASP: secrets out of code, injected at run time, revoked after a leak
- https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html OWASP: authenticated encryption, secure random values
- https://github.com/betterleaks/betterleaks Betterleaks, the secret scanner `verify` runs
- https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments GitHub: deployment branches, environment secrets
- https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets GitHub: creating a secret for an environment on the web
- https://docs.github.com/en/actions/reference/security/secure-use GitHub Actions: secrets in workflows and logs, OIDC instead of long-lived secrets
- https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens GitHub: classic token scopes and expiry
- https://pnpm.io/settings pnpm: what `.npmrc` may hold
- https://nodejs.org/api/crypto.html Node.js: randomBytes, timingSafeEqual
- https://code.claude.com/docs/en/permissions Claude Code: deny rules
