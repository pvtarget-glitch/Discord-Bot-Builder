# Discord Bot Builder

Create, test and operate your own Discord automations without writing a bot process. Connect your Discord application, assemble actions on a visual canvas, preview a run, and enable the flow when you are ready. Credentials, settings and execution history remain in your own deployment.

**Self-hosted · Node.js 22 · NestJS 11 / Necord / discord.js 14 · PostgreSQL 16 · Redis 7 · Vue 3 / Vue Flow · MIT**

[Latest release](https://github.com/pvtarget-glitch/Discord-Bot-Builder/releases/latest) · [English quick start](docs/quickstart.en.md) · [Русский быстрый старт](docs/quickstart.ru.md) · [Deployment and backup](docs/deployment.md) · [Security](SECURITY.md) · [Verification](docs/verification.md)

## Screenshots

**Visual workflow editor** — build a slash command, connect true/false branches, and configure each block in its inspector.

[![Visual editor showing an event check-in workflow with a condition and two message branches](docs/screenshots/workflow-editor.webp)](docs/screenshots/workflow-editor.webp)

| Guided Academy | Template gallery (dark mode) |
| --- | --- |
| [![Academy showing the interactive menu lesson and progress through all five lessons](docs/screenshots/academy.webp)](docs/screenshots/academy.webp) | [![Template gallery in dark mode with ready-made workflows, role and channel mapping, and the media library](docs/screenshots/template-gallery-dark.webp)](docs/screenshots/template-gallery-dark.webp) |
| Learn by doing with five lessons and a safe practice editor. | Configure templates using your own server's roles and channels. |

*Actual v1.2.4 application screens captured from an isolated test fixture with synthetic demo data. Click any screenshot for the full-size view.*

## Features

- Visual editor with drag-and-drop, named outputs, true/false conditions, buttons and select menus, auto-layout and minimap.
- One to six entrypoints per graph: slash commands, component events, member/message events, UTC schedules and callable flows.
- Controlled reuse with CALL_FLOW, explicit role gates, execution limits and traceable test runs.
- Message, Embed, modal, role, ticket, variable, delay and allowlisted HTTPS request blocks.
- Per-guild media catalog, uploaded WebP images, reusable Embed templates and disabled JSON imports.
- Browser-based dashboard and a five-lesson guided workshop in English and Russian. Dry-run is isolated from live Discord actions.
- PostgreSQL persistence, encrypted credentials, explicit guild access, security checks, and private recovery archives.

## Start locally

Requires Docker Engine with Compose v2 and your own application in the [Discord Developer Portal](https://discord.com/developers/applications).

```sh
docker compose up -d --build
docker compose ps
```

Open [http://localhost:3000](http://localhost:3000). Retrieve the setup code **privately on the host** with `docker compose exec bot cat /app/state/setup-code`. Do not share it. Enable Server Members and Message Content intents in the Discord portal, provide your bot token and OAuth client secret in the wizard, and register the displayed callback URL (locally: `http://localhost:3000/api/auth/callback`). Enable Discord Developer Mode and enter your user ID as the owner. Invite your bot using the generated link and complete setup. PostgreSQL and Redis are private, and the database credential is generated on first start.

Setup locks after completion. Sign in with Discord, choose a guild, and map actual roles/channels before installing any selected template. A bot role must be above the roles it is meant to assign. Do not grant Administrator unnecessarily.

## Build a flow

Choose your guild > **Flows > Create flow**. Edit the disabled greeting, test it, and save it. A dry run displays the rendered output and branch trace without sending a message, editing live variables, making an HTTP request or waiting through delay blocks. Turn the flow on only when verified on a private test guild.

The workshop is ordered: greeting, condition, interactive menu, several triggers and reusable flow, then real ticket template. Four lessons have a sandboxed practice editor. Saving a practice flow creates a disabled draft (a linked exercise creates two); completing a lesson doesn't install anything.

Use **Back to servers** to switch guilds, and **Export saved JSON** after saving. Import creates a new disabled flow and preserves graph node data, entrypoints and edges. A single-scenario JSON is not a full backup: it references existing guild-local callable flows and uploaded images instead of bundling them.

[Learn step by step (English)](docs/academy.en.md) · [Уроки на русском](docs/academy.ru.md)

## Deployment and operations

For a public VPS, configure HTTPS before completing setup. The default application binding is loopback-only; keep it that way behind Caddy or Nginx. Use the same public origin in the browser, configuration and Discord OAuth redirect.

See [deployment guide](docs/deployment.md) for exact Linux commands, both reverse-proxy configurations, upgrade and rollback, private backup and fresh-target restore. In particular:

- Preserve state and database credentials together with PostgreSQL and uploads. Do not change the encryption key of an existing installation.
- Uploaded Embed images are intentionally public by URL so Discord can fetch them. Never upload secrets or confidential files.
- Keep HTTP_ALLOWED_HOSTS empty unless HTTP blocks need particular trusted public HTTPS services.
- Trusted editors can author and execute automation logic with the bot's permissions; do not delegate that access to untrusted members.
- Never run `docker compose down -v` against a live installation.

## Development

```sh
npm ci
npm run build
npm test
```

See [CONTRIBUTING](CONTRIBUTING.md) for the real PostgreSQL, Redis and Chromium fixture stack. The CI also runs actual Compose, version upgrade and fresh recovery checks. See [known boundaries and verification](docs/verification.md); no live Discord or public VPS is required or claimed by the automated tests.

This software targets one self-hosted application replica. It is not a durable distributed workflow engine. Discord-side effects may complete after a timeout, and live workflows need careful testing on a private guild.

## Contributing and license

Changes are welcome. Use the [contribution guide](CONTRIBUTING.md) and report security concerns privately using [SECURITY.md](SECURITY.md). Licensed under the [MIT License](LICENSE).
