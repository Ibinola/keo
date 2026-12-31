# Design system (Prompt 14A)

Keo's visual identity, tokens, components and navigation shells in `apps/web`. Review it live at `/design` (development) and `/design/collection?role=organizer|contributor|recipient|public` (full-page composition). Decisions: D48, and D78 to D83 for the usability pass of 27 December, in [decisions.md](decisions.md).

## Brand (D3b)

The plain lowercase wordmark sits beside the original B open circle. One gold dot represents the gift. The wordmark is outlined from Bricolage Grotesque 800 for consistent rendering. Use the symbol alone on compact surfaces. Use the forest tile for app icons and enlarge the mark inside the tile at 24 px and below. Keep the logo at least 24 px high, with half the height of the o clear around it.

- Never use the mark as a loading spinner or a progress or financial indicator. Loading uses `Spinner`; progress uses `ProgressBar`.
- Name: keep the approved explanation in [product.md](product.md). Nothing new is claimed.
- Sources in `apps/web/public/brand/`: `keo-logo`, `keo-logo-on-dark`, `keo-logo-mono`, `keo-symbol`, `keo-symbol-on-dark`, `keo-symbol-mono`, `keo-symbol-mono-white`, `keo-app-icon` (`.svg`); favicon `src/app/icon.svg`. All are generated from `components/brand/Logo.tsx` by `npm run brand:svgs -w apps/web`; a test keeps files and components in step. Each SVG carries `role="img"` and a title.
- Dark surfaces use the light variant. Print can use monochrome. Hide the mark from assistive technology only when the enclosing control already has an accessible name.
- Tagline — Giving together.

## Tokens (`src/styles/tokens.css`)

Two layers: `--palette-*` (raw) and semantic tokens components use: `--color-*` (surfaces, text, borders, brand, accent, success, warning, danger, info, neutral, hover, pressed, disabled, focus, skeleton, scrim), `--font-*`, `--text-*`, `--leading-*`, `--weight-*`, `--space-*` (4 px grid), `--radius-*`, `--shadow-1..3`, `--duration-*`, `--ease-standard`, layout widths and safe-area insets. Breakpoints sm 600, md 900, lg 1200 (mirrored in `lib/tokens.ts`). Dark mode is prepared (override the semantic layer under `[data-theme='dark']`), not shipped.

Forest #0E3B2C, leaf #17513D, white #FFFFFF, gold #E3A53B, ink #15211B and stone #56635B. Pages and browser chrome use white. Quiet surfaces use soft green #EEF4F0. Decorative dividers use #D5E0D9. Controls use the darker #74857B so their edges remain visible on both surfaces. Cream #F5F1E8 remains available for artwork and text on dark backgrounds (D84). Gold is for the logo's dot, the name story and warnings, never for a button. Gold lettering belongs on forest.

## Typography

Manrope for headings and Figtree for body and controls (D74). Inter supplies missing glyphs, including the naira sign in headings. The wordmark keeps its original outlines. The variable WOFF2 files and their SIL Open Font Licences are bundled in `public/fonts/`. No external font service is needed. Money uses `.k-num` for tabular figures.

## Buttons and emphasis (D83)

- **Primary**: green and filled, the one next step. A page shows at most one; when the main action moves on, the earlier one becomes secondary (`ShareButton variant="secondary"`). In a practice run the guide's "Switch to" counts as one: it is filled white against the green bar while the run waits for someone else, and outlined beside a main button of the page's own.
- **Secondary**: white with a border. **Ghost**: text only. **Destructive**: red, only for what cannot be undone.
- Amber means a warning. Waiting is neutral or blue. The current page is marked in green.
- No coloured card edges, gradients, shadows on buttons or cards, or capitals on small labels.
- Enter works in a step with one field: the step is a form with a submit button.

## Components

`components/ui`: `Button`, `LinkButton`, `IconButton` (required label); `TextField`, `SelectField` (native), `Checkbox`, `AmountField` (shared strict parser, decimal keypad, reserved preview line); `RadioCards`, `Segmented` (native radio groups); `Card`, `StatusBadge` (icon plus words), `Avatar`, `AvatarGroup`, `ProgressBar` (basis points), `Amount`, `SummaryList`, `Notice`; `Tabs` (WAI-ARIA, roving focus), `Sheet` (native modal dialog, bottom sheet under 600 px), `ToastProvider`/`useToast` (one polite live region), `CopyField`, `ShareButton` (device share sheet, else copy); `StatePanel`, `LoadingCard`, `Skeleton`, `Spinner`; Keo-specific `TestnetBanner`, `DemoLabel`, `Disclosure` (native details), `LockedTerms`, `ContributionProgress`, `TxStatusRow`, `Receipt`. Composition: `components/compositions/CollectionOverview.tsx`.

