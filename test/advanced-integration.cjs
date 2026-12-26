const a = require("node:assert/strict"),
  x = require("./advanced-fixture.cjs"),
  fx = require("./fixture.cjs");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = async ({
  call,
  path,
  repo,
  normalizeFlow,
  runFlow,
  gateway,
}) => {
  const add = async (f) => {
    const [r, v] = await call(path + "flows", "POST", f);
    a.equal(r.status, 201, JSON.stringify(v));
    return v;
  };
  const put = async (id, f) => await call(path + "flows/" + id, "PUT", f);
  const dry = async (f, sample = {}) =>
    (await call(path + "dry-run", "POST", { flow: f, sample }))[1];
  const beforeLogs = await repo("log").count(),
    menuSpec = x.menu(),
    menu = await add(menuSpec);
  let trace = await dry(menuSpec);
  a.equal(trace.status, "success");
  a.deepEqual(
    trace.trace.map((t) => t.nodeId),
    ["start", "menu"],
  );
  a.equal(trace.trace.at(-1).choices.length, 5);
  trace = await dry(menuSpec, { entry: "menu:opt:two" });
  a.deepEqual(
    trace.trace.map((t) => t.preview),
    ["Two"],
  );
  trace = await dry(menuSpec, { entry: "other" });
  a.deepEqual(
    trace.trace.map((t) => t.nodeId),
    ["other", "alternate"],
  );
  a.equal((await addDisabledConflict()).status, 409);
  async function addDisabledConflict() {
    return (
      await call(
        path + "flows",
        "POST",
        x.flow(
          "Conflict",
          [x.trigger("start"), x.message("m", "x")],
          [x.e("start", "m")],
          { triggerConfig: { name: "branch-menu-alt" } },
        ),
      )
    )[0];
  }
  a.equal(await repo("log").count(), beforeLogs);
  const commands = [],
    channelMessages = [],
    user = {
      id: fx.owner,
      username: "Tester",
      globalName: "Tester",
      bot: false,
      displayAvatarURL: () => "",
    };
  const channel = {
    id: fx.channel,
    guildId: fx.guild,
    name: "fixture",
    send: async (payload) => {
      channelMessages.push(payload.content);
      return { id: fx.channel, channelId: fx.channel };
    },
  };
  const guild = {
    id: fx.guild,
    name: "Lab",
    memberCount: 7,
    members: { me: { id: fx.bot }, cache: new Map() },
    channels: {
      cache: new Map(),
      fetch: async (id) => (id === fx.channel ? channel : null),
    },
  };
  const otherGuild = { ...guild, id: fx.other };
  gateway.client = {
    isReady: () => true,
    user: { id: fx.bot },
    guilds: {
      cache: new Map([
        [fx.guild, guild],
        [fx.other, otherGuild],
      ]),
    },
    rest: { put: async (route, { body }) => commands.push({ route, body }) },
    ws: { ping: 1 },
  };
  const event = (fields = {}) => {
    const out = [],
      i = {
        guild,
        user,
        channel,
        channelId: channel.id,
        id: "100000000000000007",
        message: { id: "100000000000000008", author: { id: fx.bot } },
        member: { roles: [] },
        deferred: false,
        replied: false,
        ephemeral: false,
        isRepliable: () => true,
        ...fields,
        out,
      };
    const pack = (kind, p) => {
      const v = typeof p === "string" ? { content: p } : p;
      out.push({
        kind,
        text: v.content,
        ephemeral: !!v.ephemeral,
        components: (v.components || []).map((r) => r.toJSON()),
      });
      return { id: i.message.id, channelId: i.channelId };
    };
    i.deferReply = async (o) => {
      a.equal(i.deferred, false);
      a.equal(i.replied, false);
      i.deferred = true;
      i.ephemeral = !!o.ephemeral;
      pack("defer", o);
    };
    i.reply = async (p) => {
      a.equal(i.replied, false);
      i.replied = true;
      i.ephemeral = !!p.ephemeral;
      return pack("reply", p);
    };
    i.editReply = async (p) => {
      a.ok(i.deferred || i.replied);
      i.replied = true;
      return pack("edit", p);
    };
    i.followUp = async (p) => {
      a.equal(i.replied, true);
      return pack("followup", p);
    };
    i.fetchReply = async () => ({ id: i.message.id, channelId: i.channelId });
    return i;
  };
  const send = async (type, fields) => {
    const i = event(fields);
    await gateway.route(type, i);
    return i;
  };
  const messages = (i) => i.out.filter((v) => v.kind !== "defer");
  const unavailable = (i) => {
    a.equal(messages(i).length, 1);
    a.equal(messages(i)[0].kind, "reply");
    a.ok(messages(i)[0].ephemeral);
    a.match(messages(i)[0].text, /недоступны|no longer available/);
  };
  try {
    const first = await send("SLASH_COMMAND", { commandName: "branch-menu" });
    a.equal(messages(first).length, 1);
    a.equal(messages(first)[0].text, "Choose");
    const components = messages(first)[0].components;
    const buttons = components[0].components,
      select = components[1].components[0];
    a.equal(buttons.length, 2);
    a.equal(select.options.length, 3);
    for (const [b, text] of [
      [buttons[0], "Help branch"],
      [buttons[1], "Pong"],
    ]) {
      const chosen = await send("COMPONENT_BUTTON", { customId: b.custom_id });
      a.deepEqual(
        messages(chosen).map((m) => m.text),
        [text],
      );
    }
    for (const [i, text] of [
      [0, "One"],
      [1, "Two"],
      [2, "Three"],
    ]) {
      const chosen = await send("COMPONENT_SELECT", {
        customId: select.custom_id,
        values: [select.options[i].value],
      });
      a.deepEqual(
        messages(chosen).map((m) => m.text),
        [text],
      );
    }
    unavailable(
      await send("COMPONENT_SELECT", {
        customId: select.custom_id,
        values: ["wrong"],
      }),
    );
    unavailable(
      await send("COMPONENT_BUTTON", {
        customId: buttons[0].custom_id.replace(
          /.$/,
          buttons[0].custom_id.endsWith("0") ? "1" : "0",
        ),
      }),
    );
    unavailable(
      await send("COMPONENT_BUTTON", {
        guild: otherGuild,
        customId: buttons[0].custom_id,
      }),
    );
    unavailable(
      await send("COMPONENT_BUTTON", {
        message: { author: { id: fx.owner } },
        customId: buttons[0].custom_id,
      }),
    );
    unavailable(await send("COMPONENT_BUTTON", { customId: "old-unknown" }));
    a.deepEqual(
      messages(
        await send("SLASH_COMMAND", { commandName: "branch-menu-alt" }),
      ).map((m) => m.text),
      ["Alternate"],
    );
    a.equal(
      (await put(menu.id, { ...menuSpec, allowedRoleIds: [fx.role] }))[0]
        .status,
      200,
    );
    unavailable(
      await send("COMPONENT_BUTTON", { customId: buttons[0].custom_id }),
    );
    const permitted = await send("COMPONENT_BUTTON", {
      customId: buttons[0].custom_id,
      member: { roles: [fx.role] },
    });
    a.equal(messages(permitted)[0].text, "Help branch");
    a.equal(
      (await put(menu.id, { ...menuSpec, enabled: false }))[0].status,
      200,
    );
    unavailable(
      await send("COMPONENT_SELECT", {
        customId: select.custom_id,
        values: [select.options[1].value],
      }),
    );
    const changed = x.menu();
    changed.flowGraph.nodes.find((n) => n.id === "two").data.text = "New two";
    a.equal((await put(menu.id, changed))[0].status, 200);
    unavailable(
      await send("COMPONENT_SELECT", {
        customId: select.custom_id,
        values: [select.options[1].value],
      }),
    );
    const current = await send("SLASH_COMMAND", { commandName: "branch-menu" }),
      newSelect = messages(current)[0].components[1].components[0];
    a.equal(
      messages(
        await send("COMPONENT_SELECT", {
          customId: newSelect.custom_id,
          values: [newSelect.options[1].value],
        }),
      )[0].text,
      "New two",
    );

    // A saved pre-1.2 plan remains routable without rewriting the DB row.
    const legacySpec = x.flow(
      "Old button",
      [x.trigger("start"), x.message("m", "Legacy")],
      [x.e("start", "m")],
      {
        triggerType: "COMPONENT_BUTTON",
        triggerConfig: { customId: "legacy-button" },
      },
    );
    const old = normalizeFlow(legacySpec);
    delete old.executionPlan.entrypoints;
    await repo("flow").insert({
      ...old,
      guildId: fx.guild,
      createdById: fx.owner,
    });
    a.equal(
      messages(await send("COMPONENT_BUTTON", { customId: "legacy-button" }))[0]
        .text,
      "Legacy",
    );

    const scheduleSpec = x.flow(
      "Scheduled",
      [
        x.trigger("start"),
        x.message("main", "On command"),
        x.trigger("cron", "CRON_SCHEDULE", {
          cron: "* * * * *",
          channelId: fx.channel,
        }),
        x.message("scheduled", "Schedule", "channel"),
      ],
      [x.e("start", "main"), x.e("cron", "scheduled")],
      { triggerConfig: { name: "schedule-entry" } },
    );
    await add(scheduleSpec);
    const now = Date.now();
    await gateway.tick(now);
    for (let i = 0; i < 60 && !channelMessages.includes("Schedule"); i++)
      await pause(30);
    a.equal(channelMessages.filter((v) => v === "Schedule").length, 1);
    await gateway.tick(now);
    await pause(80);
    a.equal(channelMessages.filter((v) => v === "Schedule").length, 1);

    const targetSpec = x.callable("Shared", "Nested", { ephemeralReply: true }),
      target = await add(targetSpec),
      callSpec = x.caller(target.id, "reuse-call"),
      caller = await add(callSpec);
    const entryInfos = (await call(path + "flows"))[1].find(
      (f) => f.id === target.id,
    );
    a.deepEqual(entryInfos.callableEntries, [{ id: "entry", name: "Run" }]);
    const actual = await send("SLASH_COMMAND", { commandName: "reuse-call" });
    a.deepEqual(
      actual.out.map((r) => r.kind),
      ["defer", "edit", "followup"],
    );
    a.equal(actual.out[0].ephemeral, true);
    a.deepEqual(
      messages(actual).map((r) => r.text),
      ["Nested", "Back to caller"],
    );
    const storeSpec = x.flow(
        "Store shared",
        [
          x.trigger("entry"),
          x.n("remember", "SET_VARIABLE", {
            scope: "guild",
            key: "advanced_shared",
            value: "{{args.value}}",
          }),
        ],
        [x.e("entry", "remember")],
        { triggerType: "CALLABLE", triggerConfig: { name: "Store" } },
      ),
      store = await add(storeSpec),
      storeCaller = x.caller(store.id, "store-reuse", {
        triggerConfig: {
          name: "store-reuse",
          options: [
            {
              name: "value",
              type: "STRING",
              description: "Value",
              required: true,
            },
          ],
        },
      });
    storeCaller.flowGraph.nodes.find((n) => n.id === "after").data.text =
      "Stored {{var.guild.advanced_shared}}";
    await add(storeCaller);
    const returned = await send("SLASH_COMMAND", {
      commandName: "store-reuse",
      options: { data: [{ name: "value", value: "actual context" }] },
    });
    a.deepEqual(
      messages(returned).map((m) => m.text),
      ["Stored actual context"],
    );
    a.equal(
      (
        await repo("variable").findOneByOrFail({
          guildId: fx.guild,
          key: "advanced_shared",
        })
      ).value,
      "actual context",
    );
    const logs = await repo("log").count();
    trace = await dry(callSpec);
    a.equal(trace.status, "success");
    a.deepEqual(
      trace.trace.filter((t) => t.preview).map((t) => t.preview),
      ["Nested", "Back to caller"],
    );
    a.equal(await repo("log").count(), logs);
    a.equal((await call(path + "flows/" + target.id, "DELETE"))[0].status, 409);
    a.equal(
      (
        await put(target.id, {
          ...targetSpec,
          triggerType: "SLASH_COMMAND",
          triggerConfig: { name: "not-callable" },
        })
      )[0].status,
      409,
    );
    a.equal(
      (await put(target.id, { ...targetSpec, allowedRoleIds: [fx.role] }))[0]
        .status,
      200,
    );
    trace = await dry(callSpec);
    a.equal(trace.status, "error");
    a.match(trace.errorMessage, /call target unavailable/);
    const denied = await send("SLASH_COMMAND", { commandName: "reuse-call" });
    a.ok(
      messages(denied).every(
        (m) => m.text !== "Nested" && m.text !== "Back to caller",
      ),
    );
    a.equal(
      (await put(target.id, { ...targetSpec, enabled: false }))[0].status,
      200,
    );
    trace = await dry(callSpec, { roleIds: [fx.role] });
    a.equal(trace.status, "error");
    const other = (
      await call("guild/" + fx.other + "/flows", "POST", x.callable("Foreign"))
    )[1];
    a.ok(other.id);
    a.equal(
      (
        await call(path + "flows", "POST", x.caller(other.id, "foreign-call"))
      )[0].status,
      409,
    );

    const left = await add(x.callable("A")),
      right = await add(x.callable("B"));
    const chain = (to, name) =>
      x.flow(
        name,
        [
          x.trigger("entry"),
          x.n("call", "CALL_FLOW", { flowId: to, entryId: "entry" }),
        ],
        [x.e("entry", "call")],
        { triggerType: "CALLABLE", triggerConfig: { name: "Run" } },
      );
    a.equal((await put(left.id, chain(right.id, "A")))[0].status, 200);
    a.equal((await put(right.id, chain(left.id, "B")))[0].status, 409);
    // Corrupt fixture deliberately outside API to verify runtime fail-closed too.
    await repo("flow").update(
      { id: right.id },
      normalizeFlow(chain(left.id, "B")),
    );
    const loop = await runFlow(
      await repo("flow").findOneBy({ id: left.id }),
      { guild: { id: fx.guild }, user: { id: fx.owner }, roleIds: [] },
      async () => {
        throw Error("No external action");
      },
      true,
    );
    a.equal(loop.status, "error");
    a.equal(loop.errorMessage, "Recursive or deep flow call");
    await repo("flow").delete([left.id, right.id]);
    const deepIds = Array.from({ length: 6 }, () => x.randomUUID());
    for (let i = 0; i < deepIds.length; i++)
      await repo("flow").insert({
        id: deepIds[i],
        guildId: fx.guild,
        createdById: fx.owner,
        ...normalizeFlow(
          i === deepIds.length - 1
            ? x.callable("Depth end")
            : chain(deepIds[i + 1], "Depth " + i),
        ),
      });
    const deep = await runFlow(
      await repo("flow").findOneBy({ id: deepIds[0] }),
      { guild: { id: fx.guild }, user: { id: fx.owner }, roleIds: [] },
      async () => {},
      true,
    );
    a.equal(deep.errorMessage, "Recursive or deep flow call");
    await repo("flow").delete(deepIds);
    const longNodes = [
      x.trigger("start"),
      ...Array.from({ length: 25 }, (_, i) =>
        x.n("delay" + i, "DELAY", { seconds: 1 }),
      ),
    ];
    const long = x.flow(
      "Long",
      longNodes,
      longNodes.slice(1).map((n, i) => x.e(longNodes[i].id, n.id)),
    );
    trace = await dry(long);
    a.equal(trace.errorMessage, "Execution step limit reached");
    const fake = x.randomUUID(),
      main = x.randomUUID(),
      draft = x.caller(fake, "lesson-bundle"),
      companion = x.callable("Practice companion");
    const count = await repo("flow").count();
    trace = await dry(draft, { companions: [{ id: fake, flow: companion }] });
    a.equal(trace.status, "success");
    a.equal(await repo("flow").count(), count);
    const [created, bundle] = await call(path + "flows/bundle", "POST", {
      mainId: main,
      flows: [
        { id: main, flow: draft },
        { id: fake, flow: companion },
      ],
    });
    a.equal(created.status, 201);
    const persisted = await repo("flow").findOneBy({ id: bundle.id });
    a.equal(persisted.enabled, false);
    const helper = await repo("flow").findOneBy({
      id: persisted.flowGraph.nodes.find((n) => n.type === "CALL_FLOW").data
        .flowId,
    });
    a.equal(helper.enabled, false);
    a.notEqual(helper.id, fake);
    gateway.syncCommands(fx.guild);
    await pause(2400);
    const registered = commands
      .filter((v) => v.route.endsWith("/guilds/" + fx.guild + "/commands"))
      .at(-1)
      .body.map((c) => c.name);
    a.ok(
      registered.includes("branch-menu") &&
        registered.includes("branch-menu-alt") &&
        registered.includes("schedule-entry"),
    );
    a.ok(!registered.includes("lesson-bundle"));
    console.log(
      "PASS advanced live-event fixture: menu branches, signed and stale choices, role gates, second entry, legacy plan, cron dedupe, CALL_FLOW replies/permissions/depth/cycles, safe dry-run and disabled bundle",
    );
  } finally {
    gateway.client = undefined;
  }
};
