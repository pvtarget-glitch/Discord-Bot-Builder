// Isolated browser-test database; never use this entrypoint on an existing installation.
const fx = require("./fixture.cjs");
fx.install();
require("../dist/main")
  .start()
  .then(async (close) => {
    const { repo } = require("../dist/database/store");
    await repo("guild").upsert({ guildId: fx.guild, guildName: "Design Lab" }, [
      "guildId",
    ]);
    process.on("SIGTERM", () => void close());
  })
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
