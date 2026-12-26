# Development and verification

Node 22.17+, npm, PostgreSQL 16 and Redis 7. Install with **npm ci**. **npm run build** does strict backend TypeScript, vue-tsc and a full Vite bundle. **npm test** runs deterministic engine, validation and security tests; the HTTP/DB test is explicitly skipped unless enabled. Run the server with **npm start** after setting APP_ORIGIN/database/Redis and creating writable state, uploads and log directories.

For the full CI-equivalent integration run, provide two **empty, disposable** PostgreSQL databases accessible to PGUSER. The script refuses an existing table; never point test commands at production. Redis must be a dedicated test instance.

    export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=builder
    # supply PGPASSWORD from your test environment
    export BUILDER_TEST_DB=builder_test BUILDER_BROWSER_DB=builder_browser
    export REDIS_URL=redis://127.0.0.1:6379
    npx playwright install chromium
    npm run build
    sh scripts/test-stack.sh

To use an existing local Chromium set CHROMIUM_PATH. Tests exercise real SQL/migrations and Redis, send HTTP requests to Nest, validate setup concurrency and guild isolation, and use Chromium to fill the wizard, enter via OAuth, edit/save/reload a flow and execute its dry run. Only Discord's external token/identity/Gateway are substituted; fixture code is not shipped in the runtime image. The separate Compose job builds the final image, waits for health, verifies UID, setup protection and persistent key after restart. Nothing runs against a live Discord guild by default.

## Operator's live smoke checklist (not covered by the offline suite)

1. Use a dedicated test application and guild. Complete token/intents/owner verification; sign in as owner and as a separate user with no access.
2. Save an enabled slash flow, wait for synchronization and invoke the command; disable it, wait and verify removal.
3. Map a harmless test role and category. Verify ticket privacy, role hierarchy, join/leave, message, modal and select interactions. Test an ephemeral response and an unauthorized moderator control.
4. Check log/trace, permissions after role revocation, per-guild languages and newly uploaded images served via your own HTTPS domain.
5. Back up, restart, sign in again and verify the same flow, ID and variables. Restore only to a separate private installation.

Do not commit .env files, state directories, uploads, bot tokens or guild exports with private IDs. Favor a small pull request with a failing regression test followed by the fix.


## Recovery and maintenance changes

Read [deployment and recovery](docs/deployment.md) before changing Docker or persistence. In CI, `test/recovery-compose.sh` exercises the backup and restore entrypoints against synthetic data in the disposable Compose project (it intentionally refuses non-CI execution). Test archive validation independently with `python3 test/recovery-unit.py`. Check the production dependency audit with `npm audit --omit=dev --audit-level=high`. Keep source, docs and RU/EN strings synchronized. Security reports belong in a private channel, as explained in [SECURITY.md](SECURITY.md).
