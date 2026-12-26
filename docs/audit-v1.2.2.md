# Production and open-source readiness — 1.2.2

Scope: the application source, Vue editor/dashboard, API/runtime, tests, Docker deployment, documentation, and reachable Git history of the private repository before this revision. This is a technical hardening review, not an independent penetration-test certification.

## Findings and remediation

| Area | Finding | Correction / verification |
|---|---|---|
| Academy | Counter fixed at 03; Next skipped newer lessons; ticket before interactive/callable lessons | Reordered five lessons, derives total and next item from curriculum; Chromium follows actual Next control and tests both sizes, themes and locales. |
| Editor | Stray literal greater-than signs beside gallery and button remove controls | Clean template markup; DOM assertion in actual editor. |
| Rate limiting | Redis availability transition discarded the in-process limit; no command deadline | Always maintain bounded local window, Redis command/connect deadlines, offline fallback; reconnect test. |
| Command sync | Requests while a previous REST update runs could accumulate chained work | Single in-flight operation and one coalesced refresh; injected REST rejection and 50 pending updates verify recovery. |
| Cron and execution | Overlapping ticks, invalid cron interrupting later entries, indefinitely pending action, persistence failure overriding result | Tick exclusion, per-entry invalid cron reporting, 20 s action ceiling, 24 per guild / 128 total execution slots, finite DB timeouts, best-effort safe diagnostics. |
| External data | Error-text prefixes could leak arbitrary external messages; invalid JSON could reach default parser/error handling | Exact generated error allowlist, fixed error messages for unknown failures, bounded JSON shape and bytes, scrubbed malformed JSON response. |
| Authorization | Non-owner role checks relied on guild role cache for permissions | Fresh Discord role and member lookup, fail closed; same-JWT membership removal tested through API reads and writes. Instance owner intentionally privileged. |
| SSRF | Special-use IPv6 classifications and outstanding DNS work needed stronger limits | Exact allowlist, conservative globally routed addresses, validate every resolved address, pin selected address with TLS hostname verification, forbid redirects, bounded DNS work, response bytes and deadline; fault fixtures. |
| Media | Need additional defense in depth on guild directories and concurrent conversion | Internal ID check in addition to API grant; maximum four concurrent conversions. Existing traversal, symlink, invalid image, reference isolation and cleanup race tests retained. |
| Dependencies | Two moderate NestJS 10 findings (GHSA-36xv-jgw5-4q75) | Switched to supported NestJS 11.2.15, JWT 11.0.2, Express 5.3.0 with Necord peer compatibility; npm audit returned zero findings in development environment. CI rechecks production tree. |
| Operations | Only manual backup instructions | Private single-archive, paused-writer backup; integrity/shape/path checks and fresh-target-only restore; CI seeds actual encrypted config, database variables, image and references, recovers into new PostgreSQL/Compose volumes without starting bot. |
| Open-source preparation | Missing consolidated deployment instructions, vulnerability policy and issue/PR templates | Reworked README, HTTPS examples, operational recovery guide, SECURITY.md and templates. Existing MIT license preserved. No public visibility change. |

## Existing controls reviewed

Per-guild identifiers on flow/media/variable/log queries; session cookies; strict Origin for writes; first-run code and DB setup lock; authenticated encryption and key retention; parameterized SQL; HMAC-authenticated managed component IDs bound to guild, graph and choice; graph depth/size/entry/cycle limits; role gates and constrained bot actions; Vue escaped text, CSP and public image handling. Trusted editors can read and export values they create; never store secrets in graph or message fields. Redis is ephemeral. Backup checksums detect damage, not authenticity.

## History review

Reviewed all 15 commits reachable from the six branch tips at the base revision, no tags, comprising 168 distinct Git blobs. Checked known credential patterns (private keys, GitHub/Discord/OpenAI tokens, AWS access keys, environment credential assignments) and sensitive paths. One pattern hit on empty variables in the example environment file was a false positive; no confirmed secret was identified by these checks. This is not exhaustive secret detection: inaccessible/deleted refs, external artifacts, issue text, and unknown secret formats are outside scope. A credential found to be exposed must be rotated, not merely removed from Git.

## Limits

Local build, Node tests with real PostgreSQL/Redis, and the repository's hosted CI provide reproducible evidence; see exact Actions runs for final outcomes. Discord network behavior is simulated at the adapter and API boundaries, not tested with an actual account. Real network routes, production VPS, live roles/permissions and public certificate provisioning need operator acceptance. Restored test stacks never boot a second copy of the live bot. Runtime actions are not exactly-once; an already submitted remote operation may complete after a timeout.
