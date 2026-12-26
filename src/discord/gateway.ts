import {
  Injectable,
  Module,
  type INestApplicationContext,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NecordModule } from "necord";
import {
  ActivityType,
  Client,
  Events,
  GatewayIntentBits as I,
  PermissionsBitField,
  Routes,
} from "discord.js";
import { CronExpressionParser } from "cron-parser";
import { repo, instance } from "../database/store";
import { decrypt, audit } from "../security";
import { bounded } from "../engine/deadline";
import { runFlow, throttle } from "../engine/runtime";
import { makeActions } from "./actions";
import {
  Dict,
  Entrypoint,
  entrypoints,
  entryKey,
  slashEntries,
  reachable,
} from "../engine/model";
import { managedPrefix, tokenFlowId, resolveChoice } from "./components";
export let client: Client | undefined;
let context: INestApplicationContext | undefined,
  starting = false,
  retry: NodeJS.Timeout | undefined,
  schedule: NodeJS.Timeout | undefined,
  stopping = false,
  tickRunning = false;
const timers = new Map<string, NodeJS.Timeout>(),
  inflight = new Map<string, Promise<void>>(),
  pending = new Set<string>();
const guarded = (p: Promise<unknown>, label: string) =>
  p.catch(() => audit(label));
// Filter secondary entrypoints in PostgreSQL so ordinary message events do not
// deserialize the guild's entire collection of unrelated graphs.
async function activeFor(type: string, guild?: string, flowId?: string) {
  const q = repo("flow").createQueryBuilder("f").where("f.enabled = true");
  if (guild)
    q.andWhere('(f."guildId" = :guild OR f."guildId" IS NULL)', { guild });
  if (flowId) q.andWhere("f.id = :flowId", { flowId });
  else
    q.andWhere(
      `(f."triggerType" = :type OR COALESCE(f."executionPlan"->'entrypoints','[]'::jsonb) @> CAST(:entry AS jsonb))`,
      { type, entry: JSON.stringify([{ triggerType: type }]) },
    );
  return q.getMany();
}
export function syncCommands(guildId: string) {
  if (stopping) return;
  if (inflight.has(guildId)) { pending.add(guildId); return; }
  const old = timers.get(guildId);
  if (old) clearTimeout(old);
  timers.set(
    guildId,
    setTimeout(() => {
      timers.delete(guildId);
      if (stopping) return;
      const p = Promise.resolve()
        .then(async () => {
          const c = client;
          if (!c?.isReady()) return;
          const flows = await activeFor("SLASH_COMMAND", guildId);
          const types: Dict = {
            STRING: 3,
            INTEGER: 4,
            BOOLEAN: 5,
            USER: 6,
            CHANNEL: 7,
            ROLE: 8,
            NUMBER: 10,
          };
          const cmds = new Map();
          for (const f of flows.sort(
            (a, b) =>
              Number(!!a.guildId) - Number(!!b.guildId) ||
              String(b.id).localeCompare(String(a.id)),
          ))
            for (const entry of slashEntries(f)) {
              const c = entry.triggerConfig;
              cmds.set(c.name, {
                name: c.name,
                description: c.description || f.name,
                options: (c.options || []).map((o: Dict) => ({
                  ...o,
                  type: types[o.type],
                })),
              });
            }
          if (stopping || client !== c) return;
          // Discord.js REST has its own network timeout and rate-limit policy;
          // the outer deadline also prevents a stuck mock/adapter from holding the queue.
          await bounded(c.rest.put(
            Routes.applicationGuildCommands(c.user.id, guildId),
            { body: [...cmds.values()] },
          ), 20_000, "Discord command sync timed out");
        })
        .catch(() => audit("commands.sync.failed"));
      inflight.set(guildId, p);
      void p.finally(() => {
        if (inflight.get(guildId) === p) inflight.delete(guildId);
        if (pending.delete(guildId) && !stopping) syncCommands(guildId);
      }).catch(() => audit("commands.cleanup.failed"));
    }, 2000),
  );
}
export function matchesEntry(entry: Entrypoint, type: string, ctx: Dict) {
  if (entry.sourceNodeId || entry.triggerType !== type || type === "CALLABLE")
    return false;
  const cfg = entry.triggerConfig;
  if (type === "SLASH_COMMAND") return ctx.command === cfg.name;
  if (type.startsWith("COMPONENT_")) return ctx.customId === cfg.customId;
  if (type === "EVENT_MESSAGE_CREATE")
    return (
      (!cfg.channelId || cfg.channelId === ctx.channel?.id) &&
      (!cfg.word ||
        String(ctx.message?.content || "")
          .toLowerCase()
          .includes(String(cfg.word).toLowerCase()))
    );
  return true;
}
export function matchFlow(flow: Dict, type: string, ctx: Dict) {
  return entrypoints(flow).some((e) => matchesEntry(e, type, ctx));
}
function interactionTraits(
  flow: Dict,
  entry: Entrypoint,
  all: Dict[],
  guildId: string,
  seen = new Set<string>(),
  depth = 0,
): { modal: boolean; privateReply: boolean } {
  let modal = false,
    privateReply = !!flow.ephemeralReply;
  if (depth >= 5 || seen.has(flow.id)) return { modal, privateReply };
  const nextSeen = new Set([...seen, flow.id]);
  for (const node of reachable(flow.executionPlan, entry.nodeId)) {
    modal ||= node.type === "SHOW_MODAL";
    privateReply ||=
      node.type === "SEND_MESSAGE" && node.data.mode === "ephemeral";
    if (node.type === "CALL_FLOW") {
      const target = all.find(
        (f) => f.id === node.data.flowId && f.guildId === guildId,
      );
      const e =
        target &&
        entrypoints(target).find(
          (e) =>
            e.nodeId === node.data.entryId &&
            !e.sourceNodeId &&
            e.triggerType === "CALLABLE",
        );
      if (target && e) {
        const t = interactionTraits(
          target,
          e,
          all,
          guildId,
          nextSeen,
          depth + 1,
        );
        privateReply ||= t.privateReply;
        modal ||= t.modal;
      }
    }
  }
  return { modal, privateReply };
}
async function unavailable(e: any, en: boolean) {
  if (!e.isRepliable?.() || e.replied) return;
  const text = en
    ? "This command or choice is no longer available. Open a current menu or ask an administrator."
    : "Команда или пункт больше недоступны. Откройте актуальное меню или обратитесь к администратору.";
  if (e.deferred) await e.editReply(text);
  else await e.reply({ content: text, ephemeral: true });
}
export async function route(type: string, e: any) {
  const guild = e.guild;
  if (!guild || !client?.isReady()) return;
  const interaction = !!e.isRepliable?.(),
    user = e.user || e.author || e.member?.user;
  if (user?.bot) return;
  const member = user ? guild.members.cache.get(user.id) : null;
  const ctx: Dict = {
    guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
    user: user
      ? {
          id: user.id,
          username: user.username,
          displayName: member?.displayName || user.globalName || user.username,
          mention: "<@" + user.id + ">",
          avatarUrl: user.displayAvatarURL(),
        }
      : null,
    channel: {
      id: e.channelId || e.channel?.id,
      name: e.channel?.name,
      mention: "<#" + (e.channelId || "") + ">",
    },
    message: {
      id: e.message?.id || e.id,
      content: e.content || e.message?.content || "",
    },
    roleIds: Array.isArray(e.member?.roles)
      ? e.member.roles
      : e.member?.roles?.cache
        ? [...e.member.roles.cache.keys()]
        : e.roles?.cache
          ? [...e.roles.cache.keys()]
          : member
            ? [...member.roles.cache.keys()]
            : [],
    command: e.commandName,
    customId: e.customId,
    args: Object.fromEntries(
      (e.options?.data || []).map((o: any) => [o.name, o.value]),
    ),
    modal: e.fields
      ? Object.fromEntries(
          [...e.fields.fields].map(([k, f]: any) => [k, f.value]),
        )
      : {},
    select: { values: e.values || [] },
  };
  const managedEvent = managedPrefix(ctx.customId),
    flowId = managedEvent ? tokenFlowId(ctx.customId) : null;
  const flows = managedEvent
    ? flowId
      ? await activeFor(type, guild.id, flowId)
      : []
    : await activeFor(type, guild.id);
  const cfg = await repo("guild").findOneBy({ guildId: guild.id }),
    en = cfg?.language === "en";
  let targets: { flow: Dict; entry: Entrypoint }[] = [];
  if (managedPrefix(ctx.customId)) {
    const flow = flows.find((f) => f.id === tokenFlowId(ctx.customId));
    const choice =
      flow && e.message?.author?.id === client.user?.id
        ? resolveChoice(guild.id, flow, type, ctx.customId, e.values)
        : null;
    const entry =
      choice && entrypoints(flow!).find((x) => entryKey(x) === choice.entryKey);
    if (flow && choice && entry) {
      ctx.selection = choice.selection;
      if (type === "COMPONENT_SELECT")
        ctx.select = { values: [choice.selection.value] };
      targets = [{ flow, entry }];
    }
  } else {
    targets = flows
      .sort(
        (a, b) =>
          Number(!!b.guildId) - Number(!!a.guildId) ||
          String(a.id).localeCompare(String(b.id)),
      )
      .flatMap((f) => {
        const entry = entrypoints(f).find((entry) =>
          matchesEntry(entry, type, ctx),
        );
        return entry ? [{ flow: f, entry }] : [];
      });
  }
  if (interaction && !targets.length) {
    await unavailable(e, en);
    return;
  }
  for (const { flow: f, entry } of interaction
    ? targets.slice(0, 1)
    : targets) {
    // Unauthorized continuations must get a private response, never a public defer.
    if (
      interaction &&
      f.allowedRoleIds?.length &&
      !f.allowedRoleIds.some((id: string) => ctx.roleIds.includes(id))
    ) {
      await unavailable(e, en);
      await runFlow(
        f,
        ctx,
        async () => {
          throw Error("Permission denied");
        },
        false,
        { entry: entryKey(entry) },
      );
      continue;
    }
    const callables =
      interaction &&
      reachable(f.executionPlan, entry.nodeId).some(
        (n) => n.type === "CALL_FLOW",
      )
        ? await activeFor("CALLABLE", guild.id)
        : [];
    const traits = interactionTraits(
      f,
      entry,
      [...flows, ...callables],
      guild.id,
    );
    if (interaction && !traits.modal && !e.deferred && !e.replied)
      await e.deferReply({ ephemeral: traits.privateReply });
    const r = await runFlow(
      f,
      ctx,
      makeActions(guild, interaction ? e : null, ctx, traits.privateReply),
      false,
      { entry: entryKey(entry) },
    );
    if (
      r.status === "error" &&
      cfg?.logChannelId &&
      (await throttle("notify:" + guild.id, 1, 10000))
    ) {
      const log = guild.channels.cache.get(cfg.logChannelId);
      if (log?.isTextBased() && log.isSendable())
        await log
          .send({
            content: (en ? "Flow failed: " : "Ошибка сценария: ") + f.name,
            allowedMentions: { parse: [] },
          })
          .catch(() => {});
    }
    if (interaction && !e.replied) {
      const text = en
        ? r.status === "success"
          ? "Done"
          : r.status === "skipped"
            ? "Flow unavailable"
            : "Flow failed"
        : r.status === "success"
          ? "Готово"
          : r.status === "skipped"
            ? "Сценарий недоступен"
            : "Не удалось выполнить сценарий";
      if (e.deferred) await e.editReply(text);
      else await e.reply({ content: text, ephemeral: true });
    }
  }
}
async function guildSeen(g: any) {
  await repo("guild").upsert({ guildId: g.id, guildName: g.name }, ["guildId"]);
  syncCommands(g.id);
}
export async function tick(now = Date.now()) {
  if (stopping || tickRunning || !client?.isReady()) return;
  tickRunning = true;
  try {
  const minute = Math.floor(now / 60000) * 60000;
  for (const f of await activeFor("CRON_SCHEDULE"))
    for (const e of entrypoints(f).filter(
      (e) => e.triggerType === "CRON_SCHEDULE" && !e.sourceNodeId,
    )) {
      const c = e.triggerConfig;
      try {
        const it = CronExpressionParser.parse(c.cron, {
          currentDate: new Date(minute - 1),
          tz: "UTC",
        });
        if (it.next().getTime() !== minute) continue;
      } catch {
        audit("schedule.invalid", {flow:f.id});
        continue;
      }
      if (!client?.isReady() || stopping) return;
      for (const g of client.guilds.cache.values()) {
        if (
          (f.guildId && f.guildId !== g.id) ||
          !(await throttle(
            "schedule:" + g.id + ":" + f.id + ":" + e.nodeId + ":" + minute,
            1,
            125000,
          ))
        )
          continue;
        const ctx = {
          guild: { id: g.id, name: g.name, memberCount: g.memberCount },
          channel: { id: c.channelId },
          roleIds: [],
        };
        void guarded(
          runFlow(f, ctx, makeActions(g, null, ctx, false), false, {
            entry: entryKey(e),
          }),
          "schedule.error",
        );
      }
    }
  } finally { tickRunning = false; }
}
@Injectable()
class Wire {
  constructor(c: Client) {
    client = c;
    c.on(Events.ClientReady, () => {
      void guarded(
        (async () => {
          const cfg = await instance();
          c.user?.setActivity(cfg.activityText, {
            type: ActivityType.Watching,
          });
          for (const g of c.guilds.cache.values()) await guildSeen(g);
          audit("gateway.ready");
        })(),
        "gateway.init.failed",
      );
    });
    c.on(
      Events.GuildCreate,
      (g) => void guarded(guildSeen(g), "guild.init.failed"),
    );
    c.on(
      Events.MessageCreate,
      (e) => void guarded(route("EVENT_MESSAGE_CREATE", e), "message.failed"),
    );
    c.on(
      Events.GuildMemberAdd,
      (e) => void guarded(route("EVENT_MEMBER_JOIN", e), "member.failed"),
    );
    c.on(
      Events.GuildMemberRemove,
      (e) => void guarded(route("EVENT_MEMBER_LEAVE", e), "member.failed"),
    );
    c.on(Events.InteractionCreate, (e) => {
      const type = e.isChatInputCommand()
        ? "SLASH_COMMAND"
        : e.isButton()
          ? "COMPONENT_BUTTON"
          : e.isAnySelectMenu()
            ? "COMPONENT_SELECT"
            : e.isModalSubmit()
              ? "COMPONENT_MODAL"
              : "";
      if (type) void route(type, e).catch(async () => {
        audit("interaction.failed");
        // Best effort, never echo an untrusted Discord/DB exception.
        if (e.isRepliable() && !e.replied) await unavailable(e, false).catch(() => {});
      }).catch(() => audit("interaction.reply.failed"));
    });
    c.on(Events.Error, () => audit("gateway.error"));
  }
}
export async function connect() {
  if (starting || context || stopping) return;
  starting = true;
  try {
    const c = await instance();
    if (!c.isSetupCompleted || stopping) return;
    @Module({
      imports: [
        NecordModule.forRoot({
          token: decrypt(c.encryptedBotToken),
          skipRegistration: true,
          rest: { timeout: 8000, retries: 1, rejectOnRateLimit: () => true },
          intents: [
            I.Guilds,
            I.GuildMembers,
            I.GuildMessages,
            I.MessageContent,
          ],
        }),
      ],
      providers: [Wire],
    })
    class Gateway {}
    context = await NestFactory.createApplicationContext(Gateway, {
      logger: false,
      abortOnError: false,
    });
    if (stopping) {
      await context.close();
      client?.destroy();
      context = undefined;
      return;
    }
    schedule = setInterval(
      () => void guarded(tick(), "schedule.failed"),
      15000,
    );
  } catch {
    client?.destroy();
    client = undefined;
    audit("gateway.login.failed");
    if (!stopping) retry = setTimeout(() => void guarded(connect(), "gateway.retry.failed"), 30000);
  } finally {
    starting = false;
  }
}
export async function disconnect() {
  stopping = true;
  clearTimeout(retry);
  clearInterval(schedule);
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  pending.clear();
  try { await context?.close(); }
  finally { client?.destroy(); context = undefined; }
  await bounded(Promise.allSettled([...inflight.values()]), 2500).catch(() => {});
  inflight.clear();
}
// Only ordinary roles belonging to this guild's freshly fetched catalog
// can grant editor access; @everyone and integration/bot-managed roles cannot.
export function eligibleEditorRole(g: string, role?: {id:string;managed:boolean}) {
  return !!role && role.id !== g && role.managed === false;
}
export async function access(g: string, user: string) {
  const c = await instance();
  if (c.ownerDiscordIds.includes(user)) return "owner";
  // A JWT establishes identity, not a long-lived role grant.
  if (!client?.isReady()) return null;
  const guild = client.guilds.cache.get(g);
  if (!guild || guild.available === false) return null;
  const fresh = await bounded((async () => {
    const roles = await guild.roles.fetch();
    const member = await guild.members.fetch({ user, force: true });
    return {roles, member};
  })(), 7000).catch(() => null);
  if (!fresh) return null;
  if (fresh.member.permissions.has(PermissionsBitField.Flags.ManageGuild)) return "admin";
  const cfg = await repo("guild").findOneBy({ guildId: g });
  return cfg?.editorRoleIds.some((r: string) =>
    eligibleEditorRole(g, fresh.roles.get(r)) && fresh.member.roles.cache.has(r))
    ? "editor"
    : null;
}
