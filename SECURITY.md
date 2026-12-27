# Security

## Reporting a vulnerability

Report it in private: on this repository's page, open **Security** and then **Report a vulnerability**. Do not open an
issue or a pull request for it, since both are public.

Say what you found, in which file, command or hook, how to see it happen, and what it lets someone do. The report is
read by whoever maintains the plugin. No time for an answer is promised.

## Which version

The plugin has no numbered versions: each commit of `main` is one, and `main` moves only to a commit that the review and
this repository's pipeline passed. A report is read against the head of `main`, and a correction lands there.
`claude plugin update honsha@honsha` takes it.

## What counts

The plugin's scripts run on the machine of whoever uses it, as that person, in the sessions of Claude Code and in the
git hooks of a repository that has joined. What counts is anything that lets a repository, a file that a session reads,
or an answer of a program make those scripts do what the person did not ask: run a command, write outside the
repository, or show a secret. So does a change that escapes the checks and the review that the project asks for.

It counts by what anyone who uses the plugin can meet, alone or with others: a change that somebody else wrote, on a
branch or from a fork, is ordinary use.

Two things are no vulnerability by themselves:

- **A way past a guard.** The guards are no boundary, and the [README](README.md) says so: they stop a mistake, and where
  the host protects a branch, that is the control. It is a fault worth an ordinary issue.
- **What the README declares**, under "What it does not cover", with what to do about it. What goes further than it says
  there counts.
