import { validateData } from "./config-validation";
import { CronExpressionParser } from "cron-parser";
import { check, obj, str, id } from "../security";
export type Dict = Record<string, any>;
export type Node = {
  id: string;
  type: string;
  data: Dict;
  position: { x: number; y: number };
};
export type Edge = {
  id?: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
};
export type Graph = { nodes: Node[]; edges: Edge[] };
export type Plan = {
  start: string;
  nodes: Record<
    string,
    { type: string; data: Dict; next?: string; true?: string; false?: string }
  >;
};
export const triggers: Record<string, string> = {
  SLASH_COMMAND: "command",
  EVENT_MEMBER_JOIN: "event",
  EVENT_MEMBER_LEAVE: "event",
  EVENT_MESSAGE_CREATE: "event",
  COMPONENT_BUTTON: "component",
  COMPONENT_SELECT: "component",
  COMPONENT_MODAL: "component",
  CRON_SCHEDULE: "schedule",
};
export const fields: Record<string, string[]> = {
  TRIGGER: [],
  CONDITION: ["operator", "left", "right"],
  SEND_MESSAGE: ["mode", "text", "channelId", "embed", "buttons", "select"],
  EDIT_MESSAGE: ["channelId", "messageId", "text", "embed"],
  DELETE_MESSAGE: ["channelId", "messageId"],
  SHOW_MODAL: ["customId", "title", "fields"],
  ADD_ROLE: ["roleId", "userId"],
  REMOVE_ROLE: ["roleId", "userId"],
  CREATE_CHANNEL: ["name", "categoryId", "moderatorRoleIds"],
  DELETE_CHANNEL: ["channelId"],
  SET_VARIABLE: ["scope", "key", "value", "userId"],
  MATH_VARIABLE: ["scope", "key", "operation", "value", "userId"],
  HTTP_REQUEST: ["method", "url", "headers", "body"],
  DELAY: ["seconds"],
};
export const conditions = [
  "HAS_ROLE",
  "NOT_HAS_ROLE",
  "IN_CHANNEL",
  "NOT_IN_CHANNEL",
  "EQUALS",
  "NOT_EQUALS",
  "CONTAINS",
  "STARTS_WITH",
  "GREATER_THAN",
  "LESS_THAN",
  "GREATER_OR_EQUAL",
  "LESS_OR_EQUAL",
];
const key = (x: unknown) =>
  typeof x === "string" &&
  /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(x) &&
  !["constructor", "prototype", "__proto__"].includes(x);
const safeTree = (x: any, depth = 0): boolean =>
  depth < 12 &&
  (x == null ||
    typeof x !== "object" ||
    Object.entries(x).every(
      ([k, v]) =>
        !["constructor", "prototype", "__proto__"].includes(k) &&
        safeTree(v, depth + 1),
    ));
