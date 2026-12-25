"use strict";
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  file = "/app/dbcred/password";
try {
  fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), {
    flag: "wx",
    mode: 0o444,
  });
} catch (e) {
  if (e.code !== "EEXIST") throw e;
}
if (!/^[a-f0-9]{64}$/.test(fs.readFileSync(file, "utf8")))
  throw Error("Database secret is invalid; restore its volume");