Presentation helpers (`lib/present.ts`) only label and format shared results: status names from the product table, plain-language transaction states (only `confirmed` is success; `uncertain` is a warning that says not to pay again), integer percentages, display-currency amount errors. `lib/demo.ts` builds the synthetic wedding view from `computeAccounting`, `projectCollection` and `viewInCurrency`; every role gets only its projection.

Conventions: global CSS with `k-` classes (BEM-style) in `styles/`, tokens only, no UI framework. Lucide is the only icon set. Status is never colour alone. Local amounts always say "estimate" or "about"; settlement amounts are exact and labelled `test USDC` or `KEOTEST (demo token)`.

## Navigation

- Typed definitions in `lib/navigation.ts`; a test checks every href has a page.
- `(public)`: header with logo, How it works, FAQ, Sign in and a secondary Try the demo, left out on `/start`, so a page's own main button is the only filled one; mobile menu (Escape closes, focus returns). Routes `/`, `/how-it-works`, `/faq`, `/start`, `/demo`, `/evidence`, `/about-demo`, `/sign-in`. Footer: navigation, Testnet transactions, About this demo, test-network and demo-data disclosure, Stellar and AI-assistance attribution, repository link.
- `(app)`: authenticated-style shell. Signed out, it shows the made-up organizer as "Dorcas, Demo account" beside Sign in; a real account shows its own name (D80). Under 600 px a top bar and five-item bottom bar (Create in the middle, safe-area padding); 600 to 899 px a compact rail; 900 px and up a sidebar with Create, destinations and profile area. Container queries, so `/design` can frame each layout. Routes `/home`, `/collections`, `/create`, `/activity`, `/profile` are labelled preview destinations.
- `(link)`: `/c/[code]` opens without app navigation or sign-in; `/c/demo-wedding` is the synthetic example; real codes show who organizes, who receives, what is asked and the total (D59).
- `/design` is on in development and off in a production build unless `KEO_DESIGN_PREVIEW=1`; `noindex`.

## Public pages (Prompt 13B)

- `/` homepage (`app/(public)/page.tsx`, D85) uses the still cloth from the approved Phase 2B prototype. The wedding total and contributor count come from `lib/home.ts`. The label grows with text and the hero stacks when the columns would be too narrow. Three roles, payout rules, the name story and five questions lead to birthday practice. Keep the direct evidence link. Artwork lives in `public/landing/` with a smaller 828 px cloth for phones. See `styles/landing.css` and `test/landing.test.tsx`.
- `/how-it-works` holds the detail: the steps, a live example (`HeroDemo`: currency switch, progress, latest contributions), the contribution types with Minimum as the default (`TypeSelector`), the payout rules worded to D04 (`PayoutRules`), who sees what, mismatched payments, currencies and what works today. `/faq` groups every question from `lib/faq.ts` (one source for both pages).
- `/start` (D80): one main button for the filled-in birthday, a text link to a blank collection, then the recorded Testnet transactions and the other demos. The birthday introduces each role. A saved run offers Continue for the next person. The green practice bar (`components/practice/PracticeGuide.tsx`) sits above the shell on signed-out practice screens only. The person button opens the available roles and the confirmed reset. The next role stays one tap away.
- `/sign-in` (D81): one passkey button, then one question. Creating an account says above the button that a lost passkey cannot be recovered yet.
- `/demo?as=organizer|contributor|recipient|public`: the collection overview from each perspective without sign-in (Dorcas, Yusuf, Nafiu, visitor with no identity; `lib/viewers.ts`). Actions are simulated; no chain calls. Separate from the internal `/design` preview. Real authentication must send only the server-authorised projection for the signed-in viewer, never all four.
- Money: `EstimatedAmount` (`components/ui/Money.tsx`) shows the estimate, "Estimated value of" with the exact settlement on one line, and a "What does this mean?" disclosure (button with `aria-expanded`/`aria-controls`) explaining digital dollars, the example rate and the test network. Confirmation sheets name the settlement asset. In real collections `EstimateLine` (`components/ui/Estimate.tsx`) always shows the rate date (WAT) and the provider's link with the estimate, or "Estimate unavailable" (D73).
- Share links: `lib/share.ts` builds `/c/<code>` from `NEXT_PUBLIC_APP_ORIGIN` or the current origin, never an invented domain; a localhost link is flagged as reachable only on this device. Share cancellation is silent; other share or clipboard failures fall back to showing the link.
- People: `contributorFacts` in `@keo/shared` keeps contributed, completed, joined and expected apart, and no screen writes one against another as "20 of 20" (D78).
- Motion: nothing on a public page moves by itself. Buttons, sheets and progress bars move when used, and not under `prefers-reduced-motion`.

