import { ConflictException } from "@nestjs/common";
import { repo } from "../database/store";
import { Dict, entrypoints, slashEntries } from "../engine/model";
export const calls = (f: Dict): { flowId: string; entryId: string }[] =>
  (f.flowGraph?.nodes || [])
    .filter((n: Dict) => n.type === "CALL_FLOW")
    .map((n: Dict) => ({ flowId: n.data.flowId, entryId: n.data.entryId }));
const conflict = (message: string): never => {
  throw new ConflictException(message);
};
// Called while the existing per-guild mutation lock is held. Top-level slash
// index remains unchanged; validate all secondary slash names here as well.
export async function checkFlowLinks(
  g: string,
  changes: Dict[],
  removed?: string,
) {
  const rows = await repo("flow").findBy({ guildId: g });
  const map = new Map(rows.map((f) => [f.id, f]));
  if (removed) map.delete(removed);
  for (const f of changes) map.set(f.id, f);
  const changed = new Set(changes.map((f) => f.id));
  const names = new Set<string>();
  for (const f of map.values()) {
    const refs = calls(f);
    if (removed && refs.some((c) => c.flowId === removed))
      conflict("Flow is called by another scenario");
    for (const c of refs) {
      if (!changed.has(f.id) && !changed.has(c.flowId)) continue;
      const t = map.get(c.flowId);
      if (
        !t ||
        !entrypoints(t).some(
          (e) =>
            !e.sourceNodeId &&
            e.triggerType === "CALLABLE" &&
            e.nodeId === c.entryId,
        )
      )
        conflict("Execution call target unavailable");
    }
    if (f.enabled)
      for (const e of slashEntries(f)) {
        if (names.has(e.triggerConfig.name))
          conflict("Duplicate active slash command");
        names.add(e.triggerConfig.name);
      }
  }
  const depthCache = new Map<string, number>(),
    visiting = new Set<string>();
  function depth(id: string): number {
    if (visiting.has(id)) conflict("Recursive or deep flow call");
    if (visiting.size >= 5) conflict("Recursive or deep flow call");
    if (depthCache.has(id)) return depthCache.get(id)!;
    const f = map.get(id);
    if (!f) return 0;
    visiting.add(id);
    let size = 1;
    for (const to of new Set(calls(f).map((c) => c.flowId)))
      size = Math.max(size, 1 + depth(to));
    visiting.delete(id);
    if (size > 5) conflict("Recursive or deep flow call");
    depthCache.set(id, size);
    return size;
  }
  for (const f of map.values()) depth(f.id);
}
export function summary(f: Dict) {
  const { executionPlan, flowGraph, triggerConfig, ...rest } = f;
  return {
    ...rest,
    entryCount: entrypoints(f).filter((e) => !e.sourceNodeId).length,
    callableEntries: entrypoints(f)
      .filter((e) => !e.sourceNodeId && e.triggerType === "CALLABLE")
      .map((e) => ({ id: e.nodeId, name: e.triggerConfig.name })),
    calls: calls(f).map((c) => c.flowId),
  };
}
