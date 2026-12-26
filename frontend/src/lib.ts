import { tr } from "./i18n";
import { defineStore } from "pinia";
import { ref } from "vue";
export type D = Record<string, any>;
export class ApiError extends Error {
  constructor(
    public status: number,
    s: string,
  ) {
    super(s);
  }
}
export async function api(
  url: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const data =
    body instanceof FormData
      ? body
      : body === undefined
        ? undefined
        : JSON.stringify(body);
  const r = await fetch("/api/" + url, {
    method,
    headers: {
      ...(data && typeof data === "string"
        ? { "Content-Type": "application/json" }
        : {}),
      ...headers,
    },
    body: data,
    credentials: "same-origin",
    cache: "no-store",
  });
  const v = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new ApiError(
      r.status,
      (Array.isArray(v.message) ? v.message.join(", ") : v.message) ||
        "Не удалось выполнить запрос",
    );
  return v;
}
export const useApp = defineStore("app", () => {
  const me = ref<D | null>(null),
    guilds = ref<D[]>([]),
    config = ref<D>({ channels: [], roles: [] }),
    notice = ref(""),
    error = ref("");
  function report(e: unknown) {
    error.value = e instanceof Error ? e.message : String(e);
  }
  async function load() {
    me.value = await api("me");
    guilds.value = await api("guilds");
  }
  async function guild(id: string) {
    config.value = await api("guild/" + id);
  }
  return { me, guilds, config, notice, error, report, load, guild };
});
export const cleanFlow = (f: D) =>
  Object.fromEntries(
    [
      "name",
      "description",
      "enabled",
      "triggerType",
      "triggerConfig",
      "flowGraph",
      "allowedRoleIds",
      "cooldownSeconds",
      "ephemeralReply",
    ]
      .filter((k) => f[k] !== undefined)
      .map((k) => [k, f[k]]),
  );
export const blank = () => ({
  name: tr("Новый сценарий"),
  description: "",
  enabled: false,
  triggerType: "SLASH_COMMAND",
  triggerConfig: { name: "hello", description: "Hello" },
  cooldownSeconds: 0,
  allowedRoleIds: [],
  ephemeralReply: false,
  flowGraph: {
    nodes: [
      { id: "start", type: "TRIGGER", data: {}, position: { x: 50, y: 110 } },
      {
        id: "hello",
        type: "SEND_MESSAGE",
        data: { mode: "reply", text: tr("Привет, {{user.username}}!") },
        position: { x: 310, y: 110 },
      },
    ],
    edges: [{ source: "start", target: "hello", sourceHandle: "next" }],
  },
});
export function download(data: unknown, name: string) {
  const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
