import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Query,
  Req,
  NotFoundException,
  ServiceUnavailableException,
  UseInterceptors,
  UploadedFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { checkFlowLinks, summary } from "./flow-links";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { user } from "./auth";
import { db, repo } from "../database/store";
import { access, client, syncCommands, eligibleEditorRole } from "../discord/gateway";
import { bounded } from "../engine/deadline";
import { check, denied, id, obj, str, logs } from "../security";
import { exportFlow, normalizeFlow, Dict, hasSlash } from "../engine/model";
import { catalog, presets } from "../engine/presets";
import { runFlow, throttle } from "../engine/runtime";
import {
  lockedMedia,
  ensureLocalImages,
  listImages,
  storeImage,
  deleteImage,
  cleanupImages,
} from "./media";
async function grant(req: Request, g: string, admin = false) {
  const uid = user(req);
  check(id(g), "Invalid guild ID");
  const role = await access(g, uid);
  if (!role || (admin && role === "editor")) denied();
  if (!(await repo("guild").exist({ where: { guildId: g } })))
    throw new NotFoundException("Guild not connected");
  return { uid, role };
}
let imageSlots = 0;
const uuid = (s: string) =>
  check(
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s),
    "Invalid resource ID",
  );
async function findFlow(g: string, k: string) {
  uuid(k);
  const f = await repo("flow").findOneBy({ guildId: g, id: k });
  if (!f) throw new NotFoundException("Flow not found");
  return f;
}
const page = (s: unknown) => {
  const n = Number(s ?? 1);
  check(Number.isInteger(n) && n >= 1 && n <= 10000, "Invalid page");
  return (n - 1) * 50;
};
@Controller("api")
export class GuildApi {
  @Get("guilds") async guilds(@Req() r: Request) {
    const uid = user(r),
      rows = await repo("guild").find({ order: { guildName: "ASC" } });
    const out = [];
    for (const g of rows)
      if (await access(g.guildId, uid))
        out.push({ id: g.guildId, name: g.guildName });
    return out;
  }
  @Get("guild/:g") async guild(@Req() r: Request, @Param("g") g: string) {
    const { role } = await grant(r, g);
    const d = client?.guilds.cache.get(g);
    const [row] = await db.query(
      'SELECT count(*)::int AS executions FROM execution_logs WHERE "guildId"=$1 AND "createdAt">now()-interval \'24 hours\'',
      [g],
    );
    return {
      guild: await repo("guild").findOneBy({ guildId: g }),
      role,
      online: client?.isReady() || false,
      ping: client?.ws.ping ?? null,
      activeFlows: await repo("flow").countBy({ guildId: g, enabled: true }),
      executions24h: row.executions,
      channels: d
        ? [...d.channels.cache.values()].map((x) => ({
            id: x.id,
            name: x.name,
            type: x.type,
          }))
        : [],
      rolesAvailable: !!(client?.isReady() && d && d.available !== false),
      roles: d
        ? [...d.roles.cache.values()]
            .filter((x) => x.id !== g)
            .map((x) => ({ id: x.id, name: x.name, managed: x.managed !== false }))
        : [],
    };
  }
  @Patch("guild/:g") async settings(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    await grant(r, g, true);
    obj(b, ["language", "editorRoleIds", "logChannelId"]);
    check(
      ["ru", "en"].includes(b.language) &&
        Array.isArray(b.editorRoleIds) &&
        b.editorRoleIds.length <= 50 &&
        b.editorRoleIds.every(id) &&
        new Set(b.editorRoleIds).size === b.editorRoleIds.length &&
        (!b.logChannelId || id(b.logChannelId)),
      "Invalid guild settings",
    );
    // Keep saved legacy IDs (even if now missing/managed) until an admin
    // removes them. Validate new additions under the settings row lock.
    await db.transaction(async em => {
      const [current] = await em.query(
        'SELECT "editorRoleIds" FROM guild_configs WHERE "guildId"=$1 FOR UPDATE', [g],
      );
      if (!current) throw new NotFoundException("Guild not connected");
      const prior = new Set<string>(current.editorRoleIds || []);
      const additions: string[] = b.editorRoleIds.filter((r: string) => !prior.has(r));
      if (additions.length) {
        const guild = client?.isReady() ? client.guilds.cache.get(g) : undefined;
        if (!guild || guild.available === false) throw new ServiceUnavailableException("Role catalog unavailable");
        const roles = await bounded(guild.roles.fetch(), 7000).catch(() => null);
        if (!roles) throw new ServiceUnavailableException("Role catalog unavailable");
        check(additions.every(r => eligibleEditorRole(g, roles.get(r))),
          "Invalid editor role for this guild");
      }
      await em.update("guild_configs", { guildId: g }, {
        ...b, logChannelId: b.logChannelId || null, updatedAt: new Date(),
      });
    });
    return { ok: true };
  }
  @Get("guild/:g/flows") async flows(@Req() r: Request, @Param("g") g: string) {
    await grant(r, g);
    const rows = await repo("flow").find({
      where: { guildId: g },
      order: { updatedAt: "DESC" },
      select: [
        "id",
        "name",
        "description",
        "enabled",
        "category",
        "triggerType",
        "triggerConfig",
        "flowGraph",
        "executionPlan",
        "executionCount",
        "lastExecutedAt",
      ],
    });
    return rows.map(summary);
  }

