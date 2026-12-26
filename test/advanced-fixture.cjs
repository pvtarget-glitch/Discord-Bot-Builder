const { randomUUID } = require("node:crypto");
const n = (id, type, data = {}, x = 0, y = 0) => ({
  id,
  type,
  data,
  position: { x, y },
});
const e = (source, target, sourceHandle = "next") => ({
  source,
  target,
  sourceHandle,
});
const message = (id, text, mode = "reply", data = {}) =>
  n(id, "SEND_MESSAGE", { mode, text, ...data });
const trigger = (id, type, config) =>
  n(id, "TRIGGER", type ? { triggerType: type, triggerConfig: config } : {});
const flow = (name, nodes, edges, config = {}) => ({
  name,
  enabled: true,
  triggerType: "SLASH_COMMAND",
  triggerConfig: { name: "advanced" },
  flowGraph: { nodes, edges },
  ...config,
});
function menu(name = "branch-menu") {
  return flow(
    "Menu",
    [
      trigger("start"),
      message("menu", "Choose", "reply", {
        buttons: [
          { customId: "btn-help", label: "Help" },
          { customId: "btn-ping", label: "Ping" },
        ],
        select: {
          customId: "choose",
          options: [
            { label: "One", value: "one" },
            { label: "Two", value: "two" },
            { label: "Three", value: "three" },
          ],
        },
      }),
      message("help", "Help branch"),
      message("ping", "Pong"),
      message("one", "One"),
      message("two", "Two"),
      message("three", "Three"),
      trigger("other", "SLASH_COMMAND", { name: name + "-alt" }),
      message("alternate", "Alternate"),
    ],
    [
      e("start", "menu"),
      e("menu", "help", "btn:btn-help"),
      e("menu", "ping", "btn:btn-ping"),
      e("menu", "one", "opt:one"),
      e("menu", "two", "opt:two"),
      e("menu", "three", "default"),
      e("other", "alternate"),
    ],
    { triggerConfig: { name } },
  );
}
function callable(name = "Shared", text = "Nested", config = {}) {
  return flow(
    name,
    [trigger("entry"), message("message", text)],
    [e("entry", "message")],
    { triggerType: "CALLABLE", triggerConfig: { name: "Run" }, ...config },
  );
}
function caller(target, name = "call", config = {}) {
  return flow(
    "Caller " + name,
    [
      trigger("start"),
      n("call", "CALL_FLOW", { flowId: target, entryId: "entry" }),
      message("after", "Back to caller"),
    ],
    [e("start", "call"), e("call", "after")],
    { triggerConfig: { name }, ...config },
  );
}
module.exports = {
  n,
  e,
  message,
  trigger,
  flow,
  menu,
  callable,
  caller,
  randomUUID,
};
