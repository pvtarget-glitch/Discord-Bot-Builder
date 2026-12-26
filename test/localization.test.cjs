const { test } = require("node:test");
const a = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
const root = path.join(__dirname, "../frontend/src"),
  english = require("../frontend/src/locales/en.json");
const { parse, compileTemplate } = require("vue/compiler-sfc");
test("every fixed Russian UI string in components, blocks and lesson copy has an English translation", () => {
  const keys = new Set(),
    ru = /[А-Яа-яЁё]/;
  const collect = (text, file) => {
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (n) => {
      if (ts.isStringLiteralLike(n) && ru.test(n.text)) keys.add(n.text.trim());
      ts.forEachChild(n, visit);
    };
    visit(ast);
  };
  for (const name of fs.readdirSync(root).filter((n) => n.endsWith(".vue"))) {
    const src = fs.readFileSync(path.join(root, name), "utf8"),
      d = parse(src, { filename: name }).descriptor;
    collect(d.scriptSetup?.content || "", name + ".ts");
    const result = compileTemplate({
      source: d.template.content,
      filename: name,
      id: "locale-test",
    });
    a.equal(result.errors.length, 0, name);
    collect(result.code, name + ".js");
  }
  for (const name of ["lessons.ts", "blocks.ts", "lib.ts"])
    collect(fs.readFileSync(path.join(root, name), "utf8"), name);
  for (const key of keys) {
    if (key.trim() === "Русский") continue; // endonym in the language picker
    a.ok(Object.hasOwn(english, key), "missing translation: " + key);
    a.ok(
      english[key].trim() && !ru.test(english[key]),
      "invalid English translation: " + key,
    );
    for (const placeholder of key.match(/\{\{[^}]+\}\}/g) || [])
      a.ok(english[key].includes(placeholder), key);
  }
  a.ok(
    keys.size > 230,
    "the check must cover wizard, editor and workshop copy",
  );
});
test("each preset compiles in both guild languages with identical action types, IDs and permission gates", () => {
  const { catalog, presets } = require("../dist/engine/presets");
  for (const t of catalog) {
    const map = Object.fromEntries(
      t.fields.map((k) => [k, "12345678901234567"]),
    );
    const ru = presets(t.id, map, "ru"),
      en = presets(t.id, map, "en");
    const structure = (f) => ({
      type: f.triggerType,
      gate: f.allowedRoleIds,
      trigger: f.triggerConfig.customId || f.triggerConfig.name,
      edges: f.flowGraph.edges,
      nodes: f.flowGraph.nodes.map((n) => [
        n.id,
        n.type,
        n.data.customId,
        n.data.buttons?.map((b) => b.customId),
        n.data.fields?.map((b) => b.id),
      ]),
    });
    a.deepEqual(ru.map(structure), en.map(structure));
    a.ok(!/[А-Яа-яЁё]/.test(JSON.stringify(en)), t.id);
    a.ok(/[А-Яа-яЁё]/.test(JSON.stringify(ru)), t.id);
  }
});
