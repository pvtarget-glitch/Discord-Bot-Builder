# First-time setup

[Русский](quickstart.ru.md) · [Learn to build flows](academy.en.md)

1. You need Docker Compose and your own [Discord application](https://discord.com/developers/applications). In the project directory run `docker compose up -d --build`, open **http://localhost:3000**, and select **English** in the top bar. You can change this before signing in.
2. On the host run `docker compose exec bot cat /app/state/setup-code`. Enter this one-time code in the wizard. It checks PostgreSQL, Redis, the encryption key and required directories.
3. In Developer Portal → your application → **Bot**, enable Server Members Intent and Message Content Intent. Enter the bot token only in your own wizard. Click **Verify token** and check the returned bot name.
4. Enter the OAuth2 Client Secret and copy the displayed callback URI exactly into **OAuth2 → Redirects**. Enable developer mode in Discord and copy your **user** ID, not your server ID, into the owner field.
5. Invite the bot to a private test server, select any starter packs you want to explore, then click **Launch bot**. This locks the setup wizard. Subsequent sign-in is via Discord.
6. Select your server and choose **Start learning** in Overview. Try the greeting practice before installing a live pack. A pack chosen in the wizard takes effect only after you map its real roles and channels in **Templates** and choose **Install flows**. Role assignment requires the bot's role to be above the role it will grant; do not grant Administrator.

**Language:** the top-bar selector changes this browser's UI only. In **Overview → Bot response language**, a server administrator can separately choose the language of system replies and future template installations. Neither selector rewrites a saved flow or message.

**Troubleshooting:** if the server is absent, check the bot was invited, gateway connectivity, your access, and `docker compose ps`. For remote use configure your public HTTPS APP_ORIGIN and reverse proxy before setup and register the matching callback URI. Keep PostgreSQL and Redis private. Back up the database, state (including encryption key), database secret and uploads before upgrading. Do not run `docker compose down -v` on a live installation. See [operations](../README.md) and [security](security.md).

## Saving, exporting and returning to servers

**Back to servers** opens the list of servers you can manage. If you have unsaved edits, cancel the warning to stay in the editor. Apply any changes in **All fields (JSON)**, save the scenario, then use **Export saved JSON**. Exporting from the list also downloads the last saved scenario, not an open draft. An import creates a separate disabled copy. Check its branches in Test run before enabling it. An export of one scenario contains its graph, not the contents of linked scenarios or uploaded images.

## Editor roles

In **Overview → Server settings → Editor roles**, use the searchable checkbox list (role name or ID). Selections remain while filtering; uncheck a role to remove it, then choose **Save settings**. Empty selection grants no role-based editor access. The owner and Discord server administrators retain their own access; editors can view server settings but cannot change them. You can select at most 50 ordinary roles from this server. Managed/bot roles and @everyone cannot grant editor access. Previously saved unavailable IDs remain visible until explicitly removed. When the bot cannot verify roles, you can remove saved selections, but you cannot add new ones.
