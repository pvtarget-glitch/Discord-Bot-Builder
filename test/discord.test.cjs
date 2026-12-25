"use strict";
const { test } = require("node:test"),
  a = require("node:assert/strict");
const { makeActions, messagePayload } = require("../dist/discord/actions"),
  { matchFlow } = require("../dist/discord/gateway");
const { PermissionsBitField, ChannelType } = require("discord.js");
const {
  guild: gid,
  owner: uid,
  channel: cid,
  role: rid,
  bot: bid,
} = require("./fixture.cjs");
function fixture() {
  const effects = [],
    member = {
      id: uid,
      permissions: new PermissionsBitField(),
      send: async () => ({ id: "dm", channelId: cid }),
      roles: {
        add: async (r) => effects.push("add:" + r.id),
        remove: async (r) => effects.push("remove:" + r.id),
      },
    },
    role = {
      id: rid,
      editable: true,
      managed: false,
      comparePositionTo: () => -1,
      permissions: new PermissionsBitField(),
    },
    room = {
      id: cid,
      guildId: gid,
      topic: "dbb-ticket:" + uid,
      send: async (data) => (effects.push(data), { id: "m", channelId: cid }),
      delete: async () => effects.push("close"),
      messages: {
        fetch: async () => ({
          id: "m",
          author: { id: bid },
          edit: async () => effects.push("edit"),
          delete: async () => effects.push("delete"),
        }),
      },
    };
  const guild = {
    id: gid,
    members: {
      me: { id: bid, roles: { highest: {} } },
      fetch: async () => member,
    },
    channels: {
      create: async (opts) => (effects.push(opts), room),
      fetch: async () => room,
    },
    roles: { fetch: async () => role },
  };
  const i = {
    isRepliable: () => true,
    reply: async (opt) => effects.push(opt),
    fetchReply: async () => ({ id: "reply", channelId: cid }),
    showModal: async (m) => effects.push(m.toJSON()),
  };
  return {
    effects,
    room,
    role,
    act: makeActions(
      guild,
      i,
      { user: { id: uid }, channel: { id: cid }, message: { id: "m" } },
      false,
    ),
  };
}
test("Discord action boundary: replies, DMs, message edit/delete, selects and modals serialize into valid discord.js payloads", async () => {
  const { effects, act } = fixture();
  const p = messagePayload({
    text: "hello",
    embed: { title: "Card" },
    buttons: [{ customId: "ok", label: "OK" }],
    select: { customId: "pick", options: [{ label: "One", value: "1" }] },
  });
  a.equal(p.components[0].toJSON().components[0].custom_id, "ok");
  a.equal(p.components[1].toJSON().components[0].options[0].value, "1");
  a.deepEqual(p.allowedMentions, { parse: [] });
  a.equal(
    (await act("SEND_MESSAGE", { mode: "ephemeral", text: "Hi" })).id,
    "reply",
  );
  a.equal(effects.at(-1).ephemeral, true);
  a.equal((await act("SEND_MESSAGE", { mode: "dm", text: "Hi" })).id, "dm");
  await act("EDIT_MESSAGE", { text: "Edited" });
  await act("DELETE_MESSAGE", {});
  await act("SHOW_MODAL", {
    title: "Question",
    customId: "ask",
    fields: [{ id: "why", label: "Why?", style: "paragraph" }],
  });
  a.equal(effects.at(-1).components[0].components[0].custom_id, "why");
});
test("Role and ticket actions validate boundaries before making changes", async () => {
  const { effects, role, room, act } = fixture();
  await act("ADD_ROLE", { roleId: rid });
  await act("REMOVE_ROLE", { roleId: rid });
  a.deepEqual(effects, ["add:" + rid, "remove:" + rid]);
  role.permissions = new PermissionsBitField(
    PermissionsBitField.Flags.Administrator,
  );
  await a.rejects(act("ADD_ROLE", { roleId: rid }), /Role/);
  role.permissions = new PermissionsBitField();
  role.comparePositionTo = () => 1;
  await a.rejects(act("ADD_ROLE", { roleId: rid }), /Role/);
  await act("CREATE_CHANNEL", { name: "ticket", moderatorRoleIds: [rid] });
  const made = effects.at(-1);
  a.equal(made.type, ChannelType.GuildText);
  a.equal(made.topic, "dbb-ticket:" + uid);
  a.ok(
    made.permissionOverwrites
      .find((x) => x.id === gid)
      .deny.includes(PermissionsBitField.Flags.ViewChannel),
  );
  await act("DELETE_CHANNEL", {});
  room.topic = "ordinary";
  await a.rejects(act("DELETE_CHANNEL", {}), /Ticket/);
  a.equal(effects.filter((x) => x === "close").length, 1);
});
test("event match uses configured slash name, customId, channel and case-insensitive message word", () => {
  a.equal(
    matchFlow(
      {
        triggerType: "EVENT_MESSAGE_CREATE",
        triggerConfig: { channelId: cid, word: "HELLO" },
      },
      "EVENT_MESSAGE_CREATE",
      { channel: { id: cid }, message: { content: "hello there" } },
    ),
    true,
  );
  a.equal(
    matchFlow(
      { triggerType: "COMPONENT_MODAL", triggerConfig: { customId: "ask" } },
      "COMPONENT_MODAL",
      { customId: "other" },
    ),
    false,
  );
  a.equal(
    matchFlow(
      { triggerType: "SLASH_COMMAND", triggerConfig: { name: "hello" } },
      "SLASH_COMMAND",
      { command: "hi" },
    ),
    false,
  );
});
