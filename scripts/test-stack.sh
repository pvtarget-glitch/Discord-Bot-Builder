#!/bin/sh
# Only for dedicated disposable test databases. Each must be empty.
set -eu
: "${PGHOST:?set test PGHOST}" "${PGUSER:?set test PGUSER}" "${BUILDER_TEST_DB:?set empty test DB}" "${BUILDER_BROWSER_DB:?set separate empty browser DB}"
[ "$BUILDER_TEST_DB" != "$BUILDER_BROWSER_DB" ] || exit 2
export REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
T=$(mktemp -d)
export STATE_DIR="$T/state" LOG_DIR="$T/logs" UPLOAD_DIR="$T/uploads" PORT="${TEST_PORT:-35791}" APP_ORIGIN="http://127.0.0.1:${TEST_PORT:-35791}"
unset APP_SECRET DISCORD_TOKEN DISCORD_CLIENT_SECRET OWNER_DISCORD_ID DATABASE_URL
node - <<'JS'
const {Client}=require('pg');(async()=>{for(const database of [process.env.BUILDER_TEST_DB,process.env.BUILDER_BROWSER_DB]){const c=new Client({database});await c.connect();try{const result=await c.query("select count(*)::int AS n from pg_tables where schemaname='public'");if(result.rows[0].n!==0)throw Error('Test databases must be empty; existing tables found')}finally{await c.end()}}})().catch(e=>{console.error(e.message);process.exit(1)});
JS
BUILDER_INTEGRATION=1 PGDATABASE="$BUILDER_TEST_DB" npm test
# Keep the browser fixture media, keys and logs separate from the API fixture.
export STATE_DIR="$T/browser/state" LOG_DIR="$T/browser/logs" UPLOAD_DIR="$T/browser/uploads"
PGDATABASE="$BUILDER_BROWSER_DB" node test/serve.cjs > "$T/server.log" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true' EXIT
for n in $(seq 1 60); do if curl -fsS "$APP_ORIGIN/api/health" >/dev/null 2>&1; then break; fi; sleep 1; done
if ! curl -fsS "$APP_ORIGIN/api/health" >/dev/null; then cat "$T/server.log"; exit 1; fi
BUILDER_BROWSER_TEST=1 npm run test:ui
