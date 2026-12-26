// Real 1.1.1 -> current upgrade check on a dedicated, initially empty database.
// BASELINE_DIR must contain the compiled, pinned v1.1.1 repository.
const a = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawnSync } = require("node:child_process"),
  { createHash } = require("node:crypto");
const fixture = require("./fixture.cjs");
const root = path.resolve(__dirname, ".."),
  baseline = process.env.BASELINE_DIR && path.resolve(process.env.BASELINE_DIR);
const hash = (b) => createHash("sha256").update(b).digest("hex");
const tables = ["instance", "guild", "flow", "variable", "embed", "log"];
async function snapshot(repo, uploads, state) {
  const rows = {};
  for (const name of tables)
    rows[name] = (await repo(name).find()).sort((a, b) =>
      String(a.id || a.guildId).localeCompare(String(b.id || b.guildId)),
    );
  rows.images = Object.fromEntries(
    ["legacy", "scoped"].map((k) => [
      k,
      hash(
        fs.readFileSync(
          path.join(
            uploads,
            "embeds",
            ...(k === "legacy" ? [] : [fixture.guild]),
            "11111111-2222-4333-8444-555555555555.webp",
          ),
        ),
      ),
    ]),
  );
  rows.key = hash(fs.readFileSync(path.join(state, "app-key")));
  return JSON.parse(JSON.stringify(rows));
}
async function phase(which) {
  const source = which === "seed" ? baseline : root;
  const { db, repo } = require(path.join(source, "dist/database/store.js")),
    sec = require(path.join(source, "dist/security.js")),
    model = require(path.join(source, "dist/engine/model.js"));
  const runtime = require(path.join(source, "dist/engine/runtime.js"));
  await db.initialize();
  try {
    if (which === "seed") {
      a.equal(require(path.join(source, "package.json")).version, "1.1.1");
      await repo("instance").update(
        { id: 1 },
        {
          isSetupCompleted: true,
          encryptedBotToken: sec.encrypt("upgrade-only"),
          encryptedClientSecret: sec.encrypt("fixture-client"),
          ownerDiscordIds: [fixture.owner],
        },
      );
      await repo("guild").insert({
        guildId: fixture.guild,
        guildName: "Upgrade fixture",
        language: "en",
        editorRoleIds: [fixture.role],
      });
      const { line, presets } = require(
        path.join(source, "dist/engine/presets.js"),
      );
      const g = line([
        [
          "SEND_MESSAGE",
          {
            mode: "reply",
            text: "Old {{user.username}}: {{var.guild.value}}",
            embed: {
              image:
                "/uploads/embeds/11111111-2222-4333-8444-555555555555.webp",
            },
          },
        ],
      ]);
      const old = model.normalizeFlow({
        name: "Legacy flow",
        triggerType: "SLASH_COMMAND",
        triggerConfig: { name: "legacy" },
        flowGraph: g,
        enabled: true,
      });
      a.equal(old.executionPlan.entrypoints, undefined);
      const f = await repo("flow").save({
        ...old,
        guildId: fixture.guild,
        createdById: fixture.owner,
        executionCount: 9,
      });
      for (const row of presets(
        "tickets",
        { categoryId: fixture.channel, moderatorRole: fixture.role },
        "en",
      ))
        await repo("flow").save({
          ...row,
          guildId: fixture.guild,
          createdById: fixture.owner,
        });
      await repo("variable").insert({
        guildId: fixture.guild,
        scope: "guild",
        targetId: fixture.guild,
        key: "value",
        value: 17,
      });
      await repo("embed").insert({
        guildId: fixture.guild,
        name: "Saved legacy embed",
        embedData: {
          image: "/uploads/embeds/11111111-2222-4333-8444-555555555555.webp",
        },
        componentsData: [],
      });
      await repo("log").insert({
        guildId: fixture.guild,
        flowId: f.id,
        flowName: f.name,
        triggeredByUserId: fixture.owner,
        status: "success",
        durationMs: 42,
        trace: [],
      });
      const img = await require("sharp")({
          create: { width: 8, height: 8, channels: 3, background: "blue" },
        })
          .webp()
          .toBuffer(),
        dir = path.join(sec.uploads, "embeds");
      fs.mkdirSync(path.join(dir, fixture.guild), { recursive: true });
      for (const folder of [dir, path.join(dir, fixture.guild)])
        fs.writeFileSync(
          path.join(folder, "11111111-2222-4333-8444-555555555555.webp"),
          img,
        );
      fs.writeFileSync(
        process.env.UPGRADE_SNAPSHOT,
        JSON.stringify(await snapshot(repo, sec.uploads, sec.state)),
      );
    } else {
      const before = JSON.parse(
        fs.readFileSync(process.env.UPGRADE_SNAPSHOT, "utf8"),
      );
      a.equal(await db.showMigrations(), false);
      a.deepEqual(await snapshot(repo, sec.uploads, sec.state), before);
      a.equal(
        sec.decrypt(
          (await repo("instance").findOneByOrFail({ id: 1 })).encryptedBotToken,
        ),
        "upgrade-only",
      );
      const f = await repo("flow").findOneByOrFail({ name: "Legacy flow" });
      a.equal(f.executionPlan.entrypoints, undefined);
      const preview = await runtime.runFlow(
        f,
        {
          guild: { id: fixture.guild },
          user: { id: fixture.owner, username: "Sample" },
          roleIds: [],
        },
        async () => {
          throw Error("Side effect");
        },
        true,
      );
      a.equal(preview.status, "success");
      a.equal(preview.trace.at(-1).preview, "Old Sample: 17");
      const normalized = model.normalizeFlow(model.exportFlow(f));
      a.deepEqual(normalized.flowGraph, f.flowGraph);
      a.equal(model.entrypoints(normalized)[0].triggerConfig.name, "legacy");
      const media = require(path.join(source, "dist/api/media.js"));
      a.ok(
        await media.publicImage(["11111111-2222-4333-8444-555555555555.webp"]),
      );
      a.ok(
        await media.publicImage([
          fixture.guild,
          "11111111-2222-4333-8444-555555555555.webp",
        ]),
      );
      a.deepEqual(await snapshot(repo, sec.uploads, sec.state), before);
      console.log(
        "PASS real v1.1.1 -> v1.2.0: same 6 tables, IDs, JSON plans, counters, variables, saved embeds, history, image bytes, key and credentials; old plan executes; legacy export recompiles",
      );
    }
  } finally {
    runtime.redis.disconnect();
    await db.destroy();
  }
}
(async () => {
  if (process.argv[2]) return phase(process.argv[2]);
  a.ok(
    baseline && fs.existsSync(path.join(baseline, "dist/main.js")),
    "Compile pinned BASELINE_DIR first",
  );
  const database = process.env.BUILDER_UPGRADE_DB;
  a.match(database || "", /^builder_upgrade[a-z0-9_]*$/);
  for (const k of [
    "DATABASE_URL",
    "APP_SECRET",
    "DISCORD_TOKEN",
    "DISCORD_CLIENT_SECRET",
    "OWNER_DISCORD_ID",
  ])
    delete process.env[k];
  const { Client } = require("pg"),
    c = new Client({ database });
  await c.connect();
  try {
    a.equal(
      (
        await c.query(
          "select count(*)::int AS n from pg_tables where schemaname='public'",
        )
      ).rows[0].n,
      0,
      "Upgrade DB must be empty",
    );
  } finally {
    await c.end();
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dbb-upgrade-"));
  const env = {
    ...process.env,
    BASELINE_DIR: baseline,
    PGDATABASE: database,
    STATE_DIR: path.join(dir, "state"),
    LOG_DIR: path.join(dir, "logs"),
    UPLOAD_DIR: path.join(dir, "uploads"),
    UPGRADE_SNAPSHOT: path.join(dir, "before.json"),
  };
  for (const mode of ["seed", "verify"]) {
    const r = spawnSync(process.execPath, [__filename, mode], {
      stdio: "inherit",
      env,
    });
    a.equal(r.status, 0, mode);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
