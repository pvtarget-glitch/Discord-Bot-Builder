// Test-only adapter; not copied into runtime image. All Discord traffic stays in-process.
"use strict";
const owner = "100000000000000001",
  guild = "100000000000000002",
  other = "100000000000000003",
  bot = "100000000000000004",
  role = "100000000000000005",
  channel = "100000000000000006",
  editor = "100000000000000091",
  role2 = "100000000000000092",
  longRole = "100000000000000093",
  managedRole = "100000000000000094",
  missingRole = "100000000000000095",
  foreignRole = "100000000000000096",
  extraRoles = Array.from({length:55},(_,i)=>"100000000000001"+String(i).padStart(3,"0"));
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
      v = { access_token: o.body?.get("code") === "editor" ? "fixture-editor-access" : "fixture-access" };
    } else if (a === "Bearer fixture-access")
      v = { id: owner, username: "Test owner" };
    else if (a === "Bearer fixture-editor-access")
      v = { id: editor, username: "Test editor" };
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
module.exports = { install, owner, guild, other, bot, role, channel, editor, role2, longRole, managedRole, missingRole, foreignRole, extraRoles };
