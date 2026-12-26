# Linux VPS deployment and recovery

## Requirements and installation

Use a maintained Linux VPS with a DNS name, Docker Engine and the Compose v2 plugin, Python 3.11+ for recovery tools, and sufficient space for images, PostgreSQL, uploaded media and recovery archives. The examples below use Ubuntu/Debian and a DNS name that you own. Install Docker from the official distribution instructions (https://docs.docker.com/engine/install/ubuntu/); confirm `docker compose version`. Never expose the Docker API/socket to the bot or the internet.

After cloning the private repository with your authorized GitHub SSH key (or downloading and extracting the source archive), in the repository root:

```sh
cp -n .env.example .env
chmod 600 .env
# Edit .env:
# APP_ORIGIN=https://bot.example.org
# BIND_IP=127.0.0.1
# PORT=3000
docker compose -p discord-bot-builder up -d --build --wait --wait-timeout 180
docker compose -p discord-bot-builder ps
curl -fsS http://127.0.0.1:3000/api/health
```

A reverse-proxy host must be the same machine (or explicitly configured private network). Do not publish PostgreSQL/Redis. Keep the existing SSH session open while enabling a firewall; permit your actual SSH port and 80/443 before enabling it. For a standard SSH configuration using UFW, `sudo ufw allow OpenSSH`, `sudo ufw allow 80/tcp`, `sudo ufw allow 443/tcp`, then review `sudo ufw status` before `sudo ufw enable`. If you use Docker's published ports, verify effective exposure externally; loopback binding is essential.

## HTTPS option A: Caddy

With a supported Caddy package installed, copy the example and replace the example name with your real DNS name. Configure A/AAAA to this VPS (remove an unusable AAAA record); allow ports 80/443. Use one TLS proxy, not both.

```sh
sudo cp deploy/Caddyfile.example /etc/caddy/Caddyfile
sudoedit /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

Caddy obtains/renews certificates automatically. The 5 MB proxy body limit allows the application's 2 MiB image upload and 192 KiB JSON limits. Every route is forwarded, including /api, SPA, WebSocket upgrade if used, and /uploads/embeds/. Public images require working HTTPS.

## HTTPS option B: Nginx and Certbot

Install Nginx and the distro's Certbot Nginx plugin (for example `sudo apt install nginx certbot python3-certbot-nginx`). Copy the HTTP bootstrap config, set the domain, enable it, validate and reload. Ensure DNS/port 80 is reachable before requesting a certificate.

```sh
sudo cp deploy/nginx.conf.example /etc/nginx/sites-available/discord-builder
sudoedit /etc/nginx/sites-available/discord-builder
sudo ln -s /etc/nginx/sites-available/discord-builder /etc/nginx/sites-enabled/discord-builder
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d bot.example.org --redirect
sudo nginx -t
sudo certbot renew --dry-run
```

The example routes all API, public image and SPA requests to the same loopback application; it sets forwarded headers, 5 MiB body limit and standard upgrade headers. Certbot installs TLS and HTTP redirect. Do **not** disable certificate validation.

## Complete setup

Verify `curl -fsS https://bot.example.org/api/health`. Open the HTTPS domain and privately retrieve the first-run code from `docker compose -p discord-bot-builder exec bot cat /app/state/setup-code`. Register exactly `https://bot.example.org/api/auth/callback` in your Discord application. Complete setup on a trusted network; the code is rejected after setup. Test a disabled draft, then a small command in a disposable guild.

## Configuration and security

- `APP_ORIGIN`, `BIND_IP`, `PORT`: exact external origin, loopback binding, host port. Reverse proxy forwards to the configured port.
- `APP_SECRET`: optional Base64 32 random bytes; if absent, state/app-key holds a generated key. Changing either breaks token decryption, JWTs and signed component IDs. Preserve the effective configuration exactly; if migrating domains, set the matching OAuth redirect before signing in again.
- `DISCORD_TOKEN`, `DISCORD_CLIENT_SECRET`, `OWNER_DISCORD_ID`: optional first-run defaults. Keep the env file mode 600.
- `HTTP_ALLOWED_HOSTS`: exact trusted HTTPS DNS names separated by commas. Empty disables HTTP requests.
- PostgreSQL and Redis internal connections are configured automatically. Logs have bounded retention. Do not give untrusted people editor roles or mount any host secrets into the container.

## Backup

Run recovery commands from the repository root, against a known explicit Compose project. They require a mode-600 environment file (even for default settings, copy .env.example if needed); do not change configuration between startup and backup. Existing shell overrides for Compose app configuration are deliberately ignored by these scripts; the effective archived config is compared to the running container. The script briefly stops the bot so no application writes occur while it takes the matched database/custom dump, state, uploads and dbcred snapshots. It restarts the originally running bot. Schedule a maintenance window, stop external DB/media writers, and allow time for large backups. Redis is ephemeral; runtime counters/cooldowns and in-flight work are not recovered.

```sh
mkdir -p backups && chmod 700 backups
sh scripts/backup.sh --project discord-bot-builder --env-file .env --archive backups/builder-2026-12-26.backup.tar.gz
sha256sum backups/builder-2026-12-26.backup.tar.gz
```

Archive publication is staged and refuses existing paths. Internal checksums cover every recovery member. Store the SHA separately if transferring, then verify it when received; it is not a signature. The archive is **un-encrypted**, contains key material and may contain plaintext bootstrap credentials in the env file, and can decrypt your Discord token. Store it privately on encrypted storage, with restricted access and an offline copy. Never attach backups to issues or GitHub releases.

## Restore to a new project

Use a verified backup from a trusted source only (database archives are active database input). Restore deliberately refuses existing project containers, networks or volumes, including stopped ones. Work from a compatible application version; do not point at a live install. Create a private target env file using the original secret and policy configuration; only APP_ORIGIN, BIND_IP and PORT may differ. Use a separate port if source and target coexist.

```sh
cp -n .env recovery.env
chmod 600 recovery.env
# Edit recovery.env: BIND_IP=127.0.0.1, PORT=3001; keep keys/policy.
# Optionally give a matching new HTTPS origin for planned production cutover.
sh scripts/restore.sh --project builder-recovery-test --env-file recovery.env --archive backups/builder-2026-12-26.backup.tar.gz --fresh-target
docker compose -p builder-recovery-test --env-file recovery.env ps -a
```

The restore validates archive paths/types, member checksums and key/credential shape before creating target resources, writes matching files, starts only PostgreSQL/Redis, then restores a custom-format dump transactionally. **The bot is left stopped**, so there is no duplicate gateway/cron execution. Do not start a second bot with the same Discord application while the original is running. Inspect the recovered data/configuration in isolation and, only during a planned cutover, stop the old bot and start the target one. A failed restore can leave a newly created disposable target partially provisioned; keep the original and backup unchanged, use a different fresh project name for a retry. Only clean up a disposable target once you have independently confirmed its exact name and data.

## Upgrade and rollback

1. Confirm current revision and take a tested recovery archive. Keep the source code/image version and original env file with the recovery plan.
2. In an authenticated Git clone, `git pull --ff-only` if your working tree is clean. For ZIP installs, extract the new source into a separate directory and copy the env file securely; preserve the explicit Compose project name. Never copy or replace named volume data manually.
3. Rebuild and start with `docker compose -p discord-bot-builder up -d --build --wait --wait-timeout 180`.
4. Check health, container status, OAuth, a disabled dry-run, media preview and Discord command registration on your test guild. Verify a backup as a normal part of maintenance.
5. For rollback, prefer the prior image/source only if schema compatibility is known. Otherwise restore the pre-upgrade recovery set into a fresh matching project. Do not replace active volumes or run `docker compose down -v` on your original project.

This deployment targets a single replica. The scripts coordinate locally within one checkout, not across simultaneous remote Docker clients; prohibit concurrent maintenance commands. The recovery test in CI uses a disposable Compose stack, not your actual VPS.
