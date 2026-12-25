import { Dict, normalizeFlow } from "./model";
import { check, id } from "../security";
export const catalog = [
  {
    id: "tickets",
    name: "Система тикетов",
    fields: ["categoryId", "moderatorRole"],
  },
  { id: "roles", name: "Меню выдачи ролей", fields: ["roleId"] },
  {
    id: "welcome",
    name: "Приветствие и автороль",
    fields: ["channelId", "roleId"],
  },
  {
    id: "applications",
    name: "Заявки и модерация",
    fields: ["categoryId", "moderatorRole"],
  },
  { id: "warns", name: "Предупреждения", fields: ["moderatorRole"] },
];
type Step = [string, Dict];
export const line = (steps: Step[]) => {
  const nodes = [
    { id: "start", type: "TRIGGER", data: {}, position: { x: 50, y: 80 } },
    ...steps.map(([type, data], i) => ({
      id: "s" + (i + 1),
      type,
      data,
      position: { x: 50 + 220 * (i + 1), y: 80 },
    })),
  ];
  return {
    nodes,
    edges: nodes
      .slice(1)
      .map((n, i) => ({
        source: nodes[i].id,
        target: n.id,
        sourceHandle: "next",
      })),
  };
};
export function presets(which: string, m: Dict) {
  const spec = catalog.find((c) => c.id === which);
  check(
    spec &&
      spec.fields.every((k) => id(m[k])) &&
      Object.keys(m).every((k) => spec.fields.includes(k)),
    "Map all preset fields",
  );
  const flow = (
    name: string,
    triggerType: string,
    triggerConfig: Dict,
    steps: Step[],
    roles: string[] = [],
  ) =>
    normalizeFlow({
      name,
      triggerType,
      triggerConfig,
      enabled: true,
      flowGraph: line(steps),
      allowedRoleIds: roles,
    });
  const reply = (text: string, buttons?: any[]): Step => [
    "SEND_MESSAGE",
    { mode: "reply", text, ...(buttons && { buttons }) },
  ];
  const button = (customId: string, label: string) => ({ customId, label });
  const channel = (name: string): Step => [
    "CREATE_CHANNEL",
    { name, categoryId: m.categoryId, moderatorRoleIds: [m.moderatorRole] },
  ];
  const slash = (name: string) => ({
    name,
    description: name + " · Discord Bot Builder",
  });
  if (which === "tickets")
    return [
      flow("Ticket panel", "SLASH_COMMAND", slash("ticket"), [
        reply("Открыть личный тикет", [button("ticket-open", "Создать тикет")]),
      ]),
      flow("Create ticket", "COMPONENT_BUTTON", { customId: "ticket-open" }, [
        channel("ticket-{{user.username}}"),
        [
          "SEND_MESSAGE",
          {
            mode: "channel",
            channelId: "{{steps.s1.data.id}}",
            text: "Тикет создан для {{user.username}}",
            buttons: [button("ticket-close", "Закрыть")],
          },
        ],
        [
          "SEND_MESSAGE",
          { mode: "ephemeral", text: "Тикет: <#{{steps.s1.data.id}}>" },
        ],
      ]),
      flow("Close ticket", "COMPONENT_BUTTON", { customId: "ticket-close" }, [
        reply("Закрываю тикет"),
        ["DELETE_CHANNEL", {}],
      ]),
    ];
  if (which === "roles")
    return [
      flow("Role panel", "SLASH_COMMAND", slash("roles"), [
        reply("Настройка роли", [
          button("role-add", "Получить роль"),
          button("role-remove", "Снять роль"),
        ]),
      ]),
      ...["add", "remove"].map((k) =>
        flow("Role " + k, "COMPONENT_BUTTON", { customId: "role-" + k }, [
          [k === "add" ? "ADD_ROLE" : "REMOVE_ROLE", { roleId: m.roleId }],
          ["SEND_MESSAGE", { mode: "ephemeral", text: "Роль обновлена" }],
        ]),
      ),
    ];
  if (which === "welcome")
    return [
      flow("Welcome", "EVENT_MEMBER_JOIN", {}, [
        ["ADD_ROLE", { roleId: m.roleId }],
        [
          "SEND_MESSAGE",
          {
            mode: "channel",
            channelId: m.channelId,
            text: "Добро пожаловать, {{user.displayName}}!",
          },
        ],
      ]),
    ];
  if (which === "applications")
    return [
      flow("Application", "SLASH_COMMAND", slash("apply"), [
        [
          "SHOW_MODAL",
          {
            customId: "apply-submit",
            title: "Заявка",
            fields: [
              {
                id: "reason",
                label: "Почему вы хотите присоединиться?",
                style: "paragraph",
              },
            ],
          },
        ],
      ]),
      flow(
        "Review application",
        "COMPONENT_MODAL",
        { customId: "apply-submit" },
        [
          channel("application-{{user.username}}"),
          [
            "SEND_MESSAGE",
            {
              mode: "channel",
              channelId: "{{steps.s1.data.id}}",
              text: "Заявка от {{user.username}}: {{modal.reason}}",
              buttons: [
                button("apply-yes", "Принять"),
                button("apply-no", "Отклонить"),
              ],
            },
          ],
          [
            "SEND_MESSAGE",
            { mode: "ephemeral", text: "Заявка передана на рассмотрение" },
          ],
        ],
      ),
      ...["yes", "no"].map((k) =>
        flow(
          "Decision " + k,
          "COMPONENT_BUTTON",
          { customId: "apply-" + k },
          [
            [
              "EDIT_MESSAGE",
              { text: k === "yes" ? "Заявка принята" : "Заявка отклонена" },
            ],
            reply("Решение сохранено"),
          ],
          [m.moderatorRole],
        ),
      ),
    ];
  return [
    flow(
      "Warn member",
      "SLASH_COMMAND",
      {
        ...slash("warn"),
        options: [
          {
            name: "member",
            description: "Участник",
            type: "USER",
            required: true,
          },
        ],
      },
      [
        [
          "MATH_VARIABLE",
          {
            scope: "user",
            key: "warns",
            userId: "{{args.member}}",
            operation: "+",
            value: "1",
          },
        ],
        reply("Предупреждений: {{steps.s1.data}}"),
      ],
      [m.moderatorRole],
    ),
  ];
}
