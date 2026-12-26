import { ConflictException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import {
  mkdir,
  lstat,
  readdir,
  writeFile,
  rename,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { audit, check, id, origin, uploads } from "../security";
import { db } from "../database/store";

const imageName = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.webp$/i;
const absent = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
export const urlFor = (g: string, name: string) =>
  "/uploads/embeds/" + g + "/" + name;
const root = path.resolve(uploads, "embeds");
// One self-hosted application process: serialize every mutation that can affect
// references in this guild, including the final on-disk upload and cleanup.
const pending = new Map<string, Promise<void>>();
const queueDepth = new Map<string, number>();
let totalPending = 0;
export async function lockedMedia<T>(
  g: string,
  work: () => Promise<T>,
): Promise<T> {
  if ((queueDepth.get(g)||0) >= 32 || totalPending >= 256)
    throw new ServiceUnavailableException("Media queue busy");
  totalPending++;
  queueDepth.set(g,(queueDepth.get(g)||0)+1);
  const prior = pending.get(g) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  pending.set(g, next);
  await prior;
  try {
    return await work();
  } finally {
    release();
    totalPending--;
    const depth=(queueDepth.get(g)||1)-1;
    if(depth)queueDepth.set(g,depth);else queueDepth.delete(g);
    if (pending.get(g) === next) pending.delete(g);
  }
}
export function validateImageName(name: string) {
  check(imageName.test(name), "Invalid image filename");
}
async function directory(g?: string, create = false): Promise<string | null> {
  check(g === undefined || id(g), "Invalid guild ID");
  for (const p of [
    path.resolve(uploads),
    root,
    ...(g ? [path.join(root, g)] : []),
  ]) {
    if (create) await mkdir(p, { recursive: true, mode: 0o700 });
    const st = await lstat(p).catch((e) => {
      if (absent(e)) return null;
      throw e;
    });
    if (!st) return null;
    check(st.isDirectory() && !st.isSymbolicLink(), "Invalid media directory");
  }
  return g ? path.join(root, g) : root;
}
async function regular(p: string) {
  const st = await lstat(p).catch((e) => {
    if (absent(e)) return null;
    throw e;
  });
  // Refuse links, hardlinks, sockets and directories. Never follow a path supplied by a client.
  return st?.isFile() && st.nlink === 1 ? st : null;
}
// Public Discord images: accept only our current and legacy paths; reject links and other files.
export async function publicImage(parts: string[]) {
  if (parts.length !== 1 && parts.length !== 2) return null;
  const [g, name] = parts.length === 2 ? parts : [undefined, parts[0]];
  if (!imageName.test(name) || (g !== undefined && !id(g))) return null;
  const dir = await directory(g);
  if (!dir) return null;
  const p = path.join(dir, name);
  return (await regular(p)) ? p : null;
}
// Parse literal URL tokens, not arbitrary substring matches. Same-origin
// absolute URLs and URL query/fragment suffixes count as references as well.
function referenced(
  value: unknown,
  g: string,
  out = new Set<string>(),
): Set<string> {
  if (typeof value === "string") {
    const atoms =
      value.match(
        /(?:https?:\/\/[^\s<>"'()\[\]{}]+|(?<![A-Za-z0-9._~%/:-])\/uploads\/embeds\/[^\s<>"'()\[\]{}]+)/g,
      ) || [];
    // A configured Embed can also use a root-relative URL without a leading slash.
    // Decode the pathname just as the public serving middleware does.
    for (const atom of [value.trim(), ...atoms]) {
      try {
        const u = new URL(atom, origin);
        if (u.origin !== origin) continue;
        const prefix = "/uploads/embeds/" + g + "/";
        const pathname = decodeURIComponent(u.pathname);
        if (pathname.startsWith(prefix)) {
          const name = pathname.slice(prefix.length);
          if (imageName.test(name)) out.add(name);
        }
      } catch {}
    }
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) referenced(v, g, out);
  }
  return out;
}
type Entry = {
  name: string;
  url: string;
  size: number;
  createdAt: number;
  inUse: boolean;
  usedIn: string[];
};
async function usage(g: string) {
  const rows = (await db.query(
    'SELECT name,"flowGraph" AS data FROM bot_flows WHERE "guildId"=$1 UNION ALL SELECT name,"embedData" AS data FROM embed_templates WHERE "guildId"=$1',
    [g],
  )) as { name: string; data: unknown }[];
  const byName = new Map<string, Set<string>>();
  for (const r of rows)
    for (const name of referenced(r.data, g)) {
      if (!byName.has(name)) byName.set(name, new Set());
      byName.get(name)!.add(r.name);
    }
  return byName;
}
export async function listImages(g: string): Promise<Entry[]> {
  const dir = await directory(g);
  if (!dir) return [];
  const u = await usage(g),
    result: Entry[] = [];
  for (const name of await readdir(dir)) {
    if (!imageName.test(name)) continue;
    const st = await regular(path.join(dir, name));
    if (!st) continue;
    const usedIn = [...(u.get(name) || [])].sort();
    result.push({
      name,
      url: urlFor(g, name),
      size: st.size,
      createdAt: st.mtimeMs,
      inUse: usedIn.length > 0,
      usedIn,
    });
  }
  return result.sort(
    (a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name),
  );
}
export async function storeImage(g: string, buffer: Buffer) {
  const dir = (await directory(g, true))!;
  const name = randomUUID() + ".webp",
    temp = path.join(dir, "." + name + ".tmp");
  try {
    await writeFile(temp, buffer, { flag: "wx", mode: 0o600 });
    await rename(temp, path.join(dir, name));
  } catch (e) {
    await unlink(temp).catch(() => {});
    throw e;
  }
  return { url: urlFor(g, name) };
}
// Prevent a stale editor from introducing a newly dangling local reference
// after cleanup won the lock. Existing broken references intentionally left
// by an explicit deletion do not prevent unrelated edits of saved flows.
export async function ensureLocalImages(
  g: string,
  data: unknown,
  previous?: unknown,
) {
  const old = referenced(previous, g),
    names = [...referenced(data, g)].filter((n) => !old.has(n));
  if (!names.length) return;
  const dir = await directory(g);
  for (const name of names)
    if (!dir || !(await regular(path.join(dir, name))))
      throw new ConflictException("Selected image no longer exists");
}
export async function deleteImage(
  g: string,
  name: string,
  unusedOnly: boolean,
) {
  validateImageName(name);
  if (unusedOnly && (await usage(g)).has(name))
    throw new ConflictException("Image is now in use; refresh before deleting");
  const dir = await directory(g);
  if (!dir || !(await regular(path.join(dir, name))))
    throw new NotFoundException("Image not found");
  await unlink(path.join(dir, name)).catch((e) => {
    if (absent(e)) throw new NotFoundException("Image not found");
    throw e;
  });
  audit("image.deleted", { guild: g });
  return { ok: true };
}
export async function cleanupImages(g: string) {
  const dir = await directory(g);
  if (!dir) return { deleted: 0 };
  const u = await usage(g);
  let deleted = 0;
  for (const name of await readdir(dir)) {
    if (
      !imageName.test(name) ||
      u.has(name) ||
      !(await regular(path.join(dir, name)))
    )
      continue;
    try {
      await unlink(path.join(dir, name));
      deleted++;
      audit("image.deleted", { guild: g });
    } catch (e) {
      if (!absent(e)) throw e;
    }
  }
  return { deleted };
}
