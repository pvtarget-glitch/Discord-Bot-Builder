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
  lstatSync,
  fstatSync,
  openSync,
  closeSync,
  constants,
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
  const fd = openSync(p, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1 || (st.mode & 0o077)) throw Error("Unsafe state secret file");
    return readFileSync(fd, "utf8").trim();
  } finally { closeSync(fd); }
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
  try {
  const p = path.join(logs, "builder.log");
  if (existsSync(p)) {
    const st = lstatSync(p);
    if (!st.isFile() || st.nlink !== 1) throw Error("Unsafe log destination");
    if (st.size > 2 * 1024 * 1024) renameSync(p, p + ".1");
  }
  const fd = openSync(p, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW, 0o640);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1) throw Error("Unsafe log destination");
    appendFileSync(fd, JSON.stringify({ time: new Date().toISOString(), event, ...details }) + "\n");
  } finally { closeSync(fd); }
  } catch { console.warn("Builder diagnostic log unavailable"); }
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

const executionMessages = new Set([
  "Missing guild","Invalid execution entry","Execution step limit reached",
  "Recursive or deep flow call","Execution call target unavailable",
  "Variable target missing","Invalid arithmetic expression","Invalid arithmetic result",
  "Invalid comparison","Invalid outbound URL","Outbound URL denied","Outbound address denied",
  "HTTP method denied","Outbound header denied","HTTP request too large","HTTP timeout",
  "HTTP source refused request","HTTP response too large","HTTP response failed","HTTP request failed",
  "Expected JSON response","Discord bot member unavailable","Discord action timed out",
  "Invalid channel","Channel unavailable","Invalid user","Interaction reply unavailable",
  "Permission denied: private reply cannot use a public defer","Permission denied",
  "Permission denied: only bot messages can be changed","Interaction cannot open a modal",
  "Role unavailable, privileged or above bot","Invalid ticket owner","Invalid moderator role",
  "Invalid category","Ticket owner or moderator required","Invalid image URL","Unknown Discord action",
  "Operation deadline exceeded"
]);
export function safeExecutionError(error: unknown): string {
  return error instanceof Error && executionMessages.has(error.message)
    ? error.message : "Operation could not be completed";
}
