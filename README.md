# Discord Bot Builder

Create a bot for your own Discord server without writing a bot process. Connect **your** application, assemble actions on a visual canvas, preview a run, and enable the flow. Your credentials, guild settings and execution history stay in your deployment.

**Self-hosted · Node.js 22 · NestJS 10 + Necord / discord.js 14 · PostgreSQL 16 · Redis 7 · Vue 3 + Vue Flow · MIT**

First-time setup: [Русский](docs/quickstart.ru.md) / [English](docs/quickstart.en.md) · Workshop: [Русский](docs/academy.ru.md) / [English](docs/academy.en.md) · [Verification report](docs/verification.md)

## Start locally

Requires Docker Engine and the Compose v2 plugin, and your own application in the [Discord Developer Portal](https://discord.com/developers/applications).

1. Clone this repository and run **`docker compose up -d --build`** from its root. The first build may take several minutes. You do not need an existing database or a shared default password.
2. Open **http://localhost:3000**. Retrieve the installation code from your host: **`docker compose exec bot cat /app/state/setup-code`**. Keep this code private; it is not printed in normal logs.
3. In the Discord portal select your application → **Bot** → enable **Server Members Intent** and **Message Content Intent**. Paste your bot token into the wizard to verify its identity and configured intents. Do not send the token to another person.
4. Under **OAuth2**, copy the Client Secret into the wizard. Copy back the exact redirect URI shown by the wizard, for example `http://localhost:3000/api/auth/callback`. For the owner ID, turn on Developer Mode in Discord and copy your **user** ID, not your server or application ID.
5. Invite the bot with the wizard’s URL. Select starter packs and finish setup. Sign in with Discord, open your guild, and go to **Шаблоны** to map channels and roles before installing the selected packs. The gallery never guesses a role or creates production automations silently.

The app starts the gateway without restarting the web process. The setup API returns **403 after completion**, even if you still know the code. A server appears after Discord reports the installed bot; refresh the overview after an invitation. If OAuth sign-in succeeds but the guild list is empty, check the selected user, Manage Server permission, editor roles and the bot’s current guilds.

## Learn in the dashboard (v1.1.0)

Open your guild → **Learn / Обучение** or choose **Start learning / Начать обучение** on the overview. Try a personal greeting, compare both branches of a parameterized slash command, install a ticket pack, build an interactive menu, and reuse a callable flow across two triggers. Four lessons use the real editor and server-side dry run; the ticket lesson explains live installation. Playing, editing and leaving the exercise does not create or enable a flow. Only **Save as draft / Сохранить как черновик** saves disabled drafts (two in the shared-flow exercise). See the [step-by-step lessons](docs/academy.en.md).

## First flow in two minutes

**Сценарии → Создать сценарий** creates a disabled `/hello` draft. Select the message block, change its text to `Привет, {{user.username}}!`, and click **Тестовый запуск**. The trace shows each visited step and the rendered message; no Discord message, network request, variable update or delay is performed in a preview. Choose **Сохранить**, turn the flow on, then try `/hello` in a private test guild after Discord registers it.

Add nodes from the palette with a click or drag-and-drop. Drag a connection from an output handle to a target input. Conditions have **true/false** handles. Every node must be reachable from exactly one trigger; disconnected or cyclic graphs cannot be saved. Zoom, pan, minimap and auto-layout are available. Configure slash options, component custom IDs or UTC cron in trigger settings. The inspector includes an embed/buttons preview, image upload, saved embed cards, variable insertion and an advanced JSON field for structured inputs (including selects and modals). Imports enter as disabled drafts.

### What can be built

| Trigger | Actions and tools |
|---|---|
| Slash commands (string, integer, number, boolean, user, role, channel) | Reply, ephemeral response, DM, channel messages, edit/delete bot messages |
| Member join/leave, non-bot message | Set/remove non-privileged roles, create private ticket channels |
| Button, select menu, modal submit | Show a form, branch, send an embed, handle a selection |
| Five-field UTC cron | Delays (1–30 s), allowlisted JSON APIs, persistent guild/user variables, arithmetic |

Included packs: tickets (open/private room/close), self-service roles, welcome + autorole, moderated application forms, warnings. Packs create real flows and can be inspected before use. The bot must be **above** any role it assigns. No Administrator permission is requested. Channel deletion is restricted to builder ticket channels and their owner or a moderator with Manage Channels. Edit/delete-message targets must be authored by this bot.

### Dashboard

- **Обзор:** connection state, ping, active flows, runs in the last 24 h, language, log destination, editor roles.
- **Сценарии:** filter, enable, duplicate, import/export, remove, edit and test.
- **Переменные:** scope/user filtering by key and manual JSON editing.
- **Журнал:** recent executions with per-step traces and status filtering. Owner-only access to the bounded, rotating application log.
- System, light and dark themes; UI fonts are served locally. Switch the entire dashboard between Russian and English in the top bar, before or after signing in. The preference is stored in this browser. The separate **Bot response language** setting applies to runtime notices and new template installations on one server; it never rewrites existing flow names or message text.

## Visual branching, multiple triggers and reusable flows (v1.2.0)

**Menu and buttons on one canvas.** Add a button or Select option to a Message block. Each item adds a labeled right-hand port. Connect that port directly to its reply or action; IDs are generated for you. On touch screens or with a keyboard, expand Menu links without dragging and choose each destination from the list. Add an Otherwise connection for valid current items without their own edge. Continue immediately is the ordinary next connection: it runs when the message is sent, not after a click. Leave it unconnected if the command should just show a menu. A subsequent click is a new Discord event, not a sleeping process. The chosen value and label are available as `{{selection.value}}` and `{{selection.label}}`; the original command's args and step outputs do not persist across separate events. Visual branching uses server/flow/node/choice-scoped signed component IDs (under 100 characters), and rechecks the current graph, enabled switch and roles. A changed graph, invalid or unknown choice, disabled handler or unauthorized user gets a clear private fallback; open a fresh menu after editing. Unconnected options without Otherwise get a fallback, not an arbitrary branch. Up to five buttons and 25 Select options per Message. Visual branches require a guild message (channel or interaction reply), not a direct message; the continuation must have guild/role context. A Message without visual branch links still uses legacy manual custom IDs and separate component triggers; adding any visual branch takes over all of that Message's buttons/options. The reserved `dbb1.` prefix is for managed routing.

**Multiple triggers.** Add Trigger blocks in the palette (1–6 per graph). The first trigger remains the primary one in the flow settings. Select an additional trigger node to edit its event or command. Discord slash registration and UTC cron include all applicable entries. Each event starts only its matched branch (for overlapping event filters, the first matching entry of that flow wins). The flow-level roles, cooldown, enabled switch and category apply across its entrypoints. Arrange graph accounts for menu height. A graph may contain up to 40 nodes and 80 edges; every node must be reachable and there can be no graph cycles. The runtime limit remains 25 steps.

**Run another flow.** Create a reusable flow with a Callable entry trigger (one or more such entries are allowed); its name appears in the call dropdown. In the caller add Run another flow, choose the target and a callable entry, then connect its ordinary next output. The called flow must be enabled and belong to this same server, and the initiating user must satisfy both flows' role/rate/cooldown rules. It receives the current event context and variables, has its own step outputs, and returns to the caller. Nested steps appear by flow name in the caller's trace. The call contributes to the same 25-step budget; at most five flows in the call stack. Save-time checks reject missing targets, cycles/deep chains and duplicate active slash names across a guild; disabling a called flow makes future calls unavailable. To delete a target or remove the callable entry, first remove incoming call blocks. An inline callable path cannot open a visual interactive branch or modal: those need a new Discord event, not an inline return. Calls do not roll back external Discord effects that have already happened if a later step fails. On events without a Discord interaction, use channel/DM delivery rather than a command reply.

**Try it safely.** Learn → lessons 04 and 05. The menu practice shows two buttons and three Select items; test the command and each event separately. The shared-flow practice selects either of two triggers; it executes a simulated companion and returns, without contacting Discord or persisting variables. Saving that exercise atomically creates two disabled drafts. Enable the callable draft first when ready to try it in a test server.

Existing one-trigger JSON exports and stored plans still work. New exports preserve graph entry configuration and CALL_FLOW references (target IDs are server-local). Import/duplicate and enable operations revalidate references. No database migration or image relocation is required for 1.1.1 → 1.2.0. Back up the database, state key and uploads before upgrading as usual.

## Server media library (v1.1.1)

**Templates → Server media library** lists images for the selected Discord server, file counts and total size. Upload PNG, JPEG, GIF or WebP (up to 2 MiB input, 16 MP; converted to WebP, max 1400 × 1400). Copy a public URL for use in a Discord embed, delete one image, or remove unused files. Inside a Message/Edit message block, **Configure Embed → Uploaded images** provides quick selection and upload. Selection fills the image URL immediately; save the flow to keep it. Practice mode does not request or modify the media library.

- New files are stored under `uploads/embeds/<guildId>/<uuid>.webp`. Existing `/uploads/embeds/<uuid>.webp` links continue to work; legacy files are not listed or deleted by the new catalog.
- Usage comes from literal URLs in a server's saved flows (including disabled drafts) and Embed templates. A used file requires a warning and explicit deletion. Removing it breaks its existing links; it does not rewrite saved flows. Bulk deletion rechecks usage with serialized server mutations.
- Unsaved editor changes, dynamically constructed references, other servers' content and links shared outside the builder are **not** counted in this server's usage. Review before cleanup and use the Refresh button after editing in another tab. Public image links are intentionally accessible without Discord dashboard authentication so Discord can fetch them. Never upload secrets or confidential files here.
- API: authenticated `GET/POST/DELETE /api/guild/:g/images` for list, upload and unused cleanup, and `DELETE /api/guild/:g/images/:name` for an explicit deletion. List entries include UUID filename, relative URL, byte size, last-modified timestamp in ms, usage boolean and saved flow/template names. The UI sends `unusedOnly=true` when deleting an item believed unused; the server rejects that request if the image has since gained a reference. Image management uses the guild's existing access rules.

## VPS, persistence and updates

Default binding is **127.0.0.1**. Copy `.env.example` to `.env` and set `APP_ORIGIN=https://bots.your-domain.example` before first setup. Terminate TLS in a reverse proxy (for example Caddy: `reverse_proxy 127.0.0.1:3000`). Keep PostgreSQL/Redis and the setup code private. Non-loopback HTTP origins are rejected. The domain in Discord's redirect URI must match exactly. For public access to uploaded embed images Discord also needs HTTPS access to `/uploads/embeds/`.

| Setting | Purpose |
|---|---|
| `APP_ORIGIN`, `PORT`, `BIND_IP` | Browser-visible origin and host port/bind. Change origin alongside port. |
| `APP_SECRET` | Optional Base64 of 32 random bytes; otherwise persisted at first startup in `state`. Never replace on a working DB without a separate rekey plan. |
| `DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET`, `OWNER_DISCORD_ID` | Optional first-run defaults. Secrets are not prefilled into HTML or sent back to the browser. |
| `HTTP_ALLOWED_HOSTS` | Exact comma-separated public DNS names. Empty disables HTTP nodes by default. Allow only specific services you control or trust. |
| `PGHOST/PGPORT/PGUSER/PGDATABASE/PGPASSWORD[_FILE]`, `REDIS_URL` | Native deployment overrides; Compose already configures these. |
| `STATE_DIR/UPLOAD_DIR/LOG_DIR` | Native deployment directories; defaults: state, uploads, logs. |

The non-root app uses named volumes. The one-shot init service generates a per-install database password; PostgreSQL and the bot receive a read-only credential mount. Redis holds transient limits, not your source of truth. PostgreSQL schema changes use **TypeORM migrations**, never synchronize-on-start. Keep PostgreSQL internal. The bootstrapped PostgreSQL account owns its deployment DB; use a DBA-provisioned constrained account if connecting to shared infrastructure.

**Before updating:** back up PostgreSQL and the **state, dbcred, uploads** volumes as one private recovery set; preserve your `.env` and the Compose project name. If `APP_SECRET` was supplied, back it up separately using a secret manager. A database-only restore will not recover encrypted tokens. Protect and restore-test backups. Stop writes for a consistent cut. Update the checkout, then `docker compose up -d --build`. Check `docker compose ps`, `/api/health`, and a disabled scenario’s dry run. Rolling back a schema change requires the matching application image and a matched database+key backup. **Do not run `docker compose down -v` on a live installation.**

## Safety and verification

[Security model & limitations](docs/security.md) · [Test & contribution guide](CONTRIBUTING.md) · [MIT License](LICENSE).

This release is intended for a **single self-hosted instance** operated by trusted administrators. Offline fixtures exercise the application/Discord boundary; they do not prove permissions or OAuth policies on your actual Discord application. Complete the private-guild smoke checklist before using a production community. No bot token, hosted account, paid service or public deployment is included.

## Editor navigation and portable files (v1.2.1)

Use **Back to servers** from any guild workspace or editor. To export your latest branch edits, save the flow first, then choose **Export saved JSON**. Imports create new disabled flows. See the [English](docs/quickstart.en.md) or [Russian](docs/quickstart.ru.md) quick start.
