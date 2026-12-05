# Honsha

One workflow for many software projects, delivered to every Claude Code session. A plugin gives each session the
standards it needs: core rules and the repository's decisions at start, an area's checklist at the first edit in it.
A `honsha` CLI does every scripted step from issue to pull request: start, verify, review, pr. The person approves and
merges; GitHub's rules, not the sessions, enforce that.

The kit is generic and public. Anything personal (projects, settings, decisions) lives in the person's own private
repositories. The design is in [docs/design.md](docs/design.md); the decisions in [docs/decisions.md](docs/decisions.md).

## Install

Needs Claude Code, Node 26.13 or later, git and the GitHub CLI (`gh`). In a Claude Code session:

```text
/plugin marketplace add <org>/honsha
/plugin install honsha@honsha
```

From a shell, the same: `claude plugin marketplace add <org>/honsha`, then `claude plugin install honsha@honsha`. Both
install at user scope, so every session gets the plugin. Installed from a clone of the kit instead (a local
marketplace), the plugin is a copy of that folder with its `node_modules`, whose pnpm links fail on Windows (EPERM):
move `node_modules` aside first. The copy is a snapshot: a change reaches sessions only after a reinstall.

On Windows, the host runs with Smart App Control off. It refuses programs without a signature, and native binaries
that `verify` runs have none: oxlint's binding, tsgolint and Betterleaks. The request that oxlint's be signed is open
([oxc-project/oxc#27486](https://github.com/oxc-project/oxc/issues/27486)). With it on, no change to TypeScript
passes `verify`'s lint. When the system refuses to start a program, such as tsgolint.exe, or to load a binding, such
as oxlint's, `honsha doctor`'s `lint` line names it; for a binding, with the system's reason.

Then turn on auto-update: run `/plugin`, open **Marketplaces**, select `honsha` and enable auto-update. It is off by
default for marketplaces other than the official ones. The plugin has no version field, so each commit on main is a
new version. An open session keeps the version it loaded, but its `honsha` runs the installed one, so most updates
need no `/reload-plugins`. One that changes the hooks, the skills or the agents a session loaded reaches it only after
`/reload-plugins` (design §4).

Then allow the actions that the kit's workflows use, on the organisation that holds the kit and the projects, before
the first push: the organisation's **Settings** › **Actions** › **General**, under **Policies**, choose **Allow
\<org\>, and select non-\<org\>, actions and reusable workflows**; check **Allow actions created by GitHub**; add
`pnpm/action-setup@*` under **Allow or block specified actions and reusable workflows**; check **Require actions to
be pinned to a full-length commit SHA**; click **Save**. Without it, the first run of `ci.yml` is a startup failure,
and a run that failed at startup cannot be re-run.

The kit's rules need no step from you. At each session's start the plugin adds the ones missing from Claude Code's
user settings and tells you which it added, so a rule a merged PR adds or changes reaches the host with the plugin
update, which you approved in that PR. They are deny rules, the desktop app's "Merge when ready" switch
(`mcp__ccd_pr__set_auto_merge`) among them, a session's own `git push` (sessions push through `honsha pr`, which scans
for personal names first), posting to issues and PRs by hand (sessions post through `honsha post`, which scans the
same way), the commands that print the agent's token (`gh auth token`, gh's git helper,
`git credential`), and reads of the host's credential stores: Claude Code's `.credentials.json`, git's credential
store, `~/.ssh` and gh's `hosts.yml`. The reviewers get the current rules at each run. The rules are written for Bash;
Claude Code's PowerShell tool is denied whole, so sessions have no other shell to get past them. One allow rule is
among them, for the app's Auto-fix switch (`mcp__ccd_pr__set_monitor`), which auto mode's check kept refusing. The rule
names the app's server, `ccd_pr`: it assumes that no MCP server you add has that name. A session does not take a rule
out: Claude Code lets no allow rule approve a write to its settings files, and the next start writes it again.
`honsha doctor` reports a rule missing.

