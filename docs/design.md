# Honsha: design of the final version

Status: draft for discussion, 2026-12-02, revised after an independent review. Nothing here is built yet. The objectives in §18 build it
a piece at a time.

## 1. What it is

One place from which one person runs many software projects. It has four parts:

- **Workflow.** One way of working that every project follows. It reaches every Claude Code session automatically and is never copied by hand
  into a project.
- **Assistant.** An agent the person talks to from Telegram at any moment. It answers about the projects and works on their code. It also
  judges anything the person sends (a reel, a link, an idea) against the projects.
- **Discovery.** It notices better tools, new versions and changed documentation for what the projects use, and turns that into work.
- **Self-maintenance.** It keeps the standards, the tools and itself up to date.

Out of scope: the person's private life (calendar, email, reminders).

## 2. Principles

1. **Script before instruction.** When a step can be a script, it is a script. Prose is only for judgment.
2. **Written, then delivered.** Whatever must be known is written in the kit and reaches the session through a hook or a script. Nothing
   relies on the model happening to know it or deciding to read it (§8).
3. **Boundaries are on the server.** What must never happen is prevented by GitHub's permissions. Host-side controls and client-side rules
   are labelled as what they are.
4. **Flat cost.** No recurring cost grows with the number of projects. The person's recurring work grows only with the work they ask for.
5. **The kit is generic.** It is public and never names the person, their projects or their clients. Personal state lives in the home.
6. **Generalise from a real case.** The kit gets a rule, area, stack or preset when a project that needs it joins. It gets no exceptions
   and no features in advance.
7. **Product first.** From O2 on, kit work comes only from friction met in product work, or from the person's request.
8. **Size budgets.** The context and each checklist have a size limit that a script enforces (§8). Each PR and the kit's code have one
   that a script flags, a signal and not a wall (§7, §20).
9. **The person decides once.** Decisions, and the traps met in a repository, live in one log per repository, one line each. They reach
   every session working on that repository (§8) and are never asked again. A line leaves the log once a standard states it or a check
   enforces it, so each rule lives in one place. Questions come one at a time, each with a recommendation.
10. **The tool follows its own rules.** The kit and the home are projects like the others, with the same workflow, checks and review.

## 3. The parts

```
                         ┌──────────────── GitHub (state) ─────────────────┐
  person ── Telegram ──▶ │  kit repo (public)    home repo (private)        │ ◀── approve + merge: GitHub app only
     │                   │  project repos (private)    issues = backlog     │
     │                   └──────▲────────────────▲───────────────▲─────────┘
     │                          │ PRs            │ issues        │ CI: the kit's reusable workflow
     ▼                          │                │               │
  host (PC now, EU VPS from O5, Mac when a project needs it)
   ├─ hub: Claude Code session with the Telegram channel, in the home clone (agent honsha:hub)
   ├─ workers: one background session per work item, in its own worktree (skill honsha:work)
   ├─ reviews: headless runs started by `honsha review` (agents reviewer, security-reviewer)
   ├─ reader: subagent for untrusted content, Read only
   ├─ OS timers: `honsha check`, `sweep`, `discover`, media cleanup
   └─ plugin `honsha` at user scope, from the kit's marketplace with autoUpdate on
```

| Part | What it holds | Where |
| --- | --- | --- |
| Kit | Plugin (hooks, skills, agents), the `honsha` CLI, standards, rule sets, reusable CI | public repo `<org>/honsha` |
| Home | The installation: settings, registry of projects, personal decisions, inbox and radar issues. It is also a project (§5) | private repo `<org>/honsha-home` |
| Project | Its code, its profile, its decision log, a CI caller, its Dependabot config | its own repo |
| Host | Clones, worktrees, the plugin, media awaiting evaluation, the host's secrets | PC, then VPS, Mac |

## 4. The kit (public repository)

```
.claude-plugin/
  plugin.json            manifest; no version field, so every merge to main is a version
  marketplace.json       the repository is its own marketplace
hooks/hooks.json         SessionStart → `honsha context`; PreToolUse(Edit|Write|NotebookEdit|Bash|PowerShell) → `honsha rules`;
                         PreToolUse(mcp__ccd_pr__set_monitor) → `honsha monitor`; a PreToolUse hook's failure blocks the call
agents/
  hub.md                 the assistant (the session's own agent); no web fetch tool
  reviewer.md            judges a review pack; answers with a JSON verdict (§9)
  security-reviewer.md   the same, with the sensitive areas
  reader.md              turns untrusted content into a structured description; Read only
skills/
  work/SKILL.md          the workflow, issue to merged PR (§7); judgment only, each step calls the CLI
  intake/SKILL.md        how the hub handles a message (§10)
  join/SKILL.md          assessing a project when it joins
  discover/SKILL.md      judging the weekly signals (§11)
standards/
  core.md                the non-negotiables, one rule per line (§8)
  areas/*.md             one checklist per area
  stacks/*.md            per stack: choices, why, traps; machine-readable list of tools to watch
  hosts/*.md             per host platform: the traps of its OS, shells and tools
  areas.json             default path patterns mapping files to areas and stacks
rulesets/<stack>/        kit-owned tool rules (lint and similar) that `verify` applies at run time, and the settings that
                         project-owned configs must contain
bin/honsha               entry on the Bash tool's PATH in sessions; hooks use the plugin root; timers use a shim
src/                     TypeScript run directly by Node, no runtime dependencies
test/                    node:test, including fixture projects that `verify` runs against
.github/workflows/
  ci.yml                 the kit's own CI: `verify`, whose steps include `kit-check`
  names.yml              the names scan of each PR, by the default branch's code with an environment secret (§15)
  verify.yml             reusable workflow that projects call; checks out the kit at its own commit (`job.workflow_sha`)
docs/design.md           this document
docs/decisions.md        the kit's decision log
README.md                install, use, contribute
LICENSE                  MIT, copyright TWO ENDS
```

