import type { MigrationInterface, QueryRunner } from "typeorm";
export class InitialSchema1798156800000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(
      'CREATE TABLE instance_config(id integer PRIMARY KEY CHECK(id=1), "isSetupCompleted" boolean NOT NULL DEFAULT false, "encryptedBotToken" varchar, "encryptedClientSecret" varchar, "clientId" varchar, "botUsername" varchar, "botAvatar" varchar, "ownerDiscordIds" jsonb NOT NULL DEFAULT \'[]\', "starterPresets" jsonb NOT NULL DEFAULT \'[]\', "activityType" varchar NOT NULL DEFAULT \'WATCHING\', "activityText" varchar NOT NULL DEFAULT \'your server\', "updatedAt" timestamptz NOT NULL DEFAULT now()); INSERT INTO instance_config(id) VALUES(1)',
    );
    await q.query(
      'CREATE TABLE guild_configs("guildId" varchar PRIMARY KEY, "guildName" varchar NOT NULL, language varchar NOT NULL DEFAULT \'ru\' CHECK(language IN (\'ru\',\'en\')), "editorRoleIds" jsonb NOT NULL DEFAULT \'[]\', "logChannelId" varchar, "createdAt" timestamptz NOT NULL DEFAULT now(),"updatedAt" timestamptz NOT NULL DEFAULT now())',
    );
    await q.query(
      'CREATE TABLE bot_flows(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "guildId" varchar, name varchar NOT NULL, description text NOT NULL DEFAULT \'\', enabled boolean NOT NULL DEFAULT true, category varchar NOT NULL, "triggerType" varchar NOT NULL, "triggerConfig" jsonb NOT NULL DEFAULT \'{}\', "flowGraph" jsonb NOT NULL DEFAULT \'{}\', "executionPlan" jsonb NOT NULL DEFAULT \'{}\', "cooldownSeconds" integer NOT NULL DEFAULT 0, "allowedRoleIds" jsonb NOT NULL DEFAULT \'[]\', "ephemeralReply" boolean NOT NULL DEFAULT false, "executionCount" integer NOT NULL DEFAULT 0, "lastExecutedAt" timestamptz, "createdById" varchar NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(),"updatedAt" timestamptz NOT NULL DEFAULT now()); CREATE INDEX flows_trigger ON bot_flows("guildId","triggerType") WHERE enabled; CREATE UNIQUE INDEX slash_name ON bot_flows(COALESCE("guildId",\'*\'),("triggerConfig"->>\'name\')) WHERE "triggerType"=\'SLASH_COMMAND\' AND enabled',
    );
    await q.query(
      'CREATE TABLE custom_variables(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),"guildId" varchar NOT NULL,scope varchar NOT NULL CHECK(scope IN (\'guild\',\'user\')),"targetId" varchar NOT NULL,key varchar NOT NULL,value jsonb NOT NULL,"updatedAt" timestamptz NOT NULL DEFAULT now(), UNIQUE("guildId",scope,"targetId",key)); CREATE INDEX vars_lookup ON custom_variables("guildId",key)',
    );
    await q.query(
      'CREATE TABLE embed_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),"guildId" varchar NOT NULL,name varchar NOT NULL,"embedData" jsonb NOT NULL DEFAULT \'{}\',"componentsData" jsonb NOT NULL DEFAULT \'[]\',"createdAt" timestamptz NOT NULL DEFAULT now(),"updatedAt" timestamptz NOT NULL DEFAULT now()); CREATE TABLE execution_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),"guildId" varchar NOT NULL,"flowId" uuid,"flowName" varchar NOT NULL,"triggeredByUserId" varchar,status varchar NOT NULL CHECK(status IN (\'success\',\'error\',\'skipped\')),"durationMs" integer NOT NULL,"errorMessage" text,trace jsonb NOT NULL DEFAULT \'[]\',"createdAt" timestamptz NOT NULL DEFAULT now()); CREATE INDEX logs_recent ON execution_logs("guildId","createdAt" DESC); CREATE INDEX logs_flow ON execution_logs("flowId")',
    );
  }
  async down(q: QueryRunner) {
    for (const t of [
      "execution_logs",
      "embed_templates",
      "custom_variables",
      "bot_flows",
      "guild_configs",
      "instance_config",
    ])
      await q.query("DROP TABLE " + t);
  }
}
