const { test } = require("node:test"),
  a = require("node:assert/strict");
const { tpl, condition, math } = require("../dist/engine/values"),
  { compile, normalizeFlow } = require("../dist/engine/model"),
  { publicIP, httpNode } = require("../dist/engine/http"),
  { encrypt, decrypt } = require("../dist/security"),
  { catalog, presets, line } = require("../dist/engine/presets");
test("templates only substitute once and preserve literal unknown/missing values safely", () => {
  a.equal(
    tpl("{{user.name}} {{args.value}} {{a.constructor}}", {
      user: { name: "Мир" },
      args: { value: "{{user.name}}" },
      a: {},
    }),
    "Мир {{user.name}} ",
  );
  a.equal(tpl("{{random.3.3}}", {}), "3");
});
test("bounded arithmetic and typed branches", () => {
  a.equal(math("max(2,round(10/3))*2"), 6);
  for (const s of ["1/0", "other(2)", "2**4"]) a.throws(() => math(s));
  a.equal(
    condition({ operator: "HAS_ROLE", right: "r" }, { roleIds: ["r"] }),
    true,
  );
  a.equal(
    condition({ operator: "GREATER_THAN", left: "4+1", right: "3" }, {}),
    true,
  );
});
test("unique IV on each encryption, valid-key roundtrip; changed authenticated data fails", () => {
  const x = encrypt("synthetic-secret"),
    y = encrypt("synthetic-secret");
  a.notEqual(x, y);
  a.equal(decrypt(x), "synthetic-secret");
  const parts = x.split(".");
  const data = Buffer.from(parts[2], "base64url");
  data[0] ^= 1;
  parts[2] = data.toString("base64url");
  a.throws(() => decrypt(parts.join(".")));
});
test("outbound network policy: only explicitly allowed public HTTPS, no I/O for denied destinations", async () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.1.1",
    "172.16.0.3",
    "192.168.9.9",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fd00::1",
    "224.0.0.1",
  ])
    a.equal(publicIP(ip), false, ip);
  a.equal(publicIP("1.1.1.1"), true);
  for (const url of [
    "http://example.org",
    "https://127.0.0.1",
    "https://example.org:8080",
    "https://x:y@example.org",
    "https://other.example",
  ])
    await a.rejects(httpNode({ url, method: "GET" }, ["example.org"]));
});
test("compiler rejects cycles, unreachable blocks, duplicate branches and 41-node graphs", () => {
  const g = line([
    ["DELAY", { seconds: 1 }],
    ["DELAY", { seconds: 2 }],
  ]);
  a.equal(compile(g).start, "start");
  for (const edge of [
    { source: "s2", target: "s1" },
    { source: "start", target: "s2" },
  ])
    a.throws(() => compile({ ...g, edges: [...g.edges, edge] }));
  a.throws(() => compile({ ...g, edges: [] }));
  a.throws(() =>
    compile(line(Array.from({ length: 40 }, () => ["DELAY", { seconds: 1 }]))),
  );
});
test("all mapped presets compile; moderation buttons/commands are role-gated", () => {
  let n = 0;
  for (const t of catalog) {
    const m = Object.fromEntries(t.fields.map((k) => [k, "12345678901234567"])),
      fs = presets(t.id, m);
    n += fs.length;
    for (const f of fs) {
      a.ok(f.executionPlan.nodes.start);
      if (
        ["apply-yes", "apply-no"].includes(f.triggerConfig.customId) ||
        f.triggerConfig.name === "warn"
      )
        a.deepEqual(f.allowedRoleIds, [m.moderatorRole]);
    }
  }
  a.equal(n, 12);
});
test("schema rejects unknown top-level flow keys and bad slash option types", () => {
  a.throws(() => normalizeFlow({ surprise: 1 }));
  a.throws(() =>
    normalizeFlow({
      name: "x",
      triggerType: "SLASH_COMMAND",
      triggerConfig: {
        name: "go",
        options: [{ name: "bad", type: "unknown", description: "bad" }],
      },
      flowGraph: line([]),
    }),
  );
});

