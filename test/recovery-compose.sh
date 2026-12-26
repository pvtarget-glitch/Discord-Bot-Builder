#!/bin/sh
# CI-only disposable names. No real Discord credentials, no live data.
set -eu
test "${GITHUB_ACTIONS:-}" = true
umask 077
D=$(mktemp -d)
SOURCE=discord-bot-builder
TARGET=builder-recovery-${GITHUB_RUN_ID:-ci}
cp .env.example "$D/source.env"
cp "$D/source.env" "$D/target.env"
chmod 600 "$D/"*.env
cleanup(){ docker compose -p "$TARGET" --env-file "$D/target.env" down -v --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Seed and read through real runtime code incl. encryption and actual WebP bytes.
docker compose exec -T bot node - <<'JS'
const {db,repo}=require("./dist/database/store"),{encrypt}=require("./dist/security");
const {storeImage}=require("./dist/api/media"),sharp=require("sharp");
(async()=>{
 await db.initialize();
 const g="100000000000000098";
 await repo("guild").save({guildId:g,guildName:"Recovery fixture"});
 await repo("instance").update({id:1},{encryptedBotToken:encrypt("synthetic-backup-token"),encryptedClientSecret:encrypt("synthetic-client-secret")});
 await repo("variable").save({guildId:g,scope:"guild",targetId:g,key:"counter",value:42});
 const b=await sharp({create:{width:8,height:8,channels:3,background:"#2266aa"}}).webp().toBuffer();
 const img=await storeImage(g,b);
 await repo("embed").save({guildId:g,name:"Recovery embed",embedData:{image:img.url},componentsData:[]});
 await db.destroy();
})().catch(()=>process.exit(1));
JS
# Must not allow a restore into existing source volumes, or without explicit scope.
sh scripts/backup.sh --project "$SOURCE" --env-file "$D/source.env" --archive "$D/test.tar.gz"
test "$(stat -c %a "$D/test.tar.gz")" = 600
if sh scripts/restore.sh --project "$SOURCE" --env-file "$D/source.env" --archive "$D/test.tar.gz" --fresh-target; then exit 1; fi
if sh scripts/restore.sh --project "$TARGET" --env-file "$D/target.env" --archive "$D/test.tar.gz"; then exit 1; fi
# Manipulate the outer archive with a harmful-looking member name; host extractor must refuse it.
python3 - "$D/bad.tar.gz" <<'PY'
import tarfile,io,sys
with tarfile.open(sys.argv[1],"w:gz") as t:
 i=tarfile.TarInfo("../invalid");i.size=1;t.addfile(i,io.BytesIO(b"x"))
PY
if sh scripts/restore.sh --project "$TARGET" --env-file "$D/target.env" --archive "$D/bad.tar.gz" --fresh-target; then exit 1; fi
test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$TARGET")"
# Valid archive shape with modified dump and unchanged checksums must fail.
python3 - "$D/test.tar.gz" "$D/tampered.tar.gz" <<'PY2'
import io,sys,tarfile
with tarfile.open(sys.argv[1],"r:gz") as src,tarfile.open(sys.argv[2],"w:gz") as dst:
 for m in src:
  data=src.extractfile(m).read()
  if m.name=="database.dump": data=data[:-1]+bytes([data[-1]^1])
  dst.addfile(m,io.BytesIO(data))
PY2
if sh scripts/restore.sh --project "$TARGET" --env-file "$D/target.env" --archive "$D/tampered.tar.gz" --fresh-target; then exit 1;fi
test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$TARGET")"
sh scripts/restore.sh --project "$TARGET" --env-file "$D/target.env" --archive "$D/test.tar.gz" --fresh-target
test -z "$(docker compose -p "$TARGET" --env-file "$D/target.env" ps --status running -q bot)"
docker compose -p "$TARGET" --env-file "$D/target.env" run --rm --no-deps -T bot node - <<'JS'
const a=require("node:assert/strict"),fs=require("fs"),{db,repo}=require("./dist/database/store"),{decrypt}=require("./dist/security"),sharp=require("sharp");
(async()=>{
 await db.initialize();const g="100000000000000098";
 const i=await repo("instance").findOneByOrFail({id:1});
 a.equal(i.isSetupCompleted,false);
 a.equal(decrypt(i.encryptedBotToken),"synthetic-backup-token");
 a.equal(decrypt(i.encryptedClientSecret),"synthetic-client-secret");
 a.equal((await repo("variable").findOneByOrFail({guildId:g,key:"counter"})).value,42);
 const e=await repo("embed").findOneByOrFail({guildId:g,name:"Recovery embed"});
 const p="."+e.embedData.image;
 a.equal((await sharp(fs.readFileSync(p)).metadata()).format,"webp");
 a.equal((await sharp(fs.readFileSync(p)).metadata()).width,8);
 await db.destroy();
 console.log("PASS fresh isolated backup restoration: encrypted configuration, variables, image and references");
})().catch(e=>{console.error("Recovery verification failed");process.exit(1)});
JS
# Verify source returned to running state.
for i in $(seq 1 30);do curl -fsS http://localhost:3000/api/health >/dev/null && exit 0;sleep 2;done
exit 1
