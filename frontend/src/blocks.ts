import { tr } from "./i18n";
export const defaults: Record<string, Record<string, any>> = {
  TRIGGER: {},
  CALL_FLOW: { flowId: "", entryId: "" },
  SEND_MESSAGE: { mode: "reply", text: "Привет, {{user.username}}!" },
  CONDITION: { operator: "EQUALS", left: "{{args.value}}", right: "yes" },
  EDIT_MESSAGE: { text: "Обновлено", messageId: "{{message.id}}" },
  DELETE_MESSAGE: { messageId: "{{message.id}}" },
  SHOW_MODAL: {
    customId: "survey",
    title: "Анкета",
    fields: [{ id: "answer", label: "Ваш ответ", style: "short" }],
  },
  ADD_ROLE: { roleId: "", userId: "{{user.id}}" },
  REMOVE_ROLE: { roleId: "", userId: "{{user.id}}" },
  CREATE_CHANNEL: {
    name: "ticket-{{user.username}}",
    categoryId: "",
    moderatorRoleIds: [],
  },
  DELETE_CHANNEL: { channelId: "{{channel.id}}" },
  SET_VARIABLE: { scope: "guild", key: "value", value: "1" },
  MATH_VARIABLE: { scope: "user", key: "score", operation: "+", value: "1" },
  HTTP_REQUEST: {
    method: "GET",
    url: "https://example.com/data",
    headers: {},
    body: {},
  },
  DELAY: { seconds: 1 },
};
export const labels: Record<string, string> = {
  TRIGGER: "Триггер",
  CALL_FLOW: "Выполнить другой сценарий",
  SEND_MESSAGE: "Сообщение",
  CONDITION: "Условие",
  EDIT_MESSAGE: "Изменить сообщение",
  DELETE_MESSAGE: "Удалить сообщение",
  SHOW_MODAL: "Открыть форму",
  ADD_ROLE: "Выдать роль",
  REMOVE_ROLE: "Снять роль",
  CREATE_CHANNEL: "Создать канал",
  DELETE_CHANNEL: "Закрыть тикет",
  SET_VARIABLE: "Записать значение",
  MATH_VARIABLE: "Вычисление",
  HTTP_REQUEST: "HTTP-запрос",
  DELAY: "Пауза",
};
export const vars = [
  "{{user.username}}",
  "{{user.id}}",
  "{{user.displayName}}",
  "{{user.mention}}",
  "{{guild.name}}",
  "{{channel.id}}",
  "{{message.content}}",
  "{{args.value}}",
  "{{modal.answer}}",
  "{{select.values}}",
  "{{selection.value}}",
  "{{selection.label}}",
  "{{var.guild.value}}",
  "{{var.user.score}}",
  "{{steps.s1.data.id}}",
  "{{now.iso}}",
  "{{now.unix}}",
  "{{random.1.10}}",
];
export const triggerDefs: Record<string, Record<string, any>> = {
  SLASH_COMMAND: { name: "hello", description: "Hello", options: [] },
  EVENT_MEMBER_JOIN: {},
  EVENT_MEMBER_LEAVE: {},
  EVENT_MESSAGE_CREATE: { word: "", channelId: "" },
  COMPONENT_BUTTON: { customId: "button" },
  COMPONENT_SELECT: { customId: "select" },
  COMPONENT_MODAL: { customId: "survey" },
  CALLABLE: { name: "Reusable" },
  CRON_SCHEDULE: { cron: "0 9 * * *", channelId: "" },
};

// Localize only trusted starter content when a new block is created; never rewrite saved data.
export function newBlock(kind: string) {
  const block = structuredClone(defaults[kind]);
  if (typeof block.text === "string") block.text = tr(block.text);
  if (kind === "SHOW_MODAL") {
    block.title = tr(block.title);
    block.fields[0].label = tr(block.fields[0].label);
  }
  return block;
}
