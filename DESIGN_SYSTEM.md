# Triboo Sport — Design System

Brand reference: **Manual de Marca — Triboo Sport**

## Color palette

| Token | Hex | Usage |
|-------|-----|--------|
| Triboo Black | `#05070D` | Page background, deep surfaces |
| White | `#FFFFFF` | Primary text on dark |
| Triboo Orange | `#FF5A1F` | Primary brand, CTAs, highlights |
| Triboo Red | `#F23C35` | Secondary accent, gradient end |
| Triboo Gradient | `#FF5A1F → #F23C35` | Buttons, stats banners, hero emphasis |

## Light / dark theme

- **Toggle:** `ThemeToggle` cycles **light → dark → system** (Sun / Moon / Laptop icons). Footer, athlete portal, and staff areas. Guest preference: `localStorage` key `triboo-theme` via `next-themes`.
- **Default:** `system` — follows browser/OS `prefers-color-scheme`. Logged-in staff/athletes persist `preferred_theme` via `/me` or `/preferences` PATCH.
- **Sync:** `ThemePreferenceSync` inside `BrowserRouter` applies account theme by route (`/staff/*` → staff, `/portal/*` and public → athlete). `useThemePersistence()` PATCHes the active context and **rolls back** `setTheme` on API failure.
- **Pre-hydration:** `index.html` toggles `html.dark` (`shouldUseDarkHtmlClass` in `shared/theme.ts`). Static meta defaults to **es** (`lang="es-MX"`).
- **Event preview:** `[data-preview-theme]` shares tokens with `:root` / `.dark`; Tailwind `dark:` variant excludes `[data-preview-theme="light"]` islands. Preview defaults to portal `resolvedTheme`.
- **Tokens:** `:root` = light palette; `.dark` = Triboo dark palette. Use semantic utilities (`bg-background`, `text-foreground`, `bg-card`, `text-muted-foreground`, `border-border`, `primary`, `accent`) — never hardcode `text-white` / `gray-*` on standard page surfaces.
- **Staff sidebar:** follows theme via `sidebar-*` tokens (`bg-sidebar`, `text-sidebar-foreground`, etc.).
- **Hero / video overlays:** may keep light text on cinematic media; page content below hero must follow tokens.
- **Logos:** `TribooLogo` with `surface="auto"` swaps orange wordmark (light) vs white wordmark (dark).

## Semantic tokens (Tailwind / CSS variables)

Use design-system tokens in UI — **not** arbitrary Tailwind colors:

- `primary` — Triboo orange
- `accent` — Triboo red-orange
- `background` / `bg-triboo-black` — deep black
- `foreground`, `muted`, `card`, `border`, `destructive`

Legacy `cyan` utilities remain in tailwind for gradual migration; prefer `primary` on new work.

## Typography

