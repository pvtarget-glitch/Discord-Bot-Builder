import { createHash, createHmac } from "node:crypto";
import { jwtKey, same } from "../security";
import {
  canonical,
  componentChoices,
  entrypoints,
  entryKey,
  managed,
  Dict,
  PlanNode,
} from "../engine/model";
const hash = (v: string, n = 16) =>
  createHash("sha256").update(v).digest("hex").slice(0, n);
// IDs fit Discord's 100-character limit. Signature binds the current graph,
// guild, flow, source node and choice; graph edits invalidate old menus.
const key = (guild: string, flow: Dict, node: string, choice: string) => {
  const rawId = String(flow.id || "").replace(/-/g, "");
  if (!/^[a-f0-9]{32}$/i.test(rawId)) throw Error("Invalid flow ID");
  const prefix =
    "dbb1." + rawId.toLowerCase() + "." + hash(node, 12) + "." + choice;
  const version = hash(canonical(flow.flowGraph), 32);
  const mac = createHmac("sha256", jwtKey)
    .update(canonical([guild, prefix, node, version]))
    .digest("hex")
    .slice(0, 20);
  return prefix + "." + mac;
};
const optionKey = (handle: string) => hash(handle, 16);
export const managedPrefix = (id: unknown) =>
  typeof id === "string" && id.startsWith("dbb1.");
export function wiredMessage(
  guild: string,
  flow: Dict,
  nodeId: string,
  n: PlanNode,
  d: Dict,
): Dict {
  if (!managed(n)) return d;
  return {
    ...d,
    ...(d.buttons
      ? {
          buttons: d.buttons.map((b: Dict, i: number) => ({
            ...b,
            customId: key(
              guild,
              flow,
              nodeId,
              optionKey("btn:" + n.data.buttons[i].customId),
            ),
          })),
        }
      : {}),
    ...(d.select
      ? {
          select: {
            ...d.select,
            customId: key(guild, flow, nodeId, "s"),
            options: d.select.options.map((o: Dict, i: number) => ({
              ...o,
              value: optionKey("opt:" + n.data.select.options[i].value),
            })),
          },
        }
      : {}),
  };
}
export function tokenFlowId(token: string): string | null {
  const match =
    /^dbb1\.([a-f0-9]{32})\.([a-f0-9]{12})\.(s|[a-f0-9]{16})\.([a-f0-9]{20})$/.exec(
      token,
    );
  if (!match) return null;
  const h = match[1];
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
export function resolveChoice(
  guild: string,
  flow: Dict,
  type: string,
  token: string,
  values: unknown,
) {
  if (
    tokenFlowId(token) !== flow.id ||
    !flow.enabled ||
    (flow.guildId !== null &&
      flow.guildId !== undefined &&
      flow.guildId !== guild)
  )
    return null;
  const [, , nodeKey, marker] = token.split(".");
  const source = Object.keys(flow.executionPlan.nodes).find(
    (n) => hash(n, 12) === nodeKey,
  );
  if (!source) return null;
  const n = flow.executionPlan.nodes[source] as PlanNode;
  if (!managed(n) || !same(token, key(guild, flow, source, marker)))
    return null;
  const h =
    marker === "s" &&
    type === "COMPONENT_SELECT" &&
    Array.isArray(values) &&
    values.length === 1 &&
    typeof values[0] === "string"
      ? values[0]
      : marker !== "s" && type === "COMPONENT_BUTTON"
        ? marker
        : null;
  if (!h) return null;
  const c = componentChoices(n.data).find(
    (x) => x.type === type && optionKey(x.handle) === h,
  );
  const entry =
    c &&
    entrypoints(flow).find(
      (e) =>
        e.sourceNodeId === source &&
        e.handle === c.handle &&
        e.triggerType === type,
    );
  if (!c || !entry) return null; // unknown/unconnected choice, even with a default for other valid choices
  return {
    entryKey: entryKey(entry),
    selection: {
      value: c.value ?? c.customId,
      label: c.label,
      handle: c.handle,
    },
  };
}
