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
import { IsNull } from "typeorm";
import { CronExpressionParser } from "cron-parser";
import { repo, instance } from "../database/store";
import { decrypt, audit } from "../security";
import { runFlow, throttle } from "../engine/runtime";
import { makeActions } from "./actions";
import { Dict } from "../engine/model";
export let client: Client | undefined;
let context: INestApplicationContext | undefined,
  starting = false,
  retry: NodeJS.Timeout | undefined,
  schedule: NodeJS.Timeout | undefined,
  stopping = false;
const timers = new Map<string, NodeJS.Timeout>(),
  inflight = new Map<string, Promise<void>>();
const guarded = (p: Promise<unknown>, label: string) =>
  p.catch(() => audit(label));
export function syncCommands(guildId: string) {
  const old = timers.get(guildId);
  if (old) clearTimeout(old);
  timers.set(
    guildId,
    setTimeout(() => {
      timers.delete(guildId);
      const p = (inflight.get(guildId) || Promise.resolve())
        .then(async () => {
          if (!client?.isReady()) return;
          const flows = await repo("flow").find({
            where: [
              { guildId, enabled: true, triggerType: "SLASH_COMMAND" },
              {
                guildId: IsNull(),
                enabled: true,
                triggerType: "SLASH_COMMAND",
              },
            ],
          });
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
          for (const f of flows.sort((a, b) => (a.guildId ? 1 : -1))) {
            const c = f.triggerConfig;
            cmds.set(c.name, {
              name: c.name,
              description: c.description || f.name,
              options: (c.options || []).map((o: Dict) => ({
                ...o,
                type: types[o.type],
              })),
            });
          }
          await client.rest.put(
            Routes.applicationGuildCommands(client.user.id, guildId),
            { body: [...cmds.values()] },
          );
        })
        .catch(() => audit("commands.sync.failed"));
      inflight.set(guildId, p);
      void p.finally(() => {
        if (inflight.get(guildId) === p) inflight.delete(guildId);
      });
    }, 2000),
  );
}
export function matchFlow(flow: Dict, type: string, ctx: Dict) {
  if (flow.triggerType !== type) return false;
  const cfg = flow.triggerConfig;
  if (type === "SLASH_COMMAND") return ctx.command === cfg.name;
  if (type.startsWith("COMPONENT_")) return ctx.customId === cfg.customId;
  if (type === "EVENT_MESSAGE_CREATE")
    return (
      (!cfg.channelId || cfg.channelId === ctx.channel.id) &&
      (!cfg.word ||
        ctx.message.content
          .toLowerCase()
          .includes(String(cfg.word).toLowerCase()))
    );
  return true;
}
async function route(type: string, e: any) {
  const guild = e.guild;
  if (!guild || !client?.isReady()) return;
  const interaction = !!e.isRepliable,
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
    roleIds: member ? [...member.roles.cache.keys()] : [],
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
  const flows = await repo("flow").find({
    where: [
      { guildId: guild.id, enabled: true, triggerType: type },
      { guildId: IsNull(), enabled: true, triggerType: type },
    ],
  });
  const cfg = await repo("guild").findOneBy({ guildId: guild.id }),
    en = cfg?.language === "en";
  const targets = flows
    .filter((f) => matchFlow(f, type, ctx))
    .sort((a, b) => Number(!!b.guildId) - Number(!!a.guildId));
  for (const f of interaction ? targets.slice(0, 1) : targets) {
    const hasModal = Object.values(f.executionPlan.nodes).some(
      (n: any) => n.type === "SHOW_MODAL",
    );
    if (interaction && !hasModal && !e.deferred && !e.replied)
      await e.deferReply({
        ephemeral:
          f.ephemeralReply ||
          Object.values(f.executionPlan.nodes).some(
            (n: any) =>
              n.type === "SEND_MESSAGE" && n.data.mode === "ephemeral",
          ),
      });
    const r = await runFlow(
      f,
      ctx,
      makeActions(guild, interaction ? e : null, ctx, f.ephemeralReply),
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
async function tick() {
  if (!client?.isReady()) return;
  const minute = Math.floor(Date.now() / 60000) * 60000;
  for (const f of await repo("flow").findBy({
    enabled: true,
    triggerType: "CRON_SCHEDULE",
  })) {
    const it = CronExpressionParser.parse(f.triggerConfig.cron, {
      currentDate: new Date(minute - 1),
      tz: "UTC",
    });
    if (it.next().getTime() !== minute) continue;
    for (const g of client.guilds.cache.values()) {
      if (
        (f.guildId && f.guildId !== g.id) ||
        !(await throttle(
          "schedule:" + g.id + ":" + f.id + ":" + minute,
          1,
          125000,
        ))
      )
        continue;
      const ctx = {
        guild: { id: g.id, name: g.name, memberCount: g.memberCount },
        channel: { id: f.triggerConfig.channelId },
        roleIds: [],
      };
      void guarded(
        runFlow(f, ctx, makeActions(g, null, ctx, false)),
        "schedule.error",
      );
    }
  }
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
      if (type) void guarded(route(type, e), "interaction.failed");
    });
    c.on(Events.Error, () => audit("gateway.error"));
  }
}
export async function connect() {
  if (starting || context || stopping) return;
  const c = await instance();
  if (!c.isSetupCompleted) return;
  starting = true;
  try {
    @Module({
      imports: [
        NecordModule.forRoot({
          token: decrypt(c.encryptedBotToken),
          skipRegistration: true,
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
    schedule = setInterval(
      () => void guarded(tick(), "schedule.failed"),
      15000,
    );
  } catch {
    client?.destroy();
    client = undefined;
    audit("gateway.login.failed");
    if (!stopping) retry = setTimeout(() => void connect(), 30000);
  } finally {
    starting = false;
  }
}
export async function disconnect() {
  stopping = true;
  clearTimeout(retry);
  clearInterval(schedule);
  for (const t of timers.values()) clearTimeout(t);
  await context?.close();
  client?.destroy();
}
export async function access(g: string, user: string) {
  const c = await instance();
  if (c.ownerDiscordIds.includes(user)) return "owner";
  const guild = client?.guilds.cache.get(g);
  if (!guild) return null;
  const m = await guild.members.fetch({ user, force: true }).catch(() => null);
  if (!m) return null;
  if (m.permissions.has(PermissionsBitField.Flags.ManageGuild)) return "admin";
  const cfg = await repo("guild").findOneBy({ guildId: g });
  return cfg?.editorRoleIds.some((r: string) => m.roles.cache.has(r))
    ? "editor"
    : null;
}
