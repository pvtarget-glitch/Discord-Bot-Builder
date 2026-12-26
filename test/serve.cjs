// Isolated browser-test database; never use this entrypoint on an existing installation.
const fx = require("./fixture.cjs");
fx.install();
// A disposable Discord catalog and membership adapter. No Discord credential or
// network call is involved; browser writes still use the real HTTP/DB API.
const gateway = require("../dist/discord/gateway");
const roles = new Map([
  [fx.guild,{id:fx.guild,name:"@everyone",managed:false}],
  [fx.role,{id:fx.role,name:"Workflow editors",managed:false}],
  [fx.role2,{id:fx.role2,name:"Moderators",managed:false}],
  [fx.longRole,{id:fx.longRole,name:"ОченьДлинноеИмяРоли".repeat(7),managed:false}],
  [fx.managedRole,{id:fx.managedRole,name:"Bot (managed)",managed:true}],
  ...fx.extraRoles.map((id,i)=>[id,{id,name:"Extra role "+String(i).padStart(2,"0"),managed:false}])
]);
gateway.client = {
  isReady:()=>true,user:{id:fx.bot},ws:{ping:1},
  rest:{put:async()=>{}},
  guilds:{cache:new Map([[fx.guild,{
    id:fx.guild,available:true,
    roles:{cache:roles,fetch:async()=>roles},
    channels:{cache:new Map([[fx.channel,{id:fx.channel,name:"logs",type:0}]])},
    members:{fetch:async({user})=>{
      if(user!==fx.editor) throw Error("Unknown synthetic member");
      return {permissions:{has:()=>false},roles:{cache:new Map([[fx.role,roles.get(fx.role)],[fx.guild,roles.get(fx.guild)]])}};
    }}
  }]])}
};
require("../dist/main")
  .start()
  .then(async (close) => {
    const { repo } = require("../dist/database/store");
    await repo("guild").upsert({ guildId: fx.guild, guildName: "Design Lab",
      editorRoleIds:[fx.role,fx.managedRole,fx.missingRole,fx.guild] }, [
      "guildId",
    ]);
    process.on("SIGTERM", () => void close());
  })
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
