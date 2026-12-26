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
      // A stalled/failing Discord REST write may have one pending refresh,
      // not a growing promise chain. The next sync still succeeds.
      let firstSyncReject, refreshes=0;
      gateway.client.rest.put=async()=>{
        refreshes++;
        if(refreshes===1) await new Promise((_,reject)=>{firstSyncReject=reject});
      };
      gateway.syncCommands(fx.guild);
      for(let j=0;j<100&&!firstSyncReject;j++)await new Promise(r=>setTimeout(r,30));
      a.equal(refreshes,1);
      for(let j=0;j<50;j++)gateway.syncCommands(fx.guild);
      firstSyncReject(Error("Discord synthetic private exception"));
      await new Promise(r=>setTimeout(r,2400));
      a.equal(refreshes,2);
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
      const nodePath = require("node:path"),
        { uploads, logs } = require("../dist/security"),
        imagePrefix = "/uploads/embeds/" + fx.guild + "/",
        name = img.url.slice(imagePrefix.length),
        otherPath = "guild/" + fx.other + "/",
        mediaDir = nodePath.join(uploads, "embeds", fx.guild);
      a.match(img.url, new RegExp("^" + imagePrefix + "[0-9a-f-]{36}\\.webp$"));
      a.ok(fs.statSync(nodePath.join(mediaDir, name)).isFile());
      const uploadMore = async (base = path) => {
        const fd = new FormData();
        fd.append(
          "file",
          new Blob([bin], { type: "image/png" }),
          "fixture.png",
        );
        const r = await fetch(origin + "/api/" + base + "images", {
          method: "POST",
          headers: { Origin: origin, Cookie: cookie },
          body: fd,
        });
        a.equal(r.status, 201);
        const img = await r.json();
        return { ...img, name: img.url.split("/").at(-1) };
      };
      const listImages = async (base = path) =>
          (await call(base + "images"))[1],
        imageFlow = (label, url) => ({
          ...flow,
          name: label,
          enabled: false,
          flowGraph: line([
            [
              "SEND_MESSAGE",
              { mode: "reply", text: "Image", embed: { image: url } },
            ],
          ]),
        });
      let entries = await listImages();
      a.equal(entries.length, 1);
      a.deepEqual(entries[0], {
        name,
        url: img.url,
        size: fs.statSync(nodePath.join(mediaDir, name)).size,
        createdAt: fs.statSync(nodePath.join(mediaDir, name)).mtimeMs,
        inUse: false,
        usedIn: [],
      });
      a.deepEqual(await listImages(otherPath), []);
      a.equal(
        (await call(path + "images", "GET", undefined, { Cookie: "" }))[0]
          .status,
        401,
      );
      const oldAccess = gateway.access;
      try {
        gateway.access = async (g, uid) =>
          g === fx.other ? null : oldAccess(g, uid);
        for (const [suffix, method] of [
          ["images", "GET"],
          ["images", "DELETE"],
          ["images/" + name, "DELETE"],
        ])
          a.equal((await call(otherPath + suffix, method))[0].status, 403);
      } finally {
        gateway.access = oldAccess;
      }
      const free = await uploadMore(),
        template = await uploadMore(),
        otherImage = await uploadMore(otherPath);
      fs.utimesSync(
        nodePath.join(mediaDir, name),
        new Date(1000),
        new Date(1000),
      );
      fs.utimesSync(
        nodePath.join(mediaDir, free.name),
        new Date(2000),
        new Date(2000),
      );
      fs.utimesSync(
        nodePath.join(mediaDir, template.name),
        new Date(3000),
        new Date(3000),
      );
      a.equal(
        (
          await call(
            path + "flows",
            "POST",
            imageFlow("Gallery flow", origin + img.url + "?v=1"),
          )
        )[0].status,
        201,
      );
      a.equal(
        (
          await call(
            path + "flows",
            "POST",
            imageFlow("Collision", free.url + ".bak"),
          )
        )[0].status,
        201,
      );
      a.equal(
        (
          await call(
            otherPath + "flows",
            "POST",
            imageFlow("Foreign reference", free.url),
          )
        )[0].status,
        201,
      );
      a.equal(
        (
          await call(path + "embeds", "POST", {
            name: "Saved-card",
            embedData: { image: template.url },
            componentsData: [],
          })
        )[0].status,
        201,
      );
      const alternate = template.url.slice(1); // bare-path URL
      const encoded = img.url.slice(0, -5) + "%2Ewebp";
      a.equal(
        (
          await call(path + "embeds", "POST", {
            name: "Encoded URL",
            embedData: { image: encoded },
            componentsData: [],
          })
        )[0].status,
        201,
      );
      a.equal(
        (
          await call(path + "embeds", "POST", {
            name: "Bare path URL",
            embedData: { image: alternate },
            componentsData: [],
          })
        )[0].status,
        201,
      );
      entries = await listImages();
      a.deepEqual(
        entries.map((x) => x.name),
        [template.name, free.name, name],
      );
      a.deepEqual(
        entries.map((x) => x.usedIn),
        [["Bare path URL", "Saved-card"], [], ["Encoded URL", "Gallery flow"]],
      );
      a.deepEqual(
        entries.map((x) => x.inUse),
        [true, false, true],
      );
      a.equal((await listImages(otherPath))[0].name, otherImage.name);
      a.equal(
        (await call(otherPath + "images/" + name, "DELETE"))[0].status,
        404,
      );
      a.equal(
        (await call(path + "images/%2e%2e%2f" + name, "DELETE"))[0].status,
        400,
      );
      a.equal(
        (await call(path + "images/" + name + ".bak", "DELETE"))[0].status,
        400,
      );
      a.equal(
        (await call(path + "images/" + name + "?unusedOnly=true", "DELETE"))[0]
          .status,
        409,
      );
      const legacy = "11111111-2222-3333-4444-555555555555.webp",
        link = "11111111-2222-3333-4444-666666666666.webp",
        dir = "11111111-2222-3333-4444-777777777777.webp";
      const legacyPath = nodePath.join(uploads, "embeds", legacy);
      fs.copyFileSync(nodePath.join(mediaDir, name), legacyPath);
      fs.symlinkSync(legacyPath, nodePath.join(mediaDir, link));
      fs.mkdirSync(nodePath.join(mediaDir, dir));
      a.equal((await fetch(origin + "/uploads/embeds/" + legacy)).status, 200);
      a.equal((await fetch(origin + imagePrefix + link)).status, 404);
      a.equal((await fetch(origin + imagePrefix + dir)).status, 404);
      a.equal((await call(path + "images/" + link, "DELETE"))[0].status, 404);
      a.equal((await listImages()).length, 3);
      a.equal((await call(path + "images", "DELETE"))[1].deleted, 1);
      a.equal((await fetch(origin + free.url)).status, 404);
      a.equal((await fetch(origin + img.url)).status, 200);
      a.equal((await fetch(origin + template.url)).status, 200);
      a.equal((await fetch(origin + otherImage.url)).status, 200);
      a.ok(fs.lstatSync(nodePath.join(mediaDir, link)).isSymbolicLink());
      a.equal(
        (
          await call(
            path + "flows",
            "POST",
            imageFlow("Stale Editor", free.url),
          )
        )[0].status,
        409,
      );
      const race = await uploadMore(),
        [keep, clean] = await Promise.all([
          call(path + "flows", "POST", imageFlow("Racing Editor", race.url)),
          call(path + "images", "DELETE"),
        ]);
      a.equal(clean[0].status, 200);
      if (keep[0].status === 201) {
        a.equal((await fetch(origin + race.url)).status, 200);
        a.ok((await listImages()).some((x) => x.name === race.name && x.inUse));
      } else {
        a.equal(keep[0].status, 409);
        a.equal((await fetch(origin + race.url)).status, 404);
      }
      a.equal((await call(path + "images/" + name, "DELETE"))[0].status, 200);
      a.equal((await call(path + "images/" + name, "DELETE"))[0].status, 404);
      a.equal((await fetch(origin + img.url)).status, 404);
      a.ok(fs.existsSync(legacyPath));
      a.ok(
        (await listImages()).some((x) => x.name === template.name && x.inUse),
      );
      const eventRows = fs
        .readFileSync(nodePath.join(logs, "builder.log"), "utf8")
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x));
      a.ok(
        eventRows.filter(
          (e) => e.event === "image.deleted" && e.guild === fx.guild,
        ).length >= 2,
      );
      console.log(
        "PASS media API: guild-scoped WebP, precise references, legacy GET, permission and traversal, symlink rejection, cleanup race, guarded and explicit delete",
      );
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
      // Same signed JWT loses guild and media permissions on the next request.
      const ownerCookie = cookie;
      const {JwtService}=require("@nestjs/jwt");
      const {jwtKey}=require("../dist/security");
      const editor="100000000000000091";
      cookie="session="+new JwtService({secret:jwtKey}).sign({sub:editor},{audience:"builder",expiresIn:"1h"});
      await repo("guild").update({guildId:fx.guild},{editorRoleIds:[fx.role]});
      let hasRole=true, assignedRole=fx.role, rolesFetched=0, membersFetched=0;
      const freshRoles=new Map([
        [fx.role,{id:fx.role,managed:false}],
        [fx.managedRole,{id:fx.managedRole,managed:true}],
        [fx.guild,{id:fx.guild,managed:false}]
      ]);
      gateway.client={isReady:()=>true,guilds:{cache:new Map([[fx.guild,{
        roles:{fetch:async()=>{rolesFetched++;return freshRoles}},
        members:{fetch:async(options)=>{
          a.equal(options.force,true);a.equal(options.user,editor);membersFetched++;
          return {permissions:{has:()=>false},roles:{cache:new Map(hasRole?[[assignedRole,{}]]:[])}};
        }}
      }]])}};
      a.equal((await call(path+"flows"))[0].status,200);
      a.equal((await call(path+"images"))[0].status,200);
      hasRole=false;
      a.equal((await call(path+"flows"))[0].status,403);
      a.equal((await call(path+"images"))[0].status,403);
      a.equal((await call(path+"variables","PUT",{key:"blocked",scope:"guild",targetId:fx.guild,value:1}))[0].status,403);
      a.equal(rolesFetched,5);a.equal(membersFetched,5);
      hasRole=true;
      for(const invalid of [fx.managedRole,fx.guild,fx.missingRole]) {
        assignedRole=invalid;
        await repo("guild").update({guildId:fx.guild},{editorRoleIds:[invalid]});
        a.equal((await call(path+"flows"))[0].status,403,"invalid legacy role must never grant editor access");
      }
      await repo("guild").update({guildId:fx.guild},{editorRoleIds:[fx.role]});
      gateway.client=undefined;
      cookie=ownerCookie;
      a.equal((await call("guild/"+fx.guild,"PATCH",{language:"ru",editorRoleIds:[fx.role,fx.role2],logChannelId:""}))[0].status,503);
      a.deepEqual((await repo("guild").findOneByOrFail({guildId:fx.guild})).editorRoleIds,[fx.role]);
      a.equal((await call("guild/"+fx.guild,"PATCH",{language:"ru",editorRoleIds:[],logChannelId:""}))[0].status,200);
      const prototype = await fetch(origin+"/api/"+path+"flows",{
        method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},
        body:'{"__proto__":{"polluted":true}}'
      });
      a.equal(prototype.status,400);
      a.equal({}.polluted,undefined);
      const invalid = await fetch(origin+"/api/"+path+"flows",{
        method:"POST",headers:{Origin:origin,Cookie:cookie,"Content-Type":"application/json"},
        body:'{"marker":"synthetic-private-value",'
      });
      a.equal(invalid.status,400);
      a.ok(!(await invalid.text()).includes("synthetic-private-value"));
      const key1="redis-transition:"+Date.now(),key2=key1+":fallback";
      a.equal(await throttle(key1,1,10000),true);
      const ended=new Promise(resolve=>redis.once("end",resolve));
      redis.disconnect();
      await ended;
      a.equal(await throttle(key1,1,10000),false);
      a.equal(await throttle(key2,1,10000),true);
      await redis.connect();
      a.equal(await redis.ping(),"PONG");
      a.equal(await throttle(key2,1,10000),false);
      // Exercise runFlow through a real persisted record with injected action timeout.
      const failSpec={name:"Fault fixture",triggerType:"SLASH_COMMAND",triggerConfig:{name:"fault-fixture"},
        flowGraph:line([["SEND_MESSAGE",{mode:"reply",text:"test"}]])};
      const fail=(await call(path+"flows","POST",failSpec))[1];
      const timing=require("../dist/engine/deadline"),origBounded=timing.bounded;
      try {
        timing.bounded=(p,ms,message)=>origBounded(p,Math.min(35,ms),message);
        const failed=await runFlow(fail,ctx,()=>new Promise(()=>{}));
        a.equal(failed.status,"error");a.equal(failed.errorMessage,"Discord action timed out");
      } finally { timing.bounded=origBounded; }
      const denied=await runFlow(fail,ctx,async()=>{throw Error("HTTP error: synthetic-private-value")});
      a.equal(denied.errorMessage,"Operation could not be completed");
      a.equal((await runFlow(fail,ctx,async()=>({}))).status,"success");
      a.equal((await repo("log").findBy({flowId:fail.id})).length,3);
      a.ok(!(JSON.stringify(await repo("log").findBy({flowId:fail.id}))).includes("synthetic-private-value"));
      await call(path+"flows/"+fail.id,"DELETE");
      console.log("PASS fault injection: same JWT revoked, invalid JSON scrubbed, Redis offline/reconnect dedupe, action deadline and recovery");
      await require("./advanced-integration.cjs")({
        call,
        path,
        repo,
        normalizeFlow,
        runFlow,
        gateway,
      });
    } finally {
      await stop();
      undo();
    }
  },
);
