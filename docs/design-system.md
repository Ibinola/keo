# Design system (Prompts 13A and 13B)

Keo's visual identity, tokens, components and navigation shells in `apps/web`. Review it live at `/design` (development) and `/design/collection?role=organizer|contributor|recipient|public` (full-page composition). Decision: D42 in [decisions.md](decisions.md).

## Brand (approved B1 "Refined circle", Prompt 13B)

- Lowercase "keo" drawn as round-capped strokes with an open, balanced k and e; the "o" is a ring of three butt-cut segments (amber, emerald, forest): many contributions forming one whole. Original geometry, no font dependency. Approved by the maintainer 17 Dec (D43); the 13A "meeting point" mark and the review concepts are retired.
- Standalone mark: the segmented ring alone (`KeoSymbol`); app icon and favicon put it on a forest tile (`KeoAppIcon`). At 24 px and below the favicon cut is used: thicker stroke, wider gaps, so the three segments stay distinct at 16 px.
- Never use the mark as a loading spinner or a progress or financial indicator. Loading uses `Spinner`; progress uses `ProgressBar`.
- Name: keep the approved explanation in [product.md](product.md). Nothing new is claimed.
- Sources in `apps/web/public/brand/`: `keo-logo`, `keo-logo-on-dark`, `keo-logo-mono`, `keo-symbol`, `keo-symbol-on-dark`, `keo-symbol-mono`, `keo-symbol-mono-white`, `keo-app-icon` (`.svg`); favicon `src/app/icon.svg`. All are generated from `components/brand/Logo.tsx` by `npm run brand:svgs -w apps/web`; a test keeps files and components in step. Each SVG carries `role="img"` and a title.
- Usage: logo at least 16 px tall (40 px wide); symbol at least 20 px; clear space on every side equals half the height of the "o". Do not recolour segments, rotate, outline, animate or add effects. On dark surfaces use `tone="on-dark"`; single-colour print uses `mono`. Pass `title={null}` when a visible label already names the link.
- Tagline: "Giving together, made simple." (approved 17 Dec; replaces "Collect together. Give with confidence.").

## Tokens (`src/styles/tokens.css`)

Two layers: `--palette-*` (raw) and semantic tokens components use: `--color-*` (surfaces, text, borders, brand, accent, success, warning, danger, info, neutral, hover, pressed, disabled, focus, skeleton, scrim), `--font-*`, `--text-*`, `--leading-*`, `--weight-*`, `--space-*` (4 px grid), `--radius-*`, `--shadow-1..3`, `--duration-*`, `--ease-standard`, layout widths and safe-area insets. Breakpoints sm 600, md 900, lg 1200 (mirrored in `lib/tokens.ts`). Dark mode is prepared (override the semantic layer under `[data-theme='dark']`), not shipped.

Brief colours are kept. Added for accessibility: control border `#7F8F88` (3.4:1 on white), amber text `#8A5A0B`, danger `#B3261E`, info `#1F5F8B`. Amber is a fill only; text on it is charcoal (7.3:1). Body 14.6:1, muted 5.2:1 on ivory; white on emerald 5.4:1.

## Typography

Manrope (headings, large figures) and Inter (body, controls, money), variable woff2 from Fontsource 5.3.2, latin, latin-ext and vietnamese subsets (covers ₦ £ € $, Hausa ɓ ɗ ƙ, Yorùbá and Igbo dot-below and tone marks). Vendored in `public/fonts/` with their SIL OFL 1.1 licences; no font service at runtime or build. Metric-matched Arial fallbacks limit layout shift. Money uses `.k-num` (tabular numerals).

## Components

`components/ui`: `Button`, `LinkButton`, `IconButton` (required label); `TextField`, `SelectField` (native), `Checkbox`, `AmountField` (shared strict parser, decimal keypad, reserved preview line); `RadioCards`, `Segmented` (native radio groups); `Card`, `StatusBadge` (icon plus words), `Avatar`, `AvatarGroup`, `ProgressBar` (basis points), `Amount`, `SummaryList`, `Notice`; `Tabs` (WAI-ARIA, roving focus), `Sheet` (native modal dialog, bottom sheet under 600 px), `ToastProvider`/`useToast` (one polite live region), `CopyField`, `ShareButton` (device share sheet, else copy); `StatePanel`, `LoadingCard`, `Skeleton`, `Spinner`; Keo-specific `TestnetBanner`, `DemoLabel`, `Disclosure` (native details), `LockedTerms`, `ContributionProgress`, `TxStatusRow`, `Receipt`. Composition: `components/compositions/CollectionOverview.tsx`.

Presentation helpers (`lib/present.ts`) only label and format shared results: status names from the product table, plain-language transaction states (only `confirmed` is success; `uncertain` is a warning that says not to pay again), integer percentages, display-currency amount errors. `lib/demo.ts` builds the synthetic wedding view from `computeAccounting`, `projectCollection` and `viewInCurrency`; every role gets only its projection.

