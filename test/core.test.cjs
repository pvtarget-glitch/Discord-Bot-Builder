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
test("compiler rejects cycles, unreachable blocks, duplicate branches and 26-step graphs", () => {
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
    compile(line(Array.from({ length: 25 }, () => ["DELAY", { seconds: 1 }]))),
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