Then set up the host, in a terminal of your own: what is left is trust, which only you give (the first install, the
agent's sign-in, and later its token's renewal). `honsha` is on the path only in Claude Code sessions, so run the CLI
with Node: this first time from a clone of the kit, `node src/cli.ts <command>`; from then on through the shim that
`host setup` writes in Honsha's host folder (`%LOCALAPPDATA%\honsha` on Windows, `~/.config/honsha` elsewhere),
`node <host folder>/bin/honsha.mjs <command>`, which runs the installed plugin's CLI; scheduled tasks run it too.
Once gh is signed in as the agent account, `host setup` has git use gh's sign-in, and sets git's global `user.name` and `user.email` to the agent's login and its noreply address,
`<id>+<login>@users.noreply.github.com`: commits made on this host carry the agent's name, not yours. It keeps your
previous values once, in `git-identity.honsha.bak` in the host folder, and `honsha doctor` reports a
global identity other than the agent's. What only you can do, such as signing gh in with the agent's token, it prints
as commands to run. First see what it would change:

```sh
node src/cli.ts host setup --dry-run
```

Then run it with the agent's GitHub login, and again until it reports nothing left to do:

```sh
node src/cli.ts host setup --agent <login>
```

Among those commands is a `gh auth logout` for every gh login but the agent's, yours included. On the kit's
repository, do what needs your own login on this host before you run it: [the probe](#probe-it), and the
[ruleset](#the-ruleset-on-the-kits-repository) if you create it with `gh`.

Then list the names that must never reach a public repository: yours, your clients', any name that no repository
carries, and the email address of your Claude account, which Claude Code gives every session, the reviewers
included. Write them one per line in `names.txt` in the host folder. The owner and name of every repository the agent
can reach join the list on their own; a line `!word` drops one of them that is a common word. The agent's own login
never joins it: every commit the agent makes carries it, so it would fail every change. Before it pushes to a
public repository, `honsha pr` refuses without this file, and refuses a change, a branch name or a PR text that holds
a name; so does `honsha post` for an issue or a comment.

## Use

- A project joins with a `honsha.json` at its root: its stacks, its verify commands, its own area paths.
- Ask a session to work on an issue, or run `/honsha:work <owner/repo>#<n>`. The skill runs `honsha start`, the work,
  `honsha verify`, `honsha review` and `honsha pr`, then follows CI. You approve and merge.
- A pull request that `honsha pr` opens requests the review of every account with admin rights on the repository other
  than the agent's: GitHub notifies you, and GitHub Mobile offers you the review. With no such account, it refuses. An
  update requests it again, unless your latest review approved the very commit it pushes.
- In sessions, `honsha` is on the Bash tool's path; in a terminal of your own, run it through the shim (Install).
  `honsha help` lists the commands.

## The ruleset on the kit's repository

Set it by hand, once, on the kit's repository. Nothing reaches the default branch without your approval of its latest
commit and both required checks, `verify / verify` and `names`, passed on a branch up to date with it, and nobody can
bypass it.

On github.com, GitHub offers GitHub Actions as a check's source only once that check has run on the repository:
create the ruleset after the first run of `ci.yml`, and add `names` once its workflow has run on a pull request
([The names check](#the-names-check)). With `gh` no run is needed, because the JSON names the GitHub Actions app. When
the first run of `ci.yml` failed at startup, no check ran and the run cannot be re-run: create the ruleset with `gh`.

On github.com:

1. Open the repository's **Settings**, then **Rules** › **Rulesets** in the sidebar, then **New ruleset** › **New
   branch ruleset**.
2. **Ruleset name**: `default branch`. **Enforcement status**: **Active**.
3. **Bypass list**: leave it empty.
4. **Target branches**: **Add a target** › **Include default branch**.
5. Under the branch rules, check:
   - **Restrict deletions**;
   - **Block force pushes**;
   - **Require a pull request before merging**, with **Required approvals** set to 1, **Dismiss stale pull request
     approvals when new commits are pushed** checked, and **Require approval of the most recent reviewable push**
     checked;
   - **Require status checks to pass**: add the check `verify / verify` (type the name, then click the **+** button)
     and set its source to **GitHub Actions**. GitHub names it after the job `verify` of `ci.yml` and the job `verify`
     of the workflow it calls. Once the workflow `names` has run on a pull request, edit the ruleset and add the check
     `names` the same way. Check **Require branches to be up to date before merging**, so that the checks ran on main
     as it is: two pull requests that pass alone can together break main, or take it over a budget that `verify` then
     fails on every later item.
6. Click **Create**.

Or the same with `gh`, signed in as yourself. Save this as `ruleset.json`; 15368 is the GitHub Actions app, so a
status that anyone else posts under those names does not count. No pull request can be merged until `names` passes,
so set up [the names check](#the-names-check) before the first one:

```json
{
  "name": "default branch",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 1,
        "dismiss_stale_reviews_on_push": true,
        "require_last_push_approval": true,
        "require_code_owner_review": false,
        "required_review_thread_resolution": false
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "verify / verify", "integration_id": 15368 },
          { "context": "names", "integration_id": 15368 }
        ]
      }
    }
  ]
}
```

```sh
gh api --method POST repos/<org>/honsha/rulesets --input ruleset.json
```

When a pull request merges, the open ones fall behind main and can no longer merge. Each one's session brings it up to
date: it merges main into its branch, never rebasing, then runs `honsha verify`, `honsha review` and `honsha pr`, which
pushes. A push that only merges main keeps an approval you gave, as the probe found on 2026-12-05; one that changes
the diff dismisses it: approve it again. Never click **Update branch**: it would make a commit in your name on the
pull request's public branch.

### The names check

The workflow `names` scans each pull request for the names, as a backstop to `honsha pr`, with the default branch's
code: every commit it pushes (author, committer, message, the paths it adds or changes and the lines it adds, which
must be UTF-8 text), the branch name, the title and the body. Its list is a secret of an environment that only
the default branch can use, so no branch's workflow can read it. It runs on `pull_request_target`, which GitHub
blocks on public repositories since 2026-12-02 unless an Actions event policy allows it: without one, every run of
`names` is a startup failure.

1. **Settings** › **Environments** › **New environment**, named `names`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add the rule `main`.
3. **Settings** › **Actions** › **Policies**: create a policy named `names: allow pull_request_target`, with the
   enforcement status active, that targets the workflow path `.github/workflows/names.yml` alone and, under
   **Restrict events**, allows the event `pull_request_target` alone. Runs that a policy blocks show in **Policy
   insights**, under the same page.
4. After `host setup`, print the host's list through the shim, in a terminal of your own. gh then runs as the agent,
   so this is the list that `honsha pr` uses on the host: signed in as you, gh would read the repositories you can
   reach instead.

```sh
node <host folder>/bin/honsha.mjs names --list
```

5. Store it as the environment's secret `HONSHA_NAMES` with your own login, on github.com, since `host setup` has
   removed it from this host: **Settings** › **Environments** › `names`, **Add environment secret**. Store the list
   as printed, and the last one printed.

Without the secret the check fails. Its check run `names` comes from GitHub Actions on the pull request's head commit,
as `verify / verify` does, so the ruleset requires it.

The host's list changes whenever you edit `names.txt` and whenever the agent gains or loses a repository, such as a new
client's. Print it and store it again then: until you do, the check misses the new names, or fails on one dropped.
`honsha doctor` tells you, on its line `names`, without reading the secret's value, which no one can read: `names
--list` keeps a fingerprint of the list it printed and GitHub's time of the print, in `names-printed.json` in the host
folder, and doctor reports when the host's list no longer matches that print, or when the secret was last stored
before it. Nothing reaches a run's log, which anyone can read on a public repository. Doctor cannot tell what you
stored, so a list other than the last one printed goes unnoticed. It finds the kit's repository through the plugin's
marketplace, on GitHub or in a local clone whose origin is there; with any other marketplace the line fails.

An edit of a pull request's title alone or of its body alone starts a run, on the web or with `gh`; an edit that sends
the unchanged title along with the body starts none, so `honsha pr` sends the title only when it changed. Pull requests
from forks get no scan: `names.yml` says why.

#### When `names` finds a name

A red `names` means the name is public already: the push published the branch and every commit on it, and the pull
request shows its title and body. The check only keeps the name out of the default branch, and every step after it is
yours, since sessions never force-push or rewrite pushed history. The check's log names each place, never the name:
a commit's short SHA with its author, committer, message line, path or file line, or the branch, the title or the body.

1. The session pushes nothing more, stops and tells you at once, as for a leaked secret.
2. A name in the body: edit it out, then delete each older revision that holds it. Click **edited** at the top of the
   body, choose the revision, then **Options** › **Delete revision from history** and **OK**. Who edited and when stay
   visible; the content goes. Until then anyone who can read the repository can open it. A pull request's body has
   the same edit history as a comment
   ([Tracking changes in a comment](https://docs.github.com/en/communities/moderating-comments-and-conversations/tracking-changes-in-a-comment)).
3. A name in a commit, the branch name or the title stays on the pull request whatever is pushed later. Squashing at
   merge keeps it out of the default branch only: the old commits stay reachable through every pull request that
   references them, by their SHA, and in any fork made meanwhile
   ([Removing sensitive data from a repository](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)),
   and the timeline keeps an old title in its `renamed` event
   ([Issue event types](https://docs.github.com/en/rest/using-the-rest-api/issue-event-types#renamed)). So close the
   pull request without merging and delete its branch. A session then redoes the work in new commits, rewriting none:
   it renames its branch, makes the item's branch again from the default branch, takes the files over with
   `git restore --source=<renamed branch> --staged --worktree -- .`, removes the name and commits. `honsha pr` pushes a
   branch that GitHub no longer has, so nothing is force-pushed, and opens a new pull request. The branch and the
   title come from the issue's title: for a name there, edit the issue's title first, and the session runs
   `honsha start` again from the main checkout, which makes a new worktree, before it takes the files over.
4. What the closed pull request still shows, only GitHub Support removes, and asking is your call. Support helps only
   with sensitive data whose risk rotating credentials cannot mitigate. The request gives the repository, the pull
   request and the commits' SHAs and says what kind of data it is, never the name or what the commits hold (the same
   page, "Fully removing the data from GitHub").

### Probe it

`scripts/probe.ts` confirms on a throwaway repository with the same ruleset that the agent account cannot merge without
your approval, cannot push to the default branch, cannot satisfy the required check with its own statuses, that a new
push dismisses your approval, that a branch workflow cannot read an environment secret, and that `gh pr edit
--add-reviewer` then requests your review again, as `honsha pr` does. It opens two pull requests and approves both
with your `gh` login. Near the end it asks you to approve and merge the first from GitHub Mobile; then it merges the
default branch into the second, and reads whether your approval stands and the second can merge, as a session's merge
of main does. It prints a checklist and leaves the second pull request open. Leave the check `names` out of that
repository's ruleset: the probe's workflow reports `verify / verify` alone, so `names` would block the final merge.

Run it in a terminal of your own, outside Claude Code: set `GH_TOKEN` to the agent's token in that terminal only, and
keep your own `gh` login for your steps. So run it before you sign that login out as `host setup` asks (Install).

```sh
node scripts/probe.ts <owner>/<throwaway-repo>
```

## Contribute

Through the workflow itself. Open an issue. Work starts once a maintainer wrote it or gave it a 👍: a session works on
it with the skill `work`, and the pull request passes `honsha verify`, `honsha review` and CI before the maintainer
approves and merges it. The kit never names a person, their projects or their clients: `honsha pr` scans for names
before it pushes, and the workflow `names` checks each pull request.

## License

MIT, in [LICENSE](LICENSE).
