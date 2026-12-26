import "reflect-metadata";
import { DataSource, EntitySchema, EntitySchemaColumnOptions } from "typeorm";
import { readFileSync } from "node:fs";
import { InitialSchema1798156800000 } from "./migrations/InitialSchema";
const col = (
  type: string,
  extra: Partial<EntitySchemaColumnOptions> = {},
): EntitySchemaColumnOptions => ({ type: type as any, ...extra });
const pk = () => col("uuid", { primary: true, generated: "uuid" }),
  str = () => col("varchar"),
  opt = () => col("varchar", { nullable: true }),
  js = (v: string) => col("jsonb", { default: () => "'" + v + "'::jsonb" }),
  date = () => col("timestamptz", { default: () => "now()" });
const schema = (
  name: string,
  columns: Record<string, EntitySchemaColumnOptions>,
) => new EntitySchema({ name, tableName: name, columns });
export const tables = {
  instance: schema("instance_config", {
    id: col("int", { primary: true }),
    isSetupCompleted: col("boolean", { default: false }),
    encryptedBotToken: opt(),
    encryptedClientSecret: opt(),
    clientId: opt(),
    botUsername: opt(),
    botAvatar: opt(),
    ownerDiscordIds: js("[]"),
    starterPresets: js("[]"),
    activityType: col("varchar", { default: "WATCHING" }),
    activityText: col("varchar", { default: "your server" }),
    updatedAt: date(),
  }),
  guild: schema("guild_configs", {
    guildId: col("varchar", { primary: true }),
    guildName: str(),
    language: col("varchar", { default: "ru" }),
    editorRoleIds: js("[]"),
    logChannelId: opt(),
    createdAt: date(),
    updatedAt: date(),
  }),
  flow: schema("bot_flows", {
    id: pk(),
    guildId: opt(),
    name: str(),
    description: col("text", { default: "" }),
    enabled: col("boolean", { default: true }),
    category: str(),
    triggerType: str(),
    triggerConfig: js("{}"),
    flowGraph: js("{}"),
    executionPlan: js("{}"),
    cooldownSeconds: col("int", { default: 0 }),
    allowedRoleIds: js("[]"),
    ephemeralReply: col("boolean", { default: false }),
    executionCount: col("int", { default: 0 }),
    lastExecutedAt: col("timestamptz", { nullable: true }),
    createdById: str(),
    createdAt: date(),
    updatedAt: date(),
  }),
  variable: schema("custom_variables", {
    id: pk(),
    guildId: str(),
    scope: str(),
    targetId: str(),
    key: str(),
    value: col("jsonb"),
    updatedAt: date(),
  }),
  embed: schema("embed_templates", {
    id: pk(),
    guildId: str(),
    name: str(),
    embedData: js("{}"),
    componentsData: js("[]"),
    createdAt: date(),
    updatedAt: date(),
  }),
  log: schema("execution_logs", {
    id: pk(),
    guildId: str(),
    flowId: col("uuid", { nullable: true }),
    flowName: str(),
    triggeredByUserId: opt(),
    status: str(),
    durationMs: col("int"),
    errorMessage: col("text", { nullable: true }),
    trace: js("[]"),
    createdAt: date(),
  }),
};
export const db = new DataSource({
  type: "postgres",
  url: process.env.DATABASE_URL || undefined,
  host: process.env.PGHOST || "localhost",
  port: Number(process.env.PGPORT || 5432),
  username: process.env.PGUSER || "builder",
  database: process.env.PGDATABASE || "builder",
  password:
    process.env.PGPASSWORD ||
    (process.env.PGPASSWORD_FILE
      ? readFileSync(process.env.PGPASSWORD_FILE, "utf8").trim()
      : undefined),
  extra: { connectionTimeoutMillis: 5000, statement_timeout: 15000, idle_in_transaction_session_timeout: 20000 },
  synchronize: false,
  migrationsRun: true,
  entities: Object.values(tables),
  migrations: [InitialSchema1798156800000],
});
export const repo = (t: keyof typeof tables) =>
  db.getRepository(tables[t]) as import("typeorm").Repository<
    Record<string, any>
  >;
export async function instance() {
  return await repo("instance").findOneByOrFail({ id: 1 });
}