test("multi-entry graph: immediate paths and virtual choice branches, default routing, valid limits", () => {
  const x = require("./advanced-fixture.cjs"),
    { entrypoints, entryKey } = require("../dist/engine/model");
  const f = normalizeFlow(x.menu()),
    entries = entrypoints(f);
  a.equal(f.executionPlan.start, "start");
  a.equal(entries.filter((e) => !e.sourceNodeId).length, 2);
  a.equal(entries.find((e) => e.handle === "opt:three").nodeId, "three");
  a.equal(entries.find((e) => e.handle === "btn:btn-help").nodeId, "help");
  a.equal(
    entryKey(entries.find((e) => e.handle === "opt:two")),
    "menu:opt:two",
  );
  a.equal(f.executionPlan.nodes.menu.next, undefined);
  a.equal(f.executionPlan.nodes.menu.branches.default, "three");
  for (const transform of [
    (f) => f.flowGraph.edges.push(x.e("menu", "two", "opt:unknown")),
    (f) => f.flowGraph.edges.push(x.e("one", "menu")),
    (f) =>
      (f.flowGraph.nodes.find((n) => n.id === "other").data.triggerConfig.name =
        f.triggerConfig.name),
    (f) =>
      f.flowGraph.nodes
        .find((n) => n.id === "menu")
        .data.select.options.push({ label: "Again", value: "one" }),
    (f) =>
      (f.flowGraph.nodes.find((n) => n.id === "menu").data.select.options =
        Array.from({ length: 26 }, (_, i) => ({
          label: "N" + i,
          value: "v" + i,
        }))),
    (f) =>
      f.flowGraph.nodes.push(
        ...Array.from({ length: 5 }, (_, i) =>
          x.trigger("extra" + i, "SLASH_COMMAND", { name: "extra" + i }),
        ),
      ),
  ]) {
    const v = x.menu();
    transform(v);
    a.throws(() => normalizeFlow(v));
  }
  const dm = x.menu();
  dm.flowGraph.nodes.find((n) => n.id === "menu").data.mode = "dm";
  a.throws(() => normalizeFlow(dm), /server message/);
  const tooManyEdges = x.menu();
  tooManyEdges.flowGraph.edges = Array.from({ length: 81 }, () =>
    x.e("start", "menu"),
  );
  a.throws(() => normalizeFlow(tooManyEdges), /Graph exceeds limits/);
  const spec = x.menu();
  spec.flowGraph.nodes[0].data = {
    triggerType: "EVENT_MEMBER_JOIN",
    triggerConfig: {},
  };
  const normalized = normalizeFlow(spec);
  a.equal(normalized.triggerType, "EVENT_MEMBER_JOIN");
  a.equal(normalized.category, "event");
  const old = normalizeFlow(
    x.flow(
      "Legacy",
      [x.trigger("start"), x.message("m", "Legacy")],
      [x.e("start", "m")],
    ),
  );
  delete old.executionPlan.entrypoints;
  a.equal(entrypoints(old)[0].triggerType, "SLASH_COMMAND");
  a.equal(
    compile(line(Array.from({ length: 39 }, () => ["DELAY", { seconds: 1 }])))
      .start,
    "start",
  );
});

test("signed Discord choices are bounded, scoped, reject tampering and stale flow graphs", () => {
  const x = require("./advanced-fixture.cjs"),
    { wiredMessage, resolveChoice } = require("../dist/discord/components");
  const guild = "100000000000000002",
    f = { ...normalizeFlow(x.menu()), id: x.randomUUID(), guildId: guild };
  const menu = f.executionPlan.nodes.menu,
    d = wiredMessage(guild, f, "menu", menu, menu.data);
  const aButton = d.buttons[0].customId,
    selected = d.select.options[2].value;
  a.ok(aButton.length <= 100 && d.select.customId.length <= 100);
  a.notEqual(aButton, menu.data.buttons[0].customId);
  a.equal(
    resolveChoice(guild, f, "COMPONENT_BUTTON", aButton, []).entryKey,
    "menu:btn:btn-help",
  );
  a.equal(
    resolveChoice(guild, f, "COMPONENT_SELECT", d.select.customId, [selected])
      .entryKey,
    "menu:opt:three",
  );
  a.equal(
    resolveChoice(guild, f, "COMPONENT_SELECT", d.select.customId, ["unknown"]),
    null,
  );
  a.equal(
    resolveChoice(guild, f, "COMPONENT_SELECT", d.select.customId, [
      selected,
      selected,
    ]),
    null,
  );
  a.equal(
    resolveChoice(guild, f, "COMPONENT_BUTTON", d.select.customId, []),
    null,
  );
  a.equal(
    resolveChoice("100000000000000003", f, "COMPONENT_BUTTON", aButton, []),
    null,
  );
  const wrong = aButton.slice(0, -1) + (aButton.endsWith("0") ? "1" : "0");
  a.equal(resolveChoice(guild, f, "COMPONENT_BUTTON", wrong, []), null);
  a.equal(
    resolveChoice(
      guild,
      { ...f, enabled: false },
      "COMPONENT_BUTTON",
      aButton,
      [],
    ),
    null,
  );
  const changed = structuredClone(f);
  changed.flowGraph.nodes[1].data.text = "new message";
  a.equal(resolveChoice(guild, changed, "COMPONENT_BUTTON", aButton, []), null);
  const payload = require("../dist/discord/actions").messagePayload(d);
  a.equal(payload.components.length, 2);
  payload.components.forEach((r) => r.toJSON());
});

test("callable entry is explicit; interactive choices and modal aren't allowed on callable paths", () => {
  const x = require("./advanced-fixture.cjs");
  const f = normalizeFlow(x.callable());
  a.equal(f.triggerType, "CALLABLE");
  const bad = x.menu();
  bad.triggerType = "CALLABLE";
  bad.triggerConfig = { name: "Run" };
  a.throws(() => normalizeFlow(bad), /Callable entry/);
  const c = x.caller("invalid-id");
  a.throws(() => normalizeFlow(c), /Invalid flow call target/);
});
