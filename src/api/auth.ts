import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  ForbiddenException,
  UnauthorizedException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { access as fsAccess } from "node:fs/promises";
import { constants } from "node:fs";
import { JwtService } from "@nestjs/jwt";
import {
  bootstrap,
  check,
  same,
  audit,
  jwtKey,
  origin,
  encrypt,
  decrypt,
  id,
  obj,
  str,
  logs,
  uploads,
  denied,
} from "../security";
import { db, instance } from "../database/store";
import { redis, throttle } from "../engine/runtime";
import { connect, client } from "../discord/gateway";
import { catalog } from "../engine/presets";
const jwt = new JwtService({ secret: jwtKey }),
  cookie = {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax" as const,
    path: "/",
  };
export function user(req: Request) {
  try {
    const p = jwt.verify(req.cookies?.session || "", {
      algorithms: ["HS256"],
      audience: "builder",
    });
    if (!id(p.sub)) throw Error();
    return p.sub as string;
  } catch {
    throw new UnauthorizedException("Sign in with Discord");
  }
}
const auth = "https://discord.com/api/v10";
async function external(p: string, options: RequestInit) {
  const r = await fetch(auth + p, {
    ...options,
    signal: AbortSignal.timeout(6000),
    redirect: "error",
  }).catch(() => {
    throw new ServiceUnavailableException("Discord did not respond");
  });
  if (!r.ok) {
    await r.body?.cancel().catch(() => {});
    throw new ForbiddenException(
      r.status === 429
        ? "Discord rate limit; retry later"
        : "Discord rejected credentials",
    );
  }
  try {
    const data = await r.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data as Record<string, any>;
  } catch {
    throw new ServiceUnavailableException("Discord returned invalid data");
  }
}
async function inspect(token: string) {
  str(token, 250);
  const h = { headers: { Authorization: "Bot " + token } };
  const [me, app] = await Promise.all([
    external("/users/@me", h),
    external("/applications/@me", h),
  ]);
  check(
    me.bot && id(app.id) && me.id === app.id,
    "Token must belong to a Discord bot",
  );
  const f = Number(app.flags || 0);
  return {
    clientId: app.id,
    username: me.username,
    avatar: me.avatar
      ? "https://cdn.discordapp.com/avatars/" + me.id + "/" + me.avatar + ".png"
      : null,
    membersIntent: !!(f & ((1 << 14) | (1 << 15))),
    messageIntent: !!(f & ((1 << 18) | (1 << 19))),
  };
}
const perms = String(
  16n | 268435456n | 1024n | 2048n | 16384n | 32768n | 65536n,
);
export function invite(cid: string) {
  return (
    "https://discord.com/oauth2/authorize?" +
    new URLSearchParams({
      client_id: cid,
      scope: "bot applications.commands",
      permissions: perms,
    })
  );
}
async function unlocked(req: Request) {
  if ((await instance()).isSetupCompleted)
    throw new ForbiddenException("Setup is locked");
  const key = req.get("X-Setup-Code") || "";
  if (!key || !same(key, bootstrap)) {
    if (
      !(await throttle("setup-failed:" + req.socket.remoteAddress, 15, 60000))
    )
      throw new ForbiddenException("Try again later");
    denied();
  }
}
@Controller("api")
export class AuthApi {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return {
      ok: true,
      redis: redis.status === "ready",
      discord: client?.isReady() || false,
    };
  }
  @Get("status") async status() {
    return { setupCompleted: (await instance()).isSetupCompleted };
  }
  @Get("setup/check") async system(@Req() req: Request) {
    await unlocked(req);
    await Promise.all([
      db.query("SELECT 1"),
      fsAccess(uploads, constants.W_OK),
      fsAccess(logs, constants.W_OK),
    ]);
    return {
      postgres: true,
      redis: redis.status === "ready",
      uploads: true,
      logs: true,
      key: true,
      redirectUri: origin + "/api/auth/callback",
      tokenConfigured: !!process.env.DISCORD_TOKEN,
      secretConfigured: !!process.env.DISCORD_CLIENT_SECRET,
      owner: process.env.OWNER_DISCORD_ID || "",
    };
  }
  @Post("setup/verify-token") async verify(
    @Req() req: Request,
    @Body() b: any,
  ) {
    await unlocked(req);
    obj(b, ["token"]);
    const r = await inspect(b.token || process.env.DISCORD_TOKEN || "");
    return { ...r, invite: invite(r.clientId) };
  }
  @Post("setup/complete") async complete(@Req() req: Request, @Body() b: any) {
    await unlocked(req);
    obj(b, ["token", "secret", "owner", "presets"]);
    const token = b.token || process.env.DISCORD_TOKEN || "",
      secret = b.secret || process.env.DISCORD_CLIENT_SECRET || "",
      owner = b.owner || process.env.OWNER_DISCORD_ID;
    str(secret, 250);
    check(id(owner), "Invalid owner Discord ID");
    check(
      Array.isArray(b.presets || []) &&
        (b.presets || []).length <= 5 &&
        (b.presets || []).every((p: string) => catalog.some((c) => c.id === p)),
      "Invalid starter pack",
    );
    const v = await inspect(token);
    check(
      v.membersIntent && v.messageIntent,
      "Enable Server Members and Message Content intents",
    );
    await db.transaction(async (em) => {
      const [current] = await em.query(
        'SELECT "isSetupCompleted" FROM instance_config WHERE id=1 FOR UPDATE',
      );
      if (current.isSetupCompleted)
        throw new ForbiddenException("Setup is locked");
      await em.update(
        "instance_config",
        { id: 1 },
        {
          isSetupCompleted: true,
          encryptedBotToken: encrypt(token),
          encryptedClientSecret: encrypt(secret),
          clientId: v.clientId,
          botUsername: v.username,
          botAvatar: v.avatar,
          ownerDiscordIds: [owner],
          starterPresets: [...new Set(b.presets || [])],
          updatedAt: new Date(),
        },
      );
    });
    audit("setup.completed");
    void connect().catch(() => audit("gateway.failed"));
    return { complete: true };
  }
  @Get("auth/login") async login(@Res() res: Response) {
    const cfg = await instance();
    if (!cfg.isSetupCompleted) return res.redirect("/setup");
    const nonce = randomBytes(32).toString("base64url");
    res.cookie(
      "oauth_state",
      jwt.sign({ nonce }, { audience: "oauth", expiresIn: 300 }),
      { ...cookie, maxAge: 300000 },
    );
    return res.redirect(
      "https://discord.com/oauth2/authorize?" +
        new URLSearchParams({
          client_id: cfg.clientId,
          response_type: "code",
          scope: "identify",
          redirect_uri: origin + "/api/auth/callback",
          state: nonce,
        }),
    );
  }
  @Get("auth/callback") async callback(
    @Req() req: Request,
    @Res() res: Response,
  ) {
    let nonce: string;
    try {
      nonce = jwt.verify(req.cookies.oauth_state || "", {
        algorithms: ["HS256"],
        audience: "oauth",
      }).nonce;
    } catch {
      denied();
    }
    res.clearCookie("oauth_state", cookie);
    if (
      typeof req.query.state !== "string" ||
      !same(nonce!, req.query.state) ||
      typeof req.query.code !== "string" ||
      req.query.code.length > 256
    )
      denied();
    const cfg = await instance(),
      tok = await external("/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: decrypt(cfg.encryptedClientSecret),
          grant_type: "authorization_code",
          code: req.query.code,
          redirect_uri: origin + "/api/auth/callback",
        }),
      });
    const me = await external("/users/@me", {
      headers: { Authorization: "Bearer " + tok.access_token },
    });
    check(id(me.id), "Invalid Discord user");
    res.cookie(
      "session",
      jwt.sign({ sub: me.id }, { audience: "builder", expiresIn: "8h" }),
      { ...cookie, maxAge: 8 * 3600000 },
    );
    return res.redirect("/");
  }
  @Post("auth/logout") logout(@Res() res: Response) {
    res.clearCookie("session", cookie).json({ ok: true });
  }
  @Get("me") async me(@Req() req: Request) {
    const uid = user(req),
      cfg = await instance();
    return {
      userId: uid,
      owner: cfg.ownerDiscordIds.includes(uid),
      bot: cfg.botUsername,
      invite: invite(cfg.clientId),
      presets: cfg.starterPresets,
    };
  }
}
