# DATANEXIS Frontend Rules

Apply these rules to all work on the DATANEXIS frontend.

## Scope and repository safety

- Frontend implementation belongs in `frontend/`. Do not modify backend source or migrations.
- Put newly discovered API requirements in `docs/frontend/BACKEND_REQUESTS.md` with route proposal, rationale, types and acceptance tests.
- Preserve user changes and unrelated report artifacts. Inspect `git status` before work; never reset, discard, or stage unrelated files.
- Keep credentials, tokens, `.env`, account databases, real datasets and model artifacts out of source, fixtures, logs and commits.
- Use the existing FastAPI account service. Do not create public self-registration or a second auth provider without explicit approval.

## Architecture and data correctness

- Keep strict TypeScript. Reuse typed API clients and shared error handling; do not use `any` to bridge missing contracts.
- Historical candles, indicators, zones, analogs, evidence, explanations and model outputs come from the backend. Do not implement indicator formulas or evidence calculations in the browser.
- Consume the indicator registry/series contract in `docs/frontend/API_CONTRACT.md`. If it is not implemented, use explicitly labelled mock fixtures and write the requirement to `BACKEND_REQUESTS.md`.
- Respect UTC timestamps, as-of semantics, closed-candle boundaries and dataset/version metadata.
- Live Binance Spot WebSocket bars are optional display-only overlays. They never update backend history/evidence, and replay disables live updates.
- Show missing data, loading, stale, offline, unauthorized and backend-error states distinctly. Never silently fake success or switch from a failed live request to mock data.
- Model outputs are research evidence, not financial or trading advice. The locked test set must never be used by the UI.

## Extensibility

- A new widget, indicator adapter or theme must be addable in one module file using the typed discovery pattern in `FRONTEND_SPEC.md`.
- Avoid central switch statements, parallel registries, hard-coded duplicate schemas and feature-specific conditionals spread across components.
- Indicator modules describe rendering/metadata only; parameter validation and calculations are backend-owned.
- Preserve stable IDs for saved widget layouts, drawing collections, indicator sets and themes.

## UI and interaction

- Build an original DATANEXIS visual identity. Do not embed TradingView, use its logo/name, or imitate its branding.
- Support keyboard navigation, visible focus, accessible labels, non-color state cues, readable contrast and reduced motion.
- Drawing tools are annotations, never order/position controls. Validate import files and bound undo history.
- Respect user-specific settings and data isolation. Never share one user's cached account state with another.
- Keep the global disclaimer and per-reading provenance visible.

## Validation and delivery

- Use documented project scripts; run typecheck, lint if configured, build, and the relevant browser-agent checklist after each phase.
- Verify loading, empty, error, replay, account and mock states; use the browser agent, not screenshots alone.
- Do not claim a browser check passed if the browser agent was unavailable or a live API/backend capability was missing.
- Commit one coherent, verified phase at a time on `feature/frontend`. Do not amend or force-push. Preserve uncommitted changes and stop for guidance if the branch is dirty or ambiguous.