- **Display / UI:** [Archivo](https://fonts.google.com/specimen/Archivo) (brand manual: Archivo Expanded)
- Weights: 400–900 for hierarchy
- **Root size:** `html { font-size: 106.25% }` (~17px vs the usual 16px) so rem-based Tailwind (`text-xs`/`sm`/`base`, gaps, etc.) reads slightly larger across the product. Prefer rem utilities over hard `px` for text that should scale.

## Logos

Assets live in **`public/brand/logos/`** (repo root — Vite `publicDir`, not `client/public/`). Use `TribooLogo` component (local path + CDN fallback on error):

- Nav / hero on dark: `horizontal-white` (orange mark + white wordmark)
- Light surfaces: `horizontal-orange` or `symbol-orange`

Source URLs documented in `client/constants/tribooBrand.ts`.

## Hero / marketing

- Cinematic full-viewport hero (video + vignette + film grain)
- Horizontal “poster” event carousel (streaming-style)
- Triboo gradient on emphasized headline word

## SEO (`MetaHelmet`)

- Use `MetaHelmet` on every route; private areas (`/login`, `/portal`, `/staff`) auto-`noindex`.
- **Images:** pass `image` or `images[]` (with optional `width`, `height`, `type`, `alt`). Emits full Open Graph + Twitter image tags; defaults to `DEFAULT_OG_IMAGE` (1200×630).
- **Public pages:** set `path`, `alternateLocales`, and `description`. Event pages use `ogType="article"` + `publishedTime` / `articleSection`.
- Override share asset: `VITE_DEFAULT_OG_IMAGE` and `VITE_PUBLIC_APP_URL` in `.env`.

## Mobile / responsive

- **No page-level horizontal scroll:** `html`, `body`, and `#root` use `overflow-x: clip` and `overscroll-behavior-x: none`.
- **Portal & staff pages:** wrap content in `w-full min-w-0 overflow-x-clip`; use `PageContent` (`client/components/layouts/PageContent.tsx`) for new pages.
- **Flex layouts:** always set `min-w-0` on flex children that should shrink; use `max-w-full` on roots instead of `100vw` (avoids scrollbar width overflow).
- **Tables:** `DataGrid` scrolls inside `overflow-x-auto` (default `noBleeding`); custom wide blocks use `.table-scroll` (`global.css`); prefer `mobileCard` for small screens.
- **Intentional horizontal scroll:** only inside components (tab bars, hero carousels, filter chips) with `overflow-x-auto scrollbar-hide` and `overscroll-x-contain`.
- **Events browse (`/events`) mobile:** theme-aware hero backdrop (light gradients in light mode, triboo-black glow in dark — same as home); search-only header; **`SportTypesChipCarousel`** filter chips; bottom **`HeroMobileFiltersSheet`**; icon-only view toggles until `sm`; default **grid** view below `lg`.
- **Marketplace search inputs:** inner shell is always `bg-card` — input text and placeholders use `text-foreground` / `placeholder:text-muted-foreground` only (never hardcoded white), so light and dark themes stay readable.
- **Home mobile:** hide featured **Events** `SectionHeader`; show **`HomeSportTypesSection`** with navigate-mode sport chips linking to `/events?sport=…`.
- **Home map:** **`HomeEventsMapSection`** — after featured events grid; lazy-loaded Leaflet map with `EventsMap` + `MapEventPreview`; mobile horizontal compact cards + map; desktop list + map split; links to `/events`.
- **Home FAQ:** **`HomeFaqSection`** — before final CTA; 6 curated athlete questions via **`FaqAccordion`** + sticky help card linking to `/help`. Copy in i18n (`faq.items.*`); structure in `client/constants/faqStructure.ts`.
- **Staff events list (`/staff/events`):** **`DataGrid`** with server-side pagination (`page`/`limit`/`total`, max 100), sortable columns, search + status filters, and `mobileCard` actions. Calendar view loads up to 100 matching events. Filter dropdowns elsewhere request `limit=100`.
- **Registration confirmation invite:** After successful checkout (solo + group), show **`RegistrationInviteFriendsCard`** with event link — Share (Web Share API), Copy link, WhatsApp. Gradient card + avatar stack; reuse on both result steps.
- **Staff event edit (`/staff/events/:id/edit`):** Unified **EventEditorLayout** — full staff main width (layout `max-w-[1600px]`). Inside the **event console**: no guided nav column; **live preview** shows on form tabs (Detalles, Tipos de boleto, …) and is **hidden on edit Resumen/overview** (use sidebar Vista previa for full athlete page). Outside console, optional **guide | main | live preview**. **Overview** dashboard (progress ring + equal-width cards). Deep-link sections with `?tab=categories` etc. Legacy `/staff/events/:id/setup` and `/setup/:section` **redirect** to edit (overview or `?tab=`). `EventSetupHub` removed.
- **Dense field-row contract (Boletópolis):** Event edit panels use **`staff-panel`** (flat border, no `card-sport` hover glow) via **`SectionShell`** (`p-3 md:p-4`, `space-y-3`). Controls use **`FieldRow`** (`text-xs` labels, tight gaps, h-9 inputs via `.staff-panel` CSS) and **`DraftListRow`** for list editors (waves/sponsors/media/discounts). **Helpers:** `SectionShell` / `FieldGroup` hints render as **always-visible** muted intro copy under the title (they explain the subsection). Field-level help on `FieldRow` / `ToggleRow` uses **`FieldHelpTip`** (hover/focus `?` after the label) — do not park long helper paragraphs under inputs. Keep live/status feedback (errors, auto check-in window, fee effective mode) as visible text. Prefer `rounded-md border p-2.5` list rows over `rounded-xl p-4`. Do not nest marketing cards inside edit tabs. Draft editors (fields/waves/discounts/sponsors/media) use **Formik + Yup** (`eventEditDraftSchemas.ts`); categories validate with Yup before save. **Operación** (registrations grid, waitlist, check-in) uses the same `SectionShell` density.
- **Staff event console (`/staff/events/:id/*`):** Opening an event uses an **event-primary sidebar** (org StaffLayout sidebar collapses). **Boletópolis-style tree:** **Resumen** · **Editar** (Detalles, Recorrido, Media, Exención, Patrocinadores) · **Boletos** (Tipos de boleto, Cupones, Folios, Datos requeridos, Oleadas, Complementos, Lista de espera config) · **Operación** · **Comunicación** (Resend broadcasts to confirmed registrants — rich editor + live Triboo email preview, templates, schedule) · **Resultados** · **Cobros** · **Insights** · **Avanzado**. Collapsible subtrees (chevron) — auto-expand when the branch is active. Branch highlight on parent when any child is active. **Draft / pending_approval** default → `edit`; **published** (etc.) → `ops`. Legacy `/staff/events/:id?tab=` redirects into ops/insights. **Vista previa** only in the **sidebar**. **One sticky header** via **`EventConsoleSectionHeader`**. Role-gated + route-guarded. Nested under `EventConsoleLayout`.
- **Staff naming — categories = ticket types:** In staff UI copy, `event_categories` are **tipos de boleto / ticket types** under **Boletos** (not “categorías”). Keep athlete marketplace / results “categoría” for race eligibility language. Internal ids/routes (`?tab=categories`) stay unchanged.
- **Staff simulations UI:** Gated by build-time `VITE_STAFF_SIMULATIONS_ENABLED` (`true`/`1`). When off: events list hides sim filters/create; EventHub hides sim badge + `StaffSimulationEventPanel`; `/staff/simulations` redirects to `/staff/events` (no `?simulation=`). APIs unchanged.
- **Staff event Campos extra (`EventEdit` fields tab):** **`StaffRegistrationFieldsGuide`** collapses by default (compact disclosure); expands to built-in identity fields + buy-for-others legend. Soft overlap warnings via `matchBuiltinRegistrationField` when labels duplicate Nombre/Email/DOB/etc.
- **Group registration Campos extra:** Per participant sub-step **Questions** (`WizardRegistrationFieldsForm`) after identity; category-scoped; validated server-side on group checkout; review shows answered count.
- **Event bib mode:** **Boletos → Folios / dorsales** hosts **`StaffEventBibModePicker`** (folio = dorsal vs separate) above custom folio rules — not under Políticas. New events default `folio`; existing migrate to `separate`.
- **Custom folio rules:** Collapsed rule list (name · ticket/coupon scope · **block range** · live sample). **Add / Edit** opens **`StaffFolioRuleWizardSheet`** — 3 steps (Who → Look → Numbers) with preset-first formats; token builder under “Customize pattern”. Numbers step sets **start–end** folio blocks (end optional = unlimited). Save rejects overlapping active ranges; allocation hard-stops when a block is full. Empty coupon / ticket-type pickers show **`StaffSetupDependencyEmpty`** quick links to Cupones / Tipos de boleto. Batched via existing folio-segments API.
- **Registration workspace:** Staff registration sheet is an ops hub (check-in / bib / cancel / QR / party) for `REGISTRATION_OPS_ROLES` (includes timing). Purchaser **QR wallet** holds passes for managed minors and unclaimed guests after group checkout, in athlete portal, and via group-order email deep link (`?wallet=1`).
- **Dynamic registration export:** Event registrations **Export CSV** opens a column picker (presets + per-field / per-extra toggles). Server builds the full filtered set via `GET …/export-catalog` + `POST …/registrations/export` — not the current grid page.
- **Registrations event filter:** Global registrations uses **`StaffEventSearchPicker`** (searchable combobox). Inline bib edit/save is removed from grids — assign bib only in **`StaffRegistrationDetailSheet`** (or bulk CSV import).
- **Solo registration wizard:** Sticky chrome (`WizardProgress`) shows **Paso X de Y**, current step title, and a single modern connected stepper (nodes + fill track — no separate bar + dots). Checkout splits into **Tus datos** → **Pago**. Details step uses compact collapsible order summary + sticky bottom CTA. Dialog body scrolls; header stays pinned. **Mobile (`max-md`):** full-viewport sheet (`100dvh` + safe-area insets) via `REGISTRATION_WIZARD_DIALOG_CONTENT_CLASS` — same pattern for group registration. **Desktop:** centered card.
- **Dialogs:** base `DialogContent` caps width at `min(calc(100vw - 2rem), …)` with vertical scroll only. Registration wizards override to full-screen on mobile.

## Staff — Page header

- **`StaffPageHeader`** (`client/components/staff/StaffPageHeader.tsx`): shared title row for all `/staff/*` pages — back link, optional icon/eyebrow/badge, subtitle, page actions, and desktop theme + language (via `StaffPortalProvider` in `StaffLayout`). Mobile utilities stay in the layout top bar.
- **Skeleton:** `StaffPageHeaderSkeleton`; pass `loading` to the header when title data is not ready yet.
- **No separate utility bar** on desktop — theme/lang sit on the same row as the page title (no border strip).
- **Date/time:** Staff event datetime fields use reusable **`DateTimePickerField`** (`client/components/ui/datetime-picker-field.tsx`) — pick **date first**, then auto-advance to **time** with interval minutes (default 15). Wire value stays `YYYY-MM-DDTHH:mm` for Formik + `datetimeLocal` serializers. Used on create wizard, event details, waves, category reg windows, extras sales close. Date-only stays on **`DatePickerField`**. **Mobile:** both open as a bottom **Drawer** under 768px with ~44px touch targets; desktop keeps a popover.
- **Edit console subtree:** Under **Editar**, content is split into focused leaves: Details · Location · Check-in window · Registration · Description · **Images** (hero + banner) · Gallery · Course · Waiver · Sponsors · Policies (admin).

## Staff — Loading skeletons

- **Primitives:** `client/components/staff/skeletons/StaffSkeletons.tsx` — `StaffPageSkeleton`, `StaffStatsCardsSkeleton`, `StaffEventCardsSkeleton`, `StaffTableSkeleton`, `StaffChartSkeleton`, `StaffFormSkeleton`, `StaffSheetSkeleton`, `StaffCalendarSkeleton`, `StaffBlogCardsSkeleton`.
- **When to use:** Replace **initial page/panel** waits (empty data + `loading*`) with layout-matched skeletons. Keep **`Loader2` on buttons** for Save / Publish / Send only.
- **Lists:** Prefer `DataGrid` `isLoading` (built-in row skeletons). Calendar / custom tables use `StaffCalendarSkeleton` / `StaffTableSkeleton`.
- **Sheets:** Detail sheets use `StaffSheetSkeleton` instead of a centered spinner.
- **Suspense:** Staff route chunk fallback uses `StaffPageSkeleton` (not a lone spinner).
- **Tokens:** Skeletons use `bg-muted` + `animate-pulse` via `Skeleton` — no arbitrary colors.
- **A11y:** Page skeletons should set `role="status"` / `aria-busy` where they replace the whole content region.

## Staff — Payouts & Connect (MX)

- **Route:** `/staff/payouts` — organizer owner/finance/organizer roles.
- **Setup wizard (`StaffPayoutSetupWizard`):** Guided white-label payout flow — (1) overview of automatic destination transfers (+ optional Mercado Pago + **Cuenta de Pago / manual SPEI** rails), (2) Triboo contact + terms, (3) **embedded bank connect** in-app (`StaffStripeConnectEmbedded`) for `dashboard=none` accounts, or dense `StaffManualPayoutAccountForm` when manual is selected. Soft “payments partner” copy — **never show “Stripe” in staff/organizer-facing UI** (rail label: “Cards & bank”). Connect embedded appearance maps Triboo CSS tokens and syncs light/dark.
- **Cobros:** Two-card layout (Payouts + Payments). Title is **Payouts**, not “Stripe payouts”. Admins open organizers; organizers open `/staff/payouts`.
- **Mercado Pago hardening:** Webhook claim + `processed_at` only after success (failed handlers leave row retryable; redelivery returns 500 until processed). Signature validation (`MP_WEBHOOK_SECRET`; alphanumeric `data.id` lowercase). OAuth opaque nonce + PKCE + sandbox `test_token`, refresh fail → reconnect, proactive token renew in cleanup cron, seller-token payment fetch, terminal payment statuses + post-confirm refund/chargeback reversal (solo + group), `mp-connect` unlink, preference `back_urls`, payment `X-Idempotency-Key`, group checkout MP brick, portal `?mp=` return toasts. Checkout brick only treats ticket/wallet methods as OXXO-pending (not bare missing card tokens).
- **Dual checklist pattern:** Triboo terms/contact then bank verification. Use `destructive` border/text for incomplete blocking states; `accent` for ready/CTA. Admin Stripe disable does not kill Mercado Pago when MP is ready.
- **Event MSI (meses sin intereses):** Organizers with Stripe payouts ready can enable `msi_enabled` on Event Edit. Athlete Stripe checkout (≥ $1,000 MXN) shows a Triboo plan selector (contado / 3 / 6 / 9). MSI fee uplift (Y2) applies only when a plan is selected; marketplace/detail badge uses `accent` for “MSI available”.
- **`ConsentCheck`:** Branded consent card (`client/components/ui/consent-check.tsx`) — diagonal primary wash, soft glow when checked, custom check tile (not native checkbox). Use for payout terms and similar required acceptances; pair with disabled primary CTA until form + consent are valid.
- **`StaffFeeCalculatorCard`:** Reusable fee breakdown for **pass-through** (inscription + service fee) and **absorb-all** (public sticker with illustrative IVA slice). Props: `feePresentation`, `serviceFeePercent`. Used on Payouts wizard, admin Connect panel, and create-organizer dialog.
- **Fee modes:** Organizer default on `/staff/payouts`; optional per-event override on Event Edit (`inherit` | `pass_through` | `absorb_all`). Ticket price labels change with mode (inscription vs sticker).
- **Marketplace `from_price_cents`:** Athlete-facing minimum (pass-through includes service fee).
- **`StaffAdminConnectPanel`:** Admin assisted onboarding + **Cuenta de Pago review** (verify / reject / **unverify** / reveal CLABE for SPEI) in organizer detail sheet — never implies KYC can be skipped. Full CLABE is admin-only, time-limited in UI; each reveal writes `organizer_payout_account_clabe_reveals`. Unverify revokes a verified account (rejected + unlocked for resubmit).
- **EventEdit publish gate:** Destructive banner when paid categories exist and `payoutReady` is false (organizer → `/staff/payouts`; admin → `/staff/people?tab=organizers&organizerId=:id` via `staffPayoutSetupPath`). **Cobros** uses the same split: organizers call `/api/organizer/payouts/status`; admins call `/api/admin/organizers/:id/connect` — never the organizer route (admin JWT → 401 → session wipe).
- **`/staff/payouts`:** Fetches organizer payout APIs only when `canAccessStaffPayouts` is true (admins redirect before any organizer call).
- **Team sellers (vendedores):** Invite as `seller` with **Selected events** (default) or **All organization events**. Event access is enforced in `getMemberEventAccess` (sellers are not hardcoded org-wide). Team page + Cobros **Record sale** CTA (`StaffManualSaleDialog` with locked `eventId`). No seller commissions yet. `/auth/organizer/me` exposes `eventAccessScope` + `assignedEventIds`.
- **Staff capability gates:** Bulk messaging and analytics require editor / analytics roles (API + page). Seller payment detail is scoped to own `recorded_by_member_id`. Admin cannot PATCH `status=published` — must use publish endpoint. Timing no longer sees Add Registration (ops-only). Guest claim emails use `/login?claimToken=` → portal claim.
- **Event approval workflow:** Organizer **Submit for approval** sets `status: pending_approval` (not public). Admin **Publish** only from `pending_approval` → `published`. Admin **Reject** returns to `draft` and stores `approval_rejection_reason`. Use `StaffStatusBadge` / `pending_approval` token in lists and event edit banners.
- **Event lifecycle:** Prefer **Deactivate listing** (`visibility=unlisted`) over **Delete**. Delete is soft-delete + cancels open regs/waitlist — confirm dialog must warn and recommend deactivate. Event Edit toggle **Auto-deactivate after event day** (`auto_deactivate_after_event`, default on). After event day ends, registrations stay closed even if still listed; first public visit / checkout unlists when the toggle is on (marketplace also hides eligible past events in list queries).
- **Event setup guide:** `StaffEventPublishChecklist` shows a numbered **suggested order** (1–10) with a required / recommended / optional legend, plus the existing publish readiness checks. Sidebar tabs use `EventSetupStepBadge` and are ordered to match that flow (Details → Ticket types → Coupons → Folios → …) so coupon codes exist before folio rules attach to them.
- **Live event alert:** `StaffPaidEventPayoutAlert` on dashboard, events list, and event hub when `payments_available === false` on a published paid event. Incomplete Connect setup is surfaced on **`/staff/payouts`** only (no global layout banner).
- **Athlete event page:** `GET /api/events/:slug` returns `payments_available` + `has_paid_categories`. Paid categories show `primary` info banner and disabled purchase UI when `payments_available === false`; free categories remain registerable.
- **Athlete event detail layout (`/events/:slug`):** Luma-style composition with **organizer protagonism** — Triboo `HomeNavbar` is **hidden** on event entry (`shouldHidePublicSiteNavbar`); sticky event chrome shows organizer logo + name + **`AthleteAuthChip`** (avatar/name portal chip or Sign in). Rounded hero gallery (`EventDetailHeroGallery`); title + **Hosted by** (`EventOrganizerHost`) below the image; date badge + location rows; desktop sticky register card (`EventRegisterSidebar` + flip-clock **`EventCountdown`**) plus **`EventLocationMiniMap`** under it (pin via event coords → `geo_cities` → Nominatim `/api/geo/resolve-place`); mobile fixed bottom CTA bar. Use Triboo tokens (`primary` CTAs, `accent` MSI, semantic surfaces) — never reference-yellow/brown from external mocks. Tabs keep Overview / Course / Pricing / Schedule / Media.
- **Semantic tokens only** — no arbitrary Tailwind colors on payout/checklist UI.
- **Connect sync safety:** `syncOrganizerConnectFromStripe` updates DB only on successful Stripe retrieve. `account_invalid` / revoked-looking errors keep the last known status (do not auto-`restricted`) — test/live key mismatch looked identical and was poisoning ready organizers when a public event page synced with the wrong platform key.
- **Organizer welcome email:** Self-service / invite create sends one rich `buildWelcomeStaffEmail` (capabilities + next steps). Language follows signup `locale` (UI language) with `Accept-Language` fallback; stored as `organizer_members.preferred_language`.
- **Event create wizard:** `/staff/events/new` is the shared create flow. **Organizers:** 4 steps (Information → Registrations → Customize → Publish). **Admins:** same cool wizard with a leading **Organizer** step (search/select org), then create via `POST /admin/events` and continue onboarding. Sticky live preview reuses the athlete page layout. Legacy `/staff/events/create` redirects to `/new`. Customize photos: 1 = cover; 2+ = gallery. Steps after create auto-save at `/staff/events/:id/onboarding`.
- **Event vanity subdomains:** `{subdomain}.triboosport.com` is a nice link; landing **hard-redirects to apex** `/events/{slug}` (canonical) for all paths (incl. `/events/*`, staff, portal). Failed/unpublished vanity shows a brief message then apex home. Globally unique (soft-deleted reserved), claim-at-create, never editable. Create gates on live availability matching the exact label. Soft-deleted labels stay reserved (unique index). Host bootstrap via `EventSubdomainHostRedirect`. Prod needs wildcard DNS `*.triboosport.com` on Vercel (see `docs/EVENT_SUBDOMAINS.md`). Sandbox subdomains not supported. Setup hub + Event Edit show the locked claim.
- **Events list empty state:** `StaffEventsEmptyState` — gradient atmosphere, icon cluster, 3 tip chips, and primary CTA (create / simulation / filtered variants). Used for list + calendar when there are no rows.

## Staff — Simulation events

- **Managed inside My events** (`/staff/events`): defaults to **live events**; segmented control Live / Simulations / All. Owners use **Create simulation**; sims show a badge. Legacy `/staff/simulations` redirects to `?simulation=1`.
- **Event hub:** simulation panel with copy/open magic link, regenerate (owner), and reset/wipe generated data.
- **Public gated URL:** `/events/sim/:token` — never marketplace-listed; Stripe **test** kit only (no Connect). Banner uses `secondary`/`muted` + `destructive` for do-not-share; badge copy via i18n `simulation.*`.
- **Quotas:** max 3 active sims/org, 50 regs/sim, TTL 3 days from last activity; cron wipes generated data and keeps the event shell.
- **Live surfaces:** marketplace, analytics, athlete portal registrations, and global staff payment/registration lists exclude `is_simulation` rows (event-scoped staff views still include them).

## Staff — Event image crop & previews

- **`EventAssetUpload`** (image kind + `imageRole`) opens **`EventImageCropDialog`** after file pick: zoom, aspect presets, live multi-context previews, then outputs a cropped file staged for CDN upload on save.
- **Roles:** `hero` (cards, home, search, compact list), `banner` (detail hero + social), `sponsor` (inverted logo chips), `gallery` (media grid). Media tab maps `asset_type` via `resolveEventImageRole`.
- **Preview mocks:** `EventImageContextPreview` mirrors destination layouts (marketplace card, detail hero, sponsor strip, gallery tile) with semantic tokens — not arbitrary colors.
- **Output:** JPEG for photos; PNG preserved for sponsor logos with alpha. Max width 1600px (hero/gallery), 1200px (sponsor).
