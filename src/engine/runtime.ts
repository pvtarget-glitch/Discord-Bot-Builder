import Redis from "ioredis";
import { db, repo } from "../database/store";
import { Dict, Plan } from "./model";
import { condition, render, math } from "./values";
import { httpNode } from "./http";
import { audit } from "../security";
export const redis = new Redis(
  process.env.REDIS_URL || "redis://127.0.0.1:6379",
  { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0 },
);
redis.on("error", () => {});
const buckets = new Map<string, { n: number; end: number }>();
export async function throttle(key: string, n: number, ms: number) {
  const now = Date.now();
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
  let b = buckets.get(key);
  if (!b || b.end <= now) {
    if (buckets.size > 16000) {
      for (const [k, v] of buckets) if (v.end <= now) buckets.delete(k);
      if (buckets.size > 16000) return false;
    }
    b = { n: 0, end: now + ms };
    buckets.set(key, b);
  }
  return ++b.n <= n;
}
export type Adapter = (type: string, data: Dict, ctx: Dict) => Promise<unknown>;
const active = new Map<string, number>();
export async function runFlow(
  flow: Dict,
  input: Dict,
  act: Adapter,
  dry = false,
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
    if (!dry) {
      if (
        !flow.enabled ||
        input.user?.bot ||
        (active.get(runkey) || 0) >= 24 ||
        (flow.allowedRoleIds?.length &&
          !flow.allowedRoleIds.some((id: string) =>
            input.roleIds?.includes(id),
          )) ||
        !(await throttle(guildId + ":" + flow.id, 10, 1000)) ||
        (flow.cooldownSeconds &&
          !(await throttle(
            "cd:" + guildId + ":" + flow.id + ":" + (userId || "system"),
            1,
            flow.cooldownSeconds * 1000,
          )))
      ) {
        status = "skipped";
        return { status, trace, errorMessage };
      }
      active.set(runkey, (active.get(runkey) || 0) + 1);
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
    const plan = flow.executionPlan as Plan;
    let next: string | undefined = plan.start,
      count = 0;
    while (next) {
      if (++count > 25) throw Error("Execution step limit reached");
      const nodeId: string = next,
        n: Plan["nodes"][string] = plan.nodes[nodeId],
        d = render(n.data, c);
      const step: Dict = { nodeId, type: n.type, status: "running" };
      trace.push(step);
      const began = Date.now();
      let branch: "true" | "false" | "next" = "next",
        output: unknown;
      try {
        if (n.type === "CONDITION") {
          branch = condition(d, c) ? "true" : "false";
          step.branch = branch;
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
          if (!dry) await new Promise((r) => setTimeout(r, d.seconds * 1000));
          else step.simulated = true;
        } else if (n.type === "HTTP_REQUEST") {
          if (dry) {
            step.simulated = true;
            output = {};
          } else output = await httpNode(d);
        } else if (n.type !== "TRIGGER") {
          if (dry) {
            step.simulated = true;
            if (n.type === "SEND_MESSAGE")
              step.preview = String(d.text || "").slice(0, 2000);
            output = {};
          } else output = await act(n.type, d, c);
        }
        c.steps[nodeId] = { data: output ?? {} };
        step.status = "ok";
        next = n[branch];
      } finally {
        step.durationMs = Date.now() - began;
      }
    }
  } catch (e) {
    status = "error";
    errorMessage =
      e instanceof Error &&
      /^(Invalid |Missing |Graph |Unknown |A modal|HTTP |Outbound |Role |Ticket |Channel |Permission |Expected |Variable |Execution |Discord |Interaction )/.test(
        e.message,
      )
        ? e.message.slice(0, 160)
        : "Operation could not be completed";
    if (trace.length) trace[trace.length - 1].status = "error";
  } finally {
    if (held) {
      const v = (active.get(runkey) || 1) - 1;
      if (v) active.set(runkey, v);
      else active.delete(runkey);
    }
    if (!dry && guildId) {
      await db.transaction(async (em) => {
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
    }
  }
  return { status, trace, errorMessage };
}
