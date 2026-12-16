# apps/web

Next.js 16 App Router app. Design system, brand assets and navigation shells: [docs/design-system.md](../../docs/design-system.md).

- `npm run dev` (from the repository root), then open `/` and the internal preview `/design`.
- Route groups: `(public)` marketing pages, `(app)` authenticated-style shell (placeholders until the journeys land), `(link)` contribution links (`/c/demo-wedding`). `/api/health` is the status endpoint.
- `/design` is disabled in production builds unless `KEO_DESIGN_PREVIEW=1`.
- Tests: `npm run test:web`.