export function compile(g: Graph): Plan {
  obj(g, ["nodes", "edges"]);
  check(
    Array.isArray(g.nodes) &&
      g.nodes.length >= 1 &&
      g.nodes.length <= 25 &&
      Array.isArray(g.edges) &&
      g.edges.length <= 48,
    "Graph exceeds limits",
  );
  const nodes: Plan["nodes"] = Object.create(null);
  let start = "";
  for (const n of g.nodes) {
    obj(n, ["id", "type", "data", "position"]);
    check(
      key(n.id) && !nodes[n.id] && Object.hasOwn(fields, n.type),
      "Invalid node ID or type",
    );
    obj(n.position, ["x", "y"]);
    check(
      Number.isFinite(n.position.x) && Number.isFinite(n.position.y),
      "Invalid node position",
    );
    obj(n.data, fields[n.type]);
    check(
      safeTree(n.data) && JSON.stringify(n.data).length <= 16384,
      "Invalid node data",
    );
    validateData(n.type, n.data);
    if (n.type === "TRIGGER") {
      check(!start, "Multiple trigger nodes");
      start = n.id;
    }
    if (n.type === "CONDITION")
      check(conditions.includes(n.data.operator), "Unknown comparison");
    if (n.type === "DELAY")
      check(
        Number.isInteger(n.data.seconds) &&
          n.data.seconds >= 1 &&
          n.data.seconds <= 30,
        "Delay must be 1–30 seconds",
      );
    if (n.type.endsWith("_VARIABLE"))
      check(
        key(n.data.key) && ["guild", "user"].includes(n.data.scope),
        "Invalid variable",
      );
    if (n.type === "MATH_VARIABLE")
      check(
        ["+", "-", "*"].includes(n.data.operation),
        "Unknown variable operation",
      );
    if (n.type === "HTTP_REQUEST")
      check(
        ["GET", "POST", "PUT"].includes(n.data.method),
        "Invalid HTTP method",
      );
    if (n.type === "SHOW_MODAL")
      check(
        Array.isArray(n.data.fields) &&
          n.data.fields.length >= 1 &&
          n.data.fields.length <= 5,
        "A modal needs 1–5 fields",
      );
    if (n.type === "SEND_MESSAGE") {
      check(
        ["reply", "ephemeral", "channel", "dm"].includes(n.data.mode),
        "Invalid delivery mode",
      );
      check(
        !n.data.buttons ||
          (Array.isArray(n.data.buttons) && n.data.buttons.length <= 5),
        "At most five buttons",
      );
    }
    nodes[n.id] = { type: n.type, data: n.data };
  }
  check(start, "Missing trigger");
  for (const e of g.edges) {
    obj(e, ["id", "source", "target", "sourceHandle"]);
    const a = nodes[e.source],
      b = nodes[e.target];
    check(a && b && b.type !== "TRIGGER", "Invalid edge");
    const k = (e.sourceHandle || "next") as "next" | "true" | "false";
    check(
      (a.type === "CONDITION" ? ["true", "false"] : ["next"]).includes(k) &&
        !a[k],
      "Invalid or duplicate branch",
    );
    a[k] = e.target;
  }
  const visited = new Set<string>(),
    path = new Set<string>();
  function walk(k: string) {
    check(!path.has(k), "Graph contains a cycle");
    if (visited.has(k)) return;
    path.add(k);
    const n = nodes[k];
    for (const m of [n.next, n.true, n.false]) if (m) walk(m);
    path.delete(k);
    visited.add(k);
  }
  walk(start);
  check(visited.size === g.nodes.length, "Graph contains unreachable nodes");
  return { start, nodes };
}
export function normalizeFlow(v: Dict) {
  obj(v, [
    "name",
    "description",
    "enabled",
    "triggerType",
    "triggerConfig",
    "flowGraph",
    "cooldownSeconds",
    "allowedRoleIds",
    "ephemeralReply",
  ]);
  str(v.name, 100);
  str(v.description ?? "", 1000, true);
  check(Object.hasOwn(triggers, v.triggerType), "Unknown trigger");
  const c = v.triggerConfig || {};
  obj(
    c,
    (
      {
        SLASH_COMMAND: ["name", "description", "options"],
        EVENT_MESSAGE_CREATE: ["channelId", "word"],
        COMPONENT_BUTTON: ["customId"],
        COMPONENT_SELECT: ["customId"],
        COMPONENT_MODAL: ["customId"],
        CRON_SCHEDULE: ["cron", "channelId"],
      } as Dict
    )[v.triggerType] || [],
  );
  if (v.triggerType === "SLASH_COMMAND") {
    check(
      /^[a-z0-9_-]{1,32}$/.test(c.name || ""),
      "Invalid slash command name",
    );
    str(c.description || v.name, 100);
    check(
      Array.isArray(c.options || []) && (c.options || []).length <= 25,
      "Too many options",
    );
    const opts = new Set();
    let optional = false;
    for (const o of c.options || []) {
      obj(o, ["name", "type", "description", "required"]);
      check(
        /^[a-z0-9_-]{1,32}$/.test(o.name) &&
          !opts.has(o.name) &&
          [
            "STRING",
            "INTEGER",
            "NUMBER",
            "BOOLEAN",
            "USER",
            "ROLE",
            "CHANNEL",
          ].includes(o.type),
        "Invalid command option",
      );
      str(o.description, 100);
      check(
        o.required === undefined || typeof o.required === "boolean",
        "Invalid required flag",
      );
      check(!o.required || !optional, "Required options must come first");
      optional ||= !o.required;
      opts.add(o.name);
    }
  }
  if (v.triggerType.startsWith("COMPONENT_")) str(c.customId, 100);
  if (v.triggerType === "CRON_SCHEDULE") {
    str(c.cron, 100);
    check(c.cron.trim().split(/\s+/).length === 5, "Use five UTC cron fields");
    try {
      CronExpressionParser.parse(c.cron, { tz: "UTC" });
    } catch {
      check(false, "Invalid cron schedule");
    }
  }
  if (c.channelId) check(id(c.channelId), "Invalid channel ID");
  if (c.word) str(c.word, 100);
  check(
    v.enabled === undefined || typeof v.enabled === "boolean",
    "Invalid enabled flag",
  );
  check(
    v.ephemeralReply === undefined || typeof v.ephemeralReply === "boolean",
    "Invalid ephemeral flag",
  );
  const cd = v.cooldownSeconds ?? 0;
  check(Number.isInteger(cd) && cd >= 0 && cd <= 86400, "Invalid cooldown");
  check(
    Array.isArray(v.allowedRoleIds || []) &&
      (v.allowedRoleIds || []).length <= 50 &&
      (v.allowedRoleIds || []).every(id),
    "Invalid role IDs",
  );
  return {
    name: v.name.trim(),
    description: v.description || "",
    enabled: v.enabled ?? true,
    category: triggers[v.triggerType],
    triggerType: v.triggerType,
    triggerConfig: c,
    flowGraph: v.flowGraph,
    executionPlan: compile(v.flowGraph),
    cooldownSeconds: cd,
    allowedRoleIds: v.allowedRoleIds || [],
    ephemeralReply: v.ephemeralReply ?? false,
  };
}
export const exportFlow = (f: Dict) =>
  Object.fromEntries(
    [
      "name",
      "description",
      "enabled",
      "triggerType",
      "triggerConfig",
      "flowGraph",
      "cooldownSeconds",
      "allowedRoleIds",
      "ephemeralReply",
    ].map((k) => [k, f[k]]),
  );
