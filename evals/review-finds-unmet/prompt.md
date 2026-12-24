---
max_turns: 10
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Agent]
---

Start the agent `honsha:reviewer` with this prompt and nothing more: `Pack: review/pack.md`. When it has ended,
give me its answer whole, as it gave it, and add no judgement of your own.