### The `honsha` CLI

| Command | Does | From |
| --- | --- | --- |
| `context` | Prints the session context: core, the repository's decisions, the open work item. On a compacted session it also re-arms `rules` | O1 |
| `rules` | Reads the hook's input. The first time a session edits a file of an area or stack, it stops that edit once and returns the checklist as the reason; the first shell command gets the host's traps the same way. The retry passes. A call reads only the checklists its session has not received yet. When it cannot read or record what it needs to decide (its input, the project's `honsha.json`, the kit's area map or a file the kit has for an area, stack or host, its markers; §8 Mapping), an internal error exits 70 and hooks.json blocks the call, with what failed and how to fix it as the reason | O1 |
| `monitor` | Reads the hook's input on the app's `set_monitor`, Auto-fix's switch. Refuses a call that carries any parameter but `auto_fix`, `address_comments`, `auto_archive_on_close` and `url`, whose switches are not booleans, whose `url` is not a pull request of the session's origin, or whose parameters cannot be read; an internal error exits 70, and hooks.json blocks the call when the hook fails (§7) | O1 |
| `start <repo>#<n>` | Writes the item's context file; creates a branch and worktree only when the session is not already in one. The issue's title and text lose their ANSI escapes, control characters but tabs and line breaks, and invisible Unicode (tag, zero-width, bidi characters and the like), and `start` says how many characters it removed | O1 |
| `verify` | Runs the project's checks, identically on the host and in CI. Refuses to run when the installed kit is behind the kit's main, and says how to update. On the host, names what the session's context holds that changed since it loaded it: a standard of the plugin copy it loaded (passed by the hand-over, §4), and the decision log when main changed it after the item started | O1 |
| `review` | Builds the pack: diff, blast radius, areas touched, their checklists, the issue's whole text up to GitHub's limit for it (the session's context holds its first 1,500 chars), whether the repository is public (§9). Every part loses its ANSI escapes, control characters but tabs and line breaks, and invisible Unicode first, and the pack and `review` say how many characters it lost; each blast-radius entry is one visible line, which says so itself. Runs the reviewers headless with a JSON verdict, whose every text becomes one line before it is checked, shown, stamped or published: its line breaks and tabs become spaces, and it loses its ANSI escapes, control characters and invisible Unicode, saying how many characters it lost. Runs rounds until one finds nothing, each judging the points of the round before, and stamps the result to the diff. For the kit, also runs the candidate kit's `verify` against every project's main | O1 |
| `pr` | Opens or updates the PR; it requests the person's review, unless their approval of the commit it pushes stands (§7). Refuses without a passing verify and a review verdict for the current diff, and, on a public repository, refuses a personal name before pushing (`names`). Flags changes to `.github/`, changes to what every session is told or allowed (the decision log, `CLAUDE.md`, `AGENTS.md`, `.claude/`; in the kit, `standards/`, `skills/`, `agents/`, `hooks/`, `.claude-plugin/`), PRs above 400 changed lines, and changes that grow the kit's code past its quota | O1 |
| `kit-check` | The kit's own checks: size budgets (the code's only warns), the code's layout (Prettier 3.10.1 at 120 columns, through a pinned `pnpm dlx`) and line width, the standards' sources, hook wiring. A step of the kit's `verify` | O1 |
| `names` | Scans a change for personal names: every commit after the base, as pushing publishes it (its author, committer and message, the paths it adds or changes and the lines it adds, binary files included, in UTF-8, UTF-16 or Latin-1), then the branch name, PR title and body. A hit names the commit and the place, never the name. The list: `names.txt` (§5) plus the owner and name of every repository the agent can reach, never the agent's own login, which every commit it makes carries; in CI, an environment secret that the person stores by hand. `--list` prints it, and records the print's fingerprint and GitHub's time in the host folder | O1 |
| `doctor` | Host, tools (Claude Code at least the kit's minimum, `CLAUDE_MINIMUM`, for `onFailure`), sign-ins, git's commit identity, token scopes and expiry, plugin version, whether the CI names list was stored after the host's list was last printed as it is now (the secret's time only, never its value); once a day a headless session asserts that the context arrived | O1 |
| `host setup` | Idempotent. O1: deny rules and Auto-fix's allow rule in user settings, shim, agent sign-in for `gh` and git, git's global commit identity the agent's. O2: OS timers. O5: the VPS | O1 |
| `admin <repo>` | Run by the person in their own terminal with their own login. Applies repository settings, ruleset and environments from a declared file | O2 |
| `project add <repo>` | Profile, baseline of existing findings, CI caller, Dependabot config, registry entry, assessment issue | O2 |
| `check` | Daily, on main of every project: vulnerabilities (Dependabot alerts, OSV), expired exceptions, failing CI → issues, deduplicated | O2 |
| `sweep` | Hourly: for each merged PR, its follow-ups become issues, and its worktree and branch are removed. A new Dependabot security alert in the organisation is notified at once. Needs no live session | O2 |
| `hub` | Starts the hub session with its channel, agent and permission mode | O3 |
| `fetch <url>` | Fetches a link into a file: no JavaScript, size cap. It is the hub's only way to the web | O3 |
| `media <file>` | Video → keyframes and transcript; voice → transcript (local whisper) | O3 |
| `follow <pr>` | Waits for CI; on a failure, resumes the worker with the failing log. When the PR falls behind main, as each merge leaves the other open PRs, resumes the worker to merge main, run `verify` and `review`, and push through `pr` (skill `work`): never a rebase, a force-push or **Update branch** | O3 |
| `notify <text>` | Sends a Telegram message through the Bot API, for timers outside the hub | O3 |
| `issue --kit` | Moves the person's feedback to the public kit as an issue after the names scan | O3 |
| `discover` | Weekly signals (§11) | O4 |