## Accessibility

Target WCAG 2.2 AA: skip link, landmarks, visible 3 px focus ring (amber on dark), 44 px targets, labelled fields with linked errors, live regions for toasts and preview text, `aria-current` on navigation, reduced motion honoured, 16 px inputs (no iOS zoom), no horizontal overflow from 320 px. Checked 16 Dec: overflow at 320, 375, 390, 768, 1024 and 1440 px on every route; text contrast sweep on main routes; keyboard for dialog (focus trap, Escape, focus return), tabs (arrows, Home, End), mobile menu and amount validation. Rechecked 17 Dec after 13B on `/`, `/how-it-works`, `/faq`, `/demo` (all roles), `/c/demo-wedding`, `/sign-in` and `/home`: no overflow at the six widths, one h1 and no skipped heading levels per page, no duplicate ids, contrast sweep clean. No screen-reader session (VoiceOver or NVDA) has been run.

Prompt 19 (21 Dec): `npm run test:ui` repeats the overflow, heading, target size, broken-word and contrast checks on 20 pages at the six widths, and text at 200%, in Chrome. Public pages were also looked at in Safari on an iPhone 16 simulator. Still no screen-reader session and no physical phone.

Usability pass (27 Dec): the judge journey was completed with the keyboard alone, with a visible focus ring at every stop. Pages and the whole run were looked at in Chrome at 375, 390 and 1440 px, and with doubled text. `npm run test:demo` now checks every screen of that run at 320 and 375 px for sideways scrolling, for an amount cut in two by a line break and for more than one filled button, and repeats the run with very large amounts and a 60-letter name. Known: with doubled text on a phone, `/demo` still scrolls sideways a little and the bottom bar's labels touch. Still no screen-reader session and no physical phone.

## Money actions (Prompt 19)

- An approval that gets no answer is "unknown", never "failed" (`lib/outcome.ts`): the panel stops offering payment, checks the same request, and only then offers to review that same payment again (same idempotency key).
- `k-approve` frames exactly what a passkey is about to approve. `k-panel-status` always keeps its line, so messages never move the buttons. One "Check now" button: at the top while a check is needed, otherwise in the check card.
- Network proof uses `TxLink` and `ContractLink` (`ui/Proof.tsx`). `FocusHeading` takes focus when a step replaces the button that was pressed.
- `k-split` puts facts beside money actions from 72.5rem of shell width; the breakpoint is in rem so larger text returns to one column.

## Tests

`npm run test:web` (part of `npm test`): navigation routes and active states, presentation rules, demo projections and fixture figures, and static-render checks of accessible names, error wiring, progress values, live roles, uncertain transactions and brand SVG geometry; public routes and navigation, share URLs, currency presentation and the estimate disclosure, FAQ content and demo viewers (`test/public.test.tsx`); the landing page's length and links (`landing`), the demo entry (`demo-entry`), sign-in (`sign-in`), the words for each step (`wording`) and the counts of people (`contributors`). Uses Node's test runner and `react-dom/server`; no new test dependency.

## Organizer screens (Prompt 13C)

Reuses existing components; additions in `styles/organizer.css`: four-step progress (`k-steps`), amount suggestion chips, collection cards (`k-ccard`, status badge plus one next action), three tabs with counts (`k-shelves`), choices with one sentence each (`k-choices`), demonstration-controls panel (dashed, neutral, always labelled), WhatsApp preview. Actions sit at the end of the form, not in a sticky bar, so they never cover fields or the bottom navigation. Focus moves to the step heading on each step and to the first invalid field on error.
