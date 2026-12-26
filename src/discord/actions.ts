import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionsBitField,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
} from "discord.js";
import { Dict } from "../engine/model";
import { id, origin } from "../security";
const P = PermissionsBitField.Flags;
const safeURL = (v: string) => {
  const u = new URL(v, origin);
  if (u.protocol !== "https:" && u.origin !== origin)
    throw Error("Invalid image URL");
  return u.href;
};
export function messagePayload(d: Dict) {
  const embeds = [];
  if (d.embed && Object.values(d.embed).some(Boolean)) {
    const e = new EmbedBuilder();
    if (d.embed.title) e.setTitle(String(d.embed.title).slice(0, 256));
    if (d.embed.description)
      e.setDescription(String(d.embed.description).slice(0, 4096));
    if (d.embed.color && /^#[a-f\d]{6}$/i.test(d.embed.color))
      e.setColor(parseInt(d.embed.color.slice(1), 16));
    if (d.embed.image) e.setImage(safeURL(d.embed.image));
    embeds.push(e);
  }
  const components: any[] = [];
  if (d.buttons?.length)
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...d.buttons.map((b: Dict) =>
          new ButtonBuilder()
            .setCustomId(String(b.customId).slice(0, 100))
            .setLabel(String(b.label).slice(0, 80))
            .setStyle(
              (
                {
                  danger: ButtonStyle.Danger,
                  success: ButtonStyle.Success,
                  secondary: ButtonStyle.Secondary,
                } as Dict
              )[b.style] || ButtonStyle.Primary,
            ),
        ),
      ),
    );
  if (d.select?.customId) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(d.select.customId)
      .addOptions(
        (d.select.options || [])
          .slice(0, 25)
          .map((o: Dict) => ({ label: o.label, value: o.value })),
      );
    // Omit an unset placeholder so the Discord client can use its own locale.
    if (d.select.placeholder) menu.setPlaceholder(d.select.placeholder);
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
    );
  }
  return {
    content: d.text ? String(d.text).slice(0, 2000) : undefined,
    embeds,
    components,
    allowedMentions: { parse: [] as never[] },
  };
}
export function makeActions(
  guild: Guild,
  i: any,
  ctx: Dict,
  ephemeral: boolean,
) {
  return async (type: string, d: Dict, runCtx: Dict = ctx) => {
    const me = guild.members.me;
    if (!me) throw Error("Discord bot member unavailable");
    const target = async (x: string) => {
      if (!id(x)) throw Error("Invalid channel");
      const ch = await guild.channels.fetch(x);
      if (!ch || ch.guildId !== guild.id) throw Error("Channel unavailable");
      return ch as any;
    };
    const member = async (x: string) => {
      if (!id(x)) throw Error("Invalid user");
      return guild.members.fetch(x);
    };
    switch (type) {
      case "SEND_MESSAGE": {
        const payload = messagePayload(d);
        let m;
        if (d.mode === "dm")
          m = await (await member(ctx.user.id)).send(payload);
        else if (d.mode === "channel")
          m = await (
            await target(d.channelId || ctx.channel?.id)
          ).send(payload);
        else {
          if (!i?.isRepliable?.()) throw Error("Interaction reply unavailable");
          if (i.deferred && !i.replied) {
            if (
              i.ephemeral === false &&
              (ephemeral || runCtx.privateReply || d.mode === "ephemeral")
            )
              throw Error(
                "Permission denied: private reply cannot use a public defer",
              );
            m = await i.editReply(payload);
          } else if (i.replied)
            m = await i.followUp({
              ...payload,
              ephemeral:
                ephemeral || runCtx.privateReply || d.mode === "ephemeral",
            });
          else {
            await i.reply({
              ...payload,
              ephemeral:
                ephemeral || runCtx.privateReply || d.mode === "ephemeral",
            });
            m = await i.fetchReply();
          }
        }
        return { id: m.id, channelId: m.channelId };
      }
      case "EDIT_MESSAGE":
      case "DELETE_MESSAGE": {
        const ch = await target(d.channelId || ctx.channel?.id),
          m = await ch.messages.fetch(d.messageId || ctx.message?.id);
        if (m.author.id !== me.id)
          throw Error("Permission denied: only bot messages can be changed");
        if (type === "EDIT_MESSAGE") await m.edit(messagePayload(d));
        else await m.delete();
        return { id: m.id };
      }
      case "SHOW_MODAL": {
        if (!i?.showModal || i.deferred || i.replied)
          throw Error("Interaction cannot open a modal");
        const modal = new ModalBuilder()
          .setCustomId(d.customId)
          .setTitle(d.title);
        for (const field of d.fields) {
          const f = new TextInputBuilder()
            .setCustomId(field.id)
            .setLabel(field.label)
            .setStyle(
              field.style === "paragraph"
                ? TextInputStyle.Paragraph
                : TextInputStyle.Short,
            )
            .setRequired(field.required !== false);
          modal.addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(f),
          );
        }
        await i.showModal(modal);
        return {};
      }
      case "ADD_ROLE":
      case "REMOVE_ROLE": {
        const r = await guild.roles.fetch(d.roleId);
        if (
          !r ||
          !r.editable ||
          r.managed ||
          r.id === guild.id ||
          r.comparePositionTo(me.roles.highest) >= 0 ||
          r.permissions.any([
            P.Administrator,
            P.ManageGuild,
            P.ManageRoles,
            P.ManageChannels,
            P.ManageWebhooks,
            P.BanMembers,
            P.KickMembers,
            P.ModerateMembers,
          ])
        )
          throw Error("Role unavailable, privileged or above bot");
        const m = await member(d.userId || ctx.user.id);
        if (type === "ADD_ROLE") await m.roles.add(r);
        else await m.roles.remove(r);
        return { id: r.id };
      }
      case "CREATE_CHANNEL": {
        if (!id(ctx.user?.id)) throw Error("Invalid ticket owner");
        const mods = d.moderatorRoleIds || [];
        if (
          !Array.isArray(mods) ||
          mods.some((r: string) => !id(r) || r === guild.id)
        )
          throw Error("Invalid moderator role");
        if (d.categoryId) {
          const c = await target(d.categoryId);
          if (c.type !== ChannelType.GuildCategory)
            throw Error("Invalid category");
        }
        const ch = await guild.channels.create({
          name: String(d.name).slice(0, 90),
          type: ChannelType.GuildText,
          parent: d.categoryId || undefined,
          topic: "dbb-ticket:" + ctx.user.id,
          permissionOverwrites: [
            { id: guild.id, deny: [P.ViewChannel] },
            { id: me.id, allow: [P.ViewChannel, P.SendMessages] },
            { id: ctx.user.id, allow: [P.ViewChannel, P.SendMessages] },
            ...mods.map((id: string) => ({
              id,
              allow: [P.ViewChannel, P.SendMessages],
            })),
          ],
        });
        return { id: ch.id };
      }
      case "DELETE_CHANNEL": {
        const c = await target(d.channelId || ctx.channel?.id);
        if (
          !c.topic?.startsWith("dbb-ticket:") ||
          !ctx.user?.id ||
          !(
            c.topic === "dbb-ticket:" + ctx.user.id ||
            (await member(ctx.user.id)).permissions.has(P.ManageChannels)
          )
        )
          throw Error("Ticket owner or moderator required");
        await c.delete("Builder ticket closed");
        return {};
      }
      default:
        throw Error("Unknown Discord action");
    }
  };
}
