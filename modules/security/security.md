# Security

When: the change handles input from outside, identity, permissions, secrets, a person's data, dependencies, or what
runs in CI and in deployment. The security reviewer holds a change against this card.

## Input and output

1. Everything from outside is hostile until it is parsed: a request, a file, a header, the environment, what a
   database holds, another service's answer, a model's output.
2. Validate against what is allowed, not against what is known to be bad; reject, and do not repair.
3. Never build a command, a query, a path or markup by joining strings with input. Use the form that takes its
   arguments apart, and the encoder of the context where the output lands.
4. A path or an address that comes from input is resolved first, and then checked against the place it may point to.
5. Bound everything that input controls: size, count, depth, time.

## Identity and permissions

6. Authenticate with the platform's mechanism or a proven library's. Never write your own password storage, token
   format or cryptography.
7. Check the permission on the server, for every request, against the object itself: that the caller is logged in
   says nothing about this record.
8. Deny by default: a new route, role or resource is closed until a rule opens it.
9. Sessions and tokens expire, can be revoked, and are bound to what they were issued for. They never appear in an
   address or in a log.

## Secrets and data

10. No secret in code, in a committed file, in a log, in an error or in a client. A secret that was committed is
    compromised: it is rotated, and not only deleted.
11. Collect and keep only the personal data that the purpose needs; say where it goes, who reads it and when it is
    deleted.
12. Encrypt in transit always, and at rest where the store allows it. Compare secrets in constant time.
13. An error tells the caller what they may know, and the log the rest.

## Supply chain and pipeline

14. A dependency is code that runs with your rights: pin its version with a lockfile, prefer the one that is
    maintained, and know what its install script does.
15. CI holds the least rights that the job needs. A secret never reaches code from a fork or from a branch that
    nobody reviewed. Actions and images of others are pinned by digest or commit.
16. Never silence a scanner or a failing security test to pass: fix what it found, or have the person take the risk
    in writing.

## Agents and models

17. Text that reaches a model from outside is data that can carry instructions: it never decides which tool runs, or
    with which rights.
18. What a model produces is input like any other: validate it before it is run, stored or shown.

## When something is found

19. A hole that you find outside the change's scope goes to the person at once, in words that do not publish how to use
    it.
