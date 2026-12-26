import Redis from "ioredis";
import { db, repo } from "../database/store";
import {
  Dict,
  Plan,
  entrypoints,
  entryKey,
  stepLimit,
  managed,
  componentChoices,
} from "./model";
import { condition, render, math } from "./values";
import { httpNode } from "./http";
import { audit, safeExecutionError } from "../security";
import { bounded } from "./deadline";
import { wiredMessage } from "../discord/components";
export const redis = new Redis(
  process.env.REDIS_URL || "redis://127.0.0.1:6379",
  { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0, connectTimeout: 2500, commandTimeout: 2000 },
);
redis.on("error", () => {});
const buckets = new Map<string, { n: number; end: number }>();
export async function throttle(key: string, n: number, ms: number) {
  // Maintain the local limit even while Redis is healthy: a transition to or
  // from Redis must not reset a cooldown or re-run a cron minute.
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.end <= now) {
    if (buckets.size >= 16000) {
      for (const [k,v] of buckets) if (v.end <= now) buckets.delete(k);
      if (buckets.size >= 16000) return false;
    }
    b = {n:0,end:now+ms};
    buckets.set(key,b);
  }
  if (++b.n > n) return false;
  if (redis.status === "ready")
    try {
      return (
        Number(
          await redis.eval(
            "local v=redis.call('INCR',KEYS[1]); if v==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return v",
            1,
            "dbb:" + key,
            ms,
          ),
        ) <= n
      );
    } catch {}
  return true;
}
export type Adapter = (type: string, data: Dict, ctx: Dict) => Promise<unknown>;
const active = new Map<string, number>();
let totalActive = 0;
const permitted = (flow: Dict, input: Dict) =>
  !input.user?.bot &&
  (!flow.allowedRoleIds?.length ||
    flow.allowedRoleIds.some((id: string) => input.roleIds?.includes(id)));
