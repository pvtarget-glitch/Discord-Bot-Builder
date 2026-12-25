import { check, obj, str } from "../security";
type D = Record<string, any>;
const text = (d: D, key: string, max: number, required = false) => {
  if (required || d[key] !== undefined) str(d[key], max, !required);
};
function button(b: D) {
  obj(b, ["customId", "label", "style"]);
  text(b, "customId", 100, true);
  text(b, "label", 80, true);
  if (b.style)
    check(
      ["primary", "secondary", "success", "danger"].includes(b.style),
      "Invalid button style",
    );
}
export function validateData(type: string, d: D) {
  if (type === "SEND_MESSAGE" || type === "EDIT_MESSAGE") {
    text(d, "text", 2000);
    if (d.embed) {
      obj(d.embed, ["title", "description", "color", "image"]);
      text(d.embed, "title", 256);
      text(d.embed, "description", 4096);
      text(d.embed, "image", 1024);
      if (d.embed.color)
        check(/^#[a-f\d]{6}$/i.test(d.embed.color), "Invalid embed color");
    }
    if (d.buttons) {
      check(
        Array.isArray(d.buttons) && d.buttons.length <= 5,
        "Invalid button row",
      );
      d.buttons.forEach(button);
    }
    if (d.select) {
      obj(d.select, ["customId", "placeholder", "options"]);
      text(d.select, "customId", 100, true);
      text(d.select, "placeholder", 150);
      check(
        Array.isArray(d.select.options) &&
          d.select.options.length >= 1 &&
          d.select.options.length <= 25,
        "A select needs 1–25 options",
      );
      for (const opt of d.select.options) {
        obj(opt, ["label", "value"]);
        text(opt, "label", 100, true);
        text(opt, "value", 100, true);
      }
    }
    check(
      d.text ||
        d.embed?.title ||
        d.embed?.description ||
        d.embed?.image ||
        d.buttons?.length ||
        d.select,
      "Empty Discord message",
    );
  }
  if (type === "SHOW_MODAL") {
    text(d, "customId", 100, true);
    text(d, "title", 45, true);
    check(
      Array.isArray(d.fields) && d.fields.length > 0 && d.fields.length <= 5,
      "A modal needs 1–5 fields",
    );
    const ids = new Set<string>();
    for (const f of d.fields) {
      obj(f, ["id", "label", "style", "required"]);
      text(f, "id", 100, true);
      text(f, "label", 45, true);
      check(
        !ids.has(f.id) &&
          ["short", "paragraph"].includes(f.style || "short") &&
          (f.required === undefined || typeof f.required === "boolean"),
        "Invalid modal field",
      );
      ids.add(f.id);
    }
  }
  if (["ADD_ROLE", "REMOVE_ROLE"].includes(type)) text(d, "roleId", 120, true);
  for (const k of ["userId", "messageId", "channelId", "categoryId"])
    text(d, k, 120);
  if (type === "CREATE_CHANNEL") {
    text(d, "name", 100, true);
    if (d.moderatorRoleIds)
      check(
        Array.isArray(d.moderatorRoleIds) &&
          d.moderatorRoleIds.length <= 20 &&
          d.moderatorRoleIds.every(
            (x: any) => typeof x === "string" && x.length <= 120,
          ),
        "Invalid moderator list",
      );
  }
  if (type === "HTTP_REQUEST") {
    text(d, "url", 2048, true);
    if (d.headers)
      check(
        d.headers &&
          typeof d.headers === "object" &&
          !Array.isArray(d.headers) &&
          Object.entries(d.headers).length <= 12 &&
          Object.entries(d.headers).every(
            ([k, v]) =>
              /^(accept|content-type|x-[a-z0-9-]+)$/i.test(k) &&
              typeof v === "string" &&
              v.length < 512,
          ),
        "Invalid outbound headers",
      );
  }
  if (type === "SET_VARIABLE" || type === "MATH_VARIABLE")
    check(d.value !== undefined, "Variable value is required");
}