Conventions: global CSS with `k-` classes (BEM-style) in `styles/`, tokens only, no UI framework. Lucide is the only icon set. Status is never colour alone. Local amounts always say "estimate"; settlement amounts are exact and labelled `test USDC` or `KEOTEST (demo token)`.

## Navigation

- Typed definitions in `lib/navigation.ts`; a test checks every href has a page.
- `(public)`: header with logo, How it works, FAQ, Sign in and the primary action Try the demo; mobile menu (Escape closes, focus returns). Routes `/`, `/how-it-works`, `/faq`, `/demo`, `/sign-in`. Footer: navigation, test-network and demo-data disclosure, Stellar and AI-assistance attribution, repository link.
- `(app)`: authenticated-style shell. Under 600 px a top bar and five-item bottom bar (Create in the middle, safe-area padding); 600 to 899 px a compact rail; 900 px and up a sidebar with Create, destinations and profile area. Container queries, so `/design` can frame each layout. Routes `/home`, `/collections`, `/create`, `/activity`, `/profile` are labelled preview destinations.
- `(link)`: `/c/[code]` opens without app navigation or sign-in; only `/c/demo-wedding` resolves (public projection, synthetic).
- `/design` is on in development and off in a production build unless `KEO_DESIGN_PREVIEW=1`; `noindex`.

## Public pages (Prompt 13B)

- `/` homepage (`app/(public)/page.tsx`): hero with a live product composition (`HeroDemo`: currency switch, progress, latest contributions), group-chat before and after (`ChatCompare`, an original chat style), three steps with recipient acceptance (`HowSteps`), contribution-type selector with Minimum default (`TypeSelector`), recipient protection worded to D04 (`RecipientProtection`), home-and-abroad currency comparison (`CurrencyCompare`), use cases, FAQ subset, final call to action. Components in `components/marketing/`; styles in `styles/marketing.css`. All figures come from `lib/home.ts`, a view over the synthetic wedding computed by `@keo/shared`.
- `/how-it-works` expands the steps, types and protection and adds who-sees-what, mismatched payments, currencies and what works today. `/faq` groups every question from `lib/faq.ts` (one source for both pages).
- `/demo?as=organizer|contributor|recipient|public`: the collection overview from each perspective without sign-in (Dorcas, Yusuf, Nafiu, visitor with no identity; `lib/viewers.ts`). Actions are simulated; no chain calls. Separate from the internal `/design` preview. Real authentication must send only the server-authorised projection for the signed-in viewer, never all four.
- Money: `EstimatedAmount` (`components/ui/Money.tsx`) shows the estimate, "Estimated value", the exact settlement and a "What does this mean?" disclosure (button with `aria-expanded`/`aria-controls`) explaining digital dollars, the example rate and the test network. Confirmation sheets name the settlement asset.
- Share links: `lib/share.ts` builds `/c/<code>` from `NEXT_PUBLIC_APP_ORIGIN` or the current origin, never an invented domain; a localhost link is flagged as reachable only on this device. Share cancellation is silent; other share or clipboard failures fall back to showing the link.
- Motion: the feed settles once on load and the compare view fades; both are off under `prefers-reduced-motion`.

## Accessibility

Target WCAG 2.2 AA: skip link, landmarks, visible 3 px focus ring (amber on dark), 44 px targets, labelled fields with linked errors, live regions for toasts and preview text, `aria-current` on navigation, reduced motion honoured, 16 px inputs (no iOS zoom), no horizontal overflow from 320 px. Checked 16 Dec: overflow at 320, 375, 390, 768, 1024 and 1440 px on every route; text contrast sweep on main routes; keyboard for dialog (focus trap, Escape, focus return), tabs (arrows, Home, End), mobile menu and amount validation. Rechecked 17 Dec after 13B on `/`, `/how-it-works`, `/faq`, `/demo` (all roles), `/c/demo-wedding`, `/sign-in` and `/home`: no overflow at the six widths, one h1 and no skipped heading levels per page, no duplicate ids, contrast sweep clean. No screen-reader session (VoiceOver or NVDA) has been run.

## Tests

`npm run test:web` (part of `npm test`): navigation routes and active states, presentation rules, demo projections and fixture figures, and static-render checks of accessible names, error wiring, progress values, live roles, uncertain transactions and brand SVG geometry; public routes and navigation, share URLs, currency presentation and the estimate disclosure, FAQ content and demo viewers (`test/public.test.tsx`). Uses Node's test runner and `react-dom/server`; no new test dependency.

## Organizer screens (Prompt 13C)

Reuses existing components; additions in `styles/organizer.css`: four-step progress (`k-steps`), amount suggestion chips, collection cards (`k-ccard`, status badge plus one next action), filter control (`k-filters`), demonstration-controls panel (dashed amber, always labelled), WhatsApp preview. Actions sit at the end of the form, not in a sticky bar, so they never cover fields or the bottom navigation. Focus moves to the step heading on each step and to the first invalid field on error.
