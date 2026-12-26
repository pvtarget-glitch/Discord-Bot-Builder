import "reflect-metadata";
import { Module, ValidationPipe, Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import express from "express";
import path from "node:path";
import { db } from "./database/store";
import { AuthApi } from "./api/auth";
import { GuildApi } from "./api/guild";
import { connect, disconnect } from "./discord/gateway";
import { redis } from "./engine/runtime";
import { publicImage } from "./api/media";
import { origin, audit } from "./security";
@Module({ controllers: [AuthApi, GuildApi] })
class App {}
export async function start() {
  await db.initialize();
  void redis.connect().catch(() => {});
  const app = await NestFactory.create(App, { bodyParser: false });
  const web = app.getHttpAdapter().getInstance();
  web.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "https:", "data:", "blob:"],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: origin.startsWith("https:") ? [] : null,
        },
      },
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "192kb" }));
  app.use(
    (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (req.path.startsWith("/api/")) {
        res.setHeader("Cache-Control", "no-store");
        if (
          !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
          req.get("origin") !== origin
        )
          return res.status(403).json({ message: "Invalid request origin" });
      }
      next();
    },
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  web.use(
    "/uploads/embeds",
    async (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (!["GET", "HEAD"].includes(req.method)) return res.sendStatus(405);
      try {
        const file = await publicImage(
          decodeURIComponent(req.path).split("/").slice(1),
        );
        if (!file) return res.sendStatus(404);
        // Used by Discord's CDN, so this deliberately does not require dashboard login.
        res.sendFile(file, { cacheControl: false }, (error) => {
          if (error) next(error);
        });
      } catch {
        res.sendStatus(404);
      }
    },
  );
  web.use(express.static(path.resolve("web-dist"), { index: false }));
  web.get(
    /^\/(?!api(?:\/|$)|uploads(?:\/|$)|assets(?:\/|$)).*$/,
    (_: any, res: any) => res.sendFile(path.resolve("web-dist/index.html")),
  );
  await app.listen(Number(process.env.PORT || 3000), "0.0.0.0");
  audit("server.started");
  void connect().catch(() => audit("gateway.failed"));
  const cleanup = setInterval(
    () =>
      void db
        .query(
          "DELETE FROM execution_logs WHERE \"createdAt\"<now()-interval '30 days'",
        )
        .catch(() => {}),
    3600000,
  );
  return async () => {
    clearInterval(cleanup);
    await disconnect();
    redis.disconnect();
    await app.close();
    await db.destroy();
  };
}
if (require.main === module)
  start()
    .then((close) => {
      process.once("SIGTERM", () => void close());
      process.once("SIGINT", () => void close());
    })
    .catch(() => {
      Logger.error(
        "Startup failed. Check database connectivity, state permissions and APP_SECRET.",
      );
      process.exitCode = 1;
    });