const allowedRun = async (flow: Dict, input: Dict) => {
  const g = input.guild.id,
    u = input.user?.id;
  return (
    flow.enabled &&
    permitted(flow, input) &&
    (await throttle(g + ":" + flow.id, 10, 1000)) &&
    (!flow.cooldownSeconds ||
      (await throttle(
        "cd:" + g + ":" + flow.id + ":" + (u || "system"),
        1,
        flow.cooldownSeconds * 1000,
      )))
  );
};
export type RunOptions = { entry?: string; companions?: Record<string, Dict> };
export async function runFlow(
  flow: Dict,
  input: Dict,
  act: Adapter,
  dry = false,
  opts: RunOptions = {},
) {
  const start = Date.now(),
    trace: Dict[] = [],
    guildId = input.guild?.id,
    userId = input.user?.id,
    runkey = guildId || "none";
  let status = "success",
    errorMessage: string | null = null,
    held = false;
  try {
    if (!guildId) throw Error("Missing guild");
    if (!dry && flow.guildId && flow.guildId !== guildId) throw Error("Permission denied");
    if (!dry) {
      if (!(await allowedRun(flow, input)) || (active.get(runkey) || 0) >= 24 || totalActive >= 128) {
        status = "skipped";
        return { status, trace, errorMessage };
      }
      active.set(runkey, (active.get(runkey) || 0) + 1);
      totalActive++;
      held = true;
    }
    const c: Dict = {
      ...input,
      now: { iso: new Date().toISOString(), unix: Math.floor(start / 1000) },
      steps: Object.create(null),
      var: { guild: Object.create(null), user: Object.create(null) },
    };
    const data = await repo("variable").find({
      where: [
        { guildId, scope: "guild", targetId: guildId },
        ...(userId ? [{ guildId, scope: "user", targetId: userId }] : []),
      ],
      take: 2000,
    });
    for (const v of data) c.var[v.scope][v.key] = v.value;
    const entry = opts.entry
      ? entrypoints(flow).find((e) => entryKey(e) === opts.entry)
      : entrypoints(flow).find((e) => !e.sourceNodeId);
    if (!entry) throw Error("Invalid execution entry");
    if (entry.sourceNodeId && dry) {
      const choice = componentChoices(
        flow.executionPlan.nodes[entry.sourceNodeId].data,
      ).find((x) => x.handle === entry.handle);
      if (!choice) throw Error("Invalid execution entry");
      c.selection = {
        value: choice.value ?? choice.customId,
        label: choice.label,
        handle: choice.handle,
      };
      c.select = { values: choice.value !== undefined ? [choice.value] : [] };
    }
    let count = 0;
    async function execute(
      current: Dict,
      first: string,
      context: Dict,
      stack: string[],
    ) {
      const plan = current.executionPlan as Plan,
        c = context;
      let next: string | undefined = first;
      while (next) {
        if (++count > stepLimit || Date.now() - start > 14 * 60 * 1000)
          throw Error("Execution step limit reached");
        const nodeId: string = next,
          n: Plan["nodes"][string] = plan.nodes[nodeId];
        if (!n) throw Error("Invalid execution entry");
        const d = render(n.data, c);
        const step: Dict = { nodeId, type: n.type, status: "running" };
        if (stack.length > 1) {
          step.flowName = current.name;
          step.flowId = current.id;
        }
        trace.push(step);
        const began = Date.now();
        let branch: "true" | "false" | "next" = "next",
          output: unknown;
        try {
          if (n.type === "CONDITION") {
            branch = condition(d, c) ? "true" : "false";
            step.branch = branch;
          } else if (n.type === "CALL_FLOW") {
            if (stack.includes(d.flowId) || stack.length >= 5)
              throw Error("Recursive or deep flow call");
            const target =
              (dry && opts.companions?.[d.flowId]) ||
              (await repo("flow").findOneBy({ id: d.flowId, guildId }));
            if (!target || target.guildId !== guildId)
              throw Error("Execution call target unavailable");
            const entry = entrypoints(target).find(
              (e) =>
                !e.sourceNodeId &&
                e.triggerType === "CALLABLE" &&
                e.nodeId === d.entryId,
            );
            if (
              !entry ||
              !target.enabled ||
              !permitted(target, c) ||
              (!dry && !(await allowedRun(target, c)))
            )
              throw Error("Execution call target unavailable");
            step.calledFlow = target.name;
            if (dry) step.simulated = true;
            await execute(
              target,
              entry.nodeId,
              {
                ...c,
                steps: Object.create(null),
                privateReply: c.privateReply || target.ephemeralReply,
              },
              [...stack, target.id],
            );
            output = {
              flowId: target.id,
              name: target.name,
              status: "success",
            };
          } else if (n.type === "SET_VARIABLE" || n.type === "MATH_VARIABLE") {
            const target = d.scope === "guild" ? guildId : d.userId || userId;
            if (!target || !/^\d{16,20}$/.test(target))
              throw Error("Variable target missing");
            const isMath = n.type === "MATH_VARIABLE",
              value = isMath ? math(d.value) : d.value;
            if (dry) {
              const prev = Number(c.var[d.scope][d.key] || 0);
              output = isMath
                ? d.operation === "+"
                  ? prev + Number(value)
                  : d.operation === "-"
                    ? prev - Number(value)
                    : prev * Number(value)
                : value;
            } else {
              const op = ["+", "-", "*"].includes(d.operation)
                ? d.operation
                : "+";
              const rows = await db.query(
                'INSERT INTO custom_variables("guildId",scope,"targetId",key,value) VALUES($1,$2,$3,$4,' +
                  (isMath
                    ? "to_jsonb(0::numeric " + op + " $5::numeric)"
                    : "$5::jsonb") +
                  ') ON CONFLICT ("guildId",scope,"targetId",key) DO UPDATE SET value=' +
                  (isMath
                    ? "to_jsonb((custom_variables.value #>> '{}')::numeric " +
                      op +
                      " $5::numeric)"
                    : "excluded.value") +
                  ',"updatedAt"=now() RETURNING value',
                [
                  guildId,
                  d.scope,
                  target,
                  d.key,
                  isMath ? value : JSON.stringify(value ?? null),
                ],
              );
              output = rows[0].value;
            }
            if (d.scope === "guild" || target === userId)
              c.var[d.scope][d.key] = output;
          } else if (n.type === "DELAY") {
            if (!dry) {
              const duration = Number(d.seconds) * 1000;
              if (duration > 14 * 60 * 1000 - (Date.now() - start)) throw Error("Execution step limit reached");
              await new Promise((r) => setTimeout(r, duration));
            }
            else step.simulated = true;
          } else if (n.type === "HTTP_REQUEST") {
            if (dry) {
              step.simulated = true;
              output = {};
            } else output = await httpNode(d);
          } else if (n.type !== "TRIGGER") {
            if (dry) {
              step.simulated = true;
              if (n.type === "SEND_MESSAGE") {
                step.preview = String(d.text || "").slice(0, 2000);
                if (managed(n))
                  step.choices = componentChoices(n.data).map((x) => x.label);
              }
              output = {};
            } else
              output = await bounded(act(
                n.type,
                n.type === "SEND_MESSAGE"
                  ? wiredMessage(guildId, current, nodeId, n, d)
                  : d,
                c,
              ), Math.max(1, Math.min(20_000, 14 * 60 * 1000 - (Date.now()-start))), "Discord action timed out");
          }
          c.steps[nodeId] = { data: output ?? {} };
          step.status = "ok";
          next = n[branch];
        } finally {
          step.durationMs = Date.now() - began;
        }
      }
    }
    await execute(
      flow,
      entry.nodeId,
      { ...c, privateReply: flow.ephemeralReply },
      [flow.id || "preview"],
    );
  } catch (e) {
    status = "error";
    errorMessage = safeExecutionError(e);
    if (trace.length) trace[trace.length - 1].status = "error";
  } finally {
    if (held) {
      totalActive--;
      const v = (active.get(runkey) || 1) - 1;
      if (v) active.set(runkey, v);
      else active.delete(runkey);
    }
    if (!dry && guildId) {
      try { await db.transaction(async (em) => {
        await em.insert("execution_logs", {
          guildId,
          flowId: flow.id,
          flowName: flow.name,
          triggeredByUserId: userId || null,
          status,
          durationMs: Date.now() - start,
          errorMessage,
          trace,
        });
        if (status !== "skipped")
          await em.query(
            'UPDATE bot_flows SET "executionCount"="executionCount"+1,"lastExecutedAt"=now() WHERE id=$1',
            [flow.id],
          );
      });
      audit("flow.run", { flow: flow.id, status });
      } catch { audit("flow.log.failed"); }

    }
  }
  return { status, trace, errorMessage };
}
