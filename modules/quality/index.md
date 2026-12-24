# When to consider what

The first principles are always with you, and the cards are one command away. The rest of good practice is not
written here, since you know it: this index says when a part of it is due, so that you consider it on purpose and name
it in the plan. Where a line ends with "the person decides", put it to them before you go on.

## The shape of the system

- **A new system, service or module, or one that is split**: its boundaries, what each part hides, which way the
  dependencies point, the simplest style that fits, and what `docs/project/architecture.md` says.
- **A model of the business that grows rules**: the words of the domain, where each rule lives, what changes together.
- **An interface that others call** (HTTP, a library, a command, an event): its contract, compatibility and versions,
  the shape of its errors, limits and pages, and whether a call that is repeated does harm.
- **A new store, schema or migration**: who owns each fact, rules that the store itself holds, a migration that can
  run twice and be taken back, and `docs/project/data-model.md`.
- **A migration or a deploy in which the old and the new version run at the same time**: each reads what the other
  writes, so the change goes out in steps, first what both can live with and last what takes the old form away; when
  the last old one is gone, and what a way back finds.
- **Two processes that exchange messages or must agree**: a message that arrives twice, late or out of order;
  timeouts and retries; what happens while one side is down; how consistent the business needs it to be.
- **A call that can fail or be slow**: a timeout, a retry with a limit, a fallback, and what the user sees meanwhile.
- **More load or more data than today**: a measurement first; then the bottleneck, a cache and what empties it, state
  that can move, a queue.
- **Something that runs in production**: logs, metrics and traces that answer "does it work, and why not"; an alert
  on what users feel; a check that it is alive.
- **Containers, cloud resources, infrastructure**: small pinned images, no root, configuration as code, the least
  rights for each identity, what it costs.
- **A model or an agent as a part of the system**: how it is evaluated before it is trusted, cost and delay, what
  happens when it is wrong.

## Code, beyond its card

- **A problem that a known pattern solves**: name the pattern in the plan. Add none for a problem that the code does
  not have.
- **Code that is hard to change and has to change**: refactor first, in a commit of its own that changes no
  behaviour, and then make the change.
- **A hot path, a large input, I/O in a loop**: the cost as the input grows, batches, and a measurement.
- **Work that runs at the same time**: who owns the state, how the work is cancelled, what holds back a fast producer.

## Security, beyond its card

- **A feature that opens a new way in**: who attacks, through what, to gain what; a few lines of it in the plan.
- **A report of a hole, or an incident**: contain it, tell the person, correct it, then write the lesson.
- **Infrastructure**: what is reachable from outside, the identities and their keys, a backup that was restored once.

## Product

- **A request that is vague**: the result that can be checked, the user that it serves, what is out of scope.
- **An interface for people**: its states (empty, loading, failed, done), use by keyboard and by screen reader,
  contrast, and words that say what will happen.
- **Text that users read, dates, numbers, money**: translation, the formats of each place, plurals, the direction
  of the script.
- **A measure of use, or an experiment**: the decision that the number serves, consent, no person's data beyond need.

## Practice

- **A technology or a dependency to choose**: its age, who maintains it, its licence, what leaving it costs. The
  person decides.
- **A release**: a version that says what changes for its users, a list of the changes, a way back.
- **An urgent correction of what is in production**: the version that really runs there, asked of production and not
  of the branch, is where the correction starts, and nothing unrelated goes out with it. A change starts from the
  default branch: where that holds more than production does, the person decides before it begins. The default branch
  then holds the correction too.
- **CI and deployment**: every check that a person would make by hand, the fast ones first; small steps that can be
  undone.
- **A shortcut that you take knowingly**: told to the person, with what it costs and when it is due, and written where the
  project keeps such things.
- **Code that a model wrote, yours too**: it is reviewed as any other, and what it claims is checked.

## Law (the person decides)

- **Personal data of people in the EU**: purpose and legal basis, the least data, how long it is kept, the rights of
  the person, who else processes it, a breach to report (GDPR).
- **A product with digital parts that is sold in the EU**: security updates, how holes are handled, a list of its
  components (Cyber Resilience Act).
- **An AI system offered or used in the EU**: its class of risk, and the duties that come with it (AI Act).
- **A service for consumers in the EU**: the accessibility that the law asks (European Accessibility Act).
- **An essential or important entity, or one that supplies it**: risk management and reports of incidents (NIS2).
- **A dependency, a font, an image, a dataset**: its licence, and whether it fits how the project is given out.
