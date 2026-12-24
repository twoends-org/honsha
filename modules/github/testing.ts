// What `dev/hosts.test.ts` tries this host with.

import type { HostExamples } from "../../base/host-testing.ts";

export const EXAMPLES: HostExamples = {
  addresses: [
    "git@github.com:example/example.git",
    "https://github.com/example/example.git",
    "https://someone@github.example.com/team/project.git",
    "ssh://git@github.example.com:2222/team/project.git",
    "git@example.ghe.com:team/project.git",
  ],
  others: [
    "git@gitlab.com:example/github.com.git",
    "https://dev.azure.com/example/github/_git/project",
    "https://bitbucket.org/example/project.git",
    "https://notgithub.example.com/team/project.git",
    "../github.com/project",
  ],
  merges: [
    "gh pr merge 12 --squash",
    "gh api repos/{owner}/{repo}/pulls/12/merge -X PUT",
    "gh api --method PUT /repos/acme/app/pulls/12/merge -f merge_method=squash",
    "gh api repos/acme/app/merges -f base=main -f head=work/0007-add-login",
    "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"PR_1\"}) { clientMutationId } }'",
  ],
  approves: [
    "gh pr review 12 --approve",
    "gh pr review -a -b fine",
    "gh api repos/acme/app/pulls/12/reviews -f event=APPROVE",
  ],
  allowed: [
    "gh pr create --base main --head work/0007-add-login",
    "gh pr view 12 --json mergedAt,reviewDecision",
    "gh pr review 12 --comment -b 'see the note on the second file'",
    "gh api repos/{owner}/{repo}/pulls/12",
    "gh api repos/{owner}/{repo}/pulls/12/comments",
  ],
};