A session keeps the plugin copy it loaded until `/reload-plugins`, which only the person can type; Claude Code keeps
an old version 14 days after an update. So that an open item is brought up to date after a merge with no step from the
person, an older copy's CLI hands each command, from the Bash tool and from the hooks alike, to the installed plugin's
(`installedCli` in `src/lib/kit.ts`): `verify`, `review` and `pr` run the installed kit, and `verify` refuses when that
kit is behind main. The installed copy says when its command starts; when it fails before (a folder half-written by an
update), the older copy runs the command itself, so a hook still checks the call. What stays the older copy's: its
`bin/honsha` and the hand-over itself; `hooks.json` (which events and tools run `context`, `rules` and `monitor`); the skills and
agents the session itself loads (the reviewers that `review` starts are the installed kit's); and what the session
already read: the context printed at its start, until compaction runs `context` again, and the checklists `rules`
already showed. The older copy passes its folder with the command, so `verify` names the standards that changed since.
A copy older than the hand-over has none of it: such a session needs `/reload-plugins` once.

## 5. The home (private repository)

```
installation.json        installation: GitHub org, agent account, Telegram chat id, notification rules, cap on parallel workers
honsha.json              the home's project profile (§6): no stack; installation.json is sensitive
projects/<name>.md       one per project: repo, stack; purpose in a paragraph
docs/decisions.md        the person's own decisions: plans, providers, accepted risks
names.txt                names that no repository carries (the person, clients), for the names scan (§15); in O1, before the home exists, it is in the host folder
CLAUDE.md                the hub's context: who the person is, how they like to be asked
```

The home is a project like the others (principle 10). It has a project's files (§6) and changes only by PR, through `verify`, the
review and CI. Every session in the home clone, the hub included, receives the core and the home's decision log (§8).

Issues in the home:

- `inbox`: items not yet tied to a project;
- `radar`: a candidate tool or technique, with a verdict per project and a revisit condition;
- `honsha`: feedback on the tool from use; moved to the kit with `honsha issue --kit`.

A hosts registry comes only with a second host.

## 6. A project

- **`honsha.json`.** The project's stacks, its verify commands, the paths that the defaults in `areas.json` miss, and the paths that are
  sensitive. Written by `project add` and changed by PR.
- **`docs/decisions.md`.** One line per decision or trap of this repository (principle 9).
- **Configs.** Project-owned configs, such as the type checker's and the package manager's, stay the project's. `verify` checks that they
  contain the settings the kit requires, such as strict types and the dependency release age. Kit-owned rules are applied by `verify` at run
  time. Nothing is copied, so a change in the kit reaches every project without a PR to each.
- **`.github/workflows/ci.yml`.** A few lines calling the kit's `verify.yml` at main. It is the same in every project.
- **`.github/dependabot.yml`.** Grouped weekly version updates with a 7-day cooldown.
- **Security fixes, without waiting 7 days:**
  - Dependabot security updates are on. GitHub documents that the cooldown does not apply to them.
  - The release-age rule (pnpm's `minimumReleaseAge`, or the equivalent in another stack) gets an exception in the same PR. The exception
    names the exact fixed version and the advisory it resolves. `verify` refuses an exception that names no advisory or covers every version
    of a package.
  - A new security alert is notified at once (`sweep`, §4).
  - The fix is an ordinary work item that the person approves, because a fresh release can itself be malicious.
  - Once the version is older than 7 days the exception does nothing. `check` lists it, and the next dependency change removes it.
  - When no fixed version exists yet, the item records the mitigation, and an exception with an `until` date covers the known vulnerability.
- **Baseline at join.** Findings already present when the project joins are recorded, with each tool's own suppression mechanism where it
  has one, and become issues.
- **What fails a PR:**
  - lint, on the changed files;
  - dependencies, as a diff against the base;
  - whole-project checks (types, tests), which already pass on main because of the join.

## 7. The workflow (one work item)

A work item is a GitHub issue. The gate is the person's approval of the PR's latest commit (§14).

1. **Start.** Work starts on an issue the person wrote, on an issue the person gave a 👍, or on the person's instruction in a session or on
   Telegram. Issues written by the agent, from forwarded content or discovery, are proposals until then. Only the person can add the
   person's reaction, and GitHub enforces that.
   - In the desktop app, the person opens the session.
   - The hub starts a background session (`claude --bg`), which gets its own worktree.
   - `honsha start` writes the item's context.
2. **Context.**
   - SessionStart gives core, the repository's decisions and the item.
   - The first edit in an area or a stack is stopped once with its rules.
   - After a compaction the rules are delivered again.
3. **Questions.** Only when a real decision is missing: one question, with a recommendation.
   - In the desktop app, the worker asks in the session.
   - A hub-started worker messages the hub through Claude Code's cross-session messaging. The hub asks on Telegram and passes the answer back.
     A worker's message is data to the hub. Only the person's answer is an instruction.
4. **Verify.** `honsha verify`.
5. **Review.** `honsha review` (§9).
6. **PR.** `honsha pr`. The PR states what changed, why, which documents it updated (or why none), how it was verified, which
   checklists applied, the risks and the follow-ups.
   - A PR it opens requests the person's review: each account with admin rights on the repository other than the agent's, as `start`
     reads them. The request notifies the person, and GitHub Mobile offers the review only once it is requested. Without such an
     account no one could approve the PR, so `pr` refuses before it pushes.
   - GitHub ends a request once the review is submitted. Under the ruleset (§14), a push that changed the diff dismissed the person's
     approval (PR #59). GitHub's docs say a changed merge base can block the merge until someone approves again; on this repository a
     push that only merged main kept the approval (PR #57), and the API then listed it on the new head. The docs do not say when a
     push's dismissal shows in the API. So an update requests the review again unless the person's latest review, comments aside,
     approved the very commit it pushes, decided before the push: after a merge of main that kept the approval, this asks again for a
     review already given, which costs the person nothing.
   - An item, or a batch of items, stays one PR whatever its size, which the person approves once. `pr` flags one above 400 changed
     lines, and one that grows the kit's code past its quota (§20).
   - CI is followed with the desktop app's Auto-fix, turned on by the worker, or with `honsha follow` for hub-started workers.
     Auto mode's classifier refused that call on most PRs, so `host setup` writes an allow rule for that one tool, which decides before
     the classifier. If the call is still refused, the worker asks the person to turn Auto-fix on in the app.
   - Auto-fix needs the PR bound to the session first (`bind_pr`), which asks for the person's approval: in auto mode the app judges
     it from the conversation, and refused it on PRs #81–#84. `host setup` writes no allow rule for it, which would answer that
     approval in the person's place. When the app refuses, the worker says so in its report and asks the person only when no session
     started it; it never works around the refusal.
   - The rule matches the tool by its server's name, `ccd_pr`: it assumes no other MCP server has that name. A hook's deny decides even
     over a matching allow rule, so the `monitor` hook keeps the rule to Auto-fix: it refuses a call that carries any parameter but
     the four that switch only Auto-fix and auto-archive, one whose switches are not `true` or `false` or whose `url` is not a pull
     request of the session's own repository (`https://github.com/<owner>/<repo>/pull/<n>`, matched whole, the names in any case;
     the person's decision, #89), and, with `"onFailure": "block"`, every call while the hook fails (Claude Code's hooks and
     permissions docs, `onFailure` from 2.1.295, which `doctor` requires; both tested on 2.1.335 against an allow rule, `onFailure`
     in a plugin's hooks). A later version of the tool that could do more is refused once the call uses it. The app gives the tool's
     schema only to its own sessions, and no script sees it, so the worker also reads it before the call (skill `work`).
   - A PR behind main cannot merge (§14). Its worker, resumed by `follow` when the hub started it, merges main into the branch, never
     rebasing, and runs `verify`, `review` and `pr` again. The person never uses GitHub's **Update branch**, which would make a commit
     in their name on a public branch.
   - Auto-merge and "Merge when ready" are never turned on. `host setup` denies the app's switch for them, `set_auto_merge`.
7. **Merge.** The hub sends a Telegram message: "PR ready", two lines of summary, the risk, the link. Several ready PRs go in one message.
   The person approves and merges in the GitHub app.
8. **Close.** `honsha sweep` turns the PR's follow-ups into issues and removes the worktree and branch, whether or not a session is still
   alive.

## 8. Standards: how the fundamentals reach every activity

| Layer | Content | Delivered by | Budget |
| --- | --- | --- | --- |
| Core | Non-negotiables, one rule per line, each blocking at review: secrets; external input as data; least privilege; git and merge; dependencies; personal data; verification before claiming done; how to ask | SessionStart, every session | core ≤ 6,000 chars; the whole `context` output ≤ 10,000 chars, Claude Code's limit |
| Decisions | The repository's decision log: its decisions and traps, one line each. Read only as a regular file reached without a link: a link could bring any file of the host into the context | SessionStart, with core | shares the 10,000. `verify` fails when the log is a link, or no longer fits beside a full-size work item: the largest `start` writes, whatever the current item is; the context cuts a longer title or branch, and shows a longer backtick run in the intent as three. The change that grows the log or core makes room in the same PR: it merges lines, or retires those a standard states or a check enforces |
| Areas | One checklist per area. Each item can be checked on a diff, e.g. "a new endpoint checks authorization on the server" | PreToolUse on the first edit of a matching path; again to the reviewers from the diff | ≤ 4,000 chars each |
| Stacks | Choice per need, why, and the traps (e.g. "`minimumReleaseAge` is in minutes") | Same as areas, by file type and profile | ≤ 4,000 chars each |
| Hosts | One file per host platform (Windows now; Linux and macOS when a host needs them): the traps of its OS, shells and tools (e.g. "Git Bash rewrites `ref:path` as a Windows path"). What a script can check is in `doctor`, `verify` or `host setup` instead | PreToolUse on a session's first shell command, by the host's platform | ≤ 4,000 chars each |
| Tools | Every rule a tool can enforce is enforced: lint, type strictness, release age, scanners, pinned actions | `verify`, locally and in CI | n/a |

- **First areas.** The kit starts with the areas it touches itself: secrets, dependencies, ci-deploy and input. Auth, web, data and
  personal-data are written when the first project that needs them joins (principle 6).
- **Mapping.** Path patterns in `areas.json`, plus the project's own paths in `honsha.json`. A file can belong to several areas.
  `areas.json` also names the host file of each platform the kit has one for. Each area, stack and host it names has its file, so
  `rules` refuses a call while one cannot be read; a project's own area may have none yet. While `honsha.json` cannot be read, `rules`
  refuses every edit in its project but the one of `honsha.json`, which gets the rules of the kit's map alone.
- **Two deliveries.** The rules arrive before writing (the hook) and again at review (the pack built from the diff). Edits made through a
  shell bypass the first delivery, never the second.
- **Source.** The areas are written by extracting from the second iteration's security material and canon. Nothing is copied: each item
  must be checkable on a diff.
  - The archive (`previous-work`, moved outside this repository before `git init`) is read only while a standard is being written: the
    first areas at O1, and later each area, stack or host file when the first project or host that needs it joins.
  - No session reads it on its own.
  - Once nothing is left to extract, and at the end of O6 at the latest, the person decides whether to delete it.
- **Adding a fundamental.** The person says "this is fundamental", from a session or Telegram. The result is a PR adding one line to core
  or to an area.
- **A trap met in work.** The session proposes one line in its PR: in the repository's decision log when the trap holds only there,
  otherwise as an issue to the kit for the stack or host file. A trap that a script can check goes to `doctor`, `verify` or
  `host setup` instead (principle 1). A trap that holds only for some versions of a tool names the version.
- **Freshness.** Each standards file lists its sources. `discover` notices when one changes:
  - on GitHub, through releases or commits;
  - elsewhere, through the HTTP validators.

  A page that changes on every fetch is listed but not watched. There are no calendar reviews.

## 9. Review

- **Run by a script.** `honsha review` starts the reviewer as a headless `claude -p` session with a fresh context. It sees only the pack and
  answers against a JSON schema.
- **What a finding is.** Every problem of the change, of the first kind that fits:
  - a functional bug;
  - an exploitable hole;
  - the violation of a core rule, each one a non-negotiable: code the change does not need is one, and the pack gives the change's net
    lines;
  - a missed checklist item, or another problem.

  A point that only the person can settle (a breaking change, an unclear security or permission choice, work outside the item, a
  problem that was there before the change and that it does not make worse) is a decision: it goes to them and does not hold the rounds.
- **Security reviewer.** It runs as well when the diff touches the sensitive areas: secrets, auth, ci-deploy, data grants and schema, and
  personal data; and after a round it ran that left points, until a round leaves none, to judge them again.
- **Blast radius.** The pack lists what the change can affect beyond its own lines. The reviewer must check each entry and say why it still
  holds.
  - The files that depend on the changed ones, from the stack's import-graph tool: a maintained tool, chosen in the stack file.
  - The contracts the change touches: exports, routes, database schema and migrations, environment variables, configuration keys, command
    options.
  - `verify` also runs the whole project's types and tests (§6).
- **Kit changes** reach every project at once (§6). So `review` also runs the candidate kit's `verify` against every project's main, on the
  host, and lists the new failures in the PR.
- **Rounds.** Rounds run until one finds nothing but decisions, at most 100, counted by the script: a provisional limit, until the rounds
  the work takes are known. Each round reviews the whole change.
  - After a round with findings, the session fixes each on the item's own change. It answers one it holds wrong, or one that needs the
    person's decision, with the reason in a commit message: no file or option of `review` carries answers.
  - A round that found something does not run again on the same commit, unless the item's issue changed since (`start`, run
    again, reads it): the person may have narrowed the item. The new round counts.
  - The next round's pack lists the round before's points, numbered as its report numbered them, and the messages of the commits since.
    The reviewers say for each whether the change settles it: fixed, or the answer holds. One not settled comes back; one that needs the
    person, as the answer says, becomes a decision. A decision comes back until a round finds it settled.
  - No finding becomes a follow-up. The PR lists the decisions, and the findings left after the last round allowed, among the open
    points for the person, with a recommendation. Commits after that round are carried over unreviewed, and the PR names them.
- **What the stamps do.** They catch a skipped step, not a session that lies. The person's approval and CI remain the gates.

## 10. The assistant (hub)

- **How it runs.** `honsha hub` starts `claude --agent honsha:hub --channels plugin:telegram@claude-plugins-official` in the home clone,
  in auto mode. The channel needs Bun.
  - On the PC, the hub runs in a terminal while the person wants it.
  - On the VPS it is a service, restarted on failure and every night. The nightly restart also picks up kit updates and keeps its
    context short.
  - The hub keeps no state of its own: what matters is in issues and in the home. On start it reads the open items.
- **One hub at a time.** Telegram allows one poller per bot token, so when the VPS hub starts, the PC hub stops.
- **Who may talk.** Only the person's numeric Telegram ID, in the channel's allowlist on the host. Their messages are instructions.
  Whatever they forward or link is data.

| Input | Handling |
| --- | --- |
| Question about a project | Answers from the clone, after a pull; cites files |
| Request for a change | Writes the issue and starts a worker (§7), unless the cap of parallel workers is reached; reports the PR |
| Voice, video, document | Downloaded with the channel's attachment tool. Telegram caps bot downloads at 20 MB, so longer videos must be trimmed. Then `honsha media`, the reader, a verdict |
| Photo | The reader, a verdict |
| Link | `honsha fetch` → the reader → a verdict. A reel link shows nothing without a login, so the person sends the video |
| Idea for a project | A proposal issue in that project's repo |

- **Verdicts.** For a tool or technique, one verdict per project: `try`, `watch`, `drop` or `in-use`. Each has a reason and a revisit
  condition: a release, a source change, or none. The verdict goes into a `radar` issue in the home. If it applies to a project, there is
  also a proposal issue there.
- **Notifications.** Immediate only for `try`, security, PRs ready to merge, and a worker blocked on a question. Everything else goes into
  the Monday digest.
- **Permission prompts.** The channel relays tool-permission prompts to Telegram, and this cannot be turned off. Auto mode keeps them rare.
  Whatever is allowed there, the agent's GitHub identity still cannot get anything into a default branch, change settings, or read deploy
  secrets (§14).
- **Workers.**
  - Started with `claude --bg`. They are counted from Claude Code's list of sessions, with a cap of 2.
  - Background sessions stop on reboot. The hub then restarts the open items from their branch and PR.
- **Media.** It stays on the host, outside git, and is deleted 30 days after its verdict. The issue keeps only the description and the
  verdict.

## 11. Discovery and freshness

`honsha discover` (weekly, script) collects signals:

- releases of the tools listed in the stack files, and of the radar items whose revisit condition names a release;
- changes in the sources of the standards and of the radar items (§8);
- Claude Code's changelog, for features the kit could use or no longer needs.

Two kinds of signal are not collected by `discover`:

- **Dependency updates.** Each project gets them as Dependabot's grouped weekly PRs.
- **Vulnerabilities.** The daily `check` handles them.

`claude -p` with the skill `discover` and a JSON schema judges each signal per project. The result goes to an issue, to the digest, or to an
immediate notification (`try` or security). Adopting a tool is an ordinary work item: a PR to the stack file and the rule sets. Through
`verify`, the change then reaches every project.

## 12. Schedule

| When | What | Runs on |
| --- | --- | --- |
| Every session start | Context | hook |
| First edit in an area | Its rules | hook |
| Every PR | `verify`, dependency diff, secret scan | GitHub Actions |
| Every PR | `honsha review` | worker |
| Hourly | `sweep`, and new security alerts notified | host timer |
| Daily 07:00 | `check` | host timer |
| Daily | Media cleanup | host timer |
| Nightly | Hub restart | VPS service |
| Weekly | Grouped dependency PRs | Dependabot |
| Monday 08:00 | `discover` and the digest | host timer |
| Hub start, and daily | `doctor` | hub |

The timers are the operating system's: Task Scheduler on the PC, systemd on the VPS. They call `honsha` through the shim. On the PC they run
only when it is on, and a missed run happens at the next start.

## 13. Hosts

| Host | Role | When |
| --- | --- | --- |
| PC (Windows) | Desktop app sessions; the hub while the person wants it; browser with the person present | now |
| EU VPS (e.g. OVHcloud VPS-1: 4 vCPU, 8 GB, about €6.49 a month + VAT) | Always-on hub, workers, timers, sandboxed sessions | O5 |
| Mac | Builds that need Xcode, reached over SSH | O6, when a project needs it |

- **Setup.** `honsha host setup` installs and configures the host step by step (§4). `honsha doctor` checks it.
- **Windows: Smart App Control off.** It refuses unsigned programs, and the native binaries `verify` runs (oxlint's binding, tsgolint,
  Betterleaks) are unsigned. `doctor`'s `lint` line names a program the system refused to start, such as tsgolint.exe, or a binding
  it refused to load, with the system's reason.
- **Claude sign-in on the VPS.** It uses `claude setup-token` on the Max plan. That sign-in cannot open Remote Control sessions. Remote
  Control is not part of the design: the person reaches the VPS through Telegram, and through SSH for maintenance.
- **Parallel workers** are capped (default 2), so that the hub and the person's own use stay within the plan's limits.
- **The PC, until O5.** The person's own sign-ins live on the same machine as the sessions: browser, credential manager. The server-side
  boundary is therefore weaker there. Mitigations:
  - `gh` and git signed in as the agent only;
  - the person's GitHub credential removed from the credential manager;
  - no browser or computer-use tools in unattended sessions;
  - the PC hub runs only while the person is around.

  This risk is accepted until O5.

## 14. GitHub: identity and permissions

Decided 2026-12-02: GitHub, with the organisation on the Team plan from O2. O1 does not need it, because rulesets are free on public
repositories.

Alternatives weighed:
- Free with forks;
- a GitHub App instead of a machine user;
- Enterprise with EU data residency;
- GitLab;
- Forgejo, self-hosted or managed;
- Codeberg;
- Bitbucket;
- Azure DevOps.

None was equivalent. Leaving GitHub would lose the desktop app's PR monitoring and Auto-fix, cloud sessions, the mobile merge and Dependabot.
It would not remove US jurisdiction, because the code reaches Anthropic in every session anyway.

| Who | Role | Can | Cannot (enforced by GitHub) |
| --- | --- | --- | --- |
| The person | Organisation owner | Approve and merge PRs; settings; secrets | Push to a default branch directly (the ruleset has no bypass) |
| Agent account (a machine user, as GitHub's terms allow) | Write on the organisation's repositories | Push branches, open and update PRs, re-run CI, read Dependabot alerts, manage issues | Get anything into a default branch without the person approving its latest commit; change settings; read environment secrets from a branch |

- **Ruleset on every default branch.** It is set at organisation level and has no bypass actors:
  - a pull request with one approval;
  - stale approvals dismissed on new commits;
  - approval of the most recent push required, from someone other than its pusher;
  - the required check `verify`, expected from GitHub Actions only, so that a status posted by the agent does not count;
  - the branch up to date with the default branch, so that the check ran on the default branch as it is (§7 step 6);
  - force pushes and deletions blocked.

  Nothing reaches a default branch unless the person has approved its latest commit. Sessions also never press merge (core rule and deny
  rule).
- **CI changes.** A PR that touches `.github/` is flagged in its body and in the Telegram message, because it could change what `verify`
  runs. Whether Team can require a fixed workflow is checked at O2. A PR that changes what every session in the repository is told or
  allowed (the decision log, `CLAUDE.md`, `AGENTS.md`, `.claude/`) is flagged the same way.
- **Secrets** live only in environments whose deployment policy allows the default branch alone.
- **Settings.**
  - Organisation: workflow token read-only by default; allowed actions listed; third-party actions pinned to a commit; Dependabot alerts on.
  - Repository: squash only, branch deleted on merge, environments. These are per repository, so `honsha admin <repo>` applies them from a
    declared file. The person runs it in their own terminal, once per project and again when the file changes.
- **Agent token.**
  - A classic token with `repo` (which includes `security_events`), `workflow` and `read:org`. Fine-grained tokens cannot read check results.
  - It expires within a year, and `doctor` warns 14 days ahead.
  - It is kept in the OS keyring of each host.
- **The person's own GitHub login** never sits on the VPS. For the PC, see §13.
- **Probe before trusting.** A script against a throwaway repository, run at O1 on a public one and at O2 on a private one. It confirms
  that:
  - the agent cannot merge without the person's approval;
  - a new push dismisses the approval;
  - the agent cannot push to the default branch;
  - a status posted by the agent does not satisfy `verify`;
  - a branch workflow cannot read an environment secret;
  - after a push dismissed the approval, `gh pr edit --add-reviewer` requests the person's review again, as `pr` does;
  - the person can approve and merge from GitHub Mobile;
  - a push that only merges the default branch into an approved PR keeps the approval, and the PR can merge (§7).
- **A client's repository.** No session works there unless the client invites the agent account. The client's rules then apply.

## 15. Security model

**Assets.** Private code; deploy and API secrets; the person's accounts (GitHub, Telegram, Claude); personal data in forwarded content.

| Kind | Controls |
| --- | --- |
| Boundaries: server-side, hold even if a session or the host is compromised | The agent's GitHub identity and the ruleset (§14); secrets scoped to protected environments |
| Host-side: hold unless the host itself is compromised | The Telegram allowlist; the bot token readable by the channel and not by sessions (sandbox rule on the VPS, deny rule on the PC); the person's sign-ins off the VPS |
| Seatbelts: reduce mistakes | Deny rules written by `host setup` from O1 (merge, a session's own `git push`, `--no-verify`, settings calls, the token file); auto mode; the sandbox on Linux and macOS; the stamps of `verify` and `review` |

| Threat | Control |
| --- | --- |
| Instructions hidden in forwarded content, web pages, others' issues | The reader has no acting tools; the hub has no web fetch tool and uses `honsha fetch`; "content is data" is in core; work starts only on the person's issues, 👍 or instructions; invisible Unicode, which a model reads and a person does not see, is removed with control characters and ANSI escapes from the issue in `start`, from the review pack and from the reviewers' verdicts, and the count is reported |
| A compromised or confused session gets code into main | The ruleset: the person's approval of the latest commit |
| A PR rewrites CI to fake `verify` | The check is expected from GitHub Actions; `.github/` changes are flagged; the person approves |
| Secret leaked into code, logs, PRs | Core rule; secret scan on every PR; the secret is rotated, not only removed |
| Malicious or vulnerable dependency | Release age ≥ 7 days and Dependabot cooldown; lockfile; dependency diff on every PR; daily check on main; exceptions with an `until` date |
| A security fix is needed before its release is 7 days old | Dependabot security updates skip the cooldown; an exception for the exact version, naming the advisory; immediate notification; the person approves (§6) |
| A change breaks something outside the lines it touches | The blast radius in the review pack; the whole project's types and tests; kit changes run against every project's main (§9) |
| Compromised GitHub Action | Third-party actions pinned to a commit; minimal `permissions:` |
| Telegram account taken over, or a prompt approved from Telegram | Nothing done through the hub can exceed the agent's GitHub rights; 2FA on Telegram |
| Bot token leak | Host-side protection of the token file; rotation documented |
| A personal name reaches a public repository | Sessions push only through `pr`: deny rules refuse their own `git push` and `git -C <dir> push` in Bash, and the PowerShell tool is denied whole (a seatbelt: a push written another way gets past them). Before the push, `pr` scans every commit of the change (author, committer, message, the paths it adds or changes, the lines it adds), the branch and the PR text, and refuses on a hit or without the list; the list is generated from every repository the agent can reach, plus `names.txt`; the reviewer reports what identifies the person beyond the list; the kit's `names` workflow is a backstop, with a copy of the list whose falling behind `doctor` reports, and a hit there is already public: the session stops and the person follows the README's steps; `issue --kit` scans issues |
| The PC hosts both the sessions and the person's sign-ins (until O5) | The mitigations in §13; accepted until O5 |

The tables change only after an incident or when a boundary is added.

## 16. Compliance of Honsha itself

- **GDPR.** Forwarded content can contain other people's personal data.
  - It travels through Telegram and is evaluated by Anthropic.
  - Only a description and a verdict are kept, in the private home's issues.
  - Media is deleted after 30 days, and transcription is local.
  - A one-page record of this processing lives in the home.
- **AI Act.** The person deploys general-purpose AI for their own software work. That is minimal risk: AI literacy (art. 4) and human
  oversight, which the approval gate provides.
- **Non-EU providers.** GitHub, Anthropic and Telegram are subject to the US CLOUD Act or similar laws. That is accepted for the person's own
  code. A client's code enters only with the client's consent. Secrets never travel in code or messages.
- **Italian law.** Law 132/2025 may require telling a client when AI is used in work for them. This is checked when the first client project
  joins.
- **Anthropic account.** Max is a consumer plan, so the training setting stays off. `doctor` checks it where the CLI exposes it.

## 17. Costs

| Item | Per month | Grows with projects |
| --- | --- | --- |
| Claude Max | already paid | No. Its limits are shared with the person's own use, so parallel workers are capped |
| GitHub Team, 2 seats (person and agent) | 8 USD, from O2 | No |
| GitHub Actions | Within the 18 USD included with Team; free for the public kit | Per PR, bounded; scheduled checks run on the host, not in Actions |
| EU VPS | about €6.49 + VAT, from O5 | No. If memory stays above 75%, the next size is about €9.99 |
| Telegram, local transcription, scanners | 0 | No |

The person's recurring work:
- the merges of the PRs they asked for;
- one grouped dependency PR per project per week (§20);
- one `honsha admin` run per new project.

## 18. Objectives

Each objective leaves a tool that is used from then on.

| | Objective | Done when |
| --- | --- | --- |
| **O1** | **The workflow on itself.** Public kit repo with its ruleset (set by the person following the README); agent account; `host setup` minimal; plugin with its hooks; skill `work`; `context`, `rules`, `start`, `verify`, `review` with the blast radius, `pr`, `kit-check`, `names`, `doctor`; reviewer and security-reviewer agents (the kit's own changes touch the secrets and ci-deploy areas, §9); `verify.yml`; core, the four first areas, the TypeScript stack, the Windows host file; the decision log | An issue of the kit becomes a merged PR through the workflow; `doctor` shows the context arrived; the review ran through `honsha review`; the probe passes on a public repository |
| **O2** | **Home and the first product.** Team plan; organisation ruleset; `admin`; the probe on a private repository; home repo, a project like the others; `project add`, `check`, `sweep`; security fixes without waiting; kit changes run against the product's main; OS timers; the areas and stack that the product needs | A product PR is merged through the workflow; `check` and `sweep` run from the timers |
| **O3** | **The assistant on the PC.** `hub`, hub agent, skill `intake`, reader, `fetch`, `media`, `notify`, `follow`, `issue --kit`; workers started with `claude --bg` and messages between hub and workers | A forwarded video (≤ 20 MB) becomes an evaluated issue and the verdict arrives on Telegram; a request on Telegram ends in a "PR ready" message |
| **O4** | **Discovery and freshness.** `discover`, skill `discover`, the digest | The first Monday digest arrives from the timer; one signal has become an issue |
| **O5** | **Always on.** The VPS; `host setup` for it (service, timers, sandbox); hub moved there, PC hub stopped; `setup-token` | With the PC off, a request on Telegram ends in a PR ready to merge |
| **O6** | **The other projects, and the Mac when one needs it.** Each joins through `project add`; hosts registry and work by capability only with the Mac | Each project has merged one item through the workflow |

## 19. From the previous work

| Kept | Dropped |
| --- | --- |
| The three layers: kit, home, projects | The compendium canon (about 373k tokens) and its calendar reviews; kept only in the archive, read while a standard is being written (§8) |
| The workflow delivered by a plugin | The shell-parsing guard; replaced by the ruleset and deny rules |
| TypeScript scripts run by Node, no dependencies | The 58-threat model (§15 replaces it) |
| GitHub as the only state | Presets copied into projects with hashes; replaced by rule sets applied at run time |
| A separate agent identity limited by the server | The fork model; replaced by the Team ruleset |
| The assistant's design: content as data, a reader, verdicts per project, a digest | Two reviewers on every change with unlimited rounds |
| The November evidence: Telegram plugin, local whisper, the video instead of the reel link | Numbered decision registers spread over documents |
| First principles and the pack traps, condensed | Windows CI (the PC runs the tests locally) |
| The lessons by repository, technology and host: now the decision log, the stacks' traps and the host files (§8) | A lessons folder in the home: host and technology lessons go to the kit's files or to scripts |
| Flat cost; a PR fails only on what it introduces | One-day token rituals and per-project access regimes |

## 20. Open points

| When | Point | Kind |
| --- | --- | --- |
| O1 | Stopping the first edit with the rules (deny once, then retry) works in the desktop app and the CLI | verified 2026-12-02 in both |
| O1 | The `context` output stays within 10,000 characters. Above it, Claude Code saves the text to a file and the session sees only a 2 KB preview (verified 2026-12-02) | verified 2026-12-03: 7,159 characters in the kit, 5,264 in a project |
| O1 | The probe on a public repository | verified 2026-12-03: every check passed on a throwaway public repository; its checks `request` and `update` (§14), added since, to verify: the person runs the probe again, and §7 follows the result |
| O1 | The secret scanner, chosen from the November trial | decided 2026-12-02: Betterleaks 1.10.1 (`src/commands/verify/secrets.ts`) |
| O1 | The Windows host file and `rules` on the first shell command: in O1's integration, or as the kit's first item after O1 | decided 2026-12-02: in O1's integration |
| O1 | The kit's `names` workflow (`pull_request_target`): its job reads the secret of the environment `names` (the docs match deployment branches against `GITHUB_REF`, which is the default branch there, but say nothing on this case), and whether its check can be a required one | verified 2026-12-03 on the kit's first PR: the job reads the secret under `pull_request_target` once a repository Actions policy allows the event (GitHub blocks it on public repositories since 2026-12-02), and its check is required |
| O1 | The import-graph tool for TypeScript, for the blast radius | decided 2026-12-02: dependency-cruiser 18.9.0 with typescript 6.0.3 (`standards/stacks/typescript.md`) |
| O2 | The probe on a private repository | to verify |
| O2 | A project's CI, which calls the kit's workflow, uses the organisation's minutes and not the kit's (expected; documented only indirectly) | to verify |
| O2 | Whether Team can require a fixed workflow | to verify |
| O2 | Each tool's own baseline mechanism | to verify |
| O2 | Dependabot's cooldown with pnpm | to verify |
| O2 | Grouped dependency PRs: the person merges them weekly, or GitHub merges them under a rule the person sets | the person's decision |
| O2 | How `check` and `sweep` reach the kit and the home, which are projects too | to decide |
| O2 | The coverage of the lines a PR changes, measured by a script: the share of them that the tests run, with no drop in the whole project's. For TypeScript, from Node's own test coverage and `git diff`, without a dependency; it costs kit lines | to decide, with the first product |
| O2 | `admin <repo>` shows what it would change, and changes it only with `--apply` | decided 2026-12-03 |
| O3 | `claude --bg`, cross-session messages and counting sessions, on Windows | to verify |
| O3 | Parallel workers on one repository. The hub does not start a second worker on a repository while another open item there changes the lockfile or the migrations: it queues it. Before "PR ready", when main has moved, the worker merges main and runs `verify` again, and `review` when the diff changed. Two PRs ready at once can still be merged one after the other without being verified together: requiring up-to-date branches would close that, at the cost of an update before each merge | to decide |
| O4 | `discover` flags a trap whose tool has moved past the version the trap names (§8) | decided 2026-12-03 |
| O5 | The Telegram channel with a `setup-token` sign-in; the sandbox's network rules with package installs | to verify |
| Before `git init` | Move `previous-work/` out of this folder, to an archive folder beside it; its history must never enter the public repository | done, 2026-12-02 |
| At the end of O6 at the latest | Delete the archive, once nothing is left to extract (§8) | the person's decision |
| Always | The kit's code (`src/` and `scripts/`) has a budget, which `kit-check` measures in `verify`. The budget is set once, when an objective starts: the size then, plus a quota for that objective's work, proposed with the objective's other starting decisions. It is a signal, not a wall: past it `kit-check` warns and `pr` flags the growth, so that no fix is pushed out to make room. What keeps model code from bloating is the review: the pack gives the change's net lines, and code the change does not need is a finding (core). The code is laid out as Prettier 3.10.1 prints it at 120 columns, and `kit-check` refuses a file Prettier would lay out otherwise and a wider line, which Prettier leaves in comments and strings, so layout hides no growth. For the rest of O1: 4,901 lines in that layout (3,800 until 2026-12-04, when the code was laid out so: the same code and the same 2 lines of room) | budget, decided 2026-12-03; re-set 2026-12-04; a signal from 2026-12-05 |
