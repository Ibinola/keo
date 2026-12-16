# Design system (Prompt 13A)

Keo's visual identity, tokens, components and navigation shells in `apps/web`. Review it live at `/design` (development) and `/design/collection?role=organizer|contributor|recipient|public` (full-page composition). Decision: D42 in [decisions.md](decisions.md).

## Brand

- Concept "Meeting point": a steady stem (the agreed recipient), two contribution strokes arriving from different directions, one amber point where they meet. Many contributions, one destination. Original geometry; no icon-library glyph, coin, chain or padlock.
- Name: keep the approved explanation in [product.md](product.md) (said KEH-oh, inspired by the words for gift in Hausa, Yorùbá and Igbo). Nothing new is claimed.
- Wordmark: lowercase "keo" drawn as round-capped strokes (no font dependency).
- Source SVGs in `apps/web/public/brand/`: `keo-logo.svg`, `keo-logo-on-dark.svg`, `keo-logo-mono.svg`, `keo-symbol.svg`, `keo-symbol-on-dark.svg`, `keo-symbol-mono.svg`, `keo-symbol-mono-white.svg`, `keo-wordmark.svg`, `keo-app-icon.svg`. Favicon: `src/app/icon.svg`. React: `components/brand/Logo.tsx` (`KeoLogo`, `KeoSymbol`, `KeoWordmark`, `KeoAppIcon`; tone `colour`, `on-dark`, `mono`). A test keeps the files and the component geometry in step.
- Rules: minimum symbol 16 px, logo 72 px wide. Clear space equals the stem width (one sixth of the symbol height). Never recolour the amber point, rotate, outline or add effects. Pass `title={null}` when a visible label already names the link.
- Working tagline "Giving together, made simple." (from the Prompt 13 brief). [product.md](product.md) still holds "Collect together. Give with confidence."; the maintainer picks one.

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
- `(public)`: header with logo, How it works, FAQ, Sign in, Create a collection; mobile menu (Escape closes, focus returns). Routes `/`, `/how-it-works`, `/faq`, `/sign-in`.
- `(app)`: authenticated-style shell. Under 600 px a top bar and five-item bottom bar (Create in the middle, safe-area padding); 600 to 899 px a compact rail; 900 px and up a sidebar with Create, destinations and profile area. Container queries, so `/design` can frame each layout. Routes `/home`, `/collections`, `/create`, `/activity`, `/profile` are labelled preview destinations.
- `(link)`: `/c/[code]` opens without app navigation or sign-in; only `/c/demo-wedding` resolves (public projection, synthetic).
- `/design` is on in development and off in a production build unless `KEO_DESIGN_PREVIEW=1`; `noindex`.

## Accessibility

Target WCAG 2.2 AA: skip link, landmarks, visible 3 px focus ring (amber on dark), 44 px targets, labelled fields with linked errors, live regions for toasts and preview text, `aria-current` on navigation, reduced motion honoured, 16 px inputs (no iOS zoom), no horizontal overflow from 320 px. Checked 16 Dec: overflow at 320, 375, 390, 768, 1024 and 1440 px on every route; text contrast sweep on main routes; keyboard for dialog (focus trap, Escape, focus return), tabs (arrows, Home, End), mobile menu and amount validation. No screen-reader session (VoiceOver or NVDA) has been run.

## Tests

`npm run test:web` (part of `npm test`): navigation routes and active states, presentation rules, demo projections and fixture figures, and static-render checks of accessible names, error wiring, progress values, live roles, uncertain transactions and brand SVG geometry. Uses Node's test runner and `react-dom/server`; no new test dependency.
