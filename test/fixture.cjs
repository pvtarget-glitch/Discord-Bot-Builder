// Test-only adapter; not copied into runtime image. All Discord traffic stays in-process.
"use strict";
const owner = "100000000000000001",
  guild = "100000000000000002",
  other = "100000000000000003",
  bot = "100000000000000004",
  role = "100000000000000005",
  channel = "100000000000000006";
function install() {
  const gateway = require("../dist/discord/gateway");
  gateway.connect = async () => {};
  gateway.disconnect = async () => {};
  const real = global.fetch;
  global.fetch = async (u, o = {}) => {
    if (typeof u !== "string" || !u.startsWith("https://discord.com/api/v10/"))
      return real(u, o);
    const p = new URL(u).pathname,
      a = o.headers?.Authorization || "";
    let v,
      s = 200;
    if (p.endsWith("/oauth2/token")) {
      if (!a.startsWith("Basic ") && !o.body?.get("code")) s = 403;
      v = { access_token: "fixture-access" };
    } else if (a === "Bearer fixture-access")
      v = { id: owner, username: "Test owner" };
    else if (a !== "Bot local-only-bot") s = 401;
    else if (p.endsWith("/users/@me"))
      v = { id: bot, bot: true, username: "Test builder", avatar: null };
    else if (p.endsWith("/applications/@me"))
      v = { id: bot, flags: (1 << 15) | (1 << 19) };
    else s = 404;
    return new Response(JSON.stringify(v || {}), {
      status: s,
      headers: { "content-type": "application/json" },
    });
  };
  return () => {
    global.fetch = real;
  };
}
module.exports = { install, owner, guild, other, bot, role, channel };
