# Verification

## v1.2.0: interactive graph and calls

Compiler tests cover 1–6 trigger nodes, 40 nodes/80 edges, virtual button/select/Otherwise entries, duplicate/invalid branches and component limits, cycles, signed identity scope and stale graph rejection. The PostgreSQL/Redis integration fixture invokes the real Discord gateway route through an in-process Discord interaction adapter: slash menu then independent button and select events, invalid and cross-guild tokens, unknown/disabled handlers, role checks, multi-entry slash registration, cron de-duplication, old stored plans, nested reply/return, private response, target removal validation, save/runtime recursion and depth and shared step limit, dry-run companion and atomic disabled bundle. Chromium verifies all five lessons, actual dynamic handle drag and return-flow selection, safe previews and drafts, plus both languages/themes and mobile/desktop. The pinned v1.1.1 upgrade check seeds and snapshots a separate real PostgreSQL database using the old compiled code, then initializes current code and verifies all saved tables, legacy execution plans and images, key and credentials remain unchanged. No actual Discord account or VPS is contacted.

## v1.1.1: server media library

Test fixtures verify real WebP conversion and file serving with both guild-scoped and legacy URLs; exact reference tracking in saved flow graphs and templates, exclusion of other guilds and lookalike filenames, unauthorized requests, guarded deletion after stale usage, URL traversal, links/directories, cleanup and concurrent save/cleanup. Fixtures for API and browser use separate data directories. Chromium exercises the actual catalog and SEND_MESSAGE / EDIT_MESSAGE inspectors, selection and use badges, clipboard, deletion confirmation/cancellation and clearing the selected URL, bulk cleanup, plus both languages/themes and mobile/desktop. No practice exercise calls the images API. No real Discord server is required for these checks.

## v1.1.0: learning studio and RU/EN dashboard

Chromium changes language before sign-in, reloads, handles a rejected setup code in both languages and completes the English wizard. After OAuth it visits all six guild areas and three lessons in each language, viewport and theme; edits and checks previews without rewriting mixed-language text. A separate API test changes the guild language, installs an English ticket template and switches back, checking stored text is unchanged. The locale coverage test verifies static UI copy, placeholders and preset action/permission parity.

The browser acceptance test starts from the guild overview, opens **Начать обучение**, visits all three lessons at 1440×900 and 375×812 in both themes, persists a self-reported completion through reload, and follows the ticket lesson to the real gallery. These navigation steps do not install a template.

The greeting and conditional exercises share the production editor and dry-run endpoint. Checks assert the edited greeting and distinct true/false traces, no added flow or live log on preview, no upload/library-write controls during practice, and exactly one disabled flow on explicit save. The integration suite also checks that creating, editing and deleting a disabled slash draft does not issue command-registration requests. No global command cleanup or live Discord message is part of these tests.

See the exact commit’s Actions run for build, browser, SQL/Redis integration and Docker results.

## v1.0.0 baseline

The initial 1.0.0 checks below are historical. The current patch verification is documented in [v1.2.2 audit](audit-v1.2.2.md); exact CI runs are authoritative. Package version does not imply a public release or live certification.

## Historical checks performed during initial development

- Strict TypeScript on the API, vue-tsc on Vue components, and a production Vite build with local fonts.
- Eleven Node test groups including one integration test through a real HTTP listener. Local integration used **PostgreSQL 16.16** and **Redis 8.2.13**; CI targets **PostgreSQL 16 and Redis 7**. The first run applied the migration and a repeated migration found nothing to apply.
- The HTTP suite completed two setup requests concurrently, observed one success and one 403, and checked that setup remained locked. Discord token/user identity was simulated. Session establishment used the application's state validation, signed cookies and callback. Wrong state/origin and a flow ID from a different guild were rejected.
- Ten concurrent executions produced ten atomic increments, ten successful traces and ten recorded invocations. Dry-run did not alter any of these tables or execute its adapter. Slash registration was debounced into one REST adapter call; after disabling a flow its command was absent on the next sync. This tests the requested payload, **not Discord's live registration latency**.
- A real eight-pixel-wide PNG uploaded through the API returned a sanitized WebP without EXIF and with nosniff. Invalid image content was refused. Action tests checked Discord.js payload serialization, button/select/modal IDs, role boundaries and private ticket permissions without sending a real message.
- Chromium completed the five-step wizard, signed in against the local Discord fixture, and created, edited, saved, reloaded and dry-ran a flow. It added a delay block and joined it by dragging between canvas handles. Desktop (1440×900) and mobile (375×812), light and dark themes: rendered preview matched the sample user, no document overflow or page exceptions. The test refuses external browser requests. Five guild screens were opened.
- Runtime npm audit after transitive dependency updates: **0 critical, 0 high, 2 moderate** on the NestJS 10 core/platform-express dependency chain. See the security note. A dependency audit is not a security certification.

The local environment did not provide a Docker daemon. The separate GitHub Actions Compose job uses actual final containers, PostgreSQL 16/Redis 7, non-root UID, first-run key generation, setup-code protection and an application restart. See the exact run for each commit under Actions; do not infer CI success solely from the presence of the workflow.

## Out of scope for automated acceptance

No production credentials, public OAuth callback, real guild, public VPS, cloud deployment, or live moderation/role assignment were used. Discord permissions, privileged-intent approval, real gateway reconnects, and CDN access to uploaded images must be tested on a disposable guild before production use. The project is a single-replica self-hosted application, not a distributed durable workflow service. See the operator checklist in CONTRIBUTING.md.

## v1.2.1: file round-trip and navigation

The Chromium regression uses the actual editor download and the workspace file picker. It compares all graph nodes, node data, entry points and edge handles on new disabled records, and exercises slash, button, select, default, condition and callable paths using the safe dry run. It also checks the server picker in both languages and themes at both viewport sizes, plus staying, discarding and exporting a saved edit. No live Discord account or server is used.

## v1.2.3: academy syllabus alignment

The syllabus reserves a 32 × 32 px non-shrinking, non-wrapping lesson number, a flexible left-aligned title/duration cell, and a 17 px trailing completion cell even before completion. Chromium examines actual element and text-range rectangles for all five lessons: active/inactive, empty, mixed and completed progress, both languages and themes, desktop 1440 px and mobile 375/320 px. It checks one-line numbers, no overlapping cells, fixed trailing edge, centered badges/checkmarks and no horizontal page overflow.

## v1.2.4: searchable editor role checkboxes

The Chromium fixture uses a real signed owner/editor OAuth session and real PostgreSQL-backed HTTP requests. It exercises filtering by name and ID while preserving checked state, save/reload, legacy managed/missing/everyone IDs retained until explicit removal, zero selections, visual 50-role limit, direct rejection of managed/everyone/foreign/duplicate/over-limit additions, editor settings read-only and revocation using the same JWT. Geometry checks at 320, 375 and 1440 pixels in both languages and themes use long names and a scrollable role list. The Discord catalog and membership are simulated, not a live guild.
