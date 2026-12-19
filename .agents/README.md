# .agents

Repo-owned context for AI coding agents: `rules/` (indexed in the root `AGENTS.md`,
"Read when") and `skills/`. Per-package rules live in each package's `AGENTS.md`.

## Skills

Third-party skills are kept to a minimum (decision D9). Add one only when a task needs
it, and record it in the root `skills-lock.json`, which pins its upstream source.
Prefer a small repo-owned skill; it has no lock entry. Every skill, either kind, lives
in `.agents/skills/<name>/`, and Claude Code finds it through a symlink in
`.claude/skills/`.

| Skill | Source | Use when |
|---|---|---|
| `port-screen` | repo | porting a redesign screen (S1–S22) into `apps/mobile` |
| `orchestrate-spec` | repo | typed by the owner: run a spec's tickets as worker sessions, one PR per batch; workers read its `worker.md` |
| `animate-expo` | `emilkowalski/skills` | mobile motion, gestures and haptics |
| `react-native-best-practices` | `callstackincubator/agent-skills` | mobile performance (FPS, TTI, bundle size, memory) |
| `vercel-react-best-practices` | `vercel-labs/agent-skills` | React and Next.js performance; `CODING_STANDARDS.md` ("React") says which of its rules to skip |
| `convex-cost` | `convex/agent-skills` | previewing Convex spend: the costliest functions from insights, and the cheapest fix |
| `convex-optimize` | `convex/agent-skills` | auditing the Convex backend for security, scale, upgrades and observability |
| `music` | `elevenlabs/skills` | generating music with the ElevenLabs Music API (needs `ELEVENLABS_API_KEY`) |

## Subagents

Claude Code subagents for narrow, repeated jobs live in `.claude/agents/`: each runs
one script and reports, and none commits.

| Subagent | Use when |
|---|---|
| `convex-codegen` | backend `convex/` changed, check:changed reports codegen drift, or a merge leaves `convex/_generated` conflicted |

## Keeping this lean

Each rule file is short and single-topic, and listed in the root `AGENTS.md` "Read
when" index. Link to vendor docs instead of pasting them or generated rule blocks here.
If a rule stops being true, fix or delete it in the same PR that changes the behavior.
