# local-publisher

## Legacy reference: `old/`

`old/` is the previous implementation, kept as a separate git repo (`github.com/caizoryan/local-publisher`). It is **read-only reference**: never edit it. Read it to recover logic and aesthetics the rewrite must preserve. Known problems are catalogued in `old/bugreport.md` and `old/store-architecture-report.md`.

## Agent skills

Skills live in `.agent/skills/<name>/SKILL.md` (`.claude` is a symlink to `.agent` for Claude Code). Read the matching `SKILL.md` when a task fits one.

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix), recorded as a `Status:` line. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
