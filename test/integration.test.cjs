"use strict";
const { test } = require("node:test"),
  a = require("node:assert/strict"),
  fs = require("node:fs");
const fx = require("./fixture.cjs");
test(
  "PostgreSQL/Redis and HTTP entrypoints: setup race, OAuth, guild boundaries, graph CRUD, preview, counters and restart",
  { skip: !process.env.BUILDER_INTEGRATION },
  async () => {
    const undo = fx.install(),
      { db, repo } = require("../dist/database/store"),
      { start } = require("../dist/main"),
      { bootstrap, origin } = require("../dist/security"),
      { line } = require("../dist/engine/presets"),
      { normalizeFlow } = require("../dist/engine/model"),
      { runFlow, redis, throttle } = require("../dist/engine/runtime");
    let stop = await start();
    try {
      a.equal(await db.showMigrations(), false);
      a.equal((await db.runMigrations()).length, 0);
      for (let n = 0; n < 100 && redis.status !== "ready"; n++)
        await new Promise((r) => setTimeout(r, 60));
      a.equal(redis.status, "ready");
      a.equal(await redis.ping(), "PONG");
      let cookie = "";
      const call = async (p, m = "GET", b, h = {}) => {
        const r = await fetch(origin + "/api/" + p, {
          method: m,
          redirect: "manual",
          headers: {
            Origin: origin,
            Cookie: cookie,
            "Content-Type": "application/json",
            ...h,
          },
          body: b === undefined ? undefined : JSON.stringify(b),
        });
        return [r, await r.json().catch(() => ({}))];
      };
      const hdr = { "X-Setup-Code": bootstrap };
      a.equal((await call("setup/check"))[0].status, 403);
      a.equal(
        (await call("setup/check", "GET", undefined, hdr))[1].postgres,
        true,
      );
      a.equal(
        (await call("setup/verify-token", "POST", { token: "bad" }, hdr))[0]
          .status,
        403,
      );
      const body = {
        token: "local-only-bot",
        secret: "fixture-client",
        owner: fx.owner,
        presets: ["tickets"],
      };
      const results = await Promise.all([
        call("setup/complete", "POST", body, hdr),
        call("setup/complete", "POST", body, hdr),
      ]);
      a.deepEqual(results.map((x) => x[0].status).sort(), [201, 403]);
      const cfg = await repo("instance").findOneByOrFail({ id: 1 });
      a.notEqual(cfg.encryptedBotToken, body.token);
      a.ok(!JSON.stringify(results).includes(body.secret));
      a.equal(
        (await call("setup/check", "GET", undefined, hdr))[0].status,
        403,
      );
      a.equal((await call("guilds"))[0].status, 401);
      const login = (await call("auth/login"))[0],
        state = new URL(login.headers.get("location")).searchParams.get(
          "state",
        );
      cookie = login.headers.get("set-cookie").split(";")[0];
      a.equal(
        (await call("auth/callback?state=wrong&code=test"))[0].status,
        403,
      );
      const callback = (
        await call("auth/callback?code=test&state=" + state)
      )[0];
      a.equal(callback.status, 302);
      cookie = callback.headers
        .getSetCookie()
        .find((s) => s.startsWith("session="))
        .split(";")[0];
      a.equal((await call("me"))[1].userId, fx.owner);
      await repo("guild").insert([
        { guildId: fx.guild, guildName: "Lab" },
        { guildId: fx.other, guildName: "Other" },
      ]);
      const path = "guild/" + fx.guild + "/",
        flow = {
          name: "Counting",
          triggerType: "SLASH_COMMAND",
          triggerConfig: { name: "count" },
          flowGraph: line([
            [
              "MATH_VARIABLE",
              { scope: "guild", key: "count", operation: "+", value: 1 },
            ],
            [
              "SEND_MESSAGE",
              {
                mode: "reply",
                text: "Hi {{user.username}}: {{var.guild.count}}",
              },
            ],
          ]),
        };
      const created = await call(path + "flows", "POST", flow);
      a.equal(created[0].status, 201, JSON.stringify(created[1]));
      const f = created[1],
        wrong = await call("guild/" + fx.other + "/flows/" + f.id);
      a.equal(wrong[0].status, 404);
      a.equal(
        (
          await call(path + "flows", "POST", flow, {
            Origin: "https://other.invalid",
          })
        )[0].status,
        403,
      );
      const dry = await call(path + "dry-run", "POST", { flow });
      a.equal(dry[1].status, "success");
      a.equal(dry[1].trace.at(-1).preview, "Hi Sample: 1");
      a.equal(await repo("variable").count(), 0);
      a.equal(await repo("log").count(), 0);
      const delivered = [];
      const ctx = {
        guild: { id: fx.guild },
        user: { id: fx.owner, username: "Pavel" },
        roleIds: [],
      };
      await Promise.all(
        Array.from({ length: 10 }, () =>
          runFlow(f, ctx, async (t, d) => {
            delivered.push(d.text);
          }),
        ),
      );
      a.equal(delivered.length, 10);
      a.equal(
        (
          await repo("variable").findOneByOrFail({
            guildId: fx.guild,
            key: "count",
          })
        ).value,
        10,
      );
      a.equal(
        (await repo("flow").findOneByOrFail({ id: f.id })).executionCount,
        10,
      );
      a.equal(await repo("log").countBy({ status: "success" }), 10);
      const nonmodal = await call(
        path + "flows/" + f.id + "/duplicate",
        "POST",
        {},
      );
      a.equal(nonmodal[1].enabled, false);
      a.equal(
        (await call(path + "flows/" + f.id + "/export"))[1].triggerType,
        "SLASH_COMMAND",
      );
      const setGuildLanguage = async (language) => {
        a.equal(
          (
            await call("guild/" + fx.guild, "PATCH", {
              language,
              editorRoleIds: [],
              logChannelId: "",
            })
          )[0].status,
          200,
        );
      };
      await setGuildLanguage("en");
      a.equal(
        (
          await call(path + "templates/tickets", "POST", {
            categoryId: fx.channel,
            moderatorRole: fx.role,
          })
        )[1].count,
        3,
      );
      const panel = await repo("flow").findOneByOrFail({
        guildId: fx.guild,
        name: "Ticket panel",
      });
      const text = (x) =>
        x.flowGraph.nodes.find((n) => n.type === "SEND_MESSAGE").data.text;
      a.equal(text(panel), "Open a private ticket");
      await setGuildLanguage("ru");
      a.equal(
        text((await call(path + "flows/" + panel.id))[1]),
        "Open a private ticket",
        "Existing content stays in its original language",
      );
      a.equal((await call(path + "logs?status=success"))[1].length, 10);
      a.equal((await call(path + "variables?q=count"))[1][0].value, 10);
      const qkey = "check-" + Date.now();
      for (let i = 0; i < 10; i++)
        a.equal(await throttle(qkey, 10, 10000), true);
      a.equal(await throttle(qkey, 10, 10000), false);
      const gateway = require("../dist/discord/gateway"),
        sync = [];
      gateway.client = {
        isReady: () => true,
        user: { id: fx.bot },
        rest: { put: async (route, { body }) => sync.push({ route, body }) },
        guilds: { cache: new Map() },
      };
      for (let j = 0; j < 3; j++) gateway.syncCommands(fx.guild);
      await new Promise((resolve) => setTimeout(resolve, 2400));
      a.equal(sync.length, 1);
      a.ok(sync[0].route.endsWith("/guilds/" + fx.guild + "/commands"));
      a.ok(sync[0].body.some((c) => c.name === "count"));
      const updated = await call(path + "flows/" + f.id, "PUT", {
        ...flow,
        enabled: false,
      });
      a.equal(updated[0].status, 200);
      await new Promise((resolve) => setTimeout(resolve, 2400));
      a.equal(sync.length, 2);
      a.ok(!sync[1].body.some((c) => c.name === "count"));
      const silent = await call(path + "flows", "POST", {
        ...flow,
        enabled: false,
      });
      a.equal(silent[0].status, 201);
      a.equal(
        (
          await call(path + "flows/" + silent[1].id, "PUT", {
            ...flow,
            enabled: false,
          })
        )[0].status,
        200,
      );
      a.equal(
        (await call(path + "flows/" + silent[1].id, "DELETE"))[0].status,
        200,
      );
      await new Promise((resolve) => setTimeout(resolve, 2400));
      a.equal(
        sync.length,
        2,
        "draft-only operations must not call Discord command registration",
      );
      gateway.client = undefined;
      const bin = await require("sharp")({
          create: { width: 8, height: 6, channels: 3, background: "red" },
        })
          .png()
          .toBuffer(),
        fd = new FormData();
      fd.append("file", new Blob([bin], { type: "image/png" }), "fixture.png");
      const upload = await fetch(origin + "/api/" + path + "images", {
        method: "POST",
        headers: { Origin: origin, Cookie: cookie },
        body: fd,
      });
      a.equal(upload.status, 201);
      const img = await upload.json(),
        res = await fetch(origin + img.url);
      a.equal(res.headers.get("x-content-type-options"), "nosniff");
      const out = await require("sharp")(
        Buffer.from(await res.arrayBuffer()),
      ).metadata();
      a.equal(out.format, "webp");
      a.equal(out.width, 8);
      a.equal(out.exif, undefined);
      const bad = new FormData();
      bad.append(
        "file",
        new Blob(["not an image"], { type: "image/png" }),
        "fixture.png",
      );
      a.equal(
        (
          await fetch(origin + "/api/" + path + "images", {
            method: "POST",
            headers: { Origin: origin, Cookie: cookie },
            body: bad,
          })
        ).status,
        400,
      );
      await call(path + "flows/" + f.id, "DELETE");
      a.equal((await call(path + "flows/" + f.id))[0].status, 404);
    } finally {
      await stop();
      undo();
    }
  },
);
