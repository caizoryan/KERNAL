# Core components ship with the app, under `core/`

The components in the repo's `components/` folder are Core: named `core/…`, included in every Library and trusted by every Account (ADR 0023). They stay in git and are deployed with the app; a deploy that changes one makes a new Component version, which Documents holding the old one are offered like any other update. Everything else lives in people's Libraries. A new Account can start working without first finding and trusting someone else's components.

## Considered Options

- **No built-ins; today's components move into their author's Library**: no special Account or deploy step, but every new person starts empty and must trust one particular person before anything runs.
