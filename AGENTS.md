# Agent Guidelines

Bundle-specific rules for `@miorin/dsh-session-last-interaction`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, `plugins/AGENTS.md`, and `.agents/skills/`.

## Documentation and locales

- Read [DESIGN.md](DESIGN.md) before changing product behavior, and index implementation notes
  and verification records in [docs/README.md](docs/README.md).

## Structure and boundaries

- Keep this bundle independently installable and toggleable,
  using supported DSH plugin APIs (do not modify DSH or patch its internals).
  The one exception is calling `ClientSessions.handleSessionActivity`, guarded and documented
  in [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md); do not add others without updating that page.
  Keep the factory side-effect-free and release resources in `apply` via `ctx.effect` or `ctx.on`.
