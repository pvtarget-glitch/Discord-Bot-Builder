import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
export function publicIP(s: string) {
  try {
    return ipaddr.process(s).range() === "unicast";
  } catch {
    return false;
  }
}
export async function httpNode(
  d: Record<string, any>,
  hosts = (process.env.HTTP_ALLOWED_HOSTS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase()),
) {
  const u = new URL(d.url),
    name = u.hostname.toLowerCase();
  if (
    u.protocol !== "https:" ||
    (u.port && u.port !== "443") ||
    u.username ||
    u.password ||
    isIP(name) ||
    name.startsWith("[") ||
    !hosts.includes(name) ||
    !name.includes(".") ||
    name.endsWith(".localhost")
  )
    throw Error("Outbound URL denied");
  const ac = new AbortController(),
    timer = setTimeout(() => ac.abort(), 5000);
  try {
    const ips = await Promise.race([
      lookup(name, { all: true, verbatim: true }),
      new Promise<never>((_, r) =>
        ac.signal.addEventListener("abort", () => r(Error("HTTP timeout")), {
          once: true,
        }),
      ),
    ]);
    if (!ips.length || ips.some((i) => !publicIP(i.address)))
      throw Error("Outbound address denied");
    const method = d.method;
    if (!["GET", "POST", "PUT"].includes(method))
      throw Error("HTTP method denied");
    const headers: Record<string, string> = { Accept: "application/json" };
    for (const [k, v] of Object.entries(d.headers || {})) {
      if (
        !/^(accept|content-type|x-[a-z0-9-]+)$/i.test(k) ||
        /[\r\n]/.test(String(v))
      )
        throw Error("Outbound header denied");
      headers[k] = String(v);
    }
    const body = method === "GET" ? undefined : JSON.stringify(d.body ?? {});
    if (body && Buffer.byteLength(body) > 65536)
      throw Error("HTTP request too large");
    return await new Promise<unknown>((resolve, reject) => {
      const a = ips[0],
        req = request(
          u,
          {
            method,
            headers,
            signal: ac.signal,
            agent: false,
            family: a.family,
            lookup: ((_h: unknown, o: any, cb: any) =>
              o.all ? cb(null, [a]) : cb(null, a.address, a.family)) as any,
          },
          (res) => {
            if (
              !res.statusCode ||
              res.statusCode < 200 ||
              res.statusCode >= 300
            ) {
              res.destroy();
              return reject(Error("HTTP source refused request"));
            }
            let n = 0;
            const bufs: Buffer[] = [];
            res.on("data", (b: Buffer) => {
              n += b.length;
              if (n > 1048576) {
                req.destroy();
                reject(Error("HTTP response too large"));
              } else bufs.push(b);
            });
            res.on("error", () => reject(Error("HTTP response failed")));
            res.on("end", () => {
              try {
                resolve(JSON.parse(Buffer.concat(bufs).toString("utf8")));
              } catch {
                reject(Error("Expected JSON response"));
              }
            });
          },
        );
      req.on("error", () => reject(Error("HTTP request failed")));
      req.end(body);
    });
  } finally {
    clearTimeout(timer);
  }
}
