import {
  randomBytes,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
  hkdfSync,
} from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  statSync,
  appendFileSync,
  existsSync,
} from "node:fs";
import path from "node:path";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
export const state = process.env.STATE_DIR || "state",
  logs = process.env.LOG_DIR || "logs",
  uploads = process.env.UPLOAD_DIR || "uploads";
for (const d of [state, logs, path.join(uploads, "embeds")])
  mkdirSync(d, { recursive: true, mode: 0o700 });
function secret(file: string) {
  const p = path.join(state, file);
  try {
    writeFileSync(p, randomBytes(32).toString("base64"), {
      mode: 0o600,
      flag: "wx",
    });
  } catch (e: any) {
    if (e.code !== "EEXIST") throw e;
  }
  return readFileSync(p, "utf8").trim();
}
const k = Buffer.from(process.env.APP_SECRET || secret("app-key"), "base64");
if (k.length !== 32) throw Error("APP_SECRET must decode to 32 bytes");
export const bootstrap = secret("setup-code"),
  jwtKey = Buffer.from(hkdfSync("sha256", k, "", "session-signing", 32));
export const origin = new URL(process.env.APP_ORIGIN || "http://localhost:3000")
  .origin;
if (
  !origin.startsWith("https://") &&
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)
)
  throw Error("Remote APP_ORIGIN requires HTTPS");
export const same = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function encrypt(v: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", k, iv),
    out = Buffer.concat([c.update(v, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), out]
    .map((x) => x.toString("base64url"))
    .join(".");
}
export function decrypt(v: string) {
  const [iv, tag, data] = v.split(".").map((s) => Buffer.from(s, "base64url")),
    d = createDecipheriv("aes-256-gcm", k, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString();
}
export function audit(
  event: string,
  details: Record<string, string | number> = {},
) {
  const p = path.join(logs, "builder.log");
  if (existsSync(p) && statSync(p).size > 2 * 1024 * 1024)
    renameSync(p, p + ".1");
  appendFileSync(
    p,
    JSON.stringify({ time: new Date().toISOString(), event, ...details }) +
      "\n",
    { mode: 0o640 },
  );
}
export function check(v: unknown, msg: string): asserts v {
  if (!v) throw new BadRequestException(msg);
}
export const id = (s: unknown): s is string =>
  typeof s === "string" && /^[1-9][0-9]{15,19}$/.test(s);
export function obj(v: any, keys: string[]) {
  check(
    v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).every((k) => keys.includes(k)),
    "Unexpected field",
  );
  return v;
}
export function str(
  v: unknown,
  max: number,
  empty = false,
): asserts v is string {
  check(
    typeof v === "string" && v.length <= max && (empty || v.trim().length > 0),
    "Invalid text field",
  );
}
export function denied(): never {
  throw new ForbiddenException("Access denied");
}
