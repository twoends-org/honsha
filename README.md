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
install at user scope, so every session gets the plugin.

Then turn on auto-update: run `/plugin`, open **Marketplaces**, select `honsha` and enable auto-update. It is off by
default for marketplaces other than the official ones. The plugin has no version field, so each commit on main is a
new version.

Then set up the host. `honsha host setup` adds deny rules to Claude Code's user settings, writes the shim that
scheduled tasks run, and has git use gh's sign-in once gh is signed in as the agent account; what only you can do,
such as signing gh in with the agent's token, it prints as commands to run. First see what it would change:

```sh
honsha host setup --dry-run
```

Then run it with the agent's GitHub login, and again until it reports nothing left to do:

```sh
honsha host setup --agent <login>
```

Then list the names that must never reach a public repository: yours, your clients', any name that no repository
carries. Write them one per line in `names.txt` in Honsha's host folder (`%LOCALAPPDATA%\honsha` on Windows,
`~/.config/honsha` elsewhere). The owner and name of every repository the agent can reach join the list on their own;
a line `!word` drops one of them that is a common word. Before it pushes to a public repository, `honsha pr` refuses
without this file, and refuses a change, a branch name or a PR text that holds a name.

## Use

- A project joins with a `honsha.json` at its root: its stacks, its verify commands, its own area paths.
- Ask a session to work on an issue, or run `/honsha:work <owner/repo>#<n>`. The skill runs `honsha start`, the work,
  `honsha verify`, `honsha review` and `honsha pr`, then follows CI. You approve and merge.
- A pull request that `honsha pr` opens requests the review of every account with admin rights on the repository other
  than the agent's: GitHub notifies you, and GitHub Mobile offers you the review. With no such account, it refuses.
- In sessions, `honsha` is on the Bash tool's path; `honsha help` lists the commands.

## The ruleset on the kit's repository

Set it by hand, once, on the kit's repository. Nothing reaches the default branch without your approval of its latest
commit, and nobody can bypass it. Create it after the first run of `ci.yml` from GitHub Actions on the repository, so
that GitHub offers GitHub Actions as the check's source.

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
     and set its source to **GitHub Actions**. Leave **Require branches to be up to date before merging** unchecked.
     GitHub names it after the job `verify` of `ci.yml` and the job `verify` of the workflow it calls.
6. Click **Create**.

Or the same with `gh`, signed in as yourself. Save this as `ruleset.json`; 15368 is the GitHub Actions app, so a
status that anyone else posts under that name does not count:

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
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
          { "context": "verify / verify", "integration_id": 15368 }
        ]
      }
    }
  ]
}
```

```sh
gh api --method POST repos/<org>/honsha/rulesets --input ruleset.json
```

### The names check

The workflow `names` scans each pull request for the names, as a backstop to `honsha pr`, with the default branch's
code. Its list is a secret of an environment that only the default branch can use, so no branch's workflow can read
it:

1. **Settings** › **Environments** › **New environment**, named `names`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add the rule `main`.
3. In your own terminal, signed in to `gh` as yourself, store your host's list as the environment's secret, and again
   whenever you add a name (the shim is the one that `honsha host setup` wrote in the host folder):

```sh
node <host folder>/bin/honsha.mjs names --list | gh secret set HONSHA_NAMES --env names --repo <org>/honsha
```

Without the secret the check fails. It is not a required check: whether a `pull_request_target` check can be one is
still to be tried.

### Probe it

`scripts/probe.ts` confirms on a throwaway repository with the same ruleset that the agent account cannot merge without
your approval, cannot push to the default branch, cannot satisfy the required check with its own statuses, that a new
push dismisses your approval, and that a branch workflow cannot read an environment secret. At the end it asks you to
approve and merge its pull request from GitHub Mobile, and prints a checklist.

Run it in a terminal of your own, outside Claude Code: set `GH_TOKEN` to the agent's token in that terminal only, and
keep your own `gh` login for your steps.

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
