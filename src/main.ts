import "reflect-metadata";
import { Module, ValidationPipe, Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import express from "express";
import { HttpException, type ExceptionFilter, type ArgumentsHost } from "@nestjs/common";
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
  app.use(express.json({ limit: "192kb" }));
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err?.type === "entity.parse.failed" || err?.type === "entity.too.large") {
      const status = err.type === "entity.too.large" ? 413 : 400;
      return res.status(status).json({message: status === 413 ? "Request too large" : "Invalid JSON request"});
    }
    next(err);
  });
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    // All parsed JSON is bounded by bytes and shape before recursive consumers.
    const queue: [unknown, number][] = [[req.body, 0]];
    let count = 0;
    while (queue.length) {
      const [value, depth] = queue.pop()!;
      if (++count > 30000 || depth > 32) return res.status(400).json({message:"Invalid JSON structure"});
      if (!value || typeof value !== "object") continue;
      for (const [k,v] of Object.entries(value)) {
        if (["__proto__","prototype","constructor"].includes(k)) return res.status(400).json({message:"Invalid JSON structure"});
        queue.push([v, depth + 1]);
      }
    }
    next();
  });
  app.useGlobalFilters({catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<express.Response>();
    if (res.headersSent) return;
    if (err instanceof HttpException && err.getStatus() < 500) return res.status(err.getStatus()).json(typeof err.getResponse() === "string" ? {message:err.getResponse()} : err.getResponse());
    const status = err instanceof HttpException ? err.getStatus() : 500;
    audit("request.failed", {status});
    return res.status(status).json({message: status===503 ? "Service temporarily unavailable" : "Operation could not be completed"});
  }} satisfies ExceptionFilter);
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
      let closing = false;
      const shutdown = () => {
        if (closing) return;
        closing = true;
        void close().catch(() => {
          audit("server.shutdown.failed");
          process.exitCode = 1;
        });
      };
      process.once("SIGTERM", shutdown);
      process.once("SIGINT", shutdown);
    })
    .catch(() => {
      Logger.error(
        "Startup failed. Check database connectivity, state permissions and APP_SECRET.",
      );
      process.exitCode = 1;
    });