  @Get("guild/:g/flows/:k") async flow(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
  ) {
    await grant(r, g);
    return findFlow(g, k);
  }
  @Post("guild/:g/flows") async create(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    const { uid } = await grant(r, g);
    const f = normalizeFlow(b);
    const s = await lockedMedia(g, async () => {
      await ensureLocalImages(g, f.flowGraph);
      const row = { ...f, id: randomUUID(), guildId: g, createdById: uid };
      await checkFlowLinks(g, [row]);
      return repo("flow").save(row);
    });
    if (f.enabled && hasSlash(f)) syncCommands(g);
    return s;
  }
  @Put("guild/:g/flows/:k") async update(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
    @Body() b: any,
  ) {
    await grant(r, g);
    return lockedMedia(g, async () => {
      const old = await findFlow(g, k),
        v = normalizeFlow(b);
      await ensureLocalImages(g, v.flowGraph, old.flowGraph);
      await checkFlowLinks(g, [{ ...v, id: k, guildId: g }]);
      await repo("flow").update(
        { id: k, guildId: g },
        { ...v, updatedAt: new Date() },
      );
      if ((old.enabled && hasSlash(old)) || (v.enabled && hasSlash(v)))
        syncCommands(g);
      return findFlow(g, k);
    });
  }
  @Post("guild/:g/flows/:k/duplicate") async copy(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
  ) {
    const { uid } = await grant(r, g);
    return lockedMedia(g, async () => {
      const f = exportFlow(await findFlow(g, k));
      await ensureLocalImages(g, f.flowGraph);
      const copy = {
        ...normalizeFlow({
          ...f,
          name: f.name.slice(0, 93) + " (copy)",
          enabled: false,
        }),
        id: randomUUID(),
        guildId: g,
        createdById: uid,
      };
      await checkFlowLinks(g, [copy]);
      return repo("flow").save(copy);
    });
  }
  @Get("guild/:g/flows/:k/export") async exp(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
  ) {
    await grant(r, g);
    return exportFlow(await findFlow(g, k));
  }
  @Delete("guild/:g/flows/:k") async remove(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
  ) {
    await grant(r, g);
    await lockedMedia(g, async () => {
      const f = await findFlow(g, k);
      await checkFlowLinks(g, [], k);
      await repo("flow").delete({ id: k, guildId: g });
      if (f.enabled && hasSlash(f)) syncCommands(g);
    });
    return { ok: true };
  }
  @Post("guild/:g/flows/bundle") async bundle(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    const { uid } = await grant(r, g);
    obj(b, ["mainId", "flows"]);
    check(
      Array.isArray(b.flows) && b.flows.length >= 2 && b.flows.length <= 4,
      "Invalid draft bundle",
    );
    const refs = new Map<string, string>();
    for (const item of b.flows) {
      obj(item, ["id", "flow"]);
      uuid(item.id);
      check(!refs.has(item.id), "Invalid draft bundle");
      refs.set(item.id, randomUUID());
    }
    check(refs.has(b.mainId), "Invalid draft bundle");
    const rows = b.flows.map((item: any) => {
      const f = normalizeFlow({ ...item.flow, enabled: false });
      for (const node of f.flowGraph.nodes)
        if (node.type === "CALL_FLOW" && refs.has(node.data.flowId))
          node.data.flowId = refs.get(node.data.flowId)!;
      return {
        ...normalizeFlow({ ...exportFlow(f), enabled: false }),
        id: refs.get(item.id)!,
        guildId: g,
        createdById: uid,
      };
    });
    return lockedMedia(g, async () => {
      for (const row of rows) await ensureLocalImages(g, row.flowGraph);
      await checkFlowLinks(g, rows);
      await db.transaction((em) => em.insert("bot_flows", rows));
      return { id: refs.get(b.mainId) };
    });
  }
  @Post("guild/:g/dry-run") async dry(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    const { uid } = await grant(r, g);
    obj(b, ["flow", "sample"]);
    const f = normalizeFlow(b.flow);
    if (b.sample)
      obj(b.sample, [
        "args",
        "modal",
        "select",
        "message",
        "roleIds",
        "channel",
        "entry",
        "companions",
      ]);
    const sample = b.sample || {};
    check(
      sample.entry === undefined ||
        (typeof sample.entry === "string" && sample.entry.length <= 260),
      "Invalid execution entry",
    );
    const companions: Record<string, Dict> = Object.create(null);
    if (sample.companions !== undefined) {
      check(
        Array.isArray(sample.companions) && sample.companions.length <= 3,
        "Invalid draft bundle",
      );
      for (const item of sample.companions) {
        obj(item, ["id", "flow"]);
        uuid(item.id);
        check(!companions[item.id], "Invalid draft bundle");
        companions[item.id] = {
          ...normalizeFlow(item.flow),
          id: item.id,
          guildId: g,
        };
      }
    }
    const { entry, companions: _companions, ...input } = sample;
    return runFlow(
      f,
      {
        ...input,
        guild: { id: g, name: "Preview", memberCount: 10 },
        user: {
          id: uid,
          username: "Sample",
          displayName: "Sample",
          mention: "<@" + uid + ">",
        },
      },
      async () => {
        throw Error("Dry run attempted live action");
      },
      true,
      { entry, companions },
    );
  }
  @Get("guild/:g/templates") async templates(
    @Req() r: Request,
    @Param("g") g: string,
  ) {
    await grant(r, g);
    return catalog;
  }
  @Post("guild/:g/templates/:k") async install(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("k") k: string,
    @Body() b: any,
  ) {
    const { uid } = await grant(r, g);
    const guild = await repo("guild").findOneByOrFail({ guildId: g });
    const fs = presets(k, b, guild.language === "en" ? "en" : "ru");
    await lockedMedia(g, async () => {
      const rows = fs.map((f) => ({
        ...f,
        id: randomUUID(),
        guildId: g,
        createdById: uid,
      }));
      await checkFlowLinks(g, rows);
      await db.transaction((em) => em.insert("bot_flows", rows));
    });
    syncCommands(g);
    return { count: fs.length };
  }
  @Get("guild/:g/variables") async vars(
    @Req() r: Request,
    @Param("g") g: string,
    @Query("q") q = "",
    @Query("page") p?: string,
  ) {
    await grant(r, g);
    str(q, 64, true);
    return db.query(
      'SELECT * FROM custom_variables WHERE "guildId"=$1 AND strpos(lower(key),lower($2))>0 ORDER BY key,"targetId" LIMIT 50 OFFSET $3',
      [g, q, page(p)],
    );
  }
  @Put("guild/:g/variables") async writeVar(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    await grant(r, g);
    obj(b, ["key", "scope", "targetId", "value"]);
    check(
      typeof b.key === "string" &&
        /^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(b.key) &&
        !["constructor", "prototype"].includes(b.key) &&
        ["guild", "user"].includes(b.scope) &&
        (b.scope === "guild" ? b.targetId === g : id(b.targetId)) &&
        b.value !== undefined &&
        JSON.stringify(b.value).length <= 8192,
      "Invalid variable",
    );
    await db.query(
      'INSERT INTO custom_variables("guildId",scope,"targetId",key,value) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT ("guildId",scope,"targetId",key) DO UPDATE SET value=excluded.value,"updatedAt"=now()',
      [g, b.scope, b.targetId, b.key, JSON.stringify(b.value)],
    );
    return { ok: true };
  }
  @Get("guild/:g/logs") async entries(
    @Req() r: Request,
    @Param("g") g: string,
    @Query("status") s = "",
    @Query("page") p?: string,
  ) {
    await grant(r, g);
    check(
      !s || ["success", "error", "skipped"].includes(s),
      "Invalid log status",
    );
    return repo("log").find({
      where: { guildId: g, ...(s && { status: s }) },
      order: { createdAt: "DESC" },
      skip: page(p),
      take: 50,
    });
  }
  @Get("system/log") async syslog(@Req() r: Request) {
    const uid = user(r);
    if (
      !(
        await repo("instance").findOneByOrFail({ id: 1 })
      ).ownerDiscordIds.includes(uid)
    )
      denied();
    const file = await open(path.join(logs,"builder.log"), constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(()=>null);
    if (!file) return {text:""};
    try {
      const info=await file.stat();
      const size=info.isFile()&&info.nlink===1?info.size:0;
      if (!size) return {text:""};
      let text="";
      for await (const chunk of file.createReadStream({start: Math.max(0,size-32768),end:size-1,autoClose:false})) text+=chunk;
      return {text};
    } finally { await file.close(); }
  }
  @Get("guild/:g/embeds") async embeds(
    @Req() r: Request,
    @Param("g") g: string,
  ) {
    await grant(r, g);
    return repo("embed").findBy({ guildId: g });
  }
  @Post("guild/:g/embeds") async embed(
    @Req() r: Request,
    @Param("g") g: string,
    @Body() b: any,
  ) {
    await grant(r, g);
    obj(b, ["name", "embedData", "componentsData"]);
    str(b.name, 80);
    check(
      b.embedData &&
        typeof b.embedData === "object" &&
        Array.isArray(b.componentsData) &&
        JSON.stringify(b).length < 12000,
      "Invalid embed template",
    );
    return lockedMedia(g, async () => {
      await ensureLocalImages(g, b.embedData);
      return repo("embed").save({ ...b, guildId: g });
    });
  }
  @Get("guild/:g/images")
  async images(@Req() r: Request, @Param("g") g: string) {
    await grant(r, g);
    return lockedMedia(g, () => listImages(g));
  }
  @Delete("guild/:g/images/:name")
  async removeImage(
    @Req() r: Request,
    @Param("g") g: string,
    @Param("name") name: string,
    @Query("unusedOnly") unusedOnly: string,
  ) {
    await grant(r, g);
    return lockedMedia(g, () => deleteImage(g, name, unusedOnly === "true"));
  }
  @Delete("guild/:g/images")
  async removeUnusedImages(@Req() r: Request, @Param("g") g: string) {
    await grant(r, g);
    return lockedMedia(g, () => cleanupImages(g));
  }
  @Post("guild/:g/images")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
    }),
  )
  async image(
    @Req() r: Request,
    @Param("g") g: string,
    @UploadedFile() f: any,
  ) {
    await grant(r, g);
    check(f?.buffer, "Choose an image");
    check(await throttle("image:" + g, 10, 60000), "Upload limit reached");
    if (imageSlots >= 4) throw new ServiceUnavailableException("Image processing busy");
    imageSlots++;
    try {
    const im = sharp(f.buffer, { limitInputPixels: 16000000, failOn: "error" });
    const meta = await im.metadata().catch(() => null);
    check(
      meta && ["jpeg", "png", "webp", "gif"].includes(meta.format || ""),
      "Invalid image",
    );
    const buffer = await im
      .rotate()
      .resize({
        width: 1400,
        height: 1400,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp()
      .toBuffer()
      .catch(() => null);
    check(buffer, "Invalid image");
    return await lockedMedia(g, () => storeImage(g, buffer));
    } finally { imageSlots--; }
  }
}
