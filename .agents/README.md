# .agents

Repo-owned context for AI coding agents. Start with the root `AGENTS.md`: its "Rules"
section indexes `rules/` and says when to read each file. Per-package rules live in
each package's `AGENTS.md`.

## Skills

Third-party skills are kept to a minimum (decision D9). Add one only when a task needs
it, record it in the root `skills-lock.json`, and prefer small repo-specific skills under
`.agents/skills/` (e.g. `test-mobile`, `pr-watch`). A repo-owned skill has no lock entry
(the lock pins upstream sources); Claude Code finds it through a symlink in
`.claude/skills/`.

| Skill | Owner | Use when |
|---|---|---|
| `port-screen` | repo | porting a redesign screen (S1–S22) into `apps/mobile` |
| `animate-expo`, `react-native-best-practices` | third-party (`skills-lock.json`) | mobile motion and performance |
| `vercel-react-best-practices` | third-party, in `.claude/skills/` | React advice; `CODING_STANDARDS.md` says which rules it must not override |

## Keeping this lean

Each rule file is short and single-topic, and listed in the root `AGENTS.md` "Rules"
index. Link to vendor docs instead of pasting them or generated rule blocks here. If a
rule stops being true, fix or delete it in the same PR that changes the behavior.
